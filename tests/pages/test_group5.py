"""M15 / M16. Run only against the group's disposable database."""

import csv
import os
import re
from datetime import date, timedelta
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
    adjust = page.get_by_text("调薪 / 荣誉", exact=True)
    adjust.click()
    reason = f"薪酬复核-{uuid4().hex[:10]}"
    field = page.get_by_placeholder(re.compile("填写关键业绩"))
    field.fill(reason)
    requests = []
    page.on("request", lambda req: requests.append(req) if req.url.endswith("/salary-honors") else None)
    page.get_by_role("button", name="取消", exact=True).click()
    expect(field).to_be_hidden()
    assert not requests
    adjust.click()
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
    page.get_by_role("button", name=re.compile("^调薪与荣誉")).click()
    expect(page.locator("tbody")).to_contain_text(reason)
    open_hr(page, base_url, "compensation")
    row = page.locator("tbody tr").filter(has_text=name)
    row.get_by_text("工资条", exact=True).click()
    release = button(page, "确认发放本份")
    with page.expect_response("**/payroll/" + pending["id"] + "/release") as event:
        release.click()
    assert data(event.value)["published"]
    expect(release).to_be_hidden()
    snapshot = open_hr(page, base_url, "compensation")
    issued, = [p for p in snapshot["payroll"] if p["id"] == pending["id"]]
    assert issued["published"] and issued["employeeId"] == employee_id
    assert issued["netPay"] == amount + issued["perfBonus"] + issued["contributionBonus"] - issued["socialDeduction"]
    expect(row).to_contain_text("已发放")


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
    search = page.get_by_placeholder("检索本助理制度词条...")
    search.fill(uuid4().hex)
    empty = page.get_by_text("暂无匹配词条", exact=True)
    expect(empty).to_be_visible()
    search.fill("公章借用")
    expect(empty).to_be_hidden()
    expect(page.get_by_text("合同用印、公章借用与固定资产申领", exact=True).first).to_be_visible()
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
        button(page, "切换数字助理与历史会话").click()
        chooser = page.get_by_role("dialog", name="选择数字助理")
        chooser.get_by_role("button", name=re.compile(re.escape(names[agent]))).click()
        expect(chooser).to_be_hidden()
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


def button(scope, name):
    return scope.get_by_role("button", name=name, exact=True)


def new_archive(page, base_url):
    open_hr(page, base_url, "employeeArchive")
    page.get_by_text("入职建档", exact=True).click()
    name = "档测" + uuid4().hex[:7]
    field = page.get_by_placeholder("输入员工姓名")
    field.fill("  ")
    create = button(page, "创建员工档案")
    expect(create).to_be_disabled()
    field.fill(name)
    with page.expect_response("**/api/v1/hr/employees") as event:
        create.click()
    employee_id = data(event.value)["id"]
    expect(field).to_be_hidden()
    page.get_by_placeholder("搜索姓名、工号", exact=True).fill(name)
    page.locator("tbody tr").filter(has_text=name).click()
    expect(button(page, "办理转正")).to_be_visible()
    return employee_id, name


def test_m15_offboard_cancel_and_commit(page, login, base_url):
    login(page, "admin")
    employee_id, name = new_archive(page, base_url)
    offboard = button(page, "离职留底")
    offboard.click()
    confirm = button(page, "确认移交并离职归档")
    note = page.get_by_role("dialog").filter(has=confirm).locator("textarea")
    acknowledge = page.get_by_role("checkbox", name=re.compile("我已核对"))
    expect(confirm).to_be_disabled()
    acknowledge.check()
    note.fill("   ")
    expect(confirm).to_be_disabled()
    button(page, "取消").click()
    expect(confirm).to_be_hidden()
    offboard.click()
    note.fill("交接完成-" + name)
    expect(acknowledge).not_to_be_checked()
    acknowledge.check()
    with page.expect_response("**/offboard-atomic") as event:
        confirm.dblclick()
    assert data(event.value)["employeeId"] == employee_id
    button(page, "完成并关闭").click()
    expect(confirm).to_be_hidden()
    expect(offboard).to_have_count(0)
    expect(button(page, "办理转正")).to_have_count(0)
    snapshot = open_hr(page, base_url, "employeeArchive")
    employee, = [e for e in snapshot["employees"] if e["id"] == employee_id]
    assert employee["status"] == "resigned" and employee["leaveReason"] == "交接完成-" + name
    page.get_by_placeholder("搜索姓名、工号", exact=True).fill(name)
    expect(page.locator("tbody tr").filter(has_text=name)).to_contain_text("已离职")


