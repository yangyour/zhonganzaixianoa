"""M13/M14: never claim a failed change, lose a draft or double-create a renewal."""
from playwright.sync_api import expect
import os
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
import re

RATIO = "/application/target/application-list/lx_target_ratio"
BOARD = "/application/operation/renewProjectManage"
SAVE = "/targets/quarter-ratios"

def api(route, method="GET"):
    return lambda response: urlsplit(response.url).path == "/api/v1" + route and response.request.method == method

def capture(page, name):
    if dest := os.environ.get("OA_EVIDENCE_DIR"):
        Path(dest).mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(Path(dest) / (name+".png")), animations="disabled")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")

def open_ratio(page):
    with page.expect_response(api(SAVE)) as res:
        page.goto(RATIO)
    assert res.value.ok
    saved = res.value.json()["data"]
    boxes = page.locator("input[type=number]")
    expect(boxes).to_have_count(4)
    for i in range(4):
        expect(boxes.nth(i)).to_have_value(str(saved[f"q{i+1}"]))
    return boxes

def test_ratio_rejects_fractional_split(page,login):
    login(page)
    nums=open_ratio(page)
    for i,n in enumerate(["0.5","0.5","0.5","98.5"]):
        nums.nth(i).fill(n)
    expect(page.get_by_role("button",name="保存配置")).to_be_disabled(timeout=2000)

def test_ratio_disconnect_retry(page,login):
    login(page)
    nums=open_ratio(page)
    original=[b.input_value() for b in nums.all()]
    preset='四季均衡' if original!=["25"]*4 else '旺季冲刺'
    page.get_by_role("button", name=re.compile(preset)).click()
    wanted=[b.input_value() for b in nums.all()]
    btn=page.get_by_role("button",name="保存配置")
    failed=[]
    def interrupt(route):
        if route.request.method=="PUT":
            failed.append(1)
            route.abort("connectionreset")
        else:
            route.continue_()
    page.route("**"+SAVE,interrupt)
    btn.click()
    expect(page.get_by_text(re.compile("保存未确认|未保存|连接中断")).first).to_be_visible(timeout=3800)
    assert failed==[1]
    assert [b.input_value() for b in nums.all()]==wanted
    page.unroute("**"+SAVE,interrupt)
    with page.expect_response(api(SAVE,"PUT")) as res:
        btn.click()
    assert res.value.ok
    try:
        nums=open_ratio(page)
        assert [b.input_value() for b in nums.all()]==wanted
        capture(page,"M14-weight-recovery")
    finally:
        for i,n in enumerate(original):
            nums.nth(i).fill(n)
        with page.expect_response(api(SAVE,"PUT")) as res:
            btn.click()
        assert res.value.ok

def test_renewal_scan_idempotent(page,login):
    login(page)
    with page.expect_response(api("/operations/renewals/board")) as res:
        page.goto(BOARD)
    assert res.value.ok
    btn=page.get_by_role("button",name=re.compile("扫描"))
    for i in range(2):
        with page.expect_response(api("/operations/renewals/scan-expiring","POST")) as scan:
            with page.expect_response(api("/operations/renewals/board")) as board:
                btn.click()
        assert scan.value.ok
        rows=board.value.json()["data"]["items"]
        assert len(rows)>0 and len(set(x["id"] for x in rows))==len(rows)
        if i:
            assert scan.value.json()["data"]["createdCount"]==0
            assert set(x["id"] for x in rows)==first
        first=set(x["id"] for x in rows)
    page.get_by_role("button",name=re.compile("参与跟进池")).click()
    expect(page.get_by_text(rows[0]["code"],exact=True).first).to_be_visible()
    capture(page,"M13-renewal")


    page.get_by_text(rows[0]["customer"],exact=True).filter(visible=True).first.click()
    amount = page.get_by_label("续费金额（元）", exact=True)
    expect(amount).to_have_value("")
    amount.fill("0.001")
    page.get_by_role("button", name="保存金额").click()
    expect(page.get_by_text("请填写续费金额，最多两位小数")).to_be_visible()
    amount.fill("1892.35")
    path = "/operations/renewals/" + rows[0]["id"]
    with page.expect_response(api(path, "PATCH")) as price:
        with page.expect_response(api("/operations/renewals/board")) as updated:
            page.get_by_role("button", name="保存金额").click()
    assert price.value.ok
    record = next(r for r in updated.value.json()["data"]["items"] if r["id"] == rows[0]["id"])
    assert record["amount"] == 1892.35 and not record.get("lastYearPremium")
    assert not record.get("renewalContractCode")
    expect(amount).to_have_value("1892.35")
    expect(page.get_by_text("暂无上年对比")).to_be_visible()
    note=page.get_by_placeholder(re.compile("记录客户续约预算"))
    note.fill("断线后保留本次备注")
    page.route("**/operations/renewals/"+rows[0]["id"],lambda r:r.abort("connectionreset"))
    retry=page.get_by_role("button",name="保存备注")
    retry.click()
    expect(page.get_by_text(re.compile("保存失败|未保存|网络异常|保存未确认")).first).to_be_visible(timeout=3500)
    expect(note).to_have_value("断线后保留本次备注")
    expect(retry).to_be_enabled()

