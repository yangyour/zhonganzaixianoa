"""M15 / M16. Run only against the group's disposable database."""

import os
import re
from pathlib import Path
from uuid import uuid4

import pytest
from playwright.sync_api import expect


@pytest.fixture(autouse=True)
def isolated(base_url):
    assert base_url.rstrip("/") == "http://127.0.0.1:18115"


def capture(page, name):
    if directory := os.getenv("OA_G5_EVIDENCE"):
        page.screenshot(path=Path(directory) / f"{name}.png", animations="disabled")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")


def data(response):
    assert response.ok and response.json()["code"] == 0
    return response.json()["data"]


def open_hr(page, base_url, view):
    with page.expect_response("**/api/v1/hr/bootstrap") as event:
        page.goto(f"{base_url}/application/hr/{view}")
    return data(event.value)


def test_m15_employee_privacy(page, login, base_url):
    for account in ("chenzy", "wanghy"):
        login(page, account)
        snapshot = open_hr(page, base_url, "compensation")
        assert snapshot["canManageCompensation"] is False
        assert [p["employeeId"] for p in snapshot["payroll"]] == [f"user:{account}"]
        assert snapshot["payroll"][0]["published"]
        rows = page.locator("tbody tr.oa-row")
        expect(rows).to_have_count(1)
        expect(rows).to_contain_text(snapshot["employees"][0]["name"])
        expect(page.get_by_text("调薪 / 荣誉", exact=True)).to_have_count(0)
        page.get_by_text("隐藏金额", exact=True).click()
        expect(rows).to_contain_text("¥***,***")
        page.get_by_text("查看电子工资条", exact=True).click()
        expect(page.get_by_text("本月实发金额（税后）")).to_be_visible()
        expect(page.get_by_text("¥***,***", exact=True).last).to_be_visible()
        page.keyboard.press("Escape")
        capture(page, f"m15-{account}-masked")
        page.get_by_text("显示金额", exact=True).click()
        expect(rows).not_to_contain_text("***")
        if account == "chenzy":
            page.locator("button").filter(has_text=snapshot["employees"][0]["name"]).first.click()
            page.get_by_text("退出登录", exact=True).click()
            page.wait_for_url("**/login**")


def test_m15_attendance(page, login, base_url):
    login(page, "wanghy")
    snapshot = open_hr(page, base_url, "attendance")
    records = snapshot["attendance"]
    assert records and all(r["employeeId"] == "user:wanghy" for r in records)
    page.get_by_text("月度出勤台账", exact=True).click()
    rows = page.locator("tbody tr.oa-row")
    expect(rows).to_have_count(len(records))
    expect(rows.first.locator("td").nth(3)).to_have_text(f'{records[0]["onsiteDays"]} 天')
    capture(page, "m15-attendance")
    page.get_by_text("请休假与重保", exact=True).click()
    expect(rows).to_have_count(len(snapshot["leaves"]))


def test_m15_leave_roundtrip(page, login, base_url):
    login(page, "wanghy")
    open_hr(page, base_url, "attendance")
    page.get_by_text("登记假勤 / 外勤", exact=True).click()
    reason = f"半天调休-{uuid4().hex[:10]}"
    page.get_by_text("调休", exact=True).last.click()
    page.get_by_placeholder("填写具体事由或现场服务客户名称").fill(reason)
    page.get_by_role("spinbutton").fill("0.5")
    dates = page.locator('input[type="date"]')
    dates.first.fill("2026-12-29")
    dates.last.fill("2026-12-28")
    submit = page.get_by_role("button", name="提交申请", exact=True)
    expect(submit).to_be_disabled()
    dates.last.fill("2026-12-29")
    with page.expect_response("**/api/v1/hr/leaves") as event:
        submit.dblclick()
    saved = data(event.value)
    assert saved["employeeId"] == "user:wanghy" and saved["status"] == "pending"
    assert saved["days"] == 0.5 and saved["type"] == "调休"
    snapshot = open_hr(page, base_url, "attendance")
    assert sum(r["reason"] == reason for r in snapshot["leaves"]) == 1
    page.get_by_text("请休假与重保", exact=True).click()
    row = page.locator("tbody tr").filter(has_text=reason)
    expect(row).to_contain_text("0.5 天")
    expect(row.get_by_text("同意", exact=True)).to_have_count(0)
    capture(page, "m15-leave")


