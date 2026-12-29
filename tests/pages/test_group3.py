"""M05–M09 真实页面回归，仅允许在第三组隔离环境执行。"""
import os
from base64 import b64decode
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


def capture(page, name):
    if not os.environ.get("OA_EVIDENCE_DIR"):
        return
    folder = Path(os.environ["OA_EVIDENCE_DIR"])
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
    for key in ("isListed", "scale", "industry1", "industry2", "creditCode", "address"):
        assert not saved.value.request.post_data_json.get(key)
        assert not record.get(key)
    expect(field).to_be_hidden()
    return record


def test_m05_missing_business_info(page, login, base_url):
    login(page, "admin")
    name = "未登记企业" + uuid4().hex[:10]
    field = customer_form(page, base_url, name)
    address = page.get_by_placeholder("省市区及详细办公地址")
    address.fill("手工输入的办公地址")
    with page.expect_response(api("/customers/qixin-lookup")) as lookup:
        button(page, "启信补全").click()
    assert lookup.value.status == 404
    expect(button(page, "启信补全")).to_be_enabled()
    expect(field).to_have_value(name)
    expect(address).to_have_value("手工输入的办公地址")
    expect(page.get_by_placeholder("18位统一社会信用代码，自动查重")).to_be_empty()
    expect(page.get_by_text("已自动填入")).to_have_count(0)
    expect(page.get_by_text("暂无该企业的工商信息")).to_be_visible()
    capture(page, "M05-lookup")
    button(page, "取消").click()
    button(page, "新增客户").click()
    expect(field).to_be_empty()
    field.fill("思乐数据")
    with page.expect_response(api("/customers/qixin-lookup")) as partial:
        button(page, "启信补全").click()
    info = data(partial.value)
    expect(field).to_have_value(info["name"])
    expect(address).to_be_empty()
    expect(page.get_by_placeholder("18位统一社会信用代码，自动查重")).to_be_empty()
    expect(button(page, "保存客户档案")).to_be_disabled()
    capture(page, "M05-cache")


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
    page.locator("tr").get_by_placeholder("姓名", exact=True).fill("演示联系人")
    with page.expect_response(api("/customers", "POST")) as saved:
        button(page, "保存客户档案").click()
    customer_id = data(saved.value)["id"]
    expect(field).to_be_hidden()
    page.reload()
    page.get_by_placeholder("搜企业 / 归属人").fill(name)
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
    page.get_by_placeholder("搜企业 / 归属人").fill(name)
    expect(row).to_be_visible()
    expect(button(row, "360°")).to_have_count(0)
    assert page.evaluate("""async path => (await fetch('/api/v1' + path, {
        headers: {Authorization: 'Bearer ' + localStorage.getItem('zhonganoa_jwt_token')}
    })).status""", path) == 403


def fill_asset(page, customer, sn):
    button(page, "新增资产").click()
    picker = page.get_by_text("所属客户", exact=True).locator("..").get_by_role("combobox")
    picker.fill(customer)
    page.locator(".ant-select-item-option").filter(has_text=customer).first.click()
    page.get_by_placeholder("XSHT-202612-0612").fill("HT-" + sn)
    page.get_by_placeholder("选填合同摘要").fill("合同" + sn)
    page.get_by_placeholder("如：下一代应用防火墙").fill("设备" + sn)
    page.get_by_placeholder("如：AF-2000-FH2130B").fill("Model-17")
    page.get_by_placeholder("输入设备序列号").fill(sn)
    page.get_by_placeholder("留空默认同 SN 码").fill("GW-" + sn)


def test_m06_ledger(page, login, base_url):
    login(page, "admin")
    sn = "S" + uuid4().hex[:10]
    customer = "设备核查" + sn
    create_customer(page, base_url, customer)
    page.goto(base_url + ASSETS)
    fill_asset(page, customer, sn)
    page.get_by_placeholder("填写设备备注").fill("机房" + sn)
    with page.expect_response(api("/assets", "POST")) as saved:
        button(page, "保存入库").click()
    asset = data(saved.value)
    assert asset["productName"] == "设备" + sn
    assert asset["contractName"] == "合同" + sn
    assert asset["remark"] == "机房" + sn
    page.reload()
    for query in (sn, "GW-" + sn):
        page.get_by_placeholder("SN / 客户 / 合同号").fill(query)
        with page.expect_response(api("/assets/sn-lookup")) as lookup:
            button(page, "反查").click()
        assert asset["id"] in str(data(lookup.value))
        expect(page.get_by_text("设备" + sn).first).to_be_visible()
    page.get_by_role("button").filter(has_text="设备" + sn).first.click()
    expect(page.get_by_text("机房" + sn, exact=True)).to_be_visible()
    expect(page.get_by_text("合同" + sn, exact=True)).to_be_visible()
    capture(page, "M06-asset")
    fill_asset(page, customer, sn)
    with page.expect_response(api("/assets", "POST")) as duplicate:
        button(page, "保存入库").click()
    assert duplicate.value.status == 409
    expect(page.get_by_placeholder("输入设备序列号")).to_have_value(sn)
    button(page, "取消").click()


def test_m06_lookup_out_of_order(page, login, base_url):
    login(page, "admin")
    page.goto(base_url + ASSETS)
    query = page.get_by_placeholder("SN / 客户 / 合同号")
    path = "/assets/sn-lookup"
    mask = "**/api/v1" + path + "*"
    first = "A" + uuid4().hex[:8]
    second = "B" + uuid4().hex[:8]
    pending = []
    page.route(mask, lambda route: pending.append(route), times=1)
    query.fill(first)
    with page.expect_request("**/api/v1/assets/sn-lookup*"):
        query.press("Enter")
    query.fill(second)
    with page.expect_response(api(path)) as latest:
        query.press("Enter")
    assert latest.value.status == 404
    message = page.get_by_text(f"未找到匹配「{second}」的设备 SN 或网关 ID")
    expect(message).to_be_visible()
    with page.expect_response(api(path)) as stale:
        pending[0].continue_()
    assert stale.value.status == 404
    stale.value.finished()
    page.wait_for_load_state("networkidle")
    expect(message).to_be_visible(timeout=2000)
    query.fill(first)
    expect(message).to_be_hidden()
    page.route(mask, lambda route: route.abort("failed"), times=1)
    button(page, "反查").click()
    expect(page.get_by_text("反查失败，请重试")).to_be_visible()
    with page.expect_response(api(path)) as retry:
        button(page, "反查").click()
    assert retry.value.status == 404
    expect(page.get_by_text(f"未找到匹配「{first}」的设备 SN 或网关 ID")).to_be_visible()


