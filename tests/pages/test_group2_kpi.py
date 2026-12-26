"""KPI console, isolated group 2 only."""
import re
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import pytest
from playwright.sync_api import expect
from test_group2 import button, capture, request_data, text, failed_request, switch_user


BUILDER = "/application/kpi/application-list/lx_performance_model"
EXECUTE = "/application/kpi/application-list/lx_performance_protocol"
TEMPLATES = "/kpi/templates"
EVALUATIONS = "/kpi/evaluations"


@pytest.fixture(autouse=True)
def isolated(base_url):
    assert base_url.startswith("http://127.0.0.1:")


def open_builder(page, base_url):
    templates = request_data(page, TEMPLATES, lambda: page.goto(base_url + BUILDER))
    expect(button(page, "新建模板")).to_be_visible()
    return templates


def new_template(page):
    name = "专项考核" + uuid4().hex[:10]
    button(page, "新建模板").click()
    page.locator("label", has_text="模板名称").locator("..").locator("input").fill(name)
    return name


def test_kpi_empty_and_offline(page, login, base_url):
    login(page, "wanghy")
    rows = request_data(page, EVALUATIONS, lambda: page.goto(base_url + EXECUTE))
    assert not rows
    expect(text(page, "本周期暂无考核记录")).to_be_visible()
    expect(page.get_by_title("查看行为实绩原始明细")).to_have_count(0)
    expect(button(page, "主管校准")).to_be_disabled()
    failed_request(page, EVALUATIONS + "*", page.reload)
    expect(text(page, "考核记录加载失败")).to_be_visible()
    expect(page.get_by_title("查看行为实绩原始明细")).to_have_count(0)
    request_data(page, EVALUATIONS, button(page, "重试").click)
    expect(text(page, "本周期暂无考核记录")).to_be_visible()
    capture(page, "m14-kpi-empty")


def test_kpi_weights(page, login, base_url):
    login(page, "admin")
    templates = open_builder(page, base_url)
    presales = next(t for t in templates if t["id"] == "ktpl-presales")
    button(page, presales["name"]).click()
    expect(page.locator("tbody tr")).to_have_count(len(presales["items"]))
    name = new_template(page)
    weights = page.locator("tbody input[max='100']")
    save = button(page, "保存模板")
    send = page.get_by_role("button", name=re.compile("^批量派发"))
    for a, b in [("0", "100"), ("99", "2"), ("49", "50"), ("49.999", "50"), ("20.5", "79.5")]:
        weights.first.fill(a)
        weights.last.fill(b)
        expect(save).to_be_disabled()
        expect(send).to_be_disabled()
    weights.first.fill("1")
    weights.last.fill("99")
    numbers = page.locator("tbody tr").first.locator("input[type=number]")
    numbers.nth(1).fill("16")
    numbers.nth(2).fill("0")
    expect(save).to_be_disabled()
    numbers.nth(2).fill("35")
    expect(save).to_be_enabled()
    expect(send).to_be_disabled()
    failed_request(page, TEMPLATES, save.click)
    expect(text(page, "模板保存失败，请重试")).to_be_visible()
    expect(button(page, name)).to_have_count(0)
    saved = request_data(page, TEMPLATES, save.click, "PUT")
    assert saved["name"] == name
    data = request_data(page, TEMPLATES, page.reload)
    template, = [x for x in data if x["name"] == name]
    assert sorted(it["weight"] for it in template["items"]) == [1, 99]
    assert next(it["baseline"] for it in template["items"] if it["weight"] == 1) == 16
    button(page, name).click()
    expect(send).to_be_enabled()
    weights.first.fill("50")
    weights.last.fill("50")
    expect(send).to_be_disabled()
    capture(page, "m14-kpi-weights")


def test_kpi_permission_after_switch(page, login, base_url):
    login(page, "admin")
    open_builder(page, base_url)
    name = new_template(page)
    second = page.context.new_page()
    try:
        second.goto(base_url + EXECUTE)
        expect(text(second, "绩效考核台")).to_be_visible()
        switch_user(second, login, "wanghy")
        # 403 会触发当前页重新读取目录。先验这次响应，再单独验证重新加载后的结果。
        with page.expect_response(lambda r: r.request.method == "GET" and
                                  urlsplit(r.url).path == "/api/v1" + TEMPLATES) as refreshed:
            request_data(page, TEMPLATES, button(page, "保存模板").click, "PUT", 403)
        expect(text(page, "无权保存考核模板")).to_be_visible()
        assert refreshed.value.ok
        assert all(t["name"] != name for t in refreshed.value.json()["data"])
        expect(button(page, "保存模板")).to_be_disabled()
        templates = request_data(page, TEMPLATES, page.reload)
        assert all(t["name"] != name for t in templates)
        expect(button(page, "保存模板")).to_be_disabled()
    finally:
        second.close()


def select_record(page, user_id, template_id, action):
    def matches(response):
        url = urlsplit(response.url)
        query = parse_qs(url.query)
        return (url.path.endswith(EVALUATIONS) and query.get("userId") == [user_id]
                and query.get("templateId") == [template_id])
    with page.expect_response(matches) as result:
        action()
    assert result.value.status == 200
    return result.value.json()["data"]