def test_m15_recruit_to_offer_once(page, login, base_url):
    login(page, "admin")
    open_hr(page, base_url, "recruitment")
    button(page, "录入候选人").click()
    save = button(page, "保存并匹配画像")
    expect(save).to_be_disabled()
    name = "招聘" + uuid4().hex[:7]
    page.get_by_placeholder("输入姓名", exact=True).fill(name)
    with page.expect_response("**/hr/candidates") as event:
        save.click()
    candidate = data(event.value)["id"]
    expect(save).to_be_hidden()
    page.get_by_role("textbox", name="搜索候选人、资质").fill(name)
    row = page.locator("tbody tr").filter(has_text=name)
    for stage in ["HR沟通", "业务一面", "业务二面", "Offer待入职"]:
        expect(row.get_by_text("办理", exact=True)).to_have_count(0)
        with page.expect_response("**/advance") as event:
            row.get_by_text("下一阶段", exact=True).click()
        assert data(event.value)["stage"] == stage
        expect(row.get_by_label("招聘进度：" + stage, exact=True)).to_be_visible()
    concurrent = page.context.new_page()
    try:
        open_hr(concurrent, base_url, "recruitment")
        for tab in (page, concurrent):
            tab.locator("tbody tr").filter(has_text=name).get_by_text("办理", exact=True).click()
            button(tab, "确认办理入职").click()
            expect(tab.get_by_text("请确认录用月薪", exact=True)).to_be_visible()
            tab.get_by_role("dialog").get_by_role("spinbutton").fill("12345.67")
        with page.expect_response("**/onboard") as event:
            button(page, "确认办理入职").dblclick()
        result = data(event.value)
        assert result["candId"] == candidate
        employee_id = result["employeeId"]
        with concurrent.expect_response("**/onboard") as stale:
            button(concurrent, "确认办理入职").click()
        assert stale.value.status == 409
    finally:
        concurrent.close()
    snapshot = open_hr(page, base_url, "recruitment")
    assert [e["id"] for e in snapshot["employees"] if e["name"] == name] == [employee_id]
    assert [c["employeeId"] for c in snapshot["candidates"] if c["id"] == candidate] == [employee_id]
    assert sum(a["employeeId"] == employee_id for a in snapshot["attendance"]) == 1
    assert [p["baseSalary"] for p in snapshot["payroll"] if p["employeeId"] == employee_id] == [12345.67]
    expect(row.get_by_text("查看档案")).to_be_visible()


def review_probation(page, base_url, *, reject=False, check_duplicate=False):
    employee_id, name = new_archive(page, base_url)
    button(page, "办理转正").click()
    with page.expect_response("**/probation-convert") as event:
        button(page, "提交转正办理").dblclick()
    pending = data(event.value)
    assert pending["status"] == "审批中" and pending["employeeId"] == employee_id
    snapshot = open_hr(page, base_url, "employeeArchive")
    assert not next(e for e in snapshot["employees"] if e["id"] == employee_id).get("regularDate")
    if check_duplicate:
        page.locator("tbody tr").filter(has_text=name).click()
        button(page, "办理转正").click()
        with page.expect_response("**/probation-convert") as duplicate:
            button(page, "提交转正办理").click()
        assert duplicate.value.status == 409
    with page.expect_response("**/workflows/tasks?mode=todo&**") as event:
        page.goto(base_url + "/workflow-center/my-unfinished-workitem")
    tasks = data(event.value)["items"]
    task, = [t for t in tasks if t["instanceId"] == pending["workflowInstanceId"]]
    page.get_by_role("textbox", name=re.compile("搜索标题")).fill(name)
    button(page.locator("tr").filter(has_text=name), "审批").click()
    if reject:
        button(page, "退回").click()
    with page.expect_response("**/tasks/" + task["id"] + "/action") as decision:
        button(page, "确认退回" if reject else "同意").click()
    data(decision.value)
    return employee_id, name, pending


