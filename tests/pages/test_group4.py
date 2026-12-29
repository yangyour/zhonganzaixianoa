"""Real browser exercises for the isolated commerce and delivery worktree."""
import os
import re
from pathlib import Path
from uuid import uuid4

import pytest
from playwright.sync_api import expect


def evidence(page, name):
    if not os.environ.get("OA_EVIDENCE_DIR"):
        return
    folder = Path(os.environ["OA_EVIDENCE_DIR"])
    folder.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=folder / f"{name}.png", animations="disabled")


def visit(page, base_url, route, endpoint):
    # Detach the previous contract list before listening to the next read.
    page.goto("about:blank")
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


def choose_antd(page, container, label):
    trigger = container.locator(".ant-select").filter(has=container.get_by_label(label)).first
    trigger.click()
    opt = page.locator(".ant-select-dropdown:visible .ant-select-item-option").first
    expect(opt).to_be_visible()
    opt.click()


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
    choose_antd(page, dialog, "合同客户")
    field.fill(title)
    total = dialog.get_by_label("合同金额")
    for invalid in ("0", "-1", "10.001", "1e15"):
        total.fill(invalid)
        expect(button(dialog, "提交审批")).to_be_disabled()
    total.clear()
    dialog.get_by_placeholder("产品或服务名称").fill(title)
    price = dialog.get_by_placeholder("含税单价")
    price.fill("10.001")
    expect(button(dialog, "提交审批")).to_be_disabled()
    price.fill("10.01")
    qty = dialog.get_by_placeholder("数量")
    qty.fill("1.5")
    expect(button(dialog, "提交审批")).to_be_disabled()
    qty.fill("1")
    sale = submit_once(page, dialog, "提交审批", api)
    assert sale["workflowId"] and sale["contractStageNode"] == "待审批" and sale["amount"] == 10.01
    rows = visit(page, base_url, route, api)["items"]
    assert [r["id"] for r in rows if r["title"] == title] == [sale["id"]]
    row = page.locator("tbody tr").filter(has_text=title)
    button(row, "制式").click()
    preview = page.get_by_role("dialog", name=re.compile("制式电子合同"))
    expect(button(preview, "加盖电子合同章")).to_be_disabled()
    expect(button(preview, "下载 PDF")).to_be_disabled()
    expect(preview.locator("tbody tr").filter(has_text=title)).to_have_count(1)
    expect(preview.get_by_text("壹拾元零壹分")).to_be_visible()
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
    field = dialog.get_by_label("合同名称")
    field.fill(title)
    button(dialog, "取消").click()
    expect(dialog).to_be_hidden()
    button(page, "新增采购合同").click()
    expect(field).to_have_value("")
    field.fill(title)
    choose_antd(page, dialog, "上游供应商")
    dialog.get_by_label("采购合同金额").fill("8.09")
    expect(button(dialog, "提交审批")).to_be_disabled()
    choose_antd(page, dialog, "关联销售合同")
    # Seeded contracts all belong to sales staff. Admin cannot sign on their behalf.
    with page.expect_response(lambda r: r.url.endswith(api) and r.request.method == "POST") as response:
        button(dialog, "提交审批").dblclick()
    assert response.value.status == 403
    expect(dialog.get_by_role("alert")).to_contain_text("负责人")
    expect(field).to_have_value(title)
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
    if invoice and purchase:
        drawer.get_by_label("进项税率（%）").fill("6")
    drawer.get_by_placeholder(re.compile("^(核销备注|付款摘要|发票号码|进项专票号码)")).fill(marker)
    with page.expect_response(lambda r: r.url.endswith(api)) as booked:
        button(drawer, action).dblclick()
    result = data(booked.value)
    assert result["amount"] == 0.03
    if invoice:
        assert result["record"]["code"] == marker
        if purchase:
            assert result["taxRate"] == 6
    else:
        assert result["docNo"]
    expect(amount).to_have_value("")
    evidence(page, "m10-" + field + ("-po" if purchase else "-sale"))
    rows = visit(page, base_url, route, endpoint)["items"]
    actual = next(r for r in rows if r["id"] == doc["id"])
    assert round(actual[field] - doc[field], 2) == 0.03
    button(page.locator("tbody tr").filter(has_text=doc["title"]), "履约").click()
    drawer.get_by_role("button", name=re.compile("^" + tab)).click()
    expect(drawer.get_by_text(marker if invoice else result["docNo"], exact=True)).to_be_visible()