KA="/application/target/application-list/lx_client_target"
VENDOR="/application/operation/productManagementOperations"

def test_ka_cancel_zero_and_reload(page, login):
    login(page)
    def open_edit():
        with page.expect_response(api("/targets/ka-clients")) as res:
            page.goto(KA)
        assert res.value.ok
        page.get_by_role("button",name="调目标").first.click()
        return page.get_by_title("年度目标（万）"),page.get_by_title("Q4 目标（万）")
    annual,q4=open_edit()
    original=annual.input_value()
    annual.fill('9876')
    page.get_by_role("button",name="取消",exact=True).click()
    page.get_by_role("button",name="调目标").first.click()
    expect(annual).to_have_value(original)
    annual.fill("123.000001")
    q4.fill("0")
    with page.expect_response(lambda r:r.request.method=='PUT' and '/targets/ka-clients/' in r.url) as changed:
        page.get_by_role("button",name="保存",exact=True).click()
    assert changed.value.ok
    assert changed.value.request.post_data_json['annualTarget']==1230000.01
    assert changed.value.request.post_data_json['quarterTargetWan']==0
    annual,q4=open_edit()
    expect(annual).to_have_value("123.000001")
    expect(q4).to_have_value("0")
    capture(page,"M14-ka-zero")
    annual.fill("")
    expect(page.get_by_role("button",name="保存",exact=True)).to_be_disabled()

def test_vendor_lost_ack_then_retry(page,login):
    login(page)
    with page.expect_response(api("/operations/vendor-matrix")) as res:
        page.goto(VENDOR)
    assert res.value.ok
    entry=page.get_by_role("checkbox",name=re.compile("^选择 ")).first
    entry.check()
    button=page.get_by_role("button",name=re.compile("转销售线索"))
    calls=[]
    def drop_first(route):
        # A committed response is lost. Retry must return the same identifiers.
        result=route.fetch()
        calls.append((route.request.post_data_json["idempotencyKey"],result.status,result.json()['data']))
        if len(calls)==1:
            route.abort("connectionreset")
        else:
            route.fulfill(response=result)
    page.route("**/operations/brand-actions",drop_first)
    button.click()
    expect(page.get_by_text(re.compile("提交未确认|提交失败|未完成")).first).to_be_visible(timeout=5500)
    expect(entry).to_be_checked()
    button.click()
    expect(entry).not_to_be_checked()
    assert len(calls)==2 and calls[0][1]==200 and calls[0][0]==calls[1][0]
    assert len(calls[0][2]["createdIds"])==1 and calls[0][2]["createdIds"]==calls[1][2]["createdIds"]
    capture(page,"M13-matrix-retry")

def test_offline_does_not_show_local_ka_data(page,login):
    login(page)
    page.route("**/targets/ka-clients*",lambda route:route.abort())
    page.goto(KA)
    expect(page.get_by_role("button",name="重新加载")).to_be_visible(timeout=4500)
    expect(page.get_by_role("button",name="调目标")).to_have_count(0)
    page.unroute("**/targets/ka-clients*")
    page.get_by_role("button",name="重新加载").click()
    expect(page.get_by_role("button",name="调目标").first).to_be_visible()


def test_bi_new_sales_match_server(page,login):
    login(page)
    with page.expect_response(api('/analytics/bi-matrix')) as res:
        page.goto('/application/analysis/salesBoardQuarterlyStatistics')
    assert res.value.ok
    with page.expect_response(lambda r:api('/analytics/bi-matrix')(r) and 'contractType=' in r.url) as resp:
        page.get_by_role("button",name='新购',exact=True).click()
    assert resp.value.ok
    amount=resp.value.json()['data']['total']['total']['signedWan']
    amount_text=f"{amount:,.2f}".rstrip("0").rstrip(".")
    expect(page.get_by_text("实际签约完成",exact=True).locator("xpath=ancestor::div[.//*[contains(@class,'oa-metric-val')]][1]").locator(".oa-metric-val")).to_contain_text('¥'+amount_text,timeout=3500)
    page.get_by_role("button",name='全年',exact=True).click()
    page.get_by_label("筛选原厂",exact=True).click()
    with page.expect_response(lambda r: api("/analytics/bi-matrix")(r) and "brand=" in r.url) as filtered:
        page.locator(".ant-select-item-option-content").filter(has_text="深信服").first.click()
    assert filtered.value.json()["data"]["brands"] == ["深信服"]
    expect(page.get_by_text("深信服小计",exact=True)).to_be_visible()
    def two_brands(response):
        query = parse_qs(urlsplit(response.url).query)
        return api("/analytics/bi-matrix")(response) and query.get("brand") == ["深信服,华为"]
    with page.expect_response(two_brands) as selected:
        page.locator(".ant-select-item-option-content").filter(has_text="华为").first.click()
    data = selected.value.json()["data"]
    assert set(data["brands"]) == {"深信服", "华为"}
    page.keyboard.press("Escape")
    expect(page.get_by_text("深信服、华为小计", exact=True)).to_be_visible()
    subtotal = f"{data['total']['total']['signedWan']:,.2f}".rstrip("0").rstrip(".")
    expect(page.get_by_text("实际签约完成", exact=True).locator("xpath=ancestor::div[.//*[contains(@class,'oa-metric-val')]][1]").locator(".oa-metric-val")).to_contain_text("¥" + subtotal)
    capture(page,"M14-bi")