def test_m15_probation_approval_and_promotion(page, login, base_url):
    login(page, "admin")
    employee_id, name, pending = review_probation(page, base_url, check_duplicate=True)
    snapshot = open_hr(page, base_url, "employeeArchive")
    assert next(e for e in snapshot["employees"] if e["id"] == employee_id).get("regularDate") == pending["regularDate"]
    milestones = [m for m in snapshot["milestones"] if m["employeeId"] == employee_id]
    applied, = [m for m in milestones if m["event"] == "申请转正"]
    assert [m["detail"] for m in milestones if m["event"] == "试用转正"] == [applied["detail"]]
    page.locator("tbody tr").filter(has_text=name).click()
    expect(button(page, "办理转正")).to_have_count(0)
    button(page, "晋升调岗").click()
    confirm = button(page, "确认归档")
    position = page.get_by_role("dialog").filter(has=confirm).locator("input")
    position.fill("  ")
    expect(confirm).to_be_disabled()
    position.fill("高级顾问")
    with page.expect_response("**/lifecycle") as event:
        confirm.dblclick()
    assert data(event.value)["empId"] == employee_id
    snapshot = open_hr(page, base_url, "employeeArchive")
    assert next(e for e in snapshot["employees"] if e["id"] == employee_id)["title"] == "高级顾问"
    assert sum(m["employeeId"] == employee_id and m["event"] == "晋升调级" for m in snapshot["milestones"]) == 1


def test_m15_competing_leave_decisions(page, login, base_url):
    login(page, "wanghy")
    open_hr(page, base_url, "attendance")
    button(page, "登记假勤 / 外勤").click()
    reason = "审批并发" + uuid4().hex[:7]
    page.get_by_placeholder("填写具体事由或现场服务客户名称").fill(reason)
    with page.expect_response("**/hr/leaves") as event:
        button(page, "提交申请").click()
    request_id = data(event.value)["id"]
    page.locator("header button").last.click()
    page.get_by_text("退出登录", exact=True).click()
    page.wait_for_url("**/login**")
    login(page, "admin")
    concurrent = page.context.new_page()
    try:
        rows = []
        for tab in (page, concurrent):
            open_hr(tab, base_url, "attendance")
            tab.get_by_text("请休假与重保", exact=True).click()
            row = tab.locator("tbody tr").filter(has_text=reason)
            expect(button(row, "同意")).to_be_enabled()
            rows.append(row)
        path = "**/leaves/" + request_id + "/decision"
        held = []
        page.route(path, lambda route: held.append(route))
        with page.expect_request(path):
            button(rows[0], "驳回").click()
        with concurrent.expect_response(path) as event:
            button(rows[1], "同意").click()
        assert data(event.value)["status"] == "已通过"
        with page.expect_response(path) as late:
            held.pop().continue_()
        assert late.value.status == 409
    finally:
        concurrent.close()
    snapshot = open_hr(page, base_url, "attendance")
    assert [r["status"] for r in snapshot["leaves"] if r["id"] == request_id] == ["approved"]
    page.get_by_text("请休假与重保", exact=True).click()
    expect(rows[0]).to_contain_text("已通过")
    expect(button(rows[0], "驳回")).to_have_count(0)