def check_loan(page, drawer, path):
    button(drawer, "借测记录").click()
    expect(drawer.get_by_text("暂无借测样机或临时授权记录")).to_be_visible()
    button(drawer, "登记设备").click()
    button(drawer, "保存台账").click()
    expect(page.get_by_text("请填写序列号或授权码及到期日")).to_be_visible()
    sn = "POC-" + uuid4().hex[:10]
    drawer.locator("input[aria-label=样机序列号]:visible").fill(sn)
    drawer.locator("input[aria-label=到期日]:visible").fill("2030-01-01")
    for returned in (False, True):
        if returned:
            drawer.get_by_role("checkbox", name="已归还").check()
        with page.expect_response(lambda r: r.url.endswith(path + "poc-loans") and r.request.method == "PUT") as saved:
            button(drawer, "保存台账").click()
        loan, = data(saved.value)["pocLoanItems"]
        assert loan["returned"] == returned and loan["snCode"] == sn
        button(drawer, "验收与评价").click()
        expect(drawer.locator("input[aria-label=样机序列号]:visible")).to_have_count(0)
        with page.expect_response(lambda r: r.url.endswith(path + "poc-loans") and r.request.method == "GET") as read:
            button(drawer, "借测记录").click()
        assert data(read.value)["pocLoanItems"] == [loan]
    drawer.get_by_role("button", name=re.compile("^执行清单")).click()


def customer_action(page, drawer, base_url, *, sign=False):
    # Use the local link generated by the drawer. Never log the link or save the QR image.
    button(drawer, "扫码签字与评价").click()
    link = page.get_by_label("客户链接")
    expect(link).to_be_visible()
    url = link.input_value()
    if not url.startswith(base_url + "/p/"):
        pytest.fail("expected a local customer link")
    public = page.context.new_page()
    try:
        public.set_viewport_size({"width": 390, "height": 844})
        public.goto(url)
        if sign:
            submit = button(public, "确认终验并签字")
            public.get_by_placeholder("请输入真实姓名").fill("隔离签收")
            submit.click()
            expect(public.get_by_text("请输入联系人手机后 4 位数字")).to_be_visible()
            # The primary fixture contact in migration 006 uses the same suffix as the customer.
            public.get_by_placeholder("输入 4 位尾号").fill("2082")
            submit.click()
            expect(public.get_by_text("请在签字区内手写签名后再提交")).to_be_visible()
            canvas = public.locator("canvas")
            canvas.scroll_into_view_if_needed()
            for clear in (True, False):
                box = canvas.bounding_box()
                x, y = box["x"] + 40, box["y"] + 30
                public.mouse.move(x, y)
                public.mouse.down()
                public.mouse.move(x + 30, y + 65, steps=12)
                public.mouse.move(x + 100, y + 15, steps=12)
                public.mouse.up()
                if clear:
                    button(public, "重写").click()
                    expect(public.get_by_text("请在此区域手写签名")).to_be_visible()
            with public.expect_response(lambda r: "/public/portal/" in r.url and r.request.method == "POST") as signed:
                submit.click()
            assert signed.value.status == 503
            expect(submit).to_be_enabled()
            expect(public.get_by_text("项目终验确认已归档")).to_have_count(0)
            public.reload()
            expect(submit).to_be_visible()
            return
        submit = button(public, "提交评价")
        submit.click()
        expect(public.get_by_text("请填写确认人姓名")).to_be_visible()
        public.get_by_placeholder("请输入真实姓名").fill("隔离评价")
        button(public, "响应速度 1 分").click()
        expect(public.get_by_text("4.2", exact=True)).to_be_visible()
        with public.expect_response(lambda r: "/public/portal/" in r.url and r.request.method == "POST") as rated:
            submit.dblclick()
        assert data(rated.value)["avgScore"] == 4.2
        expect(public.get_by_text("感谢您的服务反馈")).to_be_visible()
        public.reload()
        expect(public.get_by_text("链接不可用")).to_be_visible()
        expect(submit).to_have_count(0)
    finally:
        public.close()