def test_m15_adjust_cancel_and_confirm(page, login, base_url):
    login(page, "admin")
    open_hr(page, base_url, "employeeArchive")
    page.get_by_text("入职建档", exact=True).click()
    name = f"薪测{uuid4().hex[:8]}"
    page.get_by_placeholder("输入员工姓名").fill(name)
    with page.expect_response(lambda r: r.url.endswith("/hr/employees") and r.request.method == "POST") as created:
        page.get_by_role("button", name="创建员工档案").click()
    employee_id = data(created.value)["id"]
    expect(page.get_by_placeholder("输入员工姓名")).to_be_hidden()
    snapshot = open_hr(page, base_url, "compensation")
    assert any(r["employeeId"] == employee_id for r in snapshot["attendance"])
    assert snapshot["canManageCompensation"]
    button = page.get_by_text("调薪 / 荣誉", exact=True)
    button.click()
    reason = f"薪酬复核-{uuid4().hex[:10]}"
    field = page.get_by_placeholder(re.compile("填写关键业绩"))
    field.fill(reason)
    requests = []
    page.on("request", lambda req: requests.append(req) if req.url.endswith("/salary-honors") else None)
    page.get_by_role("button", name="取消", exact=True).click()
    expect(field).to_be_hidden()
    assert not requests
    button.click()
    expect(field).to_have_value("")
    employee = page.locator("select.oa-input:visible")
    published = next(p for p in snapshot["payroll"] if p["published"])
    employee.select_option(published["employeeId"])
    field.fill(reason)
    confirm = page.get_by_role("button", name="确认并记入档案")
    expect(confirm).to_be_disabled()
    expect(page.get_by_text("工资条已发放，无法调薪")).to_be_visible()
    pending = next(p for p in snapshot["payroll"] if p["employeeId"] == employee_id)
    assert not pending["published"]
    employee.select_option(employee_id)
    amount = 18000
    page.get_by_role("spinbutton").fill(str(amount))
    field.fill(reason)
    capture(page, "m15-confirm")
    assert not requests
    with page.expect_response("**/api/v1/hr/salary-honors") as event:
        confirm.dblclick()
    result = data(event.value)
    assert len(requests) == 1 and requests[0].post_data_json["confirmed"] is True
    expect(field).to_be_hidden()
    snapshot = open_hr(page, base_url, "compensation")
    logs = [r for r in snapshot["salaryAdjustments"] if reason in r["reason"]]
    assert len(logs) == 1 and logs[0]["id"] == result["id"]
    assert logs[0]["employeeId"] == employee_id and logs[0]["newSalary"] == amount
    slip = next(p for p in snapshot["payroll"] if p["id"] == pending["id"])
    assert slip["baseSalary"] == amount and not slip["published"]
    page.get_by_text("调薪与荣誉", exact=True).click()
    expect(page.locator("tbody")).to_contain_text(reason)



def test_m15_disconnect_and_retry(page, login, base_url):
    login(page, "admin")
    pattern = "**/api/v1/hr/bootstrap"
    page.route(pattern, lambda route: route.abort("internetdisconnected"))
    page.goto(f"{base_url}/application/hr/compensation")
    retry = page.get_by_role("button", name="重新加载", exact=True)
    expect(retry).to_be_visible()
    expect(page.locator("tbody tr.oa-row")).to_have_count(0)
    expect(page.get_by_text("调薪 / 荣誉", exact=True)).to_have_count(0)
    page.unroute(pattern)
    with page.expect_response(pattern) as event:
        retry.click()
    snapshot = data(event.value)
    expect(page.locator("tbody tr.oa-row")).to_have_count(len(snapshot["payroll"]))