def test_m15_performance_archive(page, login, base_url):
    login(page, "admin")
    open_hr(page, base_url, "performance")
    search = page.get_by_role("textbox", name="搜索姓名、部门")
    search.fill("空结果-" + uuid4().hex)
    expect(page.locator("tbody tr.oa-row")).to_have_count(0)
    search.clear()
    edit = page.locator("tbody tr").get_by_text("等级", exact=True).first
    edit.click()
    dialog = page.get_by_role("dialog")
    note = "校准-" + uuid4().hex[:8]
    dialog.get_by_text("S 卓越", exact=True).click()
    dialog.locator("textarea").fill(note)
    with page.expect_response("**/calibrate") as event:
        button(dialog, "确认核定").click()
    rating = data(event.value)
    assert rating["grade"] == "S" and rating["score"] == 94
    expect(dialog).to_be_hidden()
    with page.expect_response("**/performance/archive") as event:
        button(page, "归档绩效").click()
    assert data(event.value)["archivedCount"] > 0
    edit.click()
    dialog.get_by_text("C 辅导", exact=True).click()
    with page.expect_response("**/calibrate") as late:
        button(dialog, "确认核定").click()
    assert late.value.status == 409
    snapshot = open_hr(page, base_url, "performance")
    saved, = [p for p in snapshot["performance"]
              if p["employeeId"] == rating["empId"] and p["year"] == rating["year"]]
    assert saved["archivedAt"] and saved["summary"] == note and saved["score"] == 94
    capture(page, "m15-performance")


def test_m15_contribution_once(page, login, base_url):
    login(page, "admin")
    open_hr(page, base_url, "competency")
    button(page, "登记突出贡献").click()
    title = "联合立项-" + uuid4().hex[:8]
    field = page.get_by_placeholder(re.compile("如：新开拓"))
    field.fill("  ")
    submit = button(page, "保存贡献值")
    expect(submit).to_be_disabled()
    field.fill(title)
    path = "**/hr/contributions/*"
    page.route(path, lambda route: route.abort("internetdisconnected"), times=1)
    with page.expect_event("requestfailed", predicate=lambda r: "/hr/contributions/" in r.url):
        submit.click()
    expect(field).to_have_value(title)
    expect(submit).to_be_enabled()
    with page.expect_response(path) as event:
        submit.dblclick()
    item = data(event.value)
    expect(field).to_be_hidden()
    snapshot = open_hr(page, base_url, "competency")
    record, = [r for r in snapshot["contributions"] if r["title"] == title]
    assert record["id"] == item["id"] and record["points"] == item["points"]
    expect(page.get_by_text(title, exact=True).first).to_be_visible()
    capture(page, "m15-competency")


def test_m15_talent_review(page, login, base_url):
    login(page, "admin")
    open_hr(page, base_url, "talentReview")
    button(page, "含离职样本").click()
    button(page, "含离职样本").click()
    button(page, "微调模具").click()
    field = page.get_by_placeholder("维度 1 名称")
    original = field.input_value()
    field.fill("取消修改")
    button(page, "取消").click()
    expect(field).to_be_hidden()
    button(page, "微调模具").click()
    expect(field).to_have_value(original)
    button(page, "取消").click()
    expect(field).to_be_hidden()
    page.locator("tbody tr").get_by_text("方案", exact=True).first.click()
    dialog = page.get_by_role("dialog")
    expect(dialog.locator("textarea")).to_have_count(3)
    note = "新员工带教-" + uuid4().hex[:8]
    dialog.locator("textarea").first.fill(note)
    button(dialog, "取消").click()
    expect(dialog).to_be_hidden()
    snapshot = open_hr(page, base_url, "talentReview")
    assert all(p["milestones"]["day30"] != note for p in snapshot["idp"])
    capture(page, "m15-talent")