@pytest.mark.parametrize("delivery", [True, False])
def test_group4_pmp(page, login, base_url, delivery):
    login(page, "admin")
    route = "consign/projectDelivery" if delivery else "consign/projectTest"
    api = "delivery/orders"
    visit(page, base_url, route, api)
    new = "新增交付" if delivery else "新增测试"
    title = new + uuid4().hex[:10]
    dialog = page.get_by_role("dialog", name=new)
    button(page, new).click()
    name = dialog.get_by_label("项目名称")
    name.fill(title)
    button(dialog, "取消").click()
    expect(dialog).to_be_hidden()
    button(page, new).click()
    expect(name).to_have_value("")
    name.fill(title)
    if delivery:
        dialog.get_by_label("客户").select_option(value="crm:002082")
    else:
        choose(dialog.get_by_label("客户"))
    dialog.get_by_label("合同金额").fill("500000" if delivery else "0")
    order = submit_once(page, dialog, "创建", api)
    assert order["orderType"] == ("DELIVERY" if delivery else "POC_TEST")
    assert order["pmpStage"] == "启动"
    if delivery:
        assert order["gradeLevel"] == "A"
    path = api + "/" + order["id"] + "/"
    drawer = page.get_by_role("dialog", name=title)
    row = page.locator("tbody tr").filter(has_text=title)

    def click_and_read(control, action):
        with page.expect_response(lambda r: r.url.endswith(path + action) and r.request.method == "POST") as event:
            control.click()
        return data(event.value)

    def reopen():
        rows = visit(page, base_url, route, api)
        found = [doc for doc in rows if doc["id"] == order["id"]]
        assert len(found) == 1
        row.click()
        expect(drawer).to_be_visible()
        return found[0]

    reopen()
    button(drawer, "先通过 KCP1 后推进" if delivery else "推进至「执行」").click()
    expect(page.get_by_text(re.compile("请先完成「启动」"))).to_be_visible()
    button(drawer, "验收与评价").click()
    expect(button(drawer, "提交满意度评价")).to_be_disabled()
    drawer.get_by_role("button", name=re.compile("^执行清单")).click()
    checks = drawer.get_by_role("checkbox")
    expect(checks).to_have_count(14 if delivery else 10)
    expect(checks.nth(3)).to_be_disabled()
    if not delivery:
        check_loan(page, drawer, path)
    if delivery:
        page.context.set_offline(True)
        try:
            checks.first.click()
            expect(page.get_by_text("检查项未保存，请刷新核对")).to_be_visible()
            expect(checks.first).not_to_be_checked()
        finally:
            page.context.set_offline(False)
        drawer.get_by_role("button", name=re.compile("^启动会与干系人")).click()
        drawer.get_by_label("会议地点").fill(title)
        with page.expect_response(lambda r: r.url.endswith(path[:-1]) and r.request.method == "PUT") as saved:
            button(drawer, "保存排期").click()
        assert data(saved.value)["handoverSummary"]["pmpMeetingLocation"] == title
        assert reopen()["handoverSummary"]["pmpMeetingLocation"] == title
        expect(drawer.get_by_role("button", name=re.compile("^KCP2"))).to_be_disabled()
    for stage, count, gate in [("执行", 3, 1), ("收尾", 7 if delivery else 4, 2),
                               ("复核", 4 if delivery else 3, 3), ("推送", 0, None),
                               ("评价", 0, None), ("完成", 0, 4)]:
        if delivery and stage == "复核":
            button(drawer, "验收与评价").click()
            customer_action(page, drawer, base_url, sign=True)
            assert not reopen()["checklist"].get("acceptanceSigned")
        for _ in range(count):
            item = drawer.get_by_role("checkbox", checked=False, disabled=False).first
            assert click_and_read(item, "checklist")["checked"]
        if delivery and gate:
            control = drawer.get_by_role("button", name=re.compile(f"^KCP{gate}"))
            assert click_and_read(control, "kcp")["passed"]
        if stage == "完成":
            button(drawer, "验收与评价").click()
            if delivery:
                score = drawer.get_by_role("slider").first
                score.press("Home")
                review = click_and_read(button(drawer, "提交满意度评价"), "review")
            else:
                customer_action(page, drawer, base_url)
                review = reopen()["review"]
                button(drawer, "验收与评价").click()
            assert review["timeliness"] == 1
            expect(button(drawer, "已提交评价")).to_be_disabled()
        if stage == "收尾":
            evidence(page, "m11-delivery" if delivery else "m11-poc")
        result = click_and_read(button(drawer, f"推进至「{stage}」"), "advance")
        assert result["toStage"] == stage
        if stage == "执行":
            current = reopen()
            assert sum(current["checklist"].values()) == 3
            expect(checks.first).to_be_disabled()
    current = reopen()
    assert current["pmpStage"] == "完成" and all(current["checklist"].values())
    assert current["review"]["timeliness"] == 1
    expect(drawer.get_by_role("checkbox", disabled=False)).to_have_count(0)
    evidence(page, "m11-complete-" + order["orderType"])


