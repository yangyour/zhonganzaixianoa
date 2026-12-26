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
    receipt = request_data(page, read, row.click, "POST")
    assert receipt["id"] == article["id"] and not receipt["unread"]
    expect(text(page, "已确认阅读")).to_be_visible()
    expect(text(page, "已读回执统计")).to_have_count(0)
    items = request_data(page, path, page.reload)
    saved = next(a for a in items if a["id"] == article["id"])
    assert not saved["unread"] and saved["views"] == 1
    expect(row).to_contain_text("已读")
    capture(page, "m02-receipts")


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


def fill_report(page, title):
    button(page, "新增日报").click()
    page.get_by_placeholder("填写当日拜访或推进目标").fill(title)
    page.get_by_placeholder("填写客户反馈、进展结论及下一步安排").fill("现场完成")


def test_m03_create_and_cancel(page, login):
    login(page, "wanghy")
    title = "日报" + uuid4().hex[:10]
    data = daily(page)
    assert sum(len(g["members"]) for g in data["groups"]) == 1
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
    plan_title = "计划" + uuid4().hex[:10]
    page.get_by_placeholder("如：大客户年底续费与回款攻坚").fill(plan_title)
    failed_request(page, PLANS, button(page, "保存计划").click)
    expect(text(page, "计划保存失败，请重试")).to_be_visible()
    plan = request_data(page, PLANS, button(page, "保存计划").dblclick, "POST")
    plans = request_data(page, PLANS, page.reload)
    assert [p["id"] for p in plans if p["title"] == plan_title] == [plan["id"]]
    text(page, "工作计划").first.click()
    expect(text(page, plan_title)).to_be_visible()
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
    assert len(data) == 33
    expect(text(page, "销售借测申请")).to_have_count(0)
    expect(text(page, "采购借测流程")).to_have_count(0)
    text(page, "周报流程").first.click()
    page.locator("form input[required]").fill(title)
    page.get_by_placeholder("填写本期工作进展、关键成果与下阶段计划").fill(title + "正文")


def find_task(page, title):
    page.get_by_placeholder("搜索标题、单号、客户或发起人").fill(title)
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
    committed = []

    def lose_response(route):
        response = route.fetch(max_redirects=0)
        assert response.status == 200
        committed.append(response.json()["data"]["id"])
        route.abort("internetdisconnected")

    pattern = "**/api/v1" + INSTANCES
    page.route(pattern, lose_response)
    with page.expect_event("requestfailed", predicate=lambda r: r.url.endswith(INSTANCES)):
        button(page, "提交审批").click()
    page.unroute(pattern)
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
            text(page, "审批记录").first.click()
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
    expect(text(page, "周报流程").first).to_be_visible()
    assert calls == ["GET", "GET"]


def delegation_form(page, name, start, end):
    button(page, "新增委托").click()
    picker = page.locator("label", has_text="受托人 *").locator("..").get_by_role("combobox")
    picker.fill(name)
    page.locator(".ant-select-item-option").filter(has_text=name).first.click()
    for field, date in [("开始日期", start), ("结束日期", end)]:
        editor = page.get_by_placeholder(field, exact=True)
        editor.click()
        editor.fill(date)
        editor.press("Enter")


def test_m04_delegation(page, login, base_url):
    login(page, "admin")
    url = base_url + "/workflow-center/delegation-workflow"
    request_data(page, DELEGATIONS, lambda: page.goto(url))
    start = (date.today() + timedelta(days=7)).isoformat()
    end = (date.today() + timedelta(days=12)).isoformat()
    delegation_form(page, "王海洋", start, end)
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
        text(page, "费用报销").first.click()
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
