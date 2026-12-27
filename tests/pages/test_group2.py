"""Browser checks against a disposable group 2 tenant only."""
import os
import re
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4

from playwright.sync_api import expect


def capture(page, name):
    if not os.environ.get("OA_EVIDENCE_DIR"):
        return
    dest = Path(os.environ["OA_EVIDENCE_DIR"])
    dest.mkdir(parents=True, exist_ok=True)
    if page.get_by_role("dialog").count():
        page.wait_for_function("""() => {
            const dialog = document.querySelector('[role="dialog"]')
            return !dialog || dialog.getBoundingClientRect().right <= innerWidth + 0.5
        }""")
    page.screenshot(path=dest / f"{name}.png", animations="disabled")


def request_data(page, path, action, method="GET", status=200):
    def matches(response):
        return (response.request.method == method
                and urlsplit(response.url).path == "/api/v1" + path)
    with page.expect_response(matches) as event:
        action()
    response = event.value
    assert response.status == status
    if status == 200:
        body = response.json()
        assert body["code"] == 0
        return body["data"]


def button(page, name):
    return page.get_by_role("button", name=name, exact=True)


def text(page, name):
    return page.get_by_text(name, exact=True)


def test_m02_overview_and_roles(page, login):
    login(page, "admin")
    expect(text(page, "销售目标完成率").first).to_be_visible()
    errors = []
    page.on("pageerror", lambda error: errors.append(error.name))
    page.on("console", lambda msg: errors.append(msg.type) if msg.type == "error" else None)
    for name, period in [("本季度", "quarter"), ("本年度", "year")]:
        data = request_data(page, "/synergy/portal/overview", text(page, name).click)
        assert data["period"] == period
        assert len(data["metrics"]) == 3
        for metric in data["metrics"]:
            expect(text(page, metric["title"]).first).to_be_visible()
            if not metric["hasTarget"]:
                assert metric["rate"] == 0
        assert not re.search("NaN|Infinity", page.locator("main").inner_text())
    capture(page, "m02-portal")
    roles = [
        ("销售", "sales", "销售管道漏斗"),
        ("售前", "presales", "技术认可达成率"),
        ("售后", "aftersales", "工单 SLA 达标率"),
        ("商务", "business", "已超期应收账款"),
    ]
    for label, role, title in roles:
        path = "/synergy/dashboards/" + role
        data = request_data(page, path, text(page, label + "个人看板").first.click)
        assert data["role"] == role
        expect(text(page, title).first).to_be_visible()
        month = request_data(page, path, text(page, "本月").first.click)
        assert month["period"] == "month"
        expect(text(page, title).first).to_be_visible()
        assert not re.search("NaN|Infinity", page.locator("main").inner_text())
        capture(page, "m02-" + role)
    for label, _, _ in (roles * 3)[:10]:
        text(page, label + "个人看板").first.click()
    expect(text(page, "技术认可达成率").first).to_be_visible()
    assert not errors


def test_m02_interrupted_reads(page, login):
    login(page, "admin")
    expect(text(page, "销售目标完成率").first).to_be_visible()
    for path, label, stale in [
        ("portal/overview", "本季度", "本季销售完成率"),
        ("dashboards/sales", "销售个人看板", "销售管道漏斗"),
    ]:
        pattern = "**/synergy/" + path + "*"
        page.route(pattern, lambda route: route.abort("internetdisconnected"))
        with page.expect_event("requestfailed", predicate=lambda req: path in req.url):
            text(page, label).first.click()
        expect(button(page, "重试")).to_be_visible()
        expect(text(page, stale)).to_have_count(0)
        page.unroute(pattern)
        request_data(page, "/synergy/" + path, button(page, "重试").click)
        expect(text(page, stale).first).to_be_visible()


def test_m02_read_receipt(page, login, base_url):
    login(page, "admin")
    path = "/synergy/articles"
    url = base_url + "/application/synergy/application-list/lx_info_release"
    request_data(page, path, lambda: page.goto(url))
    title = "隔离资讯" + uuid4().hex[:10]
    button(page, "发布公告").click()
    page.get_by_placeholder("输入公告或资讯标题").fill(title)
    page.get_by_placeholder("输入公告或知识库正文内容").fill("仅供隔离页面验证")
    with page.expect_response(lambda r: r.url.endswith(path) and r.request.method == "GET"):
        article = request_data(page, path, button(page, "立即发布").click, "POST")
    assert article["title"] == title and article["unread"]
    overview = request_data(page, "/synergy/portal/overview", text(page, "企业门户").first.click)
    assert any(a["id"] == article["id"] for a in overview["articles"])
    read = f"{path}/{article['id']}/read"
    page.route("**" + read, lambda route: route.abort("internetdisconnected"))
    with page.expect_event("requestfailed", predicate=lambda req: req.url.endswith(read)):
        text(page, title).first.click()
    expect(text(page, "已读回执未保存，请重新打开资讯")).to_be_visible()
    expect(text(page, "已阅")).to_have_count(0)
    page.unroute("**" + read)
    items = request_data(page, path, lambda: page.goto(url))
    assert next(a for a in items if a["id"] == article["id"])["unread"]
    row = page.locator("tr").filter(has_text=title)
    expect(row).to_contain_text("未读")
    expect(text(page, "平均已读率")).to_have_count(0)
    receipt = request_data(page, read, row.click, "POST")
    assert receipt["id"] == article["id"] and not receipt["unread"]
    expect(text(page, "已确认阅读")).to_be_visible()
    expect(text(page, "已读回执统计")).to_have_count(0)
    items = request_data(page, path, page.reload)
    saved = next(a for a in items if a["id"] == article["id"])
    assert not saved["unread"] and saved["views"] == 1
    expect(row).to_contain_text("已读")
    capture(page, "m02-receipts")
    row.click()
    expect(text(page, "已确认阅读")).to_be_visible()
    items = request_data(page, path, page.reload)
    assert next(a for a in items if a["id"] == article["id"])["views"] == 1
    record = path + "/" + article["id"]
    button(row, "编辑").click()
    title_field = page.get_by_placeholder("输入公告或资讯标题")
    title_field.fill(title + "修订")
    failed_request(page, record, button(page, "保存修改").click)
    expect(title_field).to_have_value(title + "修订")
    with page.expect_response(lambda r: r.url.endswith(path) and r.request.method == "GET"):
        request_data(page, record, button(page, "保存修改").click, "PUT")
    expect(row).to_contain_text(title + "修订")
    button(row, "删除").click()
    confirm = page.locator(".ant-popconfirm").get_by_role("button", name=re.compile(r"删\s*除"))
    request_data(page, record, confirm.click, "DELETE")
    expect(row).to_have_count(0)
    assert not any(a["id"] == article["id"] for a in request_data(page, path, page.reload))