@pytest.mark.parametrize("kind", ["supplier", "product"])
def test_m06_master(page, login, base_url, kind):
    login(page, "admin")
    code = "G3" + uuid4().hex[:10]
    endpoint = "/master/" + kind + "s"
    page.goto(base_url + "/application/basics/application-list/lx_" + kind + "_info")
    button(page, "新建").click()
    if kind == "supplier":
        fields = {"留空自动生成，如 GYS-801": code, "供应商名称": "供应" + code,
                  "开户行": "隔离测试行", "对公银行账号": "0000000000000000"}
    else:
        fields = {"产品编码": code, "产品名称": "产品" + code, "型号": code,
                  "规格参数": "规格" + code, "标准参考价": "150"}
        page.locator("form select").first.select_option(index=1)
    for label, value in fields.items():
        page.get_by_placeholder(label, exact=True).last.fill(value)
    with page.expect_response(api(endpoint, "POST")) as saved:
        button(page, "保存").click()
    record = data(saved.value)
    assert record["code"] == code
    page.wait_for_load_state("networkidle")
    # Unload the writing document first. Its automatic refetch may otherwise win the response race.
    target_url = page.url
    page.goto("about:blank")
    with page.expect_response(api(endpoint)) as result:
        page.goto(target_url)
    assert record["id"] in str(data(result.value))
    page.get_by_placeholder("搜索列表内容...").fill(code)
    expect(page.locator("tr").filter(has_text=record["name"])).to_be_visible()
    capture(page, "M06-" + kind)
    button(page, "新建").click()
    if kind == "product":
        page.locator("form select").first.select_option(index=1)
    for label, value in fields.items():
        page.get_by_placeholder(label, exact=True).last.fill(value)
    with page.expect_response(api(endpoint, "POST")) as duplicate:
        button(page, "保存").click()
    assert duplicate.value.status == 409
    expect(page.get_by_placeholder(next(iter(fields)), exact=True).last).to_have_value(code)


def new_lead(page, base_url, name):
    page.goto(base_url + LEADS)
    button(page, "新增线索").click()
    page.get_by_placeholder("输入客户全称").fill(name)
    page.get_by_placeholder("如：核心网安全升级").fill("组网" + name)
    page.get_by_placeholder("如：50", exact=True).fill("12.3")
    with page.expect_response(api("/sales/leads", "POST")) as response:
        button(page, "保存入池").click()
    return data(response.value)["id"]


def claim(page, name, lead_id):
    row = page.locator("tr").filter(has_text=name)
    with page.expect_response(api(f"/sales/leads/{lead_id}/claim", "POST")) as result:
        button(row, "认领").click()
    data(result.value)
    page.locator("button:visible").filter(has_text="我的线索").click()
    expect(button(row, "转立项")).to_be_visible()
    return row


def convert(page, row, lead_id, name):
    button(row, "转立项").click()
    page.locator("tr").get_by_placeholder("设备名称").fill("网关" + name)
    page.locator("tr").get_by_placeholder("规格型号").fill("GW19")
    with page.expect_response(api(f"/sales/leads/{lead_id}/convert", "POST")) as converted:
        button(page, "确认立项").click()
    project = data(converted.value)
    assert float(project["expectedAmount"]) == 123000
    expect(button(row, project["projectCode"])).to_be_visible()
    return project


def test_m07_claim_and_convert(page, login, base_url):
    login(page, "admin")
    name = "线索" + uuid4().hex[:10]
    lead_id = new_lead(page, base_url, name)
    stale = page.context.new_page()
    stale.goto(base_url + LEADS)
    second = button(stale.locator("tr").filter(has_text=name), "认领")
    expect(second).to_be_visible()
    row = claim(page, name, lead_id)
    with stale.expect_response(api(f"/sales/leads/{lead_id}/claim", "POST")) as rejected:
        second.click()
    assert rejected.value.status == 409
    expect(second).to_be_hidden()
    stale.locator("button:visible").filter(has_text="我的线索").click()
    button(stale.locator("tr").filter(has_text=name), "转立项").click()
    button(row, "转立项").click()
    button(page, "取消").click()
    project = convert(page, row, lead_id, name)
    with stale.expect_response(api(f"/sales/leads/{lead_id}/convert", "POST")) as repeated:
        button(stale, "确认立项").click()
    assert repeated.value.status == 409
    stale.close()
    with page.expect_response(api("/sales/projects/board")) as board:
        button(row, project["projectCode"]).click()
    assert project["projectId"] in str(data(board.value))
    expect(page.get_by_text(project["projectName"], exact=True).first).to_be_visible()
    capture(page, "M07-board")
    assert project["project"]["items"][0]["productName"] == "网关" + name


def test_m07_reject_out_of_scope_conversion(page, login, base_url):
    login(page, "admin")
    name = "越权核查" + uuid4().hex[:10]
    create_customer(page, base_url, name)
    lead_id = new_lead(page, base_url, name)
    page.context.clear_cookies()
    page.evaluate("localStorage.clear()")
    login(page, "wanghy")
    page.goto(base_url + LEADS)
    row = claim(page, name, lead_id)
    button(row, "转立项").click()
    with page.expect_response(api(f"/sales/leads/{lead_id}/convert", "POST")) as result:
        button(page, "确认立项").click()
    assert result.value.status in (403, 404)
    expect(page.get_by_text("立项失败，请核对客户归属和线索状态")).to_be_visible()
    expect(button(page, "确认立项")).to_be_enabled()
    button(page, "取消").click()
    page.reload()
    page.locator("button:visible").filter(has_text="我的线索").click()
    expect(button(row, "转立项")).to_be_visible()


