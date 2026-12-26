"""Isolated regression tests for finance links and customer-scoped service history."""
from urllib.parse import urlsplit
from uuid import uuid4

import pytest
from playwright.sync_api import expect

from test_group4 import button, data, evidence, isolated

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
