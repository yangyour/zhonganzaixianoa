"""M05–M09 真实页面回归，仅允许在第三组隔离环境执行。"""
import os
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4

import pytest
from playwright.sync_api import expect


ARCHIVE = "/application/basics/clientArchive"
ASSETS = "/application/basics/application-list/lx_client_property"
LEADS = "/application/sales/projectClueManage"
BOARD = "/application/sales/projectManage"
PRICE = "/application/sales/priceApprovalAnalysis"


@pytest.fixture(autouse=True)
def isolated_group(base_url):
    assert base_url.rstrip("/") == "http://127.0.0.1:18113"


def capture(page, name):
    folder = Path(os.environ["TEMP"]) / "oa-dispatch-febe29a/pages/evidence/g3"
    folder.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=folder / f"{name}.png", animations="disabled")


def button(page, name):
    return page.get_by_role("button", name=name, exact=True)


def api(path, method="GET"):
    return lambda res: (res.request.method == method and
                        urlsplit(res.url).path == "/api/v1" + path)


def data(response):
    assert response.ok, response.status
    assert response.json()["code"] == 0
    return response.json()["data"]


def customer_form(page, base_url, name):
    page.goto(base_url + ARCHIVE)
    button(page, "新增客户").click()
    field = page.get_by_placeholder("输入企业工商全称或简称")
    field.fill(name)
    return field


def create_customer(page, base_url, name):
    field = customer_form(page, base_url, name)
    with page.expect_response(api("/customers", "POST")) as saved:
        button(page, "保存客户档案").click()
    record = data(saved.value)
    assert record["name"] == name
    expect(field).to_be_hidden()
    return record


def test_m05_missing_business_info(page, login, base_url):
    login(page, "admin")
    name = "未登记企业" + uuid4().hex[:10]
    field = customer_form(page, base_url, name)
    address = page.get_by_placeholder("省市区及详细办公地址")
    address.fill("手工输入的办公地址")
    with page.expect_response(api("/customers/qixin-lookup")) as lookup:
        button(page, "工商补全").click()
    assert lookup.value.status == 404
    expect(button(page, "工商补全")).to_be_enabled()
    expect(field).to_have_value(name)
    expect(address).to_have_value("手工输入的办公地址")
    expect(page.get_by_placeholder("18 位统一社会信用代码，自动查重")).to_be_empty()
    expect(page.get_by_text("工商核验通过")).to_have_count(0)
    expect(page.get_by_text("暂无该企业的工商信息")).to_be_visible()
    capture(page, "M05-lookup")
    button(page, "取消").click()
    button(page, "新增客户").click()
    expect(field).to_be_empty()


def test_m05_concurrent_customer(page, login, base_url):
    login(page, "admin")
    name = "归属核查" + uuid4().hex[:10] + "有限公司"
    other = page.context.new_page()
    draft = customer_form(other, base_url, name)
    create_customer(page, base_url, name)
    with other.expect_response(api("/customers", "POST")) as rejected:
        button(other, "保存客户档案").click()
    assert rejected.value.status == 409
    expect(draft).to_have_value(name)
    expect(other.get_by_text("客户名称或信用代码已存在", exact=False)).to_be_visible()
    other.close()
    customer_form(page, base_url, name)
    expect(button(page, "保存客户档案")).to_be_disabled()
    capture(page, "M05-duplicate")


def test_m05_contact_and_scope(page, login, base_url):
    login(page, "admin")
    name = "权限核查" + uuid4().hex[:10] + "有限公司"
    field = customer_form(page, base_url, name)
    page.get_by_placeholder("姓名", exact=True).fill("演示联系人")
    with page.expect_response(api("/customers", "POST")) as saved:
        button(page, "保存客户档案").click()
    customer_id = data(saved.value)["id"]
    expect(field).to_be_hidden()
    page.reload()
    page.get_by_placeholder("搜企业名 / 归属人").fill(name)
    row = page.locator("tr").filter(has_text=name)
    path = f"/customers/{customer_id}/360"
    with page.expect_response(api(path)) as detail:
        button(row, "360°").click()
    assert data(detail.value)["contacts"][0]["name"] == "演示联系人"
    page.get_by_text("联系人与决策树", exact=False).click()
    expect(page.get_by_text("演示联系人").first).to_be_visible()
    capture(page, "M05-contacts")

    page.context.clear_cookies()
    page.evaluate("localStorage.clear()")
    login(page, "wanghy")
    with page.expect_response(api("/customers/directory")) as directory:
        page.goto(base_url + ARCHIVE)
    entry = next(x for x in data(directory.value) if x["id"] == customer_id)
    assert not entry.get("canViewDetail")
    assert not {"contacts", "phone", "annualTarget", "address"} & entry.keys()
    page.get_by_placeholder("搜企业名 / 归属人").fill(name)
    expect(row).to_be_visible()
    expect(button(row, "360°")).to_have_count(0)
    assert page.evaluate("""async path => (await fetch('/api/v1' + path, {
        headers: {Authorization: 'Bearer ' + localStorage.getItem('zhonganoa_jwt_token')}
    })).status""", path) == 403