def new_project(page, login, base_url):
    login(page, "admin")
    name = "联调" + uuid4().hex[:10]
    create_customer(page, base_url, name)
    lead_id = new_lead(page, base_url, name)
    row = claim(page, name, lead_id)
    return convert(page, row, lead_id, name)


def test_m08_analysis_and_retry(page, login, base_url):
    project = new_project(page, login, base_url)
    project_id = project["projectId"]
    path = f"/sales/projects/{project_id}"
    with page.expect_response(api(path + "/analysis")) as initial:
        page.goto(base_url + BOARD + "?open=" + project_id)
    data(initial.value)
    tab = page.get_by_text("项目分析 (", exact=False).first
    tab.click()
    row = page.locator('tr[id^="remote-analysis-row-"]').first
    entry = row.locator("textarea")
    note = "核实关键人" + uuid4().hex[:8]
    entry.fill(note)
    with page.expect_response(api(path + "/analysis", "PUT")) as update:
        entry.press("Tab")
    assert note in str(data(update.value))
    with page.expect_response(api(path + "/analysis", "PUT")) as toggle:
        row.locator('button[aria-label$="是否达成"]').click()
    assert any(x["achieved"] for x in data(toggle.value)["entries"].values())
    with page.expect_response(api(path + "/analysis")) as reread:
        page.reload()
    assert note in str(data(reread.value))
    tab.click()
    expect(entry).to_have_value(note)
    capture(page, "M08-analysis")
    interrupted = "**/api/v1" + path + "/analysis"
    page.route(interrupted, lambda route: route.abort("failed"), times=1)
    entry.fill(note + "重试")
    entry.press("Tab")
    with page.expect_response(api(path + "/analysis", "PUT")) as retried:
        button(page, "重新保存分析").click()
    assert note + "重试" in str(data(retried.value))
    plan = page.locator('tr[id^="remote-analysis-row-"]').filter(has=button(page, "同步至日报")).first
    with page.expect_response(api(path + "/analysis", "PUT")) as written:
        plan.locator("textarea").fill(note + "日报")
        plan.locator("textarea").press("Tab")
    data(written.value)
    with page.expect_response(api(path + "/sync-daily-report", "POST")) as daily:
        button(plan, "同步至日报").click()
    assert data(daily.value)["planText"] == note + "日报"
    with page.expect_response(api(path + "/attachments", "POST")) as unavailable:
        page.get_by_label("上传分析附件").set_input_files({
            "name": "isolated.txt", "mimeType": "text/plain", "buffer": b"isolated example"
        })
    assert unavailable.value.status == 500
    expect(page.get_by_text("附件未上传，请检查文件或存储设置")).to_be_visible()
    expect(page.get_by_text("已上传「isolated.txt」")).to_have_count(0)


def test_m08_project_records(page, login, base_url):
    pid = new_project(page, login, base_url)["projectId"]
    path = f"/sales/projects/{pid}"
    page.goto(base_url + BOARD + "?open=" + pid)
    tag = uuid4().hex[:6]
    fields = [("请输入项目背景", "background"), ("请输入项目风险", "riskDetail"),
              ("请输入策略", "strategyPlan"), ("请输入下一步计划", "nextPlan")]
    page.route("**/api/v1" + path, lambda route: route.abort("failed"), times=1)
    background = page.get_by_placeholder(fields[0][0], exact=True)
    background.fill(tag)
    background.press("Tab")
    with page.expect_response(api(path, "PATCH")) as retried:
        button(page, "重新保存项目信息").click()
    assert data(retried.value)["background"] == tag
    for placeholder, key in fields[1:]:
        field = page.get_by_placeholder(placeholder, exact=True)
        field.fill(key + tag)
        with page.expect_response(api(path, "PATCH")) as saved:
            field.press("Tab")
        assert data(saved.value)[key] == key + tag
    button(page, "新增跟踪").last.click()
    page.get_by_placeholder("记录本次客户沟通结论与关键反馈...").fill("跟踪" + tag)
    # 先核实保存触发的日报更新，再单独核实刷新后的回读，避免混用两个页面的响应。
    with page.expect_response(api(path + "/daily-reports")) as synced:
        with page.expect_response(api(path + "/follow-logs", "POST")) as follow:
            button(page, "保存跟踪记录").click()
    assert data(follow.value)["syncDailyReport"] is True
    assert any(row["plan"] == "nextPlan" + tag for row in data(synced.value))
    with page.expect_response(api(path + "/daily-reports")) as reports:
        page.reload()
    assert any(row["plan"] == "nextPlan" + tag for row in data(reports.value))
    expect(background).to_have_value(tag)
    for placeholder, key in fields[1:]:
        expect(page.get_by_placeholder(placeholder, exact=True)).to_have_value(key + tag)
    expect(page.locator("tr").get_by_text("跟踪" + tag, exact=True)).to_be_visible()
    page.get_by_text("作为丢单结束", exact=True).click()
    page.get_by_placeholder("请输入赢单关键经验或丢单复盘说明...").fill(tag)
    page.route("**/api/v1" + path + "/closing-summary", lambda route: route.abort("failed"), times=1)
    button(page, "保存结项总结").click()
    expect(page.get_by_text("结项信息未保存，请核对后重试")).to_be_visible()
    with page.expect_response(api(path + "/closing-summary", "POST")) as closed:
        button(page, "保存结项总结").click()
    assert data(closed.value)["resultType"] == "lost"
    page.reload()
    expect(page.get_by_placeholder("请输入赢单关键经验或丢单复盘说明...")).to_have_value(tag)
    expect(button(page, "已归档").last).to_be_disabled()