SERVICE = "consign/serviceManagement"


def service_tab(page, label):
    page.get_by_role("button", name=re.compile("^" + label)).first.click()


@pytest.mark.parametrize("inspection", [False, True])
def test_group4_ticket(page, login, base_url, inspection):
    login(page, "admin")
    api = "service-tickets/" + ("inspections" if inspection else "400")
    create = "新建巡检" if inspection else "新建工单"
    title = create + uuid4().hex[:10]
    sn = "G4-" + uuid4().hex[:12]
    visit(page, base_url, SERVICE, api)
    if inspection:
        service_tab(page, "客户巡检")
    button(page, create).click()
    dialog = page.get_by_role("dialog")
    field = dialog.get_by_placeholder(re.compile("例如.*巡检" if inspection else "例如.*丢包"))
    field.fill(title)
    button(dialog, "取消").click()
    expect(dialog).to_be_hidden()
    button(page, create).click()
    expect(field).to_have_value("")
    choose(dialog.locator("select").first)
    field.fill(title)
    if inspection:
        dialog.get_by_placeholder("选填关联核心设备 SN").fill(sn)
    else:
        dialog.get_by_placeholder(re.compile("^补充报错")).fill(sn)
    item = submit_once(page, dialog, "创建巡检单" if inspection else "创建工单", api)
    assert item["customerId"]
    if inspection:
        assert item["snCode"] == sn and item["brand"]
    else:
        assert sn in item["description"]

    def reopen():
        rows = visit(page, base_url, SERVICE, api)
        if inspection:
            service_tab(page, "客户巡检")
        records = [r for r in rows if r["title"] == title]
        assert len(records) == 1 and records[0]["id"] == item["id"]
        page.locator("tbody tr").filter(has_text=title).click()
        expect(dialog).to_be_visible()
        return records[0]

    before = reopen()
    assert before["status"] == ("待巡检" if inspection else "待受理")
    page.context.set_offline(True)
    try:
        button(dialog, "推进至「执行」").click()
        expect(page.get_by_text("未能推进，请刷新核对")).to_be_visible()
        expect(button(dialog, "推进至「执行」")).to_be_enabled()
    finally:
        page.context.set_offline(False)
    steps = [("执行", "巡检中"), ("完成", "已完成")] if inspection else [
        ("执行", "处理中"), ("复核", "待客户确认"), ("完成", "已关闭")]
    if inspection:
        stale = page.context.new_page()
        visit(stale, base_url, SERVICE, api)
        service_tab(stale, "客户巡检")
        stale.locator("tbody tr").filter(has_text=title).click()
        expect(button(stale, "推进至「执行」")).to_be_visible()
    writes = []
    page.on("request", lambda r: writes.append(r.url) if r.method == "PUT" and item["id"] in r.url else None)
    for stage, status in steps:
        with page.expect_response(lambda r: r.url.endswith(item["id"]) and r.request.method == "PUT") as event:
            button(dialog, f"推进至「{stage}」").dblclick()
        assert data(event.value)["status"] == status
    assert len(writes) == len(steps)
    if inspection:
        try:
            button(stale, "推进至「执行」").click()
            expect(stale.get_by_text("未能推进，请刷新核对")).to_be_visible()
        finally:
            stale.close()
    after = reopen()
    assert after["status"] == steps[-1][1]
    if inspection:
        assert after["snCode"] == sn and after["report"] == item["report"]
    expect(dialog.get_by_text("已闭环归档")).to_be_visible()
    evidence(page, "m12-inspection" if inspection else "m12-ticket")


def test_group4_msp_pending(page, login, base_url):
    login(page, "admin")
    visit(page, base_url, SERVICE, "service-tickets/msp")
    service_tab(page, "MSP 托管")
    button(page, "派发 MSP").click()
    title = "托管联调" + uuid4().hex[:10]
    dialog = page.get_by_role("dialog")
    choose(dialog.locator("select").first)
    dialog.get_by_placeholder(re.compile("例如.*重保")).fill(title)
    ticket = submit_once(page, dialog, "确认派发", "service-tickets/msp/dispatch")
    assert not ticket["externalTicketId"] and ticket["status"] == "待派发"
    expect(page.get_by_text("MSP 平台已连接")).to_have_count(0)
    row = page.locator("tbody tr").filter(has_text=title)
    expect(row.get_by_text("待派发")).to_be_visible()
    rows = visit(page, base_url, SERVICE, "service-tickets/msp")
    assert len([r for r in rows if r["title"] == title]) == 1
    service_tab(page, "MSP 托管")
    expect(row.get_by_text("待派发")).to_be_visible()
    service_tab(page, "处理中")
    expect(row).to_have_count(0)
    service_tab(page, "待派发")
    expect(row).to_be_visible()
    evidence(page, "m12-msp")