REPORT = "/synergy/daily-reports"
MATRIX = REPORT + "/matrix"
PLANS = "/synergy/work-plans"


def switch_user(page, login, user):
    page.locator("header button").last.click()
    text(page, "退出登录").click()
    page.wait_for_url("**/login")
    login(page, user)


def daily(page):
    return request_data(page, MATRIX, text(page, "工作日报总览").first.click)


def failed_request(page, path, action):
    pattern = "**/api/v1" + path
    page.route(pattern, lambda route: route.abort("internetdisconnected"))
    with page.expect_event("requestfailed", predicate=lambda req: urlsplit(req.url).path.endswith(path.rstrip("*"))):
        action()
    page.unroute(pattern)


def lose_committed_response(page, path, action):
    committed = []

    def lose_response(route):
        response = route.fetch(max_redirects=0)
        assert response.status == 200
        committed.append(response.json()["data"]["id"])
        route.abort("internetdisconnected")

    pattern = "**/api/v1" + path
    page.route(pattern, lose_response)
    with page.expect_event("requestfailed", predicate=lambda r: r.url.endswith(path)):
        action()
    page.unroute(pattern)
    return committed


def fill_report(page, title):
    button(page, "新增日报").click()
    page.get_by_placeholder("填写当日拜访或推进目标").fill(title)
    page.get_by_placeholder("填写客户反馈、进展结论及下一步安排").fill("现场完成")


def test_m03_create_and_cancel(page, login):
    login(page, "wanghy")
    title = "日报" + uuid4().hex[:10]
    data = daily(page)
    assert sum(len(g["members"]) for g in data["groups"]) == 1
    button(page, "新增日报").click()
    button(page, "提交日报").click()
    expect(text(page, "请填写工作计划和工作结果")).to_be_visible()
    button(page, "取消").click()
    fill_report(page, title)
    button(page, "取消").click()
    expect(button(page, "提交日报")).to_be_hidden()
    assert all(r["plan"] != title for r in request_data(page, MATRIX, page.reload)["reports"])
    fill_report(page, title)
    failed_request(page, REPORT, button(page, "提交日报").click)
    expect(text(page, "日报提交失败，请重试")).to_be_visible()
    expect(page.get_by_placeholder("填写当日拜访或推进目标")).to_have_value(title)
    row = request_data(page, REPORT, button(page, "提交日报").dblclick, "POST")
    assert row["plan"] == title and not row["reviewed"]
    reports = request_data(page, MATRIX, page.reload)["reports"]
    assert sum(r["plan"] == title for r in reports) == 1
    text(page, "工作计划").first.click()
    button(page, "新建计划").click()
    button(page, "保存计划").click()
    expect(text(page, "请填写计划标题")).to_be_visible()
    plan_title = "计划" + uuid4().hex[:10]
    page.get_by_placeholder("如：大客户年底续费与回款攻坚").fill(plan_title)
    page.locator('input[type="range"]').press("End")
    failed_request(page, PLANS, button(page, "保存计划").click)
    expect(text(page, "计划保存失败，请重试")).to_be_visible()
    plan = request_data(page, PLANS, button(page, "保存计划").dblclick, "POST")
    assert plan["progress"] == 100 and plan["status"] == "已完成"
    plans = request_data(page, PLANS, page.reload)
    assert [p["id"] for p in plans if p["title"] == plan_title] == [plan["id"]]
    text(page, "工作计划").first.click()
    expect(page.get_by_role("cell", name=plan_title, exact=True)).to_be_visible()
    capture(page, "m03-plan")


def test_m03_status_review_receipt(page, login):
    login(page, "wanghy")
    title = "批复" + uuid4().hex[:10]
    daily(page)
    fill_report(page, title)
    report = request_data(page, REPORT, button(page, "提交日报").click, "POST")
    path = REPORT + "/" + report["id"]
    row = page.locator("tr").filter(has_text=title)
    expect(row).to_have_count(1)
    expect(button(row, "一键批复")).to_have_count(0)
    toggle = row.get_by_title("切换完成状态")
    failed_request(page, path + "/status", toggle.click)
    expect(row).to_contain_text("已完成")
    request_data(page, path + "/status", toggle.click, "PATCH")
    expect(row).to_contain_text("跟进中")
    switch_user(page, login, "chenzy")
    data = daily(page)
    assert sum(len(g["members"]) for g in data["groups"]) > 1
    assert next(r for r in data["reports"] if r["id"] == report["id"])["status"] == "存在未闭环"
    page.get_by_role("button", name=re.compile(r"^待批复\s*\d+$")).click()
    expect(row).to_have_count(1)
    expect(row.get_by_title("切换完成状态")).to_have_count(0)
    button(row, "写评语").click()
    comment = "请按时回访" + uuid4().hex[:6]
    page.get_by_placeholder("输入具体指导意见").fill(comment)
    failed_request(page, path + "/review", button(page, "提交批复").click)
    expect(page.get_by_placeholder("输入具体指导意见")).to_have_value(comment)
    review = request_data(page, path + "/review", button(page, "提交批复").dblclick, "POST")
    assert review["reviewed"] and review["reviewComment"] == comment
    reviewed = page.get_by_role("button", name=re.compile(r"^已批复\s*\d+$"))
    expect(reviewed).to_contain_text(str(data["summary"]["reviewedCount"] + 1))
    reviewed.click()
    expect(row).to_contain_text(comment)
    expect(button(row, "追加批复")).to_have_count(0)
    capture(page, "m03-review")
    switch_user(page, login, "wanghy")
    daily(page)
    page.get_by_role("button", name=re.compile(r"^已批复\s*\d+$")).click()
    expect(row).to_contain_text(comment)
    failed_request(page, path + "/read-receipt", button(row, "确认已阅").click)
    expect(row).to_contain_text("待本人查阅")
    receipt = request_data(page, path + "/read-receipt", button(row, "确认已阅").click, "POST")
    assert receipt["readByOwner"]
    expect(row).to_contain_text("已阅回执")
    capture(page, "m03-owner")
    reports = request_data(page, MATRIX, page.reload)["reports"]
    assert next(r for r in reports if r["id"] == report["id"])["readByOwner"]