def test_m08_pause_and_resume(page, login, base_url):
    project = new_project(page, login, base_url)
    project_id = project["projectId"]
    path = f"/sales/projects/{project_id}"
    page.goto(base_url + BOARD + "?open=" + project_id)
    with page.expect_response(api(path + "/advance-stage", "POST")) as denied:
        page.get_by_role("button", name="推进至").first.click()
    assert denied.value.status in (400, 409, 422)
    button(page, "跟进中").last.click()
    with page.expect_response(api(path + "/stage-switch", "POST")) as paused:
        button(page, "确认暂停").click()
    assert data(paused.value)["active"] is False
    with page.expect_response(api("/sales/projects/board")) as board:
        page.reload()
    rows = data(board.value)["pools"]["controllable"]["rows"]
    assert next(p for p in rows if p["id"] == project_id)["stageActive"] is False
    expect(button(page, "已暂停")).to_be_visible(timeout=12000)
    expect(page.get_by_role("button", name="推进至")).to_have_count(0)
    expect(page.get_by_text("项目已归档锁定", exact=True)).to_have_count(0)
    capture(page, "M08-pause")
    with page.expect_response(api(path + "/stage-switch", "POST")) as resumed:
        button(page, "已暂停").click()
    assert data(resumed.value)["active"] is True
    expect(page.get_by_role("button", name="推进至").first).to_be_visible()


def test_m09_quote(page, login, base_url):
    project = new_project(page, login, base_url)
    project_id = project["projectId"]
    path = "/sales/price-approvals"
    page.wait_for_load_state("networkidle")
    with page.expect_response(api("/sales/projects/board")) as projects:
        page.goto(base_url + PRICE)
    assert project_id in str(data(projects.value))
    button(page, "发起审批").click()
    picker = page.locator(".ant-select").filter(has=page.get_by_label("关联销售项目")).first
    picker.click()
    page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter(has_text=project["name"]).first.click()
    cost = page.locator("tr").get_by_label("含税采购单价").first
    expect(cost).to_have_value("")
    button(page, "提交价格审批").click()
    expect(page.get_by_text("请填写各项采购单价")).to_be_visible()
    cost.fill("82000.25")
    reason = "隔离询价" + uuid4().hex[:8]
    title = "报价" + reason
    terms = {"title": title, "businessType": "过单", "serviceType": "原厂服务",
             "applyReason": reason, "salesPaymentCycle": "验收后45天"}
    page.get_by_label("报价标题").fill(title)
    page.get_by_role("radiogroup", name="业务类型").get_by_role("radio", name="过单").click()
    page.locator(".ant-select").filter(has=page.get_by_label("服务类型")).first.click()
    page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter(has_text="原厂服务").first.click()
    page.get_by_label("对客收款账期").fill(terms["salesPaymentCycle"])
    page.get_by_placeholder("填写特价背景、竞争态势或付款条款说明（选填）").fill(reason)
    button(page, "新增明细行").click()
    gift = page.locator("tr").filter(has=button(page, "赠送")).last
    gift.get_by_placeholder("产品名称").fill("赠送模块")
    gift.get_by_placeholder("型号").fill("DEMO-GIFT")
    gift.locator('input[type="number"]').last.fill("37.45")
    button(gift, "赠送").click()
    # 页面隔离实例不接对象存储，附件失败时不得发起审批或清空用户输入。
    button(page, "添加采购付款明细").click()
    page.get_by_label("供应商", exact=True).fill("批文回归")
    page.get_by_label("采购金额", exact=True).fill("82037.70")
    page.get_by_label("采购折扣", exact=True).fill("80")
    page.get_by_label("原厂批文扫描件").set_input_files({
        "name": "voucher.png", "mimeType": "image/png",
        "buffer": b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=")
    })
    with page.expect_response(api(path, "POST")) as failed:
        button(page, "提交价格审批").click()
    assert failed.value.status == 500
    assert "multipart/form-data" in failed.value.request.headers["content-type"]
    expect(page.get_by_text("批文未上传，请检查存储设置", exact=True).first).to_be_visible()
    expect(page.get_by_text("voucher.png", exact=True)).to_be_visible()
    expect(page.get_by_label("报价标题")).to_have_value(title)
    button(page, "移除采购付款明细").click()
    with page.expect_response(api(path, "POST")) as saved:
        button(page, "提交价格审批").click()
    quote = data(saved.value)
    for key, value in terms.items():
        assert saved.value.request.post_data_json[key] == value
        assert quote[key] == value
    assert float(quote["salesTotal"]) == 123000
    assert float(quote["purchaseCost"]) == 82037.70
    assert float(quote["netMargin"]) == 40962.30
    assert not quote.get("payments")
    assert round(float(quote["purchaseCost"]) - float(quote["items"][0]["purchaseUnitPrice"]), 2) == 37.45
    # Unload the writing document first. Its automatic refetch may otherwise win the response race.
    target_url = page.url
    page.goto("about:blank")
    with page.expect_response(api(path)) as refreshed:
        page.goto(target_url)
    assert quote["id"] in str(data(refreshed.value))
    page.get_by_placeholder("搜索编号、项目或客户").fill(quote["approvalNo"])
    row = page.locator("tr").filter(has_text=quote["title"])
    with page.expect_response(api(path + "/" + quote["id"])) as opened:
        row.first.click()
    detail = data(opened.value)
    drawer = page.get_by_role("dialog", name=title)
    for key, value in terms.items():
        assert detail[key] == value
        scope = row if key == "businessType" else drawer
        expect(scope.get_by_text(value, exact=True).filter(visible=True).first).to_be_visible()
    expect(page.get_by_text(reason, exact=True)).to_be_visible()
    expect(drawer.get_by_text("¥37.45", exact=True).filter(visible=True).first).to_be_visible()
    expect(page.get_by_text("赠品 1 项 · 成本 ¥37.45")).to_be_visible()
    expect(page.get_by_text("暂无采购付款明细")).to_be_visible()
    expect(page.get_by_text("货到 15 天电汇")).to_have_count(0)
    capture(page, "M09-price")