def test_group4_warranty(page, login, base_url):
    login(page, "admin")
    visit(page, base_url, SERVICE, "service-tickets/400")
    button(page, "SN 反查").click()
    dialog = page.get_by_role("dialog", name="SN 码反查建单")
    search = dialog.get_by_placeholder(re.compile("^输入设备序列号"))
    for query in ["GW-SL-01", uuid4().hex, "IPG-V4-25087"]:
        search.fill(query)
        with page.expect_response(lambda r: "assets/sn-lookup?" in r.url) as event:
            button(dialog, "实时反查").click()
        if len(query) == 32:
            assert event.value.status == 404
            expect(button(dialog, "确认创建 400 工单")).to_have_count(0)
            continue
        asset = data(event.value)
        if query.startswith("GW"):
            expect(button(dialog, "确认创建 400 工单")).to_be_enabled()
        else:
            assert asset["warrantyStatus"] == "expired"
            expect(dialog.get_by_text(re.compile("该设备维保已到期"))).to_be_visible()
            evidence(page, "m12-expired")
            dialog.get_by_label("工单标题").fill("过保紧急受理" + uuid4().hex[:10])
            item = submit_once(page, dialog, "紧急受理并建单", "service-tickets/400")
            assert item["snCode"] == query and item["customerId"] == asset["customerId"]


def test_group4_ocr_unavailable(page, login, base_url):
    login(page, "admin")
    visit(page, base_url, SERVICE, "service-tickets/wecom/bindings")
    group = "隔离故障群" + uuid4().hex[:10]
    page.get_by_role("button", name=re.compile("^群绑定")).click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_placeholder(re.compile("^如.*支持群")).fill(group)
    choose(dialog.locator("select").first)
    expect(button(dialog, "保存新绑定")).to_be_disabled()
    dialog.get_by_label("企微群标识").fill("isolated-" + uuid4().hex)
    with page.expect_response(lambda r: r.url.endswith("/wecom/bindings") and r.request.method == "POST") as saved:
        button(dialog, "保存新绑定").click()
    binding = data(saved.value)
    assert binding["active"] and binding["groupName"] == group
    button(dialog, "关闭").click()
    expect(dialog).to_be_hidden()
    rows = visit(page, base_url, SERVICE, "service-tickets/wecom/bindings")
    assert any(r["id"] == binding["id"] for r in rows)
    button(page, "截图建单").click()
    expect(button(dialog, "确认创建 400 工单")).to_be_disabled()
    dialog.get_by_label("来源企微群").select_option(label=group)
    image = dialog.get_by_text("故障点摘要 *", exact=True).screenshot()
    with page.expect_response(lambda r: r.url.endswith("/wecom/parse-screenshot")) as event:
        dialog.locator('input[type="file"]').set_input_files({
            "name": "isolated.png", "mimeType": "image/png", "buffer": image,
        })
    assert event.value.status == 503
    expect(dialog.get_by_text("截图未识别")).to_be_visible()
    expect(dialog.get_by_text(re.compile("置信度"))).to_have_count(0)
    expect(button(dialog, "确认创建 400 工单")).to_be_disabled()
    evidence(page, "m12-ocr-offline")
    button(dialog, "取消").click()
    expect(dialog).to_be_hidden()
    button(page, "截图建单").click()
    expect(dialog.get_by_label("来源企微群")).to_have_value("")
    expect(dialog.get_by_text("isolated.png")).to_have_count(0)