def test_kpi_calibration_and_evidence(page, login, base_url):
    login(page, "admin")
    open_builder(page, base_url)
    name = new_template(page)
    for _ in range(2):
        button(page, "移除").first.click()
    page.get_by_role("button", name=re.compile("现场上门拜访")).click()
    page.locator("tbody input[max='100']").fill("100")
    saved = request_data(page, TEMPLATES, button(page, "保存模板").click, "PUT")
    assert saved["items"][0]["metricCode"] == "KPI_ONSITE_VISITS"
    template_id = saved["id"]
    dispatch_path = f"{TEMPLATES}/{template_id}/dispatch"
    send = page.get_by_role("button", name=re.compile("^批量派发"))
    dispatched = request_data(page, dispatch_path, send.dblclick, "POST")
    assert len(dispatched) > 0
    assert len({d["userId"] for d in dispatched}) == len(dispatched)
    records = request_data(page, EVALUATIONS, send.click)
    assert records
    expect(page.get_by_text(re.compile("周期已向全部")).first).to_be_visible()
    switch_user(page, login, "chenzy")
    page.goto(base_url + EXECUTE)
    chooser = page.get_by_role("combobox", name="考核模板")
    expect(button(page, "主管校准")).to_be_disabled()
    chooser.select_option(template_id)
    staff = page.get_by_role("combobox", name="被考核员工")
    expect(chooser).to_have_value(template_id)
    emp_id = staff.locator("option").filter(has_text="王海洋").get_attribute("value")
    rows = select_record(page, emp_id, template_id, lambda: staff.select_option(emp_id))
    row, = rows
    assert row["templateId"] == template_id and row["userId"] == emp_id
    actual = row["actualValue"]
    assert actual > 0 and row["calibratedScore"] is None
    item = page.get_by_title("查看行为实绩原始明细")
    expect(item).to_contain_text(f"{actual}次")
    evidence = f"{EVALUATIONS}/{row['id']}/evidence"
    failed_request(page, evidence + "*", item.click)
    expect(text(page, "实绩明细加载失败")).to_be_visible()
    expect(button(page, "确认校准")).to_be_disabled()
    records = request_data(page, evidence, button(page, "重试").click)
    assert records["id"] == row["id"] and records["actualValue"] == actual
    assert records["evidenceRecords"]
    assert sum(e["value"] for e in records["evidenceRecords"]) == actual
    assert len({e["date"] for e in records["evidenceRecords"]}) == actual
    expect(page.get_by_role("dialog")).to_contain_text(records["evidenceRecords"][0]["id"])
    capture(page, "m14-kpi-evidence")
    score = page.get_by_placeholder("校准终评（0~150）")
    note = page.get_by_placeholder("填写校准说明")
    confirm = button(page, "确认校准")
    score.fill("100")
    note.fill("  ")
    expect(confirm).to_be_disabled()
    reason = "复核现场记录" + uuid4().hex[:8]
    note.fill(reason)
    for n in ["151", "-1", ""]:
        score.fill(n)
        expect(confirm).to_be_disabled()
    score.fill("0")
    expect(confirm).to_be_enabled()
    score.fill("150")
    calibration = f"{EVALUATIONS}/{row['id']}/calibrate"
    failed_request(page, calibration, confirm.click)
    expect(text(page, "校准提交失败，请重试")).to_be_visible()
    expect(note).to_have_value(reason)
    with page.expect_response(lambda r: EVALUATIONS + "?" in r.url and r.request.method == "GET") as refreshed:
        confirmation = request_data(page, calibration, confirm.dblclick, "POST")
    assert confirmation["evaluationId"] == row["id"]
    updated, = refreshed.value.json()["data"]
    assert updated["calibratedScore"] == 150 and updated["calibrationReason"] == reason
    assert updated["actualValue"] == actual and updated["systemActualValue"] == row["systemActualValue"]
    expect(page.get_by_text("已校准：" + reason, exact=True)).to_be_visible()
    switch_user(page, login, "wanghy")
    request_data(page, EVALUATIONS, lambda: page.goto(base_url + EXECUTE))
    chooser = page.get_by_role("combobox", name="考核模板")
    rows = select_record(page, emp_id, template_id, lambda: chooser.select_option(template_id))
    assert len(rows) == 1 and rows[0]["id"] == row["id"]
    expect(button(page, "主管校准")).to_be_disabled()
    expect(item).to_contain_text(f"{actual}次")
    expect(page.get_by_text("已校准：" + reason, exact=True)).to_be_visible()
    capture(page, "m14-kpi-calibrated")
    failed_request(page, EVALUATIONS + "*", lambda: chooser.select_option("ktpl-sales"))
    expect(text(page, "考核记录加载失败")).to_be_visible()
    expect(item).to_have_count(0)
    expect(page.get_by_text("已校准：" + reason, exact=True)).to_have_count(0)
    capture(page, "m14-kpi-offline")


def test_kpi_library(page, login, base_url):
    login(page, "admin")
    path = "/kpi/indicators"
    failed_request(page, path, lambda: page.goto(base_url + BUILDER))
    expect(text(page, "考核配置加载失败")).to_be_visible()
    expect(button(page, "保存模板")).to_have_count(0)
    metrics = request_data(page, path, button(page, "重试").click)
    assert len(metrics) >= 17
    library = page.get_by_role("button", name=re.compile(r"^指标库"))
    library.click()
    name = "日报数量" + uuid4().hex[:10]
    button(page, "新增自定义指标").click()
    page.get_by_placeholder("例如：大客户高层联合拜访次数").fill(name)
    page.get_by_placeholder("填写指标统计口径").fill("按日报记录计数")
    page.get_by_role("dialog").locator("input[type=number]").fill("23")
    metric = request_data(page, path, button(page, "加入指标库").click, "POST")
    assert metric["name"] == name
    metrics = request_data(page, path, page.reload)
    saved, = [m for m in metrics if m["code"] == metric["code"]]
    assert saved["defaultTarget"] == 23 and saved["desc"] == "按日报记录计数"
    library.click()
    expect(text(page, name)).to_be_visible()
    text(page, name).scroll_into_view_if_needed()
    capture(page, "m14-kpi-library")