def test_m09_project_quote(page, login, base_url):
    project = new_project(page, login, base_url)
    pid = project["projectId"]
    path = "/sales/price-approvals"
    page.goto(base_url + BOARD + "?open=" + pid)
    latest = path + f"/project/{pid}/latest"
    with page.expect_response(api(latest)) as empty:
        button(page, "同步报价单价格").click()
    assert not data(empty.value)
    expect(page.get_by_text("暂无可同步的报价单")).to_be_visible()
    button(page, "发起报价 / 价审").click()
    page.get_by_label("报价标题").fill("已取消的报价")
    button(page, "取消").last.click()
    button(page, "发起报价 / 价审").click()
    expect(page.get_by_label("报价标题")).not_to_have_value("已取消的报价")
    title = "项目报价" + uuid4().hex[:8]
    page.get_by_label("报价标题").fill(title)
    cost = page.locator("tr").get_by_label("采购成本", exact=True).first
    expect(cost).to_have_value("")
    expect(page.get_by_text("请填写每项含税采购单价以核算毛利").first).to_be_visible()
    cost.fill("70000")
    page.get_by_role("radiogroup", name="业务类型").get_by_role("radio", name="过单").click()
    page.locator(".ant-select").filter(has=page.get_by_label("服务类型")).first.click()
    page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter(has_text="无服务").first.click()
    page.get_by_label("对客收款账期").fill("月结60天")
    page.get_by_placeholder("填写特价背景或商务条款说明（选填）").fill("项目首次报价")
    with page.expect_response(api(path, "POST")) as saved:
        button(page, "提交价格审批").click()
    price = data(saved.value)
    assert price["title"] == title
    assert price["businessType"] == "过单" and price["serviceType"] == "无服务"
    assert price["applyReason"] == "项目首次报价" and price["salesPaymentCycle"] == "月结60天"
    page.reload()
    expect(page.locator("tr").get_by_text(title, exact=True)).to_be_visible(timeout=12000)
    with page.expect_response(api(latest)) as quote, page.expect_response(
        api(f"/sales/projects/{pid}/sync-quotation", "POST")
    ) as synced:
        button(page, "同步报价单价格").click()
    assert data(quote.value)["id"] == price["id"]
    assert synced.value.request.post_data_json["quotationId"] == price["id"]
    assert data(synced.value)["syncedAmountYuan"] == price["salesTotal"]
    page.locator("tr").get_by_text(title, exact=True).scroll_into_view_if_needed()
    capture(page, "M09-project")


def test_m08_config(page, login, base_url):
    login(page, "admin")
    path = "/sales/methodology/config"
    settings = base_url + "/admin/system/sales-methodology"
    with page.expect_response(api(path)) as initial:
        page.goto(settings)
    config = data(initial.value)
    current = config["stages"][0]["title"]
    stage = page.get_by_text("阶段名称", exact=True).locator("..").locator("input")
    expect(stage).to_have_value(current)
    page.get_by_role("button", name="合同签约").last.click()
    expect(stage).to_be_disabled()
    expect(stage).to_have_value("合同签约")
    page.get_by_role("button", name=current).last.click()
    updated = "核实需求" + uuid4().hex[:4]
    stage.fill(updated)
    with page.expect_response(api(path, "PUT")) as saved:
        button(page, "保存并生效").click()
    assert data(saved.value)["stages"][0]["title"] == updated
    try:
        page.evaluate("localStorage.removeItem('zhonganoa_sales_methodology_v1')")
        with page.expect_response(api(path)) as loaded:
            page.goto(base_url + BOARD)
        assert data(loaded.value)["stages"][0]["title"] == updated
        expect(page.get_by_text(updated, exact=False).first).to_be_visible()
        capture(page, "M08-method")
    finally:
        with page.expect_response(api(path)):
            page.goto(settings)
        expect(stage).to_have_value(updated)
        stage.fill(current)
        with page.expect_response(api(path, "PUT")) as reverted:
            button(page, "保存并生效").click()
        assert data(reverted.value)["stages"][0]["title"] == current


def test_m07_amount_and_recovery(page, login, base_url):
    login(page, "admin")
    page.goto(base_url + LEADS)
    button(page, "新增线索").click()
    name = "金额" + uuid4().hex[:8]
    customer = page.get_by_placeholder("输入客户全称")
    customer.fill("  ")
    save = button(page, "保存入池")
    expect(save).to_be_disabled()
    customer.fill(name)
    amount = page.get_by_placeholder("如：50", exact=True)
    amount.fill("999999999999")
    save.click()
    expect(page.get_by_text("请核对预估金额")).to_be_visible()
    amount.fill("12.300025")
    page.route("**/api/v1/sales/leads", lambda route: route.abort("failed"), times=1)
    save.click()
    expect(page.get_by_text("线索未保存，请核对后重试")).to_be_visible()
    expect(customer).to_have_value(name)
    expect(amount).to_have_value("12.300025")
    with page.expect_response(api("/sales/leads", "POST")) as saved:
        save.click()
    lead = data(saved.value)
    assert float(lead["estimatedAmount"]) == 123000.25
    row = claim(page, name, lead["id"])
    button(row, "转立项").click()
    expect(page.locator('tr input[step="0.01"]:visible').first).to_have_value("123000.25")


def test_m07_zero_budget(page, login, base_url):
    login(page, "admin")
    page.goto(base_url + LEADS)
    button(page, "新增线索").click()
    name = "预算待定" + uuid4().hex[:8]
    page.get_by_placeholder("输入客户全称").fill(name)
    page.get_by_placeholder("如：50", exact=True).fill("0")
    with page.expect_response(api("/sales/leads", "POST")) as saved:
        button(page, "保存入池").click()
    lead = data(saved.value)
    assert float(lead["estimatedAmount"]) == 0
    row = claim(page, name, lead["id"])
    button(row, "转立项").click()
    price = page.locator('tr input[step="0.01"]:visible').first
    expect(price).to_have_value("0", timeout=3000)
    button(page, "确认立项").click()
    expect(page.get_by_text("请完善预估设备金额或预签总额")).to_be_visible()