def test_m15_withdraw_probation(page, login, base_url):
    login(page, "admin")
    employee_id, name = new_archive(page, base_url)
    button(page, "办理转正").click()
    with page.expect_response("**/probation-convert") as event:
        button(page, "提交转正办理").click()
    instance_id = data(event.value)["workflowInstanceId"]
    page.goto(base_url + "/workflow-center/my-workflow")
    page.get_by_role("textbox", name=re.compile("搜索标题")).fill(name)
    row = page.locator("tr").filter(has_text=name)
    with page.expect_response("**/tasks/" + instance_id + "/action") as event:
        button(row, "撤回").click()
    data(event.value)
    expect(button(row, "撤回")).to_have_count(0)
    snapshot = open_hr(page, base_url, "employeeArchive")
    employee, = [e for e in snapshot["employees"] if e["id"] == employee_id]
    assert not employee.get("regularDate")
    assert not any(m["employeeId"] == employee_id and m["event"] == "试用转正" for m in snapshot["milestones"])
    page.locator("tbody tr").filter(has_text=name).click()
    expect(button(page, "办理转正")).to_be_enabled()
    expect(button(page, "晋升调岗")).to_have_count(0)


def test_m15_competency_scores(page, login, base_url):
    login(page, "admin")
    open_hr(page, base_url, "competency")
    scores = [50, 100, 65, 80, 92]
    sliders = page.get_by_role("slider")
    expect(sliders).to_have_count(5)
    for slider, score in zip(sliders.all(), scores):
        slider.fill(str(score))
    comment = "五维校验" + uuid4().hex[:7]
    page.locator("textarea:visible").fill(comment)
    with page.expect_response("**/hr/competency/*") as event:
        button(page, "保存").click()
    result = data(event.value)
    snapshot = open_hr(page, base_url, "competency")
    record = next(r for r in snapshot["competency"]
                  if r["employeeId"] == result["empId"] and r["dimensions"] == scores)
    assert abs(record["compositeScore"] - result["compositeScore"]) < 0.01
    employee = next(e for e in snapshot["employees"] if e["id"] == result["empId"])
    assert employee["evaluatorNote"] == comment


def test_m15_certificate_and_filtered_export(page, login, base_url):
    login(page, "admin")
    employee_id, name = new_archive(page, base_url)
    page.get_by_role("button", name=re.compile("^学历与专业证书")).click()
    button(page, "新增证书").click()
    save = button(page, "归档入库")
    expect(save).to_be_disabled()
    cert = "资格复核-" + uuid4().hex[:7]
    page.get_by_placeholder(re.compile("如：深信服 SCSP 安全架构专家")).fill(cert)
    page.get_by_placeholder("如 HCIE-SEC-20912").fill("QA-" + uuid4().hex[:8])
    dates = page.get_by_role("dialog").filter(has=save).locator('input[type="date"]')
    today = date.today()
    dates.first.fill(today.isoformat())
    dates.last.fill((today - timedelta(days=1)).isoformat())
    with page.expect_response("**/hr/employees/*/certificates") as invalid:
        save.click()
    assert invalid.value.status == 400
    expires = today + timedelta(days=15)
    if (expires.month, expires.day) == (2, 29):
        expires += timedelta(days=1)
    dates.last.fill(expires.isoformat())
    with page.expect_response("**/hr/employees/*/certificates") as created:
        save.click()
    created_cert = data(created.value)
    assert created_cert["employeeId"] == employee_id
    expect(save).to_be_hidden()
    with page.expect_response("**/certificates/*/renew") as renewed:
        button(page, "续期").click()
    data(renewed.value)
    snapshot = open_hr(page, base_url, "employeeArchive")
    record, = [c for c in snapshot["certificates"] if c["name"] == cert]
    assert record["id"] == created_cert["id"] and record["employeeId"] == employee_id
    assert record["expireDate"] == expires.replace(year=expires.year + 2).isoformat()
    page.get_by_placeholder("搜索姓名、工号", exact=True).fill(name)
    expect(page.locator("tbody tr.oa-row")).to_have_count(1)
    with page.expect_download() as download:
        button(page, "导出").click()
    with download.value.path().open(encoding="utf-8-sig", newline="") as stream:
        rows = list(csv.DictReader(stream))
    assert len(rows) == 1 and rows[0]["姓名"] == name
    assert not any("薪" in col for col in rows[0])


