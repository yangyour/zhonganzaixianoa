"""Real browser exercises for the isolated commerce and delivery worktree."""
import os
import re
import tempfile
from pathlib import Path
from uuid import uuid4

import pytest
from playwright.sync_api import expect


@pytest.fixture(autouse=True)
def isolated(base_url):
    assert base_url.rstrip("/") == "http://127.0.0.1:18114"


def evidence(page, name):
    folder = Path(os.environ.get("OA_G4_EVIDENCE", Path(tempfile.gettempdir()) / "oa-group4"))
    folder.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=folder / f"{name}.png", animations="disabled")


def visit(page, base_url, route, endpoint):
    with page.expect_response(lambda r: "/api/v1/" + endpoint == r.url.split("?")[0].split(base_url)[-1]
                              and r.request.method == "GET") as response:
        page.goto(f"{base_url}/application/{route}Overview")
    return data(response.value)


def data(response):
    assert response.ok, response.status
    payload = response.json()
    assert payload["code"] == 0
    return payload["data"]


def button(parent, name):
    return parent.get_by_role("button", name=name, exact=True)


def choose(select):
    option = select.locator("option:not([value=''])").first
    expect(option).to_be_attached()
    select.select_option(value=option.get_attribute("value"))


def submit_once(page, dialog, label, path):
    writes = []
    page.on("request", lambda r: writes.append(r.url) if r.url.endswith(path) and r.method == "POST" else None)
    with page.expect_response(lambda r: r.url.endswith(path) and r.request.method == "POST") as response:
        button(dialog, label).dblclick()
    result = data(response.value)
    expect(dialog).to_be_hidden()
    assert len(writes) == 1
    return result


def test_group4_sales_contract(page, login, base_url):
    login(page, "admin")
    route, api = "commerce/contracts", "commerce/sales-contracts"
    visit(page, base_url, route, api)
    title = "销售联调" + uuid4().hex[:10]
    button(page, "新增销售合同").click()
    dialog = page.get_by_role("dialog", name="新增销售合同")
    field = dialog.get_by_label("合同名称")
    field.fill(title)
    button(dialog, "取消").click()
    expect(dialog).to_be_hidden()
    button(page, "新增销售合同").click()
    expect(field).to_have_value("")
    choose(dialog.get_by_label("合同客户"))
    field.fill(title)
    dialog.get_by_label("合同金额").fill("10.001")
    expect(button(dialog, "提交审批")).to_be_disabled()
    dialog.get_by_label("合同金额").fill("10.01")
    sale = submit_once(page, dialog, "提交审批", api)
    assert sale["workflowId"] and sale["contractStageNode"] == "待审批"
    rows = visit(page, base_url, route, api)["items"]
    assert [r["id"] for r in rows if r["title"] == title] == [sale["id"]]
    row = page.locator("tbody tr").filter(has_text=title)
    button(row, "制式").click()
    preview = page.get_by_role("dialog", name=re.compile("制式电子合同"))
    expect(button(preview, "加盖电子合同章")).to_be_disabled()
    expect(button(preview, "下载 PDF")).to_be_disabled()
    evidence(page, "m10-pending")
    page.keyboard.press("Escape")
    button(row, "履约").click()
    expect(page.get_by_text("推进至「待采购」")).to_have_count(0)
    expect(button(page, "下发采购")).to_have_count(0)
    page.get_by_text("收款核销", exact=True).last.click()
    expect(button(page, "确认核销")).to_be_disabled()


def test_group4_purchase_contract(page, login, base_url):
    login(page, "admin")
    route, api = "commerce/purchaseContracts", "commerce/purchase-orders"
    visit(page, base_url, route, api)
    title = "采购联调" + uuid4().hex[:10]
    button(page, "新增采购合同").click()
    dialog = page.get_by_role("dialog", name="新增采购合同")
    field = dialog.get_by_label("供应商")
    field.fill(title)
    button(dialog, "取消").click()
    expect(dialog).to_be_hidden()
    button(page, "新增采购合同").click()
    expect(field).to_have_value("")
    field.fill("联调供应商")
    dialog.get_by_label("合同名称").fill(title)
    dialog.get_by_label("合同金额").fill("8.09")
    expect(button(dialog, "提交审批")).to_be_disabled()
    choose(dialog.get_by_label("关联销售合同"))
    # Seeded contracts all belong to sales staff. Admin cannot sign on their behalf.
    with page.expect_response(lambda r: r.url.endswith(api) and r.request.method == "POST") as response:
        button(dialog, "提交审批").dblclick()
    assert response.value.status == 403
    expect(dialog.get_by_role("alert")).to_contain_text("负责人")
    expect(field).to_have_value("联调供应商")
    evidence(page, "m10-purchase")
    button(dialog, "取消").click()
    assert not any(r["title"] == title for r in visit(page, base_url, route, api)["items"])


