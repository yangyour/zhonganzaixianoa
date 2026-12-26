"""Isolated regression tests for finance links and customer-scoped service history."""
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import pytest
from playwright.sync_api import expect

from test_group4 import button, data, evidence, isolated, submit_once

FINANCE = "/application/commerce/application-list/"


def api(path):
    return lambda r: r.request.method == "GET" and urlsplit(r.url).path == "/api/v1/" + path


@pytest.mark.parametrize("code,action,endpoint,heading", [
    ("lx_receipt_check_list", "收款核销", "sales-contracts", "登记收款核销"),
    ("lx_pay_orders", "付款核销", "purchase-orders", "确认付款"),
    ("lx_invoice_list", "销项开票", "sales-contracts", "登记开票"),
    ("lx_invoice_list", "进项开票", "purchase-orders", "登记进项票"),
])
def test_group4_finance_entry(page, login, base_url, code, action, endpoint, heading):
    login(page, "admin")
    with page.expect_response(api("commerce/" + endpoint)) as loaded:
        page.goto(base_url + FINANCE + code)
        if action == "进项开票":
            button(page, "切换至进项开票").click()
    docs = data(loaded.value)["items"]
    doc = next(r for r in docs if r["status"] in ("履约中", "已出库")
               and r["amount"] > r["invoiceAmount"] and r["amount"] > r.get("paidAmount", r.get("receivedAmount")))
    row = page.locator("tbody tr").filter(has_text=doc["title"])
    contract = doc.get("contractId") or doc["id"]
    with page.expect_response(api(f"commerce/sales-contracts/{contract}/fulfillment")) as detail:
        button(row, action).click()
    assert data(detail.value)["contract"]["id"] == contract
    dialog = page.get_by_role("dialog", name=doc["title"])
    expect(dialog.get_by_text(heading, exact=True)).to_be_visible()
    evidence(page, "ledger-" + code + "-" + endpoint)
    page.keyboard.press("Escape")
    expect(dialog).to_be_hidden()


def test_group4_finance_recovery(page, login, base_url):
    login(page, "admin")
    with page.expect_response(api("commerce/sales-contracts")) as loaded:
        page.goto(base_url + FINANCE + "lx_receipt_check_list")
    assert data(loaded.value)["items"]
    search = page.get_by_placeholder("合同号、采购单号、客户")
    with page.expect_response(api("commerce/sales-contracts")) as empty:
        search.fill(uuid4().hex)
    assert not data(empty.value)["items"]
    expect(page.get_by_text("暂无符合条件的销售合同")).to_be_visible()
    page.context.set_offline(True)
    try:
        search.clear()
        expect(page.get_by_role("alert").filter(has_text="销售合同加载失败")).to_be_visible()
        expect(page.locator("tbody tr")).to_have_count(0)
        evidence(page, "ledger-offline")
    finally:
        page.context.set_offline(False)
    with page.expect_response(api("commerce/sales-contracts")) as retry:
        button(page, "重试").click()
    assert data(retry.value)["items"]
    expect(page.locator("tbody tr").first).to_be_visible()


def test_group4_finance_restricted(page, login, base_url):
    login(page, "wanghy")
    page.goto(base_url + FINANCE + "lx_pay_orders")
    expect(page.get_by_text("当前账号无法查看该台账")).to_be_visible()
    expect(page.locator("tbody tr")).to_have_count(0)
    evidence(page, "ledger-denied")


def directory(page, base_url):
    with page.expect_response(api("customers/directory")) as loaded:
        page.goto(base_url + "/application/basics/clientArchive")
    return data(loaded.value)


def archive_row(page, client):
    page.get_by_placeholder("搜企业名 / 归属人").fill(client["name"])
    row = page.locator("tr").filter(has_text=client["name"])
    expect(row).to_be_visible()
    return row


def open_service(page, client):
    row = archive_row(page, client)
    with page.expect_response(api("service-tickets/400")) as tickets, \
            page.expect_response(api("service-tickets/inspections")) as inspections, \
            page.expect_response(api("service-tickets/msp")) as msp:
        button(row, "360°").click()
    for event in (tickets, inspections, msp):
        assert parse_qs(urlsplit(event.value.url).query)["customerId"] == [client["id"]]
        assert all(item["customerId"] == client["id"] for item in data(event.value))
    page.get_by_text("服务/MSP", exact=True).click()
    expect(button(page, "新建 400 工单")).to_be_visible()
    return data(tickets.value), data(inspections.value), data(msp.value)