def test_m15_reject_probation(page, login, base_url):
    login(page, "admin")
    employee_id, name, pending = review_probation(page, base_url, reject=True)
    with page.expect_response("**/workflows/tasks?mode=mine&**") as event:
        page.goto(base_url + "/workflow-center/my-workflow")
    instance, = [i for i in data(event.value)["items"] if i["id"] == pending["workflowInstanceId"]]
    assert instance["status"] == "REJECTED"
    snapshot = open_hr(page, base_url, "employeeArchive")
    assert not next(e for e in snapshot["employees"] if e["id"] == employee_id).get("regularDate")
    assert not any(m["employeeId"] == employee_id and m["event"] == "试用转正" for m in snapshot["milestones"])
    page.get_by_placeholder("搜索姓名、工号", exact=True).fill(name)
    page.locator("tbody tr").filter(has_text=name).click()
    button(page, "办理转正").click()
    with page.expect_response("**/probation-convert") as retried:
        button(page, "提交转正办理").click()
    assert data(retried.value)["workflowInstanceId"] != instance["id"]


def test_m15_idp_save_and_reopen(page, login, base_url):
    login(page, "admin")
    mentor_id, mentor, _ = review_probation(page, base_url)
    open_hr(page, base_url, "talentReview")
    row = page.locator("tbody tr").filter(has_text="培养").filter(has_not_text=mentor).first
    row.get_by_text("方案", exact=True).click()
    dialog = page.get_by_role("dialog")
    dialog.locator("select").select_option(mentor)
    stages = ["第" + str(d) + "天-" + uuid4().hex[:6] for d in (30, 60, 90)]
    for idx, milestone in enumerate(stages):
        dialog.locator("textarea").nth(idx).fill(milestone)
    with page.expect_response("**/hr/employees/*/idp") as event:
        button(dialog, "保存至员工档案").click()
    assert data(event.value)["mentorId"] == mentor_id
    expect(dialog).to_be_hidden()
    snapshot = open_hr(page, base_url, "talentReview")
    plan, = [p for p in snapshot["idp"] if p["milestones"]["day30"] == stages[0]]
    assert plan["mentorId"] == mentor_id and plan["employeeId"] != mentor_id
    assert [plan["milestones"][k] for k in ("day30", "day60", "day90")] == stages
    assigned = next(e for e in snapshot["employees"] if e["id"] == plan["employeeId"])
    person = page.locator("td:first-child").get_by_text(assigned["name"], exact=True)
    page.locator("tbody tr").filter(has=person, has_text=mentor).get_by_text("方案", exact=True).click()
    expect(dialog.locator("select")).to_have_value(mentor)
    for idx, milestone in enumerate(stages):
        expect(dialog.locator("textarea").nth(idx)).to_have_value(milestone)


def test_m15_bulk_release_and_honor(page, login, base_url):
    login(page, "admin")
    first, name = new_archive(page, base_url)
    second, _ = new_archive(page, base_url)
    before = open_hr(page, base_url, "compensation")
    month = next(p["month"][:7] for p in before["payroll"] if p["employeeId"] == first)
    pending = [p for p in before["payroll"] if not p["published"] and p["month"][:7] == month]
    assert {first, second} <= {p["employeeId"] for p in pending}
    with page.expect_response("**/payroll/release-all") as event:
        page.get_by_role("button", name=re.compile("^批量发薪")).click()
    released = data(event.value)
    assert released["month"] == month and released["releasedCount"] == len(pending)
    issued = open_hr(page, base_url, "compensation")
    by_id = {p["id"]: p for p in issued["payroll"]}
    for p in before["payroll"]:
        if p in pending:
            assert by_id[p["id"]]["published"] and by_id[p["id"]]["netPay"] is not None
        else:
            assert by_id[p["id"]] == p
    page.get_by_text("调薪 / 荣誉", exact=True).click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_text("荣誉表彰", exact=True).click()
    dialog.locator("select").select_option(first)
    dialog.get_by_placeholder(re.compile("填写关键业绩")).fill("人才培养")
    confirm = button(dialog, "确认并记入档案")
    expect(confirm).to_be_disabled()
    title = "年度导师-" + uuid4().hex[:7]
    dialog.get_by_placeholder("输入荣誉称号或点选下方常用奖项").fill(title)
    with page.expect_response("**/salary-honors") as event:
        confirm.dblclick()
    assert data(event.value)["empId"] == first
    expect(dialog).to_be_hidden()
    final = open_hr(page, base_url, "compensation")
    log, = [r for r in final["salaryAdjustments"] if r["honorTitle"] == title]
    assert log["employeeId"] == first and log["previousSalary"] == log["newSalary"]
    assert by_id == {p["id"]: p for p in final["payroll"]}
    page.get_by_role("button", name=re.compile("^调薪与荣誉")).click()
    expect(page.locator("tbody tr").filter(has_text=title)).to_contain_text(name)


