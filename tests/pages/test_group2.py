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