def test_group4_seal_storage_unavailable(page, login, base_url):
    login(page, "admin")
    route, api = "commerce/contracts", "commerce/sales-contracts"
    rows = visit(page, base_url, route, api)["items"]
    sale = next(r for r in rows if r["status"] == "履约中" and not r["sealed"])
    row = page.locator("tbody tr").filter(has_text=sale["title"])
    button(row, "制式").click()
    dialog = page.get_by_role("dialog", name=re.compile("制式电子合同"))
    with page.expect_response(lambda r: r.url.endswith(f"/{sale['id']}/seal")) as response:
        button(dialog, "加盖电子合同章").click()
    assert response.value.status >= 500
    expect(button(dialog, "加盖电子合同章")).to_be_enabled()
    expect(dialog.get_by_text("已电子用印")).to_have_count(0)
    expect(page.get_by_text("签章失败，请检查文件服务后重试")).to_be_visible()
    evidence(page, "m10-seal-offline")
    rows = visit(page, base_url, route, api)["items"]
    assert not next(r for r in rows if r["id"] == sale["id"])["sealed"]
    button(row, "制式").click()
    expect(button(dialog, "加盖电子合同章")).to_be_enabled()


@pytest.mark.parametrize("purchase,invoice", [(False, False), (False, True), (True, False), (True, True)])
def test_group4_finance(page, login, base_url, purchase, invoice):
    login(page, "admin")
    route, endpoint = ("commerce/purchaseContracts", "commerce/purchase-orders") if purchase else (
        "commerce/contracts", "commerce/sales-contracts")
    field = "invoiceAmount" if invoice else "paidAmount" if purchase else "receivedAmount"
    rows = visit(page, base_url, route, endpoint)["items"]
    doc = next(r for r in rows if r["status"] in ("已出库", "履约中") and r[field] + 1 < r["amount"])
    button(page.locator("tbody tr").filter(has_text=doc["title"]), "履约").click()
    drawer = page.get_by_role("dialog", name=doc["title"])
    tab, action, api = (("进项开票" if purchase else "开票信息",
                         "登记进项票" if purchase else "登记开票", "invoices") if invoice else
                        ("付款核销", "确认付款", "payment-verifications") if purchase else
                        ("收款核销", "确认核销", "receipt-verifications"))
    drawer.get_by_role("button", name=re.compile("^" + tab)).click()
    amount = drawer.get_by_placeholder(re.compile("^最高可"))
    amount.fill(str(doc["amount"] + 1))
    expect(button(drawer, action)).to_be_disabled()
    amount.fill("0.001")
    expect(button(drawer, action)).to_be_disabled()
    amount.fill("0.03")
    marker = uuid4().hex[:10]
    if not invoice:
        flow = drawer.get_by_placeholder("银行回单流水号")
        flow.fill(marker)
        with page.expect_response(lambda r: r.url.endswith(api)) as rejected:
            button(drawer, action).click()
        assert rejected.value.status == 400
        expect(button(drawer, action)).to_be_enabled()
        expect(amount).to_have_value("0.03")
        flow.clear()
    drawer.get_by_placeholder(re.compile("^(核销备注|付款摘要|发票号码|税率)")).fill(marker)
    with page.expect_response(lambda r: r.url.endswith(api)) as booked:
        button(drawer, action).dblclick()
    assert data(booked.value)["amount"] == 0.03
    expect(amount).to_have_value("")
    evidence(page, "m10-" + field + ("-po" if purchase else "-sale"))
    rows = visit(page, base_url, route, endpoint)["items"]
    actual = next(r for r in rows if r["id"] == doc["id"])
    assert round(actual[field] - doc[field], 2) == 0.03