def test_group4_customer_service(page, login, base_url):
    login(page, "admin")
    clients = directory(page, base_url)
    client = next(r for r in clients if r["id"] == "crm:002082")
    tickets, inspections, _ = open_service(page, client)
    expect(page.get_by_text(tickets[0]["title"], exact=True).first).to_be_visible()
    if inspections:
        expect(page.get_by_text(inspections[0]["title"], exact=True).first).to_be_visible()
    title = "档案派单" + uuid4().hex[:10]
    button(page, "新建 400 工单").click()
    field = page.get_by_placeholder("如：核心防火墙策略割接支持")
    dialog = page.get_by_role("dialog").filter(has=field)
    field.fill(title)
    button(dialog, "取消").click()
    expect(dialog).to_be_hidden()
    button(page, "新建 400 工单").click()
    expect(field).to_have_value("")
    field.fill(title)
    page.context.set_offline(True)
    try:
        button(dialog, "确认派发").click()
        expect(page.get_by_text("未确认派单结果，请刷新核对")).to_be_visible()
        expect(field).to_have_value(title)
    finally:
        page.context.set_offline(False)
    created = submit_once(page, dialog, "确认派发", "service-tickets/400")
    assert created["customerId"] == client["id"]
    expect(page.locator("tr").filter(has_text=title)).to_have_count(1)
    msp_title = "档案托管" + uuid4().hex[:10]
    button(page, "派发 MSP 工单").last.click()
    msp_field = page.get_by_placeholder("如：出口防火墙策略排查与应急封禁")
    msp_dialog = page.get_by_role("dialog").filter(has=msp_field)
    msp_field.fill(msp_title)
    dispatched = submit_once(page, msp_dialog, "提交工单", "service-tickets/msp/dispatch")
    assert dispatched["customerId"] == client["id"] and dispatched["status"] == "待派发"
    expect(page.locator("tr").filter(has_text=msp_title)).to_contain_text("待派发")
    directory(page, base_url)
    tickets, _, msp = open_service(page, client)
    assert sum(item["title"] == title for item in tickets) == 1
    assert sum(item["title"] == msp_title for item in msp) == 1
    evidence(page, "customer-history")
    page.keyboard.press("Escape")
    expect(button(page, "新建 400 工单")).to_be_hidden()
    other = next(r for r in clients if r["id"] == "crm:002087")
    rows, plans, services = open_service(page, other)
    expect(page.get_by_text(title, exact=True)).to_have_count(0)
    expect(page.get_by_text(msp_title, exact=True)).to_have_count(0)
    if not rows and not plans:
        expect(page.get_by_text("暂无 400 工单或巡检记录")).to_be_visible()
    if not services:
        expect(page.get_by_text("暂无 MSP 工单")).to_be_visible()
    evidence(page, "customer-switched")


def test_group4_customer_restricted(page, login, base_url):
    login(page, "wanghy")
    requests = []
    page.on("request", lambda r: requests.append(urlsplit(r.url).path) if "/service-tickets/" in r.url else None)
    clients = directory(page, base_url)
    hidden = next(r for r in clients if not r.get("canViewDetail"))
    row = archive_row(page, hidden)
    expect(button(row, "360°")).to_have_count(0)
    expect(page.get_by_text("服务/MSP", exact=True)).to_have_count(0)
    assert not requests


def test_group4_customer_network_retry(page, login, base_url):
    login(page, "admin")
    client = next(r for r in directory(page, base_url) if r["id"] == "crm:002082")
    row = archive_row(page, client)
    # Drop a single request at the browser transport. The retry must reach the isolated API.
    page.route(base_url + "/api/v1/service-tickets/400?*", lambda route: route.abort("internetdisconnected"), times=1)
    button(row, "360°").click()
    page.get_by_text("服务/MSP", exact=True).click()
    expect(page.get_by_text("服务记录加载失败")).to_be_visible()
    expect(button(page, "新建 400 工单")).to_have_count(0)
    expect(page.get_by_text("暂无 MSP 工单")).to_have_count(0)
    evidence(page, "customer-offline")
    with page.expect_response(api("service-tickets/400")) as loaded:
        button(page, "重试").click()
    records = data(loaded.value)
    assert all(row["customerId"] == client["id"] for row in records)
    expect(page.locator("tr").filter(has_text=records[0]["title"]).first).to_be_visible()