def test_m07_comment_and_return(page, login, base_url):
    login(page, "admin")
    name = "退回" + uuid4().hex[:8]
    lead = new_lead(page, base_url, name)
    row = claim(page, name, lead)
    comments = row.get_by_title("查看与添加跟进评论")
    comments.click()
    send = button(page, "发送跟进")
    expect(send).to_be_disabled()
    note = "复查" + name
    page.get_by_placeholder("记录拜访进展、需求变化或下一步计划...").fill(note)
    with page.expect_response(api(f"/sales/leads/{lead}/comments", "POST")) as saved:
        send.click()
    assert note in str(data(saved.value))
    expect(page.get_by_text(note, exact=True).first).to_be_visible()
    button(page, "关闭弹窗").click()
    button(row, "退回公海").click()
    button(page, "取消").click()
    expect(button(row, "转立项")).to_be_visible()
    button(row, "退回公海").click()
    with page.expect_response(api(f"/sales/leads/{lead}/return", "POST")) as returned:
        button(page, "确认退回公海").click()
    data(returned.value)
    expect(row).to_be_hidden()
    page.locator("button:visible").filter(has_text="公海待认领").click()
    comments.click()
    expect(page.get_by_text("暂无跟进记录")).to_be_visible()
    button(page, "关闭弹窗").click()
    page.reload()
    claim(page, name, lead)
    comments.click()
    expect(page.get_by_text(note, exact=True)).to_be_visible()
    page.reload()
    page.locator("button:visible").filter(has_text="我的线索").click()
    comments.click()
    expect(page.get_by_text(note, exact=True)).to_have_count(1)


def test_m07_cancel_draft(page, login, base_url):
    login(page, "admin")
    second = "第二条" + uuid4().hex[:8]
    claim(page, second, new_lead(page, base_url, second))
    name = "取消" + uuid4().hex[:8]
    lead = new_lead(page, base_url, name)
    row = claim(page, name, lead)
    row.get_by_title("查看与添加跟进评论").click()
    comment = page.get_by_placeholder("记录拜访进展、需求变化或下一步计划...")
    comment.fill("只属于" + name)
    button(page, "关闭弹窗").click()
    other = page.locator("tr").filter(has_text=second).get_by_title("查看与添加跟进评论")
    other.click()
    expect(comment).to_be_empty(timeout=3000)
    button(page, "关闭弹窗").click()
    button(page, "新增线索").click()
    customer = page.get_by_placeholder("输入客户全称")
    customer.fill(name)
    button(page, "取消").click()
    button(page, "新增线索").click()
    expect(customer).to_be_empty()


def test_m05_operations_and_handover(page, login, base_url):
    login(page, "admin")
    name = "移交" + uuid4().hex[:8]
    cid = create_customer(page, base_url, name)["id"]
    page.goto(base_url + "/application/basics/CustomerOperationManage")
    search = page.get_by_placeholder("搜客户 / 负责人").last
    row = page.locator("tr").filter(has_text=name)
    search.fill(name + "无匹配")
    expect(row).to_have_count(0)
    search.fill(name)
    for label in ("3年产值", "目标", "计划", "全景", "综合"):
        button(page, label).last.click()
        expect(row).to_be_visible()
        expect(row).not_to_contain_text("NaN")
    with page.expect_response(api(f"/customers/{cid}/360")) as detail:
        row.click()
    data(detail.value)
    expect(page.get_by_text("联系人与决策树", exact=False).first).to_be_visible()
    page.goto(base_url + ARCHIVE)
    page.get_by_placeholder("搜企业 / 归属人").fill(name)
    button(row, "交接").click()
    confirm = button(page, "确认交接（1 家）")
    confirm.click()
    expect(page.get_by_text("请选择接收销售")).to_be_visible()
    button(page, "取消").click()
    button(row, "交接").click()
    dialog = page.get_by_role("dialog", name="客户交接工作台")
    dialog.get_by_role("combobox").first.click()
    page.locator(".ant-select-item-option:visible:not(.ant-select-item-option-disabled)").first.click()
    with page.expect_response(api("/customers/transfer", "POST")) as saved:
        confirm.click()
    transfer = data(saved.value)
    assert transfer["customerIds"] == [cid] and transfer["transferredCount"] == 1
    expect(dialog).to_be_hidden()
    page.goto("about:blank")
    with page.expect_response(api("/customers/transfers")) as logs:
        page.goto(base_url + ARCHIVE)
    receipt, = [r for r in data(logs.value) if r["customerId"] == cid]
    assert receipt["toOwner"] == transfer["toOwner"] != receipt["fromOwner"]
    page.get_by_placeholder("搜企业 / 归属人").fill(name)
    expect(row).to_contain_text(receipt["toOwner"])
    capture(page, "M05-transfer")


def test_m05_sea_policy(page, login, base_url):
    login(page, "admin")
    with page.expect_response(api("/customers/public-sea")) as listing:
        page.goto(base_url + ARCHIVE)
    assert isinstance(data(listing.value), list)
    page.get_by_text("公海池", exact=True).last.click()
    path = "/admin/crm/public-sea-policies"
    with page.expect_response(api(path)) as before:
        button(page, "回收规则").click()
    policies = data(before.value)
    assert policies
    dialog = page.get_by_role("dialog", name="公海回收规则")
    if not any(r["enabled"] for r in policies):
        dialog.get_by_role("switch").first.click()
    days = dialog.get_by_label("未跟进回收").first
    warn = dialog.get_by_label("提前提醒").first
    warn.fill(days.input_value())
    button(dialog, "保存规则").click()
    expect(page.get_by_text("请填写有效天数，提前提醒须早于回收日")).to_be_visible()
    button(dialog, "关闭弹窗").click()
    with page.expect_response(api(path)) as after:
        button(page, "回收规则").click()
    assert data(after.value) == policies


def test_m06_channels_disabled(page, login, base_url):
    login(page, "admin")
    for route in ("basics/channelManage", "operation/channelOperation", "analysis/channelAnalytics"):
        page.goto(base_url + "/application/" + route)
        expect(page.get_by_text("在当前版本未启用", exact=False).first).to_be_visible()
        expect(page.locator(f'a[href="/application/{route}"]')).to_have_count(0)
        expect(button(page, "新增渠道")).to_have_count(0)