def test_m15_offboard_with_assets(page, login, base_url):
    login(page, "admin")

    def directory():
        with page.expect_response("**/customers/directory*") as event:
            page.goto(base_url + "/application/basics/clientArchive")
        return {customer["id"]: customer for customer in data(event.value)}

    def projects():
        with page.expect_response("**/sales/projects/board*") as event:
            page.goto(base_url + "/application/sales/projectManage")
        return {p["id"]: p for pool in data(event.value)["pools"].values() for p in pool["rows"]}

    before = directory()
    board = projects()
    owner_id, successor_id = "user:fangm", "user:wanghy"
    owned = {cid for cid, c in before.items() if c["ownerId"] == owner_id}
    assert owned
    active = {pid for pid, p in board.items() if p["ownerId"] == owner_id
              and p["stageActive"] and p["stage"] not in ("lost", "4-1")}
    assert active
    snapshot = open_hr(page, base_url, "employeeArchive")
    names = {e["id"]: e["name"] for e in snapshot["employees"] if e["status"] == "active"}
    page.get_by_placeholder("搜索姓名、工号", exact=True).fill(names[owner_id])
    page.locator("tbody tr").filter(has_text=names[owner_id]).click()
    with page.expect_response("**/handover-preview") as event:
        button(page, "离职留底").click()
    preview = data(event.value)
    assert preview["customerCount"] == len(owned)
    assert preview["projectCount"] == len(active)
    confirm = button(page, "确认移交并离职归档")
    modal = page.get_by_role("dialog").filter(has=confirm)
    expect(modal.get_by_text("正在汇总待交接资产...")).to_be_hidden()
    modal.locator("select").first.select_option(names[successor_id])
    customers = button(modal, "客户档案")
    customers.click()
    modal.get_by_role("checkbox", name=re.compile("我已核对")).check()
    with page.expect_response("**/offboard-atomic") as incomplete:
        confirm.click()
    assert incomplete.value.status == 400
    expect(confirm).to_be_enabled()
    customers.click()
    with page.expect_response("**/offboard-atomic") as event:
        confirm.click()
    result = data(event.value)
    assert result["counts"] == preview and result["employeeId"] == owner_id
    assert result["successorId"] == successor_id and result["handoverId"]
    button(page, "完成并关闭").click()
    expect(button(page, "离职留底")).to_have_count(0)
    after = directory()
    assert before.keys() == after.keys()
    for cid, customer in after.items():
        if cid in owned:
            assert customer["ownerId"] == successor_id
            assert customer["ownerName"] == names[successor_id] and not customer["ownerResigned"]
        else:
            assert customer["ownerId"] == before[cid]["ownerId"]
    transferred = projects()
    assert board.keys() == transferred.keys()
    for pid, project in transferred.items():
        expected = successor_id if pid in active else board[pid]["ownerId"]
        assert project["ownerId"] == expected and project["stage"] == board[pid]["stage"]
    snapshot = open_hr(page, base_url, "employeeArchive")
    former = next(e for e in snapshot["employees"] if e["id"] == owner_id)
    assert former["status"] == "resigned" and former["successorId"] == successor_id