def test_sales_month_switch(page, login):
    login(page)
    route = api("/targets/sales-sandbox")
    with page.expect_response(route):
        page.goto("/application/target/application-list/lx_sales_target")
    with page.expect_response(lambda r: route(r) and "period=MONTH" in r.url):
        page.get_by_role("button", name="月度", exact=True).click()
    picker = page.get_by_label("目标月份", exact=True)
    expect(picker.locator("option")).to_have_count(12)
    month = "1" if picker.input_value() != "1" else "12"
    with page.expect_response(lambda r: route(r) and parse_qs(urlsplit(r.url).query).get("month") == [month]) as changed:
        picker.select_option(month)
    payload = changed.value.json()["data"]
    assert payload["period"] == "MONTH"
    target = f"{payload['summary']['totalTargetWan']:,.2f}".rstrip("0").rstrip(".")
    label = page.get_by_text(f"{payload['year']} 年 {month} 月目标", exact=True)
    expect(label.locator("xpath=ancestor::div[.//*[contains(@class,'oa-metric-val')]][1]").locator(".oa-metric-val")).to_contain_text("¥" + target)
    with page.expect_response(lambda r: route(r) and "period=YEAR" in r.url) as annual:
        page.get_by_role("button", name="全年", exact=True).click()
    assert "month" not in parse_qs(urlsplit(annual.value.url).query)
    expect(picker).to_have_count(0)

def test_sales_target_failed_save_keeps_editor(page,login):
    login(page)
    with page.expect_response(api('/targets/sales-sandbox')) as res:
        page.goto('/application/target/application-list/lx_sales_target')
    assert res.value.ok
    page.get_by_role("button",name="拆解",exact=True).first.click()
    save=page.get_by_role("button",name="保存配置")
    page.route("**/targets/sales",lambda r:r.abort("connectionreset"))
    save.click()
    expect(page.get_by_text(re.compile("保存未确认|保存失败")).first).to_be_visible(timeout=3500)
    expect(save).to_be_visible()
    capture(page,"M14-sales-failure")



def test_sales_board_editions(page, login, base_url):
    """Only on the disposable tenant. Re-read each package before using its menu."""
    login(page)
    headers = {"Authorization": "Bearer " + page.evaluate("localStorage.getItem('zhonganoa_jwt_token')")}
    url = base_url + "/api/v1"
    editor = url + "/admin/rbac/edition"
    original = page.request.get(editor, headers=headers).json()["data"]
    assert original["editionId"] == "enterprise"
    endpoints = {
        "sales.projects": "/sales/projects/board",
        "sales.priceApproval": "/sales/price-approvals",
        "commerce.salesContract": "/commerce/sales-contracts",
        "consign.pmpDelivery": "/delivery/orders",
        "operation.renewal": "/operations/renewals/board",
        "kpi.builder": "/kpi/metrics",
    }
    try:
        for name, count in (("basic", 5), ("elite", 10), ("pro", 21), ("enterprise", 26)):
            update = page.request.put(editor, headers=headers, data={"editionId": name})
            assert update.ok
            current = page.request.get(editor, headers=headers).json()["data"]
            flags = current["features"]
            assert current["editionId"] == name and sum(flags.values()) == count
            assert not flags["commerce.loan"] and not flags["basics.channel"]
            for feature, path in endpoints.items():
                result = page.request.get(url + path, headers=headers)
                assert result.status == (200 if flags[feature] else 403), (name, path, result.status)
            with page.expect_response(api("/admin/rbac/edition")) as edition:
                with page.expect_response(api("/sales/projects/board")) as board:
                    page.goto(base_url + "/application/sales/projectManage")
            assert board.value.ok and edition.value.json()["data"]["editionId"] == name
            expect(page.get_by_text("必签项目", exact=True).filter(visible=True).first).to_be_visible()
            price = page.get_by_text("价格审批", exact=True).filter(visible=True).first
            if flags["sales.priceApproval"]:
                expect(price).to_be_visible()
            else:
                expect(price).not_to_be_visible()
            capture(page, "tier-" + name)
    finally:
        assert page.request.put(editor, headers=headers, data={"editionId": original["editionId"]}).ok
