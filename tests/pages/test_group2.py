"""Browser checks against a disposable group 2 tenant only."""
import os
import re
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4

import pytest
from playwright.sync_api import expect


@pytest.fixture(autouse=True)
def isolated(base_url):
    assert base_url.rstrip("/") == "http://127.0.0.1:18112"


def capture(page, name):
    dest = Path(os.environ.get("OA_G2_EVIDENCE", Path(os.environ.get("TEMP", ".")) / "oa-dispatch-febe29a/pages/evidence/g2"))
    dest.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=dest / f"{name}.png", animations="disabled")


def request_data(page, path, action, method="GET", status=200):
    def matches(response):
        return (response.request.method == method
                and urlsplit(response.url).path == "/api/v1" + path)
    with page.expect_response(matches) as event:
        action()
    response = event.value
    assert response.status == status
    if status == 200:
        body = response.json()
        assert body["code"] == 0
        return body["data"]


def button(page, name):
    return page.get_by_role("button", name=name, exact=True)


def text(page, name):
    return page.get_by_text(name, exact=True)


def test_m02_overview_and_roles(page, login):
    login(page, "admin")
    expect(text(page, "销售目标完成率").first).to_be_visible()
    errors = []
    page.on("pageerror", lambda error: errors.append(error.name))
    page.on("console", lambda msg: errors.append(msg.type) if msg.type == "error" else None)
    for name, period in [("本季度", "quarter"), ("本年度", "year")]:
        data = request_data(page, "/synergy/portal/overview", text(page, name).click)
        assert data["period"] == period
        assert len(data["metrics"]) == 3
        for metric in data["metrics"]:
            expect(text(page, metric["title"]).first).to_be_visible()
            if not metric["hasTarget"]:
                assert metric["rate"] == 0
        assert not re.search("NaN|Infinity", page.locator("main").inner_text())
    capture(page, "m02-portal")
    roles = [
        ("销售", "sales", "销售管道漏斗"),
        ("售前", "presales", "技术认可达成率"),
        ("售后", "aftersales", "工单 SLA 达标率"),
        ("商务", "business", "已超期应收账款"),
    ]
    for label, role, title in roles:
        path = "/synergy/dashboards/" + role
        data = request_data(page, path, text(page, label + "个人看板").first.click)
        assert data["role"] == role
        expect(text(page, title).first).to_be_visible()
        month = request_data(page, path, text(page, "本月").first.click)
        assert month["period"] == "month"
        expect(text(page, title).first).to_be_visible()
        assert not re.search("NaN|Infinity", page.locator("main").inner_text())
        capture(page, "m02-" + role)
    for label, _, _ in (roles * 3)[:10]:
        text(page, label + "个人看板").first.click()
    expect(text(page, "技术认可达成率").first).to_be_visible()
    assert not errors


def test_m02_interrupted_reads(page, login):
    login(page, "admin")
    expect(text(page, "销售目标完成率").first).to_be_visible()
    for path, label, stale in [
        ("portal/overview", "本季度", "本季销售完成率"),
        ("dashboards/sales", "销售个人看板", "销售管道漏斗"),
    ]:
        pattern = "**/synergy/" + path + "*"
        page.route(pattern, lambda route: route.abort("internetdisconnected"))
        with page.expect_event("requestfailed", predicate=lambda req: path in req.url):
            text(page, label).first.click()
        expect(button(page, "重试")).to_be_visible()
        expect(text(page, stale)).to_have_count(0)
        page.unroute(pattern)
        request_data(page, "/synergy/" + path, button(page, "重试").click)
        expect(text(page, stale).first).to_be_visible()


def test_m02_read_receipt(page, login, base_url):
    login(page, "admin")
    path = "/synergy/articles"
    url = base_url + "/application/synergy/application-list/lx_info_release"
    request_data(page, path, lambda: page.goto(url))
    title = "隔离资讯" + uuid4().hex[:10]
    button(page, "发布公告").click()
    page.get_by_placeholder("输入公告或资讯标题").fill(title)
    page.get_by_placeholder("输入公告或知识库正文内容").fill("仅供隔离页面验证")
    with page.expect_response(lambda r: r.url.endswith(path) and r.request.method == "GET"):
        article = request_data(page, path, button(page, "立即发布").click, "POST")
    assert article["title"] == title and article["unread"]
    overview = request_data(page, "/synergy/portal/overview", text(page, "企业门户").first.click)
    assert any(a["id"] == article["id"] for a in overview["articles"])
    read = f"{path}/{article['id']}/read"
    page.route("**" + read, lambda route: route.abort("internetdisconnected"))
    with page.expect_event("requestfailed", predicate=lambda req: req.url.endswith(read)):
        text(page, title).first.click()
    expect(text(page, "已读回执未保存，请重新打开资讯")).to_be_visible()
    expect(text(page, "已阅")).to_have_count(0)
    page.unroute("**" + read)
    items = request_data(page, path, lambda: page.goto(url))
    assert next(a for a in items if a["id"] == article["id"])["unread"]
    row = page.locator("tr").filter(has_text=title)
    expect(row).to_contain_text("未读")
    receipt = request_data(page, read, row.click, "POST")
    assert receipt["id"] == article["id"] and not receipt["unread"]
    expect(text(page, "已确认阅读")).to_be_visible()
    expect(text(page, "已读回执统计")).to_have_count(0)
    items = request_data(page, path, page.reload)
    saved = next(a for a in items if a["id"] == article["id"])
    assert not saved["unread"] and saved["views"] == 1
    expect(row).to_contain_text("已读")
    capture(page, "m02-receipts")


REPORT = "/synergy/daily-reports"
MATRIX = REPORT + "/matrix"
PLANS = "/synergy/work-plans"