def test_m08_sales_insights(page, login, base_url):
    project = new_project(page, login, base_url)
    with page.expect_response(api("/sales/funnel")) as result:
        page.goto(base_url + "/application/sales/projectTargetStep")
    funnel = data(result.value)
    stages = funnel["stages"]
    assert [s["stage"] for s in stages] == ["1-1", "2-1", "2-2", "3-1", "3-2", "3-3", "4-1"]
    assert sum(s["count"] for s in stages) == funnel["totalCount"] > 0
    assert sum(float(s["amount"]) for s in stages) == pytest.approx(float(funnel["totalAmount"]))
    assert sum(float(s["weightedAmount"]) for s in stages) == pytest.approx(float(funnel["totalWeightedAmount"]))
    expect(page.get_by_text("七步阶段转化漏斗")).to_be_visible()
    expect(page.locator("body")).not_to_contain_text("NaN")
    capture(page, "M08-funnel")
    with page.expect_response(api("/sales/warnings")) as warning:
        page.goto(base_url + "/application/sales/productDistributionWarn")
    info = data(warning.value)
    ids = [p["id"] for p in info["meeting14"] + info["platform30"]]
    assert len(ids) == len(set(ids)) and project["projectId"] not in ids
    assert info["brandDistribution"]
    expect(page.get_by_text("阶段停滞预警")).to_be_visible()
    expect(page.get_by_text("产品系列分布")).to_be_visible()
    expect(page.locator("body")).not_to_contain_text("NaN")
    capture(page, "M08-warning")
    with page.expect_response(api("/sales/projects/board")) as board:
        page.locator("td.cursor-pointer:visible").first.click()
    data(board.value)
    assert BOARD + "?brand=" in page.url


def test_m09_contract_gate(page, login, base_url):
    project = new_project(page, login, base_url)
    pid = project["projectId"]
    path = f"/sales/projects/{pid}"
    with page.expect_response(api("/sales/methodology/config")) as settings:
        page.goto(base_url + BOARD + "?open=" + pid)
    stages = data(settings.value)["stages"]
    assert len(stages) == 7
    button(page, "发起报价 / 价审").click()
    page.locator("tr").get_by_label("采购成本", exact=True).first.fill("122000")
    with page.expect_response(api("/sales/price-approvals", "POST")) as created:
        button(page, "提交价格审批").click()
    quote = data(created.value)
    assert quote["belowRedline"]
    advance = page.get_by_role("button", name="推进至").first
    for i, stage in enumerate(stages[:6]):
        for index, check in enumerate(stage["checkpoints"]):
            if check["required"]:
                with page.expect_response(api(path + "/checkpoints", "PUT")) as written:
                    button(page, "是").nth(index).click()
                record = data(written.value)
                assert record["checkpointId"] == check["id"] and record["passed"]
        with page.expect_response(api(path + "/advance-stage", "POST")) as result:
            advance.click()
        if i < 5:
            assert data(result.value)["stage"] == stages[i + 1]["stageKey"]
        else:
            assert result.value.status == 400
    page.reload()
    expect(advance).to_contain_text("合同签约")
    button(page, "销售合同").click()
    button(page, "发起合同审批").click()
    dialog = page.get_by_role("dialog", name="发起合同审批")
    submit = button(dialog, "提交审批")
    expect(submit).to_be_disabled()
    days = dialog.get_by_label("账期（天）")
    days.fill("-1")
    expect(submit).to_be_disabled()
    days.fill("30")
    with page.expect_response(api(path + "/sales-contract", "POST")) as denied:
        submit.click()
    assert denied.value.status == 400
    expect(days).to_have_value("30")
    expect(page.get_by_text("合同未提交，请核对客户、金额和审批状态")).to_be_visible()
    button(dialog, "关闭弹窗").click()
    expect(page.get_by_text("暂无关联销售合同")).to_be_visible()
    capture(page, "M09-contract")
    approve_by_inbox(page, login, base_url, quote["workflowId"], ["admin", "chenzy", "admin", "chenzy"])
    page.goto(base_url + BOARD + "?open=" + pid)
    with page.expect_response(api(path + "/sync-quotation", "POST")) as synced:
        button(page, "同步报价单价格").click()
    assert data(synced.value)["quotationId"] == quote["id"]
    button(page, "销售合同").click()
    button(page, "发起合同审批").click()
    title = "签约交接" + uuid4().hex[:8]
    dialog.get_by_label("合同名称").fill(title)
    days.fill("30")
    with page.expect_response(api(path + "/sales-contract", "POST")) as sent:
        submit.click()
    contract = data(sent.value)
    assert contract["relatedBizType"] == "salesContract" and contract["relatedBizId"]
    assert float(contract["amount"]) == float(quote["salesTotal"])
    expect(page.locator("tr").filter(has_text=title)).to_have_count(1)
    expect(button(page, "发起合同审批")).to_have_count(0)
    with page.expect_response(api(path + "/advance-stage", "POST")) as blocked:
        advance.click()
    assert blocked.value.status == 400
    approve_by_inbox(page, login, base_url, contract["id"], ["admin", "wusq", "chenzy", "wusq"])
    page.goto(base_url + BOARD + "?open=" + pid)
    with page.expect_response(api(path + "/advance-stage", "POST")) as unsigned:
        advance.click()
    assert unsigned.value.status == 400
    expect(advance).to_contain_text("合同签约")
    button(page, "销售合同").click()
    expect(page.locator("tr").filter(has_text=title)).to_have_count(1)
    capture(page, "M09-unsigned")