def test_m03_matrix_interruption(page, login):
    login(page, "wanghy")
    failed_request(page, MATRIX + "*", text(page, "工作日报总览").first.click)
    expect(text(page, "日报加载失败")).to_be_visible()
    expect(page.locator("[data-cell-state]")).to_have_count(0)
    data = request_data(page, MATRIX, button(page, "重试").click)
    expect(page.locator("[data-cell-state]")).to_have_count(len(data["days"]))
    previous = request_data(page, MATRIX, button(page, "上一月").click)
    assert previous["month"] != data["month"]
    expect(page.locator("[data-cell-state]")).to_have_count(len(previous["days"]))


WF = "/workflows"
INSTANCES = WF + "/instances"
TASKS = WF + "/tasks"
DELEGATIONS = WF + "/delegations"
TEMPLATES = WF + "/templates"


def wf_view(page, base_url, mode, slug):
    with page.expect_response(lambda r: TASKS + "?mode=" + mode + "&" in r.url
                              and "pageSize=200" in r.url) as result:
        page.goto(base_url + "/workflow-center/" + slug)
    assert result.value.status == 200
    return result.value.json()["data"]["items"]


def start_form(page, base_url, title):
    data = request_data(page, TEMPLATES, lambda: page.goto(base_url + "/workflow-center/start-workflow"))
    codes = {t["code"] for t in data}
    assert len(data) == len(codes) == 34
    assert {"wf_weekly", "wf_probation_convert", "wf_expense"} <= codes
    expect(text(page, "销售借测申请")).to_have_count(0)
    expect(text(page, "采购借测流程")).to_have_count(0)
    text(page, "周报流程").filter(visible=True).first.click()
    page.locator("form input[required]").fill(title)
    page.get_by_placeholder("填写本期工作进展、关键成果与下阶段计划").fill(title + "正文")


def find_task(page, title):
    page.get_by_placeholder("搜索标题、单号或客户").fill(title)
    row = page.locator("tr").filter(has_text=title)
    expect(row).to_have_count(1)
    return row


def test_m04_start_retry_and_withdraw(page, login, base_url):
    login(page, "admin")
    title = "撤回" + uuid4().hex[:10]
    start_form(page, base_url, title)
    button(page, "取消").click()
    items = wf_view(page, base_url, "mine", "my-workflow")
    assert not any(x["title"] == title for x in items)
    start_form(page, base_url, title)
    committed = lose_committed_response(page, INSTANCES, button(page, "提交审批").click)
    instance = request_data(page, INSTANCES, button(page, "提交审批").dblclick, "POST")
    assert committed == [instance["id"]]
    items = wf_view(page, base_url, "mine", "my-workflow")
    assert [x["id"] for x in items if x["title"] == title] == committed
    row = find_task(page, title)
    action = TASKS + "/" + instance["id"] + "/action"
    request_data(page, action, button(row, "撤回").click, "POST")
    expect(button(row, "撤回")).to_have_count(0)
    items = wf_view(page, base_url, "mine", "my-workflow")
    assert next(x for x in items if x["id"] == instance["id"])["status"] == "WITHDRAWN"
    capture(page, "m04-withdraw")


def test_m04_approval_order(page, login, base_url):
    login(page, "wanghy")
    title = "顺序" + uuid4().hex[:10]
    start_form(page, base_url, title)
    instance = request_data(page, INSTANCES, button(page, "提交审批").click, "POST")
    assert instance["currentNodeIndex"] == 2
    switch_user(page, login, "chenzy")
    before = wf_view(page, base_url, "todo", "my-unfinished-workitem")
    assert all(t["instanceId"] != instance["id"] for t in before)
    for i, user in enumerate(("admin", "chenzy"), 2):
        switch_user(page, login, user)
        todo = wf_view(page, base_url, "todo", "my-unfinished-workitem")
        task, = [x for x in todo if x["instanceId"] == instance["id"]]
        assert task["nodeIndex"] == i
        row = find_task(page, title)
        detail = request_data(page, INSTANCES + "/" + instance["id"], button(row, "审批").click)
        assert detail["instance"]["currentNodeIndex"] == i
        assert detail["instance"]["formData"]["remark"] == title + "正文"
        expect(text(page, title + "正文")).to_be_visible()
        capture(page, f"m04-step{i}")
        action = TASKS + "/" + task["id"] + "/action"
        request_data(page, action, button(page, "同意").dblclick, "POST")
        expect(row).to_have_count(0)
        done = wf_view(page, base_url, "finished", "my-finished-workitem")
        assert sum(x["id"] == task["id"] for x in done) == 1
        row = find_task(page, title)
        result = request_data(page, INSTANCES + "/" + instance["id"], button(row, "查看").click)
        assert result["instance"]["status"] == ("RUNNING" if i == 2 else "APPROVED")
        assert [x["nodeIndex"] for x in result["logs"] if x["action"] == "approve"] == list(range(2, i + 1))
        expect(button(page, "同意")).to_have_count(0)
        if i == 3:
            text(page, "审批记录").filter(visible=True).first.click()
            capture(page, "m04-approved")
        button(page, "关闭").last.click()