def test_group4_stock_order(page, login, base_url):
    login(page, "admin")
    route, api = "commerce/purchaseContracts", "commerce/purchase-orders"
    rows = visit(page, base_url, route, api)["items"]
    for stage in ["待入库", "待出库"]:
        doc = next(r for r in rows if r["status"] == stage)
        button(page.locator("tbody tr").filter(has_text=doc["title"]), "履约").click()
        drawer = page.get_by_role("dialog", name=doc["title"])
        button(drawer, "入库单").click()
        expect(button(drawer, "登记入库")).to_be_disabled()
        button(drawer, "出库单").click()
        sn = "UNKNOWN-" + uuid4().hex[:10]
        field = drawer.get_by_placeholder(re.compile("出库设备 SN"))
        if stage == "待入库":
            expect(field).to_be_disabled()
            expect(button(drawer, "登记出库")).to_be_disabled()
        else:
            field.fill(sn)
            field.press("Enter")
            with page.expect_response(lambda r: r.url.endswith("/outbound-orders")) as rejected:
                button(drawer, "登记出库").click()
            assert rejected.value.status == 400
            expect(button(drawer, "登记出库")).to_be_enabled()
            expect(button(drawer, "移除 " + sn)).to_be_visible()
            evidence(page, "m10-stock-rejected")
        rows = visit(page, base_url, route, api)["items"]
        assert next(r for r in rows if r["id"] == doc["id"])["status"] == stage

    doc = next(r for r in rows if r["status"] == "待入库")
    sns = ["G4-" + uuid4().hex[:12].upper() for _ in range(2)]
    for kind, batch, status in [("inbound", sns, "待出库"), ("outbound", sns[:1], "待出库"),
                                ("outbound", sns[1:], "已出库")]:
        inbound = kind == "inbound"
        button(page.locator("tbody tr").filter(has_text=doc["title"]), "履约").click()
        drawer = page.get_by_role("dialog", name=doc["title"])
        button(drawer, "入库单" if inbound else "出库单").click()
        field = drawer.get_by_placeholder(re.compile("请用扫码枪" if inbound else "出库设备 SN"))
        field.fill(",".join(batch + [batch[0].lower()]))
        field.press("Enter")
        expect(drawer.get_by_text(re.compile("已跳过重复 SN"))).to_be_visible()
        with page.expect_response(lambda r: r.url.endswith(f"/{kind}-orders")) as saved:
            button(drawer, "登记入库" if inbound else "登记出库").dblclick()
        record = data(saved.value)["record"]
        assert record["purchaseOrderId"] == doc["id"] and record["snCodes"] == batch
        rows = visit(page, base_url, route, api)["items"]
        assert next(r for r in rows if r["id"] == doc["id"])["status"] == status


def test_group4_risk_history(page, login, base_url):
    login(page, "admin")
    route, endpoint = "consign/projectDelivery", "delivery/orders"
    marker = "演练风险" + uuid4().hex[:8]

    def reopen():
        orders = visit(page, base_url, route, endpoint)
        order = next(r for r in orders if r["orderNo"] == "XMJF-202612-0136")
        page.locator("tbody tr").filter(has_text=order["orderNo"]).click()
        return order

    order = reopen()
    drawer = page.get_by_role("dialog")
    button(drawer, "上报风险").click()
    modal = page.get_by_role("dialog", name="上报项目风险")
    button(modal, "中风险").click()
    button(modal, "提交风险上报").click()
    expect(page.get_by_text("请填写风险具体描述")).to_be_visible()
    modal.locator("textarea").fill(marker)
    modal.get_by_role("spinbutton").fill("1.5")
    button(modal, "提交风险上报").click()
    expect(page.get_by_text("预计影响工期须为正整数")).to_be_visible()
    modal.get_by_role("spinbutton").fill("7")
    modal.locator('input:not([type="number"])').fill("隔离测试负责人")
    risk = submit_once(page, modal, "提交风险上报", "/risks")
    assert risk["orderId"] == order["id"] and not risk["resolved"]
    saved, = [r for r in reopen()["risks"] if r["id"] == risk["id"]]
    assert saved["description"] == marker and saved["riskLevel"] == "中风险"
    assert saved["impactDays"] == 7 and saved["owner"] == "隔离测试负责人"
    item = drawer.locator("div").filter(has=button(page, "标记已化解")).filter(has_text=marker).last
    expect(item).to_contain_text("7 天")
    expect(item).to_contain_text("隔离测试负责人")
    with page.expect_response(lambda r: r.url.endswith("/risks") and r.request.method == "POST") as event:
        button(item, "标记已化解").click()
    assert data(event.value)["resolved"] is True
    resolved = next(r for r in reopen()["risks"] if r["id"] == risk["id"])
    assert resolved["resolved"] and resolved["description"] == marker
    assert resolved["impactDays"] == 7 and resolved["owner"] == "隔离测试负责人"
    expect(item).to_have_count(0)