def approve_by_inbox(page, login, base_url, instance_id, approvers):
    def inbox(response):
        return "/workflows/tasks?mode=todo&" in response.url and "pageSize=200" in response.url

    completed = set()
    for step, username in enumerate(approvers, 1):
        page.context.clear_cookies()
        page.evaluate("localStorage.clear()")
        login(page, username)
        with page.expect_response(inbox) as result:
            page.goto(base_url + "/workflow-center/my-unfinished-workitem")
        task, = [t for t in data(result.value)["items"] if t["instanceId"] == instance_id]
        assert task["id"] not in completed
        title = task["title"]
        page.get_by_placeholder("搜索标题、单号或客户").fill(title)
        row = page.locator("tr").filter(has_text=title)
        details = []
        def observe_price(response):
            if "/sales/price-approvals/" in response.url and response.request.method == "GET":
                details.append(response)
        page.on("response", observe_price)
        with page.expect_response(api("/workflows/instances/" + instance_id)) as detail:
            button(row, "审批").click()
        info = data(detail.value)
        assert info["instance"]["id"] == instance_id
        current, = [t for t in info["tasks"] if t["id"] == task["id"]]
        assert current["state"] == "PENDING"
        approve = button(page, "同意")
        expect(approve).to_be_enabled()
        page.remove_listener("response", observe_price)
        if info["instance"]["relatedBizType"] == "priceApproval":
            approval = data(details[-1])
            assert approval["workflowId"] == instance_id
            assert approval["id"] == info["instance"]["relatedBizId"]
            assert approval["pendingTaskId"] == task["id"]
        with page.expect_response(inbox) as refreshed:
            with page.expect_response(api("/workflows/tasks/" + task["id"] + "/action", "POST")) as approved:
                approve.click()
        data(approved.value)
        completed.add(task["id"])
        # 审批人可能同时是下一节点的会签人，单据标题相同，任务编号不同。
        remaining = [t for t in data(refreshed.value)["items"] if t["instanceId"] == instance_id]
        assert all(t["id"] not in completed and t["nodeIndex"] > task["nodeIndex"] for t in remaining)
        assert len(remaining) <= 1
        expect(row).to_have_count(len(remaining))
        if remaining:
            expect(row).to_contain_text(remaining[0]["nodeName"])
        if step == len(approvers) and info["instance"]["relatedBizType"] == "priceApproval":
            # 跨部门会签结束后恢复原可见范围。
            assert page.evaluate("""async path => (await fetch('/api/v1' + path, {
                headers: {Authorization: 'Bearer ' + localStorage.getItem('zhonganoa_jwt_token')}
            })).status""", "/sales/price-approvals/" + approval["id"]) == 404
    page.context.clear_cookies()
    page.evaluate("localStorage.clear()")
    login(page, "admin")


def test_m07_direct_project_and_strategy(page, login, base_url):
    login(page, "admin")
    tag = uuid4().hex[:8]
    name = "直签客户" + tag
    customer = create_customer(page, base_url, name)
    page.goto(base_url + BOARD)
    button(page, "新建项目").click()
    page.locator(".ant-select").filter(has=page.get_by_label("客户名称")).first.click()
    page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter(has_text=name).first.click()
    title = "联合组网" + tag
    page.get_by_placeholder("选客户后自动生成标准命名").fill(title)
    button(page, "提交立项").click()
    expect(page.get_by_text("请选择项目风险类型", exact=True).first).to_be_visible()
    page.locator(".ant-select").filter(has=page.get_by_label("风险类型")).first.click()
    page.locator(".ant-select-dropdown:visible .ant-select-item-option").first.click()
    button(page, "新增设备行").click()
    for i, (qty, price) in enumerate([("3", "12000.01"), ("2", "380.35")]):
        row = page.locator("tr").filter(has=page.get_by_placeholder("输入产品名称")).nth(i)
        row.get_by_placeholder("输入产品名称").fill(f"节点{i}")
        row.get_by_placeholder("型号", exact=True).fill(f"GW-{i}")
        row.locator('input[min="1"]').fill(qty)
        row.locator('input[step="0.01"]').fill(price)
    with page.expect_response(api("/sales/projects", "POST")) as created:
        button(page, "提交立项").click()
    project = data(created.value)
    assert project["customerId"] == customer["id"] and project["name"] == title
    assert float(project["expectedAmount"]) == 36760.73
    expect(button(page, "提交立项")).to_be_hidden()
    page.goto(base_url + BOARD + "?q=" + tag)
    pool = page.get_by_role("button", name="可控项目").last
    pool.click()
    row = page.locator("tr:visible").filter(has_text=title)
    edit = row.locator("button[title]").filter(has_text="下一步")
    edit.click()
    strategy = page.get_by_placeholder("填写打单关键突破点、商务策略或风险化解方案...").filter(visible=True)
    strategy.fill("不保留的方案")
    strategy.press("Escape")
    edit.click()
    expect(strategy).not_to_have_value("不保留的方案")
    strategy.fill("技术确认" + tag)
    plan = page.get_by_placeholder("填写本周具体跟进动作与预计达成节点...").filter(visible=True)
    plan.fill("周三交流" + tag)
    with page.expect_response(api("/sales/projects/" + project["id"], "PATCH")) as updated:
        button(page, "保存更新").click()
    assert data(updated.value)["nextPlan"] == "周三交流" + tag
    page.reload()
    pool.click()
    expect(row).to_contain_text("技术确认" + tag)
    expect(row).to_contain_text("周三交流" + tag)
    capture(page, "M07-direct")


def test_m07_manual_amount_after_removing_device(page, login, base_url):
    login(page, "admin")
    name = "待选型" + uuid4().hex[:8]
    lead = new_lead(page, base_url, name)
    row = claim(page, name, lead)
    button(row, "转立项").click()
    page.locator("tr").get_by_title("删除设备行").click()
    amount = page.get_by_text("预签金额（元）", exact=True).locator("..").locator("input")
    amount.fill("80000.05")
    with page.expect_response(api(f"/sales/leads/{lead}/convert", "POST")) as saved:
        button(page, "确认立项").click()
    project = data(saved.value)
    assert float(project["expectedAmount"]) == 80000.05
    with page.expect_response(api("/sales/projects/board")) as board:
        button(row, project["projectCode"]).click()
    item, = [p for p in data(board.value)["pools"]["controllable"]["rows"] if p["id"] == project["projectId"]]
    assert float(item["expectedAmount"]) == 80000.05