def test_m04_interrupted_catalog(page, login, base_url):
    login(page, "admin")
    calls = []
    page.on("request", lambda req: calls.append(req.method)
            if urlsplit(req.url).path == "/api/v1" + TEMPLATES else None)
    failed_request(page, TEMPLATES, lambda: page.goto(base_url + "/workflow-center/start-workflow"))
    expect(text(page, "流程加载失败")).to_be_visible()
    expect(text(page, "周报流程")).to_have_count(0)
    request_data(page, TEMPLATES, button(page, "重试").click)
    expect(text(page, "周报流程").filter(visible=True).first).to_be_visible()
    assert calls == ["GET", "GET"]


def test_m04_catalog_forms(page, login, base_url):
    login(page, "admin")
    writes = []
    page.on("request", lambda req: writes.append(urlsplit(req.url).path)
            if req.method == "POST" and urlsplit(req.url).path in
            ("/api/v1" + INSTANCES, "/api/v1/synergy/expenses") else None)
    data = request_data(page, TEMPLATES, lambda: page.goto(base_url + "/workflow-center/start-workflow"))
    search = page.get_by_placeholder("搜索流程名称或拼音").filter(visible=True)
    search.fill("无匹配" + uuid4().hex)
    expect(text(page, "未找到匹配的流程模板")).to_be_visible()
    button(page, "重置筛选").click()
    forms = page.get_by_role("button").filter(has_text="立即发起")
    expect(forms.first).to_be_visible()
    visible = [t for t in data if forms.filter(has=text(page, t["name"])).count()]
    assert len(visible) == forms.count() and len(visible) > 0
    redirects = {
        "wf_price_approval": "/application/sales/priceApprovalAnalysis",
        "wf_delivery": "/application/consign/projectDeliveryOverview",
    }
    contracts = {"wf_sales_contract": "新增销售合同", "wf_purchase_contract": "新增采购合同"}
    for template in visible:
        assert template["enabled"] and not template["hidden"]
        forms.filter(has=text(page, template["name"])).click()
        code = template["code"]
        if code in redirects:
            page.wait_for_url(base_url + redirects[code])
            request_data(page, TEMPLATES, lambda: page.goto(base_url + "/workflow-center/start-workflow"))
            continue
        title = contracts.get(code, "发起 · " + template["name"])
        expect(text(page, title)).to_be_visible()
        expect(button(page, "提交审批")).to_be_visible()
        button(page, "取消").click()
        expect(button(page, "提交审批")).to_have_count(0)
    print(f"已检查发起入口 {len(visible)} / 目录 {len(data)}")
    assert not writes


def delegation_form(page, name, start, end):
    button(page, "新增委托").click()
    picker = page.locator("label", has_text="受托人 *").locator("..").get_by_role("combobox")
    picker.fill(name)
    page.locator(".ant-select-item-option").filter(has_text=name).first.click()
    for field, value in [("开始日期", start), ("结束日期", end)]:
        text(page, field).locator("..").locator('input[type="date"]').fill(value)


def test_m04_delegation(page, login, base_url):
    login(page, "admin")
    url = base_url + "/workflow-center/delegation-workflow"
    request_data(page, DELEGATIONS, lambda: page.goto(url))
    start = (date.today() + timedelta(days=7)).isoformat()
    end = (date.today() + timedelta(days=12)).isoformat()
    delegation_form(page, "王海洋", start, end)
    end_date = text(page, "结束日期").locator("..").locator('input[type="date"]')
    end_date.fill(date.today().isoformat())
    expect(button(page, "保存委托")).to_be_disabled()
    expect(text(page, "结束日期不能早于开始日期")).to_be_visible()
    end_date.fill(end)
    created = request_data(page, DELEGATIONS, button(page, "保存委托").dblclick, "POST")
    assert created["startDate"].startswith(start) and created["endDate"].startswith(end)
    try:
        data = request_data(page, DELEGATIONS, page.reload)
        assert sum(r["id"] == created["id"] for r in data) == 1
        row = page.locator("tr").filter(has_text=start).filter(has_text="王海洋").first
        expect(row).to_contain_text("未生效")
        capture(page, "m04-delegation")
        switch_user(page, login, "wanghy")
        request_data(page, DELEGATIONS, lambda: page.goto(url))
        expect(button(row, "删除")).to_have_count(0)
        delegation_form(page, "向望俊", start, end)
        expect(button(page, "保存委托")).to_be_disabled()
        expect(page.get_by_text(re.compile("循环委托")).first).to_be_visible()
        button(page, "取消").click()
        switch_user(page, login, "admin")
    finally:
        if page.locator("header button").last.filter(has_text="王海洋").count():
            page.keyboard.press("Escape")
            switch_user(page, login, "admin")
        request_data(page, DELEGATIONS, lambda: page.goto(url))
        row = page.locator("tr").filter(has_text=start).filter(has_text="王海洋").first
        request_data(page, DELEGATIONS + "/" + created["id"], button(row, "删除").click, "DELETE")
        data = request_data(page, DELEGATIONS, page.reload)
        assert not any(r["id"] == created["id"] for r in data)


