"""M15 / M16. Run only against the group's disposable database."""

import os
import re
from pathlib import Path
from uuid import uuid4

from playwright.sync_api import expect


def capture(page, name):
    if directory := os.getenv("OA_EVIDENCE_DIR"):
        page.screenshot(path=Path(directory) / f"{name}.png", animations="disabled")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")


def data(response):
    assert response.ok and response.json()["code"] == 0
    return response.json()["data"]


def open_hr(page, base_url, view):
    page.goto("about:blank")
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


def open_ai(page, base_url, agent="agent-personal"):
    with page.expect_response("**/api/v1/ai/agents") as event:
        page.goto(f"{base_url}/application/synergy/aiAssistant?agent={agent}")
    agents = data(event.value)
    assert any(a["id"] == agent and a["enabled"] for a in agents)
    box = page.locator("form textarea")
    expect(box).to_be_visible()
    return box


def ask(page, box, question):
    box.fill(question)
    with page.expect_response("**/api/v1/ai/chat") as event:
        box.press("Enter")
    return event.value


def test_m16_privacy_and_todo(page, login, base_url):
    login(page, "wanghy")
    box = open_ai(page, base_url)
    expect(page.get_by_text("自定义知识", exact=True)).to_have_count(0)
    box.fill("   ")
    expect(page.locator('form button[type="submit"]')).to_be_disabled()
    deny = ask(page, box, "公司谁工资最高？")
    assert deny.status == 403 and deny.json()["code"] == 40301
    expect(page.get_by_text("权限访问受限", exact=True)).to_be_visible()
    reply = data(ask(page, box, "我今天有哪些待办审批？"))
    if reply["mode"] == "live_todo":
        expect(page.get_by_text(reply["answer"], exact=True)).to_be_visible()
    else:
        assert reply["sources"]
        expect(page.get_by_text("来源 · " + reply["sources"][0]["title"], exact=True)).to_be_visible()
    expect(page.get_by_text("立即展开", exact=True)).to_have_count(0)
    capture(page, "m16-privacy-todo")


def test_m16_knowledge_source(page, login, base_url):
    login(page, "chenzy")
    box = open_ai(page, base_url, "agent-hr-admin")
    expect(page.get_by_role("button", name="转正申请暂未开通")).to_be_disabled()
    page.get_by_text("制度词条", exact=True).click()
    expect(page.get_by_placeholder("检索本助理制度词条...")).to_be_visible()
    expect(page.get_by_text("维护 / 新增本部门制度")).to_have_count(0)
    reply = data(ask(page, box, "合同用印、公章借用与固定资产申领"))
    assert reply["sources"] and reply["answer"] == reply["sources"][0]["content"]
    expect(page.get_by_text("来源 · " + reply["sources"][0]["title"], exact=True)).to_be_visible()
    expect(page.get_by_text("立即展开", exact=True)).to_have_count(0)
    capture(page, "m16-knowledge")
    page.get_by_text("新对话", exact=True).click()
    expect(page.get_by_text("来源 · " + reply["sources"][0]["title"], exact=True)).to_have_count(0)


def test_m16_chat_retry(page, login, base_url):
    login(page, "admin")
    box = open_ai(page, base_url)
    question = "我有哪些待办审批？"
    page.route("**/api/v1/ai/chat", lambda route: route.abort("internetdisconnected"), times=1)
    box.fill(question)
    box.press("Enter")
    expect(box).to_have_value(question)
    expect(page.get_by_text("发送失败，请重试", exact=True)).to_be_visible()
    expect(page.get_by_title("复制回答")).to_have_count(0)
    with page.expect_response("**/api/v1/ai/chat") as event:
        box.press("Enter")
    reply = data(event.value)
    expect(page.get_by_text(reply["answer"], exact=True)).to_be_visible()
    expect(page.locator(".justify-end > .whitespace-pre-wrap").filter(has_text=question)).to_have_count(1)
    assert reply["mode"] == "live_todo"
    capture(page, "m16-retry")
    page.get_by_text("查看待办", exact=True).last.click()
    page.wait_for_url("**" + reply["actions"][0]["target"])


def test_m16_model_unconfigured(page, login, base_url):
    login(page, "admin")
    open_ai(page, base_url)
    page.route("**/api/v1/ai/llm-config", lambda route: route.abort("internetdisconnected"))
    page.get_by_text("自定义知识", exact=True).click()
    expect(page.get_by_text("配置加载失败")).to_be_visible()
    expect(page.get_by_role("button", name="保存并生效")).to_have_count(0)
    page.unroute("**/api/v1/ai/llm-config")
    with page.expect_response("**/api/v1/ai/llm-config") as event:
        page.get_by_role("button", name="重新加载").click()
    config = data(event.value)
    assert config["mode"] == "local_rag" and not config["hasApiKey"] and not config["endpointUrl"]
    page.get_by_text("模型与数据接入", exact=True).click()
    page.get_by_text("对接外部 / 私有化大模型 API", exact=True).click()
    expect(page.locator('input[type="password"]')).to_have_value("")
    expect(page.get_by_role("button", name="保存并生效")).to_be_disabled()
    expect(page.get_by_text("请填写接口地址和密钥", exact=True)).to_be_visible()
    capture(page, "m16-unconfigured")
    page.get_by_text("企业内置知识与业务引擎（默认）", exact=True).click()
    expect(page.locator('input[type="password"]')).to_have_count(0)


