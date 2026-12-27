"""Isolated regression tests for finance links and customer-scoped service history."""
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import pytest
from playwright.sync_api import expect

from test_group4 import button, data, evidence, submit_once, visit

FINANCE = "/application/commerce/application-list/"


def api(path):
    return lambda r: r.request.method == "GET" and urlsplit(r.url).path == "/api/v1/" + path


def workspace(page, base_url, code):
    path = {"lx_receipt_check_list": "bank-pool", "lx_pay_orders": "ar-aging",
            "lx_invoice_list": "invoices/ledger"}[code]
    with page.expect_response(api("finance/" + path)) as event:
        page.goto(base_url + FINANCE + code)
    data(event.value)
    page.wait_for_load_state("networkidle")


@pytest.mark.parametrize("code,action,endpoint,heading", [
    ("lx_receipt_check_list", "收款核销", "sales-contracts", "登记收款核销"),
    ("lx_pay_orders", "付款核销", "purchase-orders", "登记供应商付款核销"),
    ("lx_invoice_list", "销项开票", "sales-contracts", "销项开票登记"),
    ("lx_invoice_list", "进项开票", "purchase-orders", "进项专票登记"),
])
def test_group4_finance_entry(page, login, base_url, code, action, endpoint, heading):
    login(page, "admin")
    workspace(page, base_url, code)
    with page.expect_response(api("commerce/" + endpoint)) as loaded:
        button(page, "采购合同看板" if code == "lx_pay_orders" else "销售合同看板").click()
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
    button(page, "返回财务工作台").click()
    expect(button(page, "登记水单")).to_be_visible()


def test_group4_finance_recovery(page, login, base_url):
    login(page, "admin")
    workspace(page, base_url, "lx_receipt_check_list")
    with page.expect_response(api("commerce/sales-contracts")) as loaded:
        button(page, "销售合同看板").click()
    assert data(loaded.value)["items"]
    search = page.get_by_placeholder("合同号、采购单号、客户")
    with page.expect_response(api("commerce/sales-contracts")) as empty:
        search.fill(uuid4().hex)
    assert not data(empty.value)["items"]
    expect(page.locator("table:visible").get_by_text("暂无符合条件的销售合同")).to_be_visible()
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
    reads = []
    page.on("request", lambda r: reads.append(r.method) if "/commerce/purchase-orders" in r.url else None)
    page.goto(base_url + FINANCE + "lx_pay_orders")
    expect(page.get_by_text("应收未收总额", exact=True)).to_be_visible()
    expect(button(page, "采购合同看板")).to_have_count(0)
    assert not reads
    evidence(page, "ledger-denied")


@pytest.mark.parametrize("direction", ["收款", "付款"])
def test_group4_cash_flow(page, login, base_url, direction):
    login(page, "admin")
    sales = visit(page, base_url, "commerce/contracts", "commerce/sales-contracts")["items"]
    sale = next(r for r in sales if r["status"] == "履约中")
    marker = "流水" + uuid4().hex[:10]
    path = "finance/cash-flows"
    page.goto(base_url + FINANCE + "lx_receipt_list")
    button(page, "新建").click()
    form = page.locator("form")
    form.get_by_placeholder("对方户名").fill(marker)
    form.get_by_placeholder("如 ZA-XS-2026-106").fill(sale["code"])
    form.get_by_placeholder("摘要/用途").fill(marker)
    writes = []
    page.on("request", lambda r: writes.append(r.method) if r.url.endswith(path) and r.method == "POST" else None)
    for side in ("收款", "付款"):
        form.get_by_placeholder(side + "填此项").fill("1")
    button(page, "保存").click()
    expect(page.get_by_text("收款金额与付款金额只能填写其中一项")).to_be_visible()
    assert not writes
    form.get_by_placeholder(("收款" if direction == "付款" else "付款") + "填此项").clear()
    with page.expect_response(lambda r: r.url.endswith(path) and r.request.method == "POST") as saved:
        button(page, "保存").dblclick()
    record = data(saved.value)
    expect(form).to_be_hidden()
    assert writes == ["POST"] and record["flowNo"]
    page.goto("about:blank")
    with page.expect_response(api(path)) as fresh:
        page.goto(base_url + FINANCE + "lx_receipt_list")
    flow, = [r for r in data(fresh.value) if r["counterparty"] == marker]
    assert flow["id"] == record["id"] and flow["contractNo"] == sale["code"]
    assert flow["direction"] == direction and flow["amount"] == 1 and flow["verifiedAmount"] == 0
    page.get_by_placeholder("搜索列表内容...").fill(marker)
    expect(page.locator("tbody tr").filter(has_text=marker)).to_have_count(1)


def directory(page, base_url):
    with page.expect_response(api("customers/directory")) as loaded:
        page.goto(base_url + "/application/basics/clientArchive")
    return data(loaded.value)