def test_m04_stale_approval_tab(page, login, base_url):
    login(page, "admin")
    title = "并发" + uuid4().hex[:10]
    start_form(page, base_url, title)
    instance = request_data(page, INSTANCES, button(page, "提交审批").click, "POST")
    other = page.context.new_page()
    concurrent = page.context.new_page()
    try:
        for tab in (page, other, concurrent):
            tasks = wf_view(tab, base_url, "todo", "my-unfinished-workitem")
            find_task(tab, title)
        row = find_task(page, title)
        path = INSTANCES + "/" + instance["id"]
        request_data(concurrent, path, button(find_task(concurrent, title), "审批").click)
        expect(button(concurrent, "同意")).to_be_enabled()
        failed_request(page, path, button(row, "审批").click)
        expect(button(page, "同意")).to_have_count(0)
        request_data(page, path, button(page, "重试").click)
        task, = [t for t in tasks if t["instanceId"] == instance["id"]]
        action = TASKS + "/" + task["id"] + "/action"
        with page.expect_request(lambda req: req.url.endswith(action)) as submitted:
            request_data(page, action, button(page, "同意").click, "POST")
        assert submitted.value.post_data_json["version"] == task["version"]
        expect(row).to_have_count(0)
        request_data(concurrent, action, button(concurrent, "同意").click, "POST", 409)
        expect(button(concurrent, "同意")).to_have_count(0)
        stale = find_task(other, title)
        current = request_data(other, path, button(stale, "审批").click)
        assert current["instance"]["currentNodeIndex"] == 3
        expect(text(other, title + "正文")).to_be_visible()
        expect(button(other, "同意")).to_have_count(0)
        assert sum(l["action"] == "approve" for l in current["logs"]) == 1
        capture(other, "m04-stale")
    finally:
        concurrent.close()
        other.close()


def test_m04_effective_delegation(page, login, base_url):
    login(page, "admin")
    url = base_url + "/workflow-center/delegation-workflow"
    request_data(page, DELEGATIONS, lambda: page.goto(url))
    start = (date.today() - timedelta(days=1)).isoformat()
    end = (date.today() + timedelta(days=1)).isoformat()
    delegation_form(page, "王海洋", start, end)
    created = request_data(page, DELEGATIONS, button(page, "保存委托").click, "POST")
    title = "受托" + uuid4().hex[:10]
    try:
        request_data(page, TEMPLATES, lambda: page.goto(base_url + "/workflow-center/start-workflow"))
        text(page, "费用报销").filter(visible=True).first.click()
        page.locator("form input[required]").first.fill(title)
        page.get_by_label("客户 *", exact=True).fill("受托报销客户")
        page.get_by_placeholder("0.00", exact=True).fill("20.50")
        expense = request_data(page, "/synergy/expenses", button(page, "提交审批").click, "POST")
        assert expense["amount"] == 20.5 and expense["status"] == "审批中"
        instance = {"id": expense["workflowId"]}
        switch_user(page, login, "wanghy")
        todo = wf_view(page, base_url, "todo", "my-unfinished-workitem")
        task, = [x for x in todo if x["instanceId"] == instance["id"]]
        assert task["delegatedFrom"] == created["delegatorId"]
        assert task["assigneeId"] == created["delegateeId"]
        row = find_task(page, title)
        expect(button(row, "审批")).to_be_visible()
        detail = request_data(page, INSTANCES + "/" + instance["id"], button(row, "审批").click)
        assert detail["instance"]["relatedBizId"] == expense["id"]
        assert detail["instance"]["formData"]["items"][0]["amount"] == 20.5
        expect(page.locator("dd").filter(has_text="¥20.50")).to_be_visible()
        capture(page, "m04-delegated-todo")
        page.keyboard.press("Escape")
        expect(page.get_by_title("关闭 (Esc)")).to_have_count(0)
    finally:
        if page.locator("header button").last.filter(has_text="王海洋").count():
            switch_user(page, login, "admin")
        request_data(page, DELEGATIONS, lambda: page.goto(url))
        row = page.locator("tr").filter(has_text=start).filter(has_text="王海洋").first
        request_data(page, DELEGATIONS + "/" + created["id"], button(row, "删除").click, "DELETE")
    switch_user(page, login, "wanghy")
    after = wf_view(page, base_url, "todo", "my-unfinished-workitem")
    assert not any(x["instanceId"] == instance["id"] for x in after)
    switch_user(page, login, "admin")
    restored = wf_view(page, base_url, "todo", "my-unfinished-workitem")
    assert any(x["instanceId"] == instance["id"] for x in restored)
    wf_view(page, base_url, "mine", "my-workflow")
    row = find_task(page, title)
    request_data(page, TASKS + "/" + instance["id"] + "/action", button(row, "撤回").click, "POST")