def switch_user(page, login, user):
    page.locator("header button").last.click()
    text(page, "退出登录").click()
    page.wait_for_url("**/login")
    login(page, user)


def daily(page):
    return request_data(page, MATRIX, text(page, "工作日报总览").first.click)


def failed_request(page, path, action):
    pattern = "**/api/v1" + path
    page.route(pattern, lambda route: route.abort("internetdisconnected"))
    with page.expect_event("requestfailed", predicate=lambda req: urlsplit(req.url).path.endswith(path.rstrip("*"))):
        action()
    page.unroute(pattern)


def fill_report(page, title):
    button(page, "新增日报").click()
    page.get_by_placeholder("填写当日拜访或推进目标").fill(title)
    page.get_by_placeholder("填写客户反馈、进展结论及下一步安排").fill("现场完成")


def test_m03_create_and_cancel(page, login):
    login(page, "wanghy")
    title = "日报" + uuid4().hex[:10]
    data = daily(page)
    assert sum(len(g["members"]) for g in data["groups"]) == 1
    fill_report(page, title)
    button(page, "取消").click()
    expect(button(page, "提交日报")).to_be_hidden()
    assert all(r["plan"] != title for r in request_data(page, MATRIX, page.reload)["reports"])
    fill_report(page, title)
    failed_request(page, REPORT, button(page, "提交日报").click)
    expect(text(page, "日报提交失败，请重试")).to_be_visible()
    expect(page.get_by_placeholder("填写当日拜访或推进目标")).to_have_value(title)
    row = request_data(page, REPORT, button(page, "提交日报").dblclick, "POST")
    assert row["plan"] == title and not row["reviewed"]
    reports = request_data(page, MATRIX, page.reload)["reports"]
    assert sum(r["plan"] == title for r in reports) == 1
    text(page, "工作计划").first.click()
    button(page, "新建计划").click()
    plan_title = "计划" + uuid4().hex[:10]
    page.get_by_placeholder("如：大客户年底续费与回款攻坚").fill(plan_title)
    failed_request(page, PLANS, button(page, "保存计划").click)
    expect(text(page, "计划保存失败，请重试")).to_be_visible()
    plan = request_data(page, PLANS, button(page, "保存计划").dblclick, "POST")
    plans = request_data(page, PLANS, page.reload)
    assert [p["id"] for p in plans if p["title"] == plan_title] == [plan["id"]]
    text(page, "工作计划").first.click()
    expect(text(page, plan_title)).to_be_visible()
    capture(page, "m03-plan")


def test_m03_status_review_receipt(page, login):
    login(page, "wanghy")
    title = "批复" + uuid4().hex[:10]
    daily(page)
    fill_report(page, title)
    report = request_data(page, REPORT, button(page, "提交日报").click, "POST")
    path = REPORT + "/" + report["id"]
    row = page.locator("tr").filter(has_text=title)
    expect(row).to_have_count(1)
    expect(button(row, "一键批复")).to_have_count(0)
    toggle = row.get_by_title("切换完成状态")
    failed_request(page, path + "/status", toggle.click)
    expect(row).to_contain_text("已完成")
    request_data(page, path + "/status", toggle.click, "PATCH")
    expect(row).to_contain_text("跟进中")
    switch_user(page, login, "chenzy")
    data = daily(page)
    assert sum(len(g["members"]) for g in data["groups"]) > 1
    assert next(r for r in data["reports"] if r["id"] == report["id"])["status"] == "存在未闭环"
    page.get_by_role("button", name=re.compile(r"^待批复\s*\d+$")).click()
    expect(row).to_have_count(1)
    expect(row.get_by_title("切换完成状态")).to_have_count(0)
    button(row, "写评语").click()
    comment = "请按时回访" + uuid4().hex[:6]
    page.get_by_placeholder("输入具体指导意见").fill(comment)
    failed_request(page, path + "/review", button(page, "提交批复").click)
    expect(page.get_by_placeholder("输入具体指导意见")).to_have_value(comment)
    review = request_data(page, path + "/review", button(page, "提交批复").dblclick, "POST")
    assert review["reviewed"] and review["reviewComment"] == comment
    reviewed = page.get_by_role("button", name=re.compile(r"^已批复\s*\d+$"))
    expect(reviewed).to_contain_text(str(data["summary"]["reviewedCount"] + 1))
    reviewed.click()
    expect(row).to_contain_text(comment)
    expect(button(row, "追加批复")).to_have_count(0)
    capture(page, "m03-review")
    switch_user(page, login, "wanghy")
    daily(page)
    page.get_by_role("button", name=re.compile(r"^已批复\s*\d+$")).click()
    expect(row).to_contain_text(comment)
    failed_request(page, path + "/read-receipt", button(row, "确认已阅").click)
    expect(row).to_contain_text("待本人查阅")
    receipt = request_data(page, path + "/read-receipt", button(row, "确认已阅").click, "POST")
    assert receipt["readByOwner"]
    expect(row).to_contain_text("已阅回执")
    capture(page, "m03-owner")
    reports = request_data(page, MATRIX, page.reload)["reports"]
    assert next(r for r in reports if r["id"] == report["id"])["readByOwner"]


def test_m03_matrix_interruption(page, login):
    login(page, "wanghy")
    failed_request(page, MATRIX + "*", text(page, "工作日报总览").first.click)
    expect(text(page, "日报加载失败")).to_be_visible()
    expect(page.locator("[data-cell-state]")).to_have_count(0)
    data = request_data(page, MATRIX, button(page, "重试").click)
    expect(page.locator("[data-cell-state]")).to_have_count(len(data["days"]))
    previous = request_data(page, MATRIX, button(page, "上一月").click)
    assert previous["month"] != data["month"]
    expect(page.locator("[data-cell-state]")).to_have_count(len(previous["days"]))