def test_m16_knowledge_save_retry(page, login, base_url):
    login(page, "admin")
    open_ai(page, base_url)
    page.get_by_text("自定义知识", exact=True).click()
    page.get_by_role("button", name="新增知识问答").click()
    title = f"制度试读{uuid4().hex[:10]}"
    answer = f"请先核对归档号{uuid4().hex[:8]}"
    field = page.locator("label").filter(has_text="知识标题").first.locator("..").locator("input")
    field.fill(title)
    page.locator("textarea[rows='5']").first.fill(answer)
    save = page.get_by_role("button", name="保存并生效")
    writes = []
    page.on("request", lambda r: writes.append(r.url.split("/ai/")[1])
            if "/api/v1/ai/" in r.url and r.method != "GET" else None)
    path = "**/api/v1/ai/knowledge"
    page.route(path, lambda route: route.abort("internetdisconnected"), times=1)
    save.click()
    expect(page.get_by_text("部分配置未保存，请重试", exact=True)).to_be_visible()
    expect(field).to_have_value(title)
    expect(page.get_by_text("已保存生效", exact=True)).to_have_count(0)
    with page.expect_response(path) as event:
        save.dblclick()
    saved = data(event.value)
    assert saved["title"] == title and saved["answer"] == answer
    assert writes == ["knowledge", "knowledge"]
    expect(field).to_be_hidden()
    box = open_ai(page, base_url)
    result = data(ask(page, box, title))
    assert result["sources"][0]["id"] == saved["id"] and result["answer"] == answer
    expect(page.get_by_text("来源 · " + title, exact=True)).to_be_visible()
    expect(page.get_by_text(answer, exact=True).first).to_be_visible()
    page.get_by_text("自定义知识", exact=True).click()
    item = page.get_by_text(title, exact=True).last.locator("../..")
    with page.expect_response("**/api/v1/ai/knowledge/" + saved["id"] + "?*") as deleted:
        item.get_by_title("删除条目").click()
    data(deleted.value)
    page.wait_for_load_state("networkidle")
    # Unload the writing document first. Its automatic refetch may otherwise win the response race.
    target_url = page.url
    page.goto("about:blank")
    with page.expect_response("**/api/v1/ai/agents") as refreshed:
        page.goto(target_url)
    assert all(k["id"] != saved["id"] for a in data(refreshed.value) for k in a["knowledgeItems"])


def test_m16_switch_agents(page, login, base_url):
    login(page, "admin")
    page.set_viewport_size({"width": 1180, "height": 800})
    with page.expect_response("**/api/v1/ai/agents") as event:
        box = open_ai(page, base_url)
    names = {a["id"]: a["name"] for a in data(event.value)}
    for agent, question in (
        ("agent-hr-admin", "请假考勤、出差与费用报销规范"),
        ("agent-sales", "客户查重、归属申请与离职交接指引"),
        ("agent-presales", "价值 POC 三会与客户签字规范"),
        ("agent-commerce", "价格审批与 18% 毛利红线规则"),
        ("agent-delivery", "三方交接与交付 KCP1–KCP4 质量把关"),
    ):
        page.get_by_role("button", name=re.compile(re.escape(names[agent]))).first.click()
        response = ask(page, box, question)
        assert response.request.post_data_json["agentId"] == agent
        assert response.request.post_data_json["history"] == []
        reply = data(response)
        assert reply["sources"] and reply["sources"][0]["agentId"] == agent
        expect(page.get_by_text("来源 · " + reply["sources"][0]["title"], exact=True)).to_be_visible()
    expect(page.get_by_text("立即展开", exact=True)).to_have_count(0)
    capture(page, "m16-small")


def test_m16_cancel_and_recover(page, login, base_url):
    login(page, "chenzy")
    box = open_ai(page, base_url, "agent-hr-admin")
    path = "**/api/v1/ai/chat"
    held = []
    page.route(path, lambda route: held.append(route))
    box.fill("查询公章借用")
    with page.expect_request(path):
        box.press("Enter")
    expect(page.get_by_text("思考中", exact=True)).to_be_visible()
    page.get_by_text("新对话", exact=True).click()
    expect(page.get_by_text("思考中", exact=True)).to_have_count(0)
    assert len(held) == 1
    held[0].abort()
    page.unroute(path)
    event = ask(page, box, "合同用印、公章借用与固定资产申领")
    assert event.request.post_data_json["history"] == []
    reply = data(event)
    expect(page.get_by_text("来源 · " + reply["sources"][0]["title"], exact=True)).to_be_visible()
    expect(page.get_by_text("查询公章借用", exact=True)).to_have_count(0)