def test_m02_notification_filters_and_receipts(page, login):
    login(page, "admin")
    path = "/notifications"
    first = request_data(page, path, button(page, "通知中心").click)
    assert first["unreadCount"] == 0 and not first["items"]
    expect(text(page, "暂无通知记录")).to_be_visible()
    # The isolated runner has no dispatcher. Supply records only to this drawer,
    # holding the first category response until the next category has rendered.
    notices = [
        dict(id="old", title="旧分类通知", category="workflow", isRead=False),
        dict(id="new", title="当前分类通知", category="alert", isRead=False),
    ]
    held = []

    def inbox(route):
        url = urlsplit(route.request.url)
        if url.path.endswith("/read-all"):
            for item in notices:
                item["isRead"] = True
            data = {"updated": 1}
        elif url.path.endswith("/new/read"):
            notices[1]["isRead"] = True
            data = {"updated": 1}
        elif "category=workflow" in url.query:
            held.append(route)
            return
        else:
            assert "category=alert" in url.query
            items = notices[1:]
            if "unreadOnly=true" in url.query:
                items = [item for item in items if not item["isRead"]]
            data = {"items": items, "unreadCount": sum(not i["isRead"] for i in notices)}
        route.fulfill(json={"code": 0, "data": data})

    page.route("**/api/v1/notifications**", inbox)
    with page.expect_request("**/notifications?category=workflow*"):
        button(page, "审批待办").click()
    request_data(page, path, button(page, "经营预警").click)
    expect(text(page, "当前分类通知")).to_be_visible()
    with page.expect_request_finished(predicate=lambda r: "category=workflow" in r.url):
        held.pop().fulfill(json={"code": 0, "data": {"items": notices[:1], "unreadCount": 2}})
    page.wait_for_function("""() => new Promise(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))""")
    expect(text(page, "旧分类通知")).to_have_count(0)
    expect(text(page, "当前分类通知")).to_be_visible()
    failed_request(page, path + "*", button(page, "催办与批复").click)
    expect(text(page, "当前分类通知")).to_have_count(0)
    request_data(page, path, button(page, "经营预警").click)
    request_data(page, path, button(page, "仅看未读").click)
    failed_request(page, path + "/new/read", button(page, "标为已读").click)
    expect(text(page, "未读 2")).to_be_visible()
    request_data(page, path + "/new/read", button(page, "标为已读").click, "POST")
    expect(text(page, "当前分类暂无未读通知")).to_be_visible()
    expect(text(page, "未读 1")).to_be_visible()
    request_data(page, path + "/read-all", button(page, "全部已读").click, "POST")
    expect(button(page, "全部已读")).to_be_disabled()
    expect(text(page, "未读 1")).to_have_count(0)
    button(page, "前往流程中心").click()
    page.wait_for_url("**/workflow-center/my-unfinished-workitem")


def test_m03_training_and_expense_ledgers(page, login, base_url):
    login(page, "admin")
    prefix = base_url + "/application/synergy/application-list/"
    title = "培训" + uuid4().hex[:10]
    training = "/synergy/trainings"
    request_data(page, training, lambda: page.goto(prefix + "lx_business_cultivate"))
    button(page, "新建").click()
    button(page, "保存").click()
    expect(text(page, "请填写培训类型")).to_be_visible()
    page.locator("form select").select_option(label="销售实战复盘")
    page.get_by_placeholder("培训主题").fill(title)
    page.get_by_placeholder("培训讲师").fill("隔离讲师")
    failed_request(page, training, button(page, "保存").click)
    expect(page.get_by_placeholder("培训主题")).to_have_value(title)
    saved = request_data(page, training, button(page, "保存").dblclick, "POST")
    expect(page.locator("tr").filter(has_text=title)).to_contain_text("待统计")
    rows = request_data(page, training, page.reload)
    assert [r["id"] for r in rows if r["topic"] == title] == [saved["id"]]
    search = page.get_by_placeholder("搜索列表内容...")
    search.fill(title + "不存在")
    expect(page.locator("tr").filter(has_text=title)).to_have_count(0)
    search.fill(title)
    expect(page.locator("tr").filter(has_text=title)).to_contain_text("隔离讲师")
    capture(page, "m03-training")

    path = "/synergy/expenses"
    customer = "报销" + uuid4().hex[:10]
    request_data(page, path, lambda: page.goto(prefix + "lx_expense_account"))
    button(page, "新建").click()
    page.get_by_placeholder("关联客户名称").fill(customer)
    page.locator("form select").select_option(label="项目差旅费")
    page.locator("form textarea").fill(title)
    amount = page.get_by_placeholder("报销金额(元)")
    amount.fill("0")
    button(page, "保存").click()
    expect(text(page, "报销金额须大于 0")).to_be_visible()
    amount.fill("0.019")
    button(page, "保存").click()
    expect(text(page, "报销金额最多保留两位小数")).to_be_visible()
    amount.fill("0.01")
    bill = request_data(page, path, button(page, "保存").dblclick, "POST")
    assert bill["amount"] == 0.01 and bill["workflowId"]
    row = page.locator("tr").filter(has_text=customer)
    expect(row).to_contain_text("审批中")
    rows = request_data(page, path, page.reload)
    assert [r["id"] for r in rows if r["customer"] == customer] == [bill["id"]]
    mine = wf_view(page, base_url, "mine", "my-workflow")
    entry, = [r for r in mine if r["id"] == bill["workflowId"]]
    request_data(page, TASKS + "/" + entry["id"] + "/action",
                 button(find_task(page, entry["title"]), "撤回").click, "POST")
    rows = request_data(page, path, lambda: page.goto(prefix + "lx_expense_account"))
    assert next(r for r in rows if r["id"] == bill["id"])["status"] == "已撤回"
    expect(row).to_contain_text("已撤回")
    capture(page, "m03-expense")