def archive_row(page, client):
    page.get_by_placeholder("搜企业 / 归属人").fill(client["name"])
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
    tables = page.get_by_role("dialog").locator("table:visible")
    expect(tables.get_by_text(tickets[0]["title"], exact=True)).to_be_visible()
    if inspections:
        expect(tables.get_by_text(inspections[0]["title"], exact=True)).to_be_visible()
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
        expect(tables.get_by_text("暂无 400 工单或巡检记录")).to_be_visible()
    if not services:
        expect(tables.get_by_text("暂无 MSP 工单")).to_be_visible()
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


def test_group4_delivery_months(page, login, base_url):
    login(page, "admin")
    endpoint = "delivery/analytics"
    visit(page, base_url, "consign/projectService", endpoint)
    for label, key, value in (("近 3 月", "range", "quarter"), ("第三方服务", "serviceMode", "第三方服务"),
                              ("近 12 月", "range", "12m")):
        with page.expect_response(api(endpoint)) as event:
            button(page, label).click()
        response = event.value
        assert parse_qs(urlsplit(response.url).query)[key] == [value]
        stats = data(response)
        months = 12 if value == "12m" else 3
        expect(page.get_by_text(f"近 {months} 月累计", exact=True)).to_be_visible()
        table = page.locator("table:visible")
        for item, kind in (("项目交付", "DELIVERY"), ("POC 测试", "POC_TEST")):
            row = table.locator("tbody tr").filter(has_text=item)
            expected = sum(r["total"] for r in stats if r["orderType"] == kind)
            expect(row.locator("td").last).to_have_text(str(expected))
        expect(page.get_by_text("问题类型分布")).to_have_count(0)


def test_group4_delivery_recovery(page, login, base_url):
    login(page, "admin")
    endpoint = "delivery/analytics"
    page.route(base_url + "/api/v1/" + endpoint + "?*", lambda route: route.abort(), times=1)
    page.goto(base_url + "/application/consign/projectServiceOverview")
    expect(page.get_by_role("alert").filter(has_text="交付服务分析加载失败")).to_be_visible()
    expect(page.get_by_text("服务总量", exact=True)).to_have_count(0)
    with page.expect_response(api(endpoint)) as event:
        button(page, "重试").click()
    data(event.value)
    expect(page.get_by_text("月度交付量矩阵")).to_be_visible()


def test_group4_bank_lost_ack(page, login, base_url):
    login(page, "admin")
    sales = visit(page, base_url, "commerce/contracts", "commerce/sales-contracts")["items"]
    sale = next(r for r in sales if r["status"] == "履约中" and r["amount"] - r["receivedAmount"] > 1)
    workspace(page, base_url, "lx_receipt_check_list")
    marker = "G4-" + uuid4().hex[:12]
    button(page, "登记水单").click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_placeholder("留空自动生成").fill(marker)
    dialog.get_by_placeholder("如：深圳华强智造集团有限公司").fill(sale["customer"])
    dialog.get_by_role("spinbutton").fill("1")
    receipt, = submit_once(page, dialog, "确认入池", "finance/bank-pool")
    assert receipt["remainingAmount"] == 1
    row = page.locator("tbody tr").filter(has_text=marker)
    button(row, "拆分认领").click()
    contract = dialog.get_by_role("combobox")
    contract.fill(sale["code"])
    page.locator(".ant-select-item-option-content").filter(has_text=sale["code"]).click()
    amount = dialog.get_by_role("spinbutton")
    confirm = button(dialog, "确认拆分核销")
    amount.fill("1.01")
    excess_blocked = confirm.is_disabled()
    amount.fill("0.30")
    path = "finance/bank-pool/" + receipt["id"] + "/allocate"
    committed = []

    def lose_response(route):
        result = route.fetch(max_redirects=0)
        committed.append(data(result))
        route.abort("connectionreset")

    page.route(base_url + "/api/v1/" + path, lose_response, times=1)
    with page.expect_event("requestfailed", predicate=lambda r: r.url.endswith(path)):
        confirm.click()
    expect(confirm).to_be_enabled()
    assert committed[0]["allocatedAmount"] == 0.30
    with page.expect_response(lambda r: r.url.endswith(path)) as retry:
        confirm.click()
    second = data(retry.value)
    expect(dialog).to_be_hidden()
    page.goto("about:blank")
    with page.expect_response(api("finance/bank-pool")) as event:
        page.goto(base_url + FINANCE + "lx_receipt_check_list")
    saved, = [item for item in data(event.value) if item["id"] == receipt["id"]]
    assert saved["allocatedAmount"] == second["allocatedAmount"] == 0.30
    assert saved["remainingAmount"] == 0.70 and len(saved["allocations"]) == 1
    assert saved["allocations"][0]["contractId"] == sale["id"]
    assert excess_blocked