def test_m04_cc_receipt_and_queries(page, login, base_url):
    login(page, "admin")
    title = "抄送" + uuid4().hex[:10]
    start_form(page, base_url, title)
    picker = page.locator("label", has_text="抄送人（选填）").locator("..").get_by_role("combobox")
    picker.fill("王海洋")
    page.locator(".ant-select-item-option").filter(has_text="王海洋").first.click()
    picker.press("Escape")
    inst = request_data(page, INSTANCES, button(page, "提交审批").click, "POST")
    detail_path = INSTANCES + "/" + inst["id"]
    wf_view(page, base_url, "mine", "my-workflow")
    action = TASKS + "/" + inst["id"] + "/action"
    request_data(page, action, button(find_task(page, title), "催办").click, "POST")
    switch_user(page, login, "wanghy")
    unread = wf_view(page, base_url, "unread", "my-unread-workitem")
    cc, = [r for r in unread if r["instanceId"] == inst["id"]]
    assert cc["taskType"] == "CC" and cc["state"] == "PENDING"
    row = find_task(page, title)
    request_data(page, detail_path, button(row, "查看").click)
    expect(button(page, "同意")).to_have_count(0)
    mark = button(page, "标记已阅")
    failed_request(page, TASKS + "/batch-read", mark.click)
    expect(mark).to_be_enabled()
    result = request_data(page, TASKS + "/batch-read", mark.dblclick, "POST")
    assert result["updatedCount"] == 1
    expect(row).to_have_count(0)
    read = wf_view(page, base_url, "read", "my-read-workitem")
    assert [x["id"] for x in read if x["instanceId"] == inst["id"] and x["isRead"]] == [cc["id"]]
    detail = request_data(page, detail_path, button(find_task(page, title), "查看").click)
    assert detail["instance"]["currentNodeIndex"] == 2
    assert sum(log["action"] == "read" for log in detail["logs"]) == 1
    expect(button(page, "标记已阅")).to_have_count(0)
    capture(page, "m04-read")
    page.keyboard.press("Escape")
    switch_user(page, login, "admin")
    instances = wf_view(page, base_url, "query-instance", "query-instance")
    assert [x["id"] for x in instances if x["title"] == title] == [inst["id"]]
    detail = request_data(page, detail_path, button(find_task(page, title), "查看").click)
    assert sum(log["action"] == "urge" for log in detail["logs"]) == 1
    tasks = wf_view(page, base_url, "query-task", "query-participant-workItem")
    rows = [x for x in tasks if x["instanceId"] == inst["id"]]
    assert sorted((x["taskType"], x["state"]) for x in rows) == [("APPROVE", "PENDING"), ("CC", "DONE")]
    search = page.get_by_placeholder("搜索标题、单号或客户")
    search.fill(title + "不存在")
    expect(page.locator("tr").filter(has_text=title)).to_have_count(0)
    search.fill(title)
    expect(page.locator("tr").filter(has_text=title)).to_have_count(2)
    capture(page, "m04-query")


def test_m04_transfer_reject(page, login, base_url):
    login(page, "admin")
    title = "转办" + uuid4().hex[:10]
    start_form(page, base_url, title)
    inst = request_data(page, INSTANCES, button(page, "提交审批").click, "POST")
    path = INSTANCES + "/" + inst["id"]
    todo = wf_view(page, base_url, "todo", "my-unfinished-workitem")
    old, = [r for r in todo if r["instanceId"] == inst["id"]]
    row = find_task(page, title)
    request_data(page, path, button(row, "审批").click)
    button(page, "转办").click()
    page.get_by_role("dialog").get_by_role("combobox").fill("王海洋")
    page.locator(".ant-select-item-option").filter(has_text="王海洋").first.click()
    action = TASKS + "/" + old["id"] + "/action"
    request_data(page, action, button(page, "确认转办").click, "POST")
    expect(row).to_have_count(0)
    switch_user(page, login, "wanghy")
    todo = wf_view(page, base_url, "todo", "my-unfinished-workitem")
    task, = [r for r in todo if r["instanceId"] == inst["id"]]
    assert task["id"] != old["id"] and task["nodeIndex"] == old["nodeIndex"]
    request_data(page, path, button(find_task(page, title), "审批").click)
    page.get_by_placeholder("填写审批意见").fill("请补齐本周成果")
    button(page, "退回").click()
    action = TASKS + "/" + task["id"] + "/action"
    request_data(page, action, button(page, "确认退回").click, "POST")
    expect(row).to_have_count(0)
    switch_user(page, login, "admin")
    mine = wf_view(page, base_url, "mine", "my-workflow")
    assert next(r for r in mine if r["id"] == inst["id"])["status"] == "REJECTED"
    detail = request_data(page, path, button(find_task(page, title), "查看").click)
    assert [log["action"] for log in detail["logs"]] == ["start", "transfer", "reject"]
    assert detail["logs"][-1]["comment"] == "请补齐本周成果"
    assert not any(t["state"] == "PENDING" for t in detail["tasks"])
    capture(page, "m04-reject")


def test_m04_workflow_studio(page, login, base_url):
    login(page, "admin")
    path = "/admin/workflows/templates"
    studio = base_url + "/admin/system/workflow-studio"
    start = base_url + "/workflow-center/start-workflow"
    request_data(page, path, lambda: page.goto(studio))
    code = "wf_qa_" + uuid4().hex[:10]
    name = "审批测试" + code[-6:]
    target = path + "/" + code
    button(page, "新建流程").click()
    create = button(page, "创建并配置节点")
    expect(create).to_be_disabled()
    page.get_by_placeholder("如：固定资产申购审批").fill(name)
    page.get_by_placeholder("wf_asset_buy").fill(code)
    created = request_data(page, path, create.dblclick, "POST")
    assert created["code"] == code and created["enabled"]
    text(page, "表单字段").click()
    button(page, "添加第一个字段").click()
    page.get_by_placeholder("如：出差天数").fill("出差天数")
    key = page.get_by_placeholder("tripDays")
    key.select_text()
    page.keyboard.type("tripDays")
    expect(key).to_have_value("tripDays")
    button(page, "单行文本").click()
    key.last.fill("tripDays")
    button(page, "保存配置").click()
    expect(text(page, "表单字段标识「tripDays」重复")).to_be_visible()
    page.get_by_title("删除字段").last.click()
    expect(key).to_have_count(1)
    text(page, "基础与超时").click()
    hours = page.locator("label", has_text="审批时限").locator("..").get_by_role("spinbutton")
    hours.fill("720")
    hours.press("Tab")
    save = button(page, "保存配置")
    failed_request(page, target, save.click)
    expect(text(page, "未保存")).to_be_visible()
    updated = request_data(page, target, save.click, "PUT")
    assert updated["slaHours"] == 720 and updated["version"] > created["version"]
    assert updated["formSchema"][0]["key"] == "tripDays"
    assert "editorId" not in updated["formSchema"][0]
    preview = request_data(page, target + "/preview-route", button(page, "审批预览").click, "POST")
    assert any(n["type"] == "APPROVE" and not n["skipped"] for n in preview["matchedNodes"])
    expect(text(page, "命中 1")).to_be_visible()
    capture(page, "m04-studio")
    request_data(page, TEMPLATES, lambda: page.goto(start))
    expect(text(page, name).filter(visible=True).first).to_be_visible()
    request_data(page, path, lambda: page.goto(studio))
    page.get_by_placeholder("搜索流程名称或编码").fill(code)
    card = page.locator(".cursor-pointer").filter(has=text(page, code)).first
    disabled = request_data(page, target, card.get_by_role("switch").click, "PUT")
    assert not disabled["enabled"]
    request_data(page, TEMPLATES, lambda: page.goto(start))
    expect(text(page, "周报流程").filter(visible=True).first).to_be_visible()
    expect(text(page, name)).to_have_count(0)
    request_data(page, path, lambda: page.goto(studio))
    page.get_by_placeholder("搜索流程名称或编码").fill(code)
    button(card, "删除").click()
    confirm = page.locator(".ant-popconfirm").get_by_role("button", name=re.compile(r"删\s*除"))
    request_data(page, target, confirm.click, "DELETE")
    expect(card).to_have_count(0)
    final = request_data(page, path, page.reload)
    assert not any(t["code"] == code for t in final)


def test_m03_expense_lost_response(page, login, base_url):
    login(page, "admin")
    path = "/synergy/expenses"
    url = base_url + "/application/synergy/application-list/lx_expense_account"
    request_data(page, path, lambda: page.goto(url))
    customer = "重试" + uuid4().hex[:10]
    button(page, "新建").click()
    page.get_by_placeholder("关联客户名称").fill(customer)
    page.locator("form select").select_option(label="项目差旅费")
    page.locator("form textarea").fill("现场回访")
    page.get_by_placeholder("报销金额(元)").fill("10.53")
    committed = lose_committed_response(page, path, button(page, "保存").click)
    saved = request_data(page, path, button(page, "保存").click, "POST")
    expect(page.locator("tr").filter(has_text=customer)).to_contain_text("审批中")
    rows = request_data(page, path, page.reload)
    assert [r["id"] for r in rows if r["customer"] == customer] == committed == [saved["id"]]
    mine = wf_view(page, base_url, "mine", "my-workflow")
    assert [r["id"] for r in mine if customer in r["title"]] == [saved["workflowId"]]


def test_m03_field_claim_reopen(page, login, base_url):
    login(page, "wanghy")
    daily(page)
    title = "外勤" + uuid4().hex[:10]
    fill_report(page, title)
    page.get_by_placeholder("如：思乐数据 / 华强智造").fill(title)
    report = request_data(page, REPORT, button(page, "提交日报").click, "POST")
    source = REPORT + "/reimbursable"
    open_drawer = button(page, "转报销")
    rows = request_data(page, source, open_drawer.click)
    line = next(r for r in rows if r["id"] == report["id"])
    button(page, "取消全选").click()
    submit = button(page, "生成报销单")
    expect(submit).to_be_disabled()
    button(page, "选择 " + title).click()
    amount = page.get_by_role("dialog").get_by_role("spinbutton")
    initial = float(amount.input_value() or 0)
    amount.fill("18.39")
    amount.press("Tab")
    path = "/synergy/expenses/from-daily-reports"
    failed_request(page, path, submit.click)
    expect(amount).to_have_value("18.39")
    bill = request_data(page, path, submit.dblclick, "POST")
    assert bill["reportCount"] == 1 and bill["totalAmount"] == 18.39 and bill["workflowId"]
    expect(submit).to_be_hidden()
    failed_request(page, source + "*", open_drawer.click)
    expect(submit).to_be_disabled()
    expect(button(page, "选择 " + title)).to_have_count(0)
    assert initial == line["suggestedAmount"]
    button(page, "取消").click()
    rows = request_data(page, source, open_drawer.click)
    assert not any(r["id"] == report["id"] for r in rows)
    expect(button(page, "选择 " + title)).to_have_count(0)
    bills = request_data(page, "/synergy/expenses", lambda: page.goto(
        base_url + "/application/synergy/application-list/lx_expense_account"))
    assert [b["workflowId"] for b in bills if b["customer"] == title] == [bill["workflowId"]]


def test_m03_quick_memo(page, login):
    login(page, "wanghy")
    daily(page)
    button(page, "外勤速记").click()
    extract = page.get_by_role("button", name=re.compile("^(整理|提取)纪要$"))
    expect(extract).to_be_disabled()
    memo = "电话沟通方案，确认后续计划" + uuid4().hex[:10]
    raw = page.get_by_placeholder(re.compile("^例如：今天上午拜访"))
    raw.fill(memo)
    path = "/synergy/field-memo"
    draft = request_data(page, path + "/extract", extract.click, "POST")
    assert draft["dailyReportDraft"]["workMode"] == "电话沟通"
    result = page.locator('label', has_text="工作结果").locator("xpath=following::textarea[1]")
    expect(result).to_have_value(memo)
    result.fill(" ")
    submit = page.get_by_role("button", name=re.compile("^(确认同步|一次提交)$"))
    submit.click()
    expect(text(page, "请补全工作结果")).to_be_visible()
    result.fill(memo)
    failed_request(page, path + "/commit", submit.click)
    expect(result).to_have_value(memo)
    with page.expect_response(lambda r: urlsplit(r.url).path.endswith(MATRIX)) as refresh:
        saved = request_data(page, path + "/commit", submit.dblclick, "POST")
    assert not saved["projectId"] and not saved["customerFollowId"]
    rows = refresh.value.json()["data"]["reports"]
    assert [r["id"] for r in rows if r["result"] == memo] == [saved["dailyReportId"]]
    expect(text(page, "日报已提交")).to_be_visible()
    expect(text(page, memo).filter(visible=True).first).to_be_visible()
