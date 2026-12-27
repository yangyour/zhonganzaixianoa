"""Run only against the disposable group 1 schema and browser gateway."""
import csv
import os
import re
from pathlib import Path
from uuid import uuid4

import pytest
from playwright.sync_api import expect
from test_group2 import MATRIX, REPORT, button, daily, fill_report, request_data


def capture(page, name):
    if not os.environ.get("OA_EVIDENCE_DIR"):
        return
    folder = Path(os.environ["OA_EVIDENCE_DIR"])
    folder.mkdir(parents=True, exist_ok=True)
    expect(page.locator('[role="dialog"]')).to_have_count(0)
    page.screenshot(path=folder / f"{name}.png", animations="disabled")


def api(path, method="GET"):
    return lambda r: r.request.method == method and r.url.split("?")[0].endswith("/api/v1" + path)


def test_m01_login(page, base_url, login):
    page.goto(base_url + "/login")
    pwd = page.get_by_placeholder("请输入登录密码")
    pwd.wait_for()
    assert not pwd.input_value()
    expect(page.get_by_text("体验角色快捷选择")).to_have_count(0)
    expect(page.get_by_text("手机验证码", exact=True)).to_have_count(0)
    page.get_by_text("忘记密码").click()
    expect(page.get_by_text("提交重置申请")).to_have_count(0)
    page.get_by_text("知道了").click()
    page.get_by_placeholder("请输入企业账号").fill("   ")
    page.locator("button[type=submit]").click()
    expect(page.get_by_text("请输入企业账号", exact=True).first).to_be_visible()
    expect(page.get_by_placeholder("请输入企业账号")).to_be_focused()
    page.get_by_placeholder("请输入企业账号").fill("admin")
    page.locator("button[type=submit]").click()
    expect(page.get_by_text("请输入登录密码", exact=True).first).to_be_visible()
    expect(pwd).to_be_focused()
    capture(page, "m01-login")
    pwd.fill(uuid4().hex)
    page.context.set_offline(True)
    try:
        page.locator("button[type=submit]").click()
        expect(page.get_by_text("无法连接认证服务，请稍后重试").first).to_be_visible()
        assert page.url.endswith("/login")
    finally:
        page.context.set_offline(False)
    with page.expect_response(api("/auth/login", "POST")) as result:
        login(page, "wanghy")
    assert result.value.ok
    page.goto(base_url + "/admin/system/portal-auth")
    expect(page.get_by_text("暂无访问权限", exact=True)).to_be_visible()
    expect(page.get_by_role("button", name="保存配置", exact=True)).to_have_count(0)
    expect(page.get_by_text("登录安全与在线会话")).to_have_count(0)


def member_action(page, row, action):
    row.get_by_role("button", name="更多操作").click()
    page.get_by_role("menuitem").filter(has_text=action).click()


def test_m01_member_lifecycle(page, login):
    login(page, "admin")
    account = "qa" + uuid4().hex[:10]
    dept_name, role_name, member = ("部门" + account, "角色" + account, "成员" + account)
    users = "/admin/org/users"
    save = page.get_by_role("button", name="保存", exact=True)
    with page.expect_response(api("/admin/org/roles")):
        page.goto("/admin/organization/orgrole")
    page.get_by_text("新建角色", exact=True).click()
    role_input = page.get_by_placeholder("例如：大区销售总监")
    role_input.fill(role_name)
    with page.expect_response(api("/admin/org/roles", "POST")) as role:
        save.click()
    assert role.value.ok
    role_id = role.value.json()["data"]["id"]
    expect(role_input).to_be_hidden()

    with page.expect_response(api(users)):
        page.goto("/admin/organization/orguser")
    new_dept = page.get_by_role("button", name="新建部门")
    new_dept.click()
    dept_input = page.get_by_placeholder("例如：华南政企销售部")
    dept_input.fill("   ")
    save.click()
    expect(page.get_by_text("请输入部门名称", exact=True).first).to_be_visible()
    dept_input.fill(dept_name)
    page.get_by_role("button", name="取消", exact=True).click()
    expect(dept_input).to_be_hidden()
    new_dept.click()
    expect(dept_input).to_have_value("")
    dept_input.fill(dept_name)
    with page.expect_response(api("/admin/org/depts", "POST")) as dept:
        save.click()
    assert dept.value.ok
    dept_id = dept.value.json()["data"]["id"]
    expect(dept_input).to_be_hidden()
    page.get_by_text("新建成员", exact=True).click()
    expect(page.get_by_text("创建后可通过“重置密码”设置登录密码", exact=True)).to_be_visible()
    name = page.get_by_placeholder("请输入姓名", exact=True)
    name.fill(member)
    save.click()
    expect(page.get_by_text("请输入登录账号", exact=True).first).to_be_visible()
    page.get_by_placeholder("例如：zhangsan").fill(account)
    with page.expect_response(api(users, "POST")) as created:
        save.click()
    assert created.value.ok
    user = created.value.json()["data"]
    assert user["deptId"] == dept_id and user["status"] == "active"
    assert user["roleIds"] == ["role:sales"]
    endpoint = users + "/" + user["id"]
    expect(name).to_be_hidden()
    row = page.locator("tr").filter(has_text=member)
    row.get_by_text("详情", exact=True).click()
    page.get_by_text("调整角色", exact=True).click()
    page.get_by_placeholder(re.compile(r"搜索 \d+ 个角色")).fill(role_name)
    with page.expect_response(api(endpoint, "PUT")) as assigned:
        page.get_by_text(role_name, exact=True).click()
    assert assigned.value.ok
    expect(page.get_by_role("button", name="移除" + role_name)).to_be_visible()
    with page.expect_response(api(users)) as refreshed:
        page.reload()
    stored = [u for u in refreshed.value.json()["data"] if u["username"] == account]
    assert len(stored) == 1 and stored[0]["deptName"] == dept_name
    assert stored[0]["roleIds"] == ["role:sales", role_id]
    page.get_by_placeholder("搜姓名 / 账号").last.fill(account)
    member_action(page, row, "重置密码")
    page.get_by_placeholder("至少 8 位字母与数字组合").fill(os.environ["OA_E2E_PASSWORD"])
    with page.expect_response(api(endpoint + "/reset-password", "POST")) as reset:
        page.get_by_text("确认重置", exact=True).click()
    assert reset.value.ok
    result = reset.value.json()["data"]
    if result["temporaryPassword"] or result["mustChangeOnNextLogin"]:
        pytest.fail("unexpected custom reset result")
    expect(page.get_by_text("新密码已生效", exact=True)).to_be_visible()
    expect(page.get_by_text("下次登录时需修改密码", exact=False)).to_have_count(0)
    page.get_by_role("button", name="完成", exact=True).click()

    with page.expect_response(api("/auth/login", "POST")) as signed_in:
        login(page, account)
    identity = signed_in.value.json()["data"]["user"]
    assert identity["deptId"] == dept_id and set(identity["roleIds"]) == {"role:sales", role_id}
    title = "首次销售日报" + account
    daily(page)
    fill_report(page, title)
    report = request_data(page, REPORT, button(page, "提交日报").click, "POST")
    reports = request_data(page, MATRIX, page.reload)["reports"]
    matches = [r for r in reports if r["plan"] == title]
    assert len(matches) == 1 and matches[0]["id"] == report["id"]
    for record in (report, matches[0]):
        assert (record["ownerId"], record["owner"]) == (user["id"], member)
        assert (record["deptId"], record["dept"]) == (dept_id, dept_name)
    expect(page.locator("tr").filter(has_text=title)).to_have_count(1)
    login(page, "admin")
    page.goto("/admin/organization/orguser")
    page.get_by_placeholder("搜姓名 / 账号").last.fill(account)
    member_action(page, row, "停用账号")
    expect(row.get_by_text("已停用", exact=True)).to_be_visible()
    with page.expect_response(api("/auth/sessions")) as sessions:
        page.goto("/admin/system/portal-auth")
    assert sessions.value.ok and all(s["username"] != account for s in sessions.value.json()["data"])
    page.goto("/login")
    page.get_by_placeholder("请输入企业账号").fill(account)
    page.get_by_placeholder("请输入登录密码").fill(os.environ["OA_E2E_PASSWORD"])
    with page.expect_response(api("/auth/login", "POST")) as disabled:
        page.locator('button[type="submit"]').click()
    assert disabled.value.status == 401
    expect(page.get_by_text("账号或密码错误", exact=True).first).to_be_visible()
    login(page, "admin")
    page.goto("/admin/system/log")
    with page.expect_response(api("/auth/login-logs")) as logs:
        page.get_by_text("登录日志", exact=True).last.click()
    statuses = [r["status"] for r in logs.value.json()["data"] if r["username"] == account]
    assert statuses == ["failed", "success"]


def test_m01_two_editors_same_account(page, login):
    login(page, "admin")
    other = page.context.new_page()
    users = "/admin/org/users"
    account = "dup" + uuid4().hex[:10]
    try:
        for tab, name in [(page, "先填成员"), (other, "后填成员")]:
            with tab.expect_response(api(users)):
                tab.goto("/admin/organization/orguser")
            tab.get_by_text("新建成员", exact=True).click()
            tab.get_by_placeholder("请输入姓名", exact=True).fill(name)
            tab.get_by_placeholder("例如：zhangsan").fill(account)
        # Hold the first editor's submit until the second has committed.
        pending = []
        page.route("**/admin/org/users", lambda route: pending.append(route), times=1)
        with page.expect_request("**/admin/org/users"):
            page.get_by_role("button", name="保存", exact=True).click()
        expect(page.get_by_text("保存中...", exact=True)).to_be_disabled()
        with other.expect_response(api(users, "POST")) as first:
            other.get_by_role("button", name="保存", exact=True).click()
        assert first.value.ok
        with page.expect_response(api(users, "POST")) as conflict:
            pending.pop().continue_()
        assert conflict.value.status == 409
        expect(page.get_by_placeholder("请输入姓名", exact=True)).to_have_value("先填成员")
        page.get_by_role("button", name="取消", exact=True).click()
        with page.expect_response(api(users)) as refreshed:
            page.reload()
        matches = [u["name"] for u in refreshed.value.json()["data"] if u["username"] == account]
        assert matches == ["后填成员"]
    finally:
        other.close()


def test_m01_edition_and_denied_menu(page, login, base_url):
    login(page, "admin")
    api_root = base_url + "/api/v1"
    admin = {"Authorization": "Bearer " + page.evaluate("localStorage.getItem('zhonganoa_jwt_token')")}
    edition = api_root + "/admin/rbac/edition"
    current = page.request.get(edition, headers=admin).json()["data"]
    assert current["editionId"] == "enterprise"
    page.locator("header button").last.click()
    page.route("**/admin/rbac/edition", lambda route: route.abort("connectionreset")
               if route.request.method == "PUT" else route.continue_())
    page.get_by_role("button", name="基础版", exact=True).click()
    expect(page.get_by_text("套餐切换未确认，请刷新核对")).to_be_visible()
    assert page.request.get(edition, headers=admin).json()["data"]["editionId"] == "enterprise"
    page.unroute("**/admin/rbac/edition")

    matrix = page.request.get(api_root + "/admin/rbac/matrix", headers=admin).json()["data"]
    previous = matrix["roleDeniedMenus"]["sales"] or []
    endpoint = api_root + "/admin/rbac/roles/sales/menus"
    try:
        denied = list(set(previous + ["projectManage"]))
        assert page.request.put(endpoint, headers=admin, data={"deniedMenus": denied}).ok
        page.evaluate("localStorage.clear()")
        login(page, "wanghy")
        user = {"Authorization": "Bearer " + page.evaluate("localStorage.getItem('zhonganoa_jwt_token')")}
        assert "projectManage" in page.request.get(edition, headers=user).json()["data"]["deniedMenuKeys"]
        assert page.request.get(api_root + "/sales/projects/board", headers=user).status == 403
        assert page.request.get(edition, headers=admin).json()["data"]["deniedMenuKeys"] == []
        page.get_by_role("navigation", name="主应用导航").get_by_text("销售管理", exact=True).click()
        sales = page.get_by_role("navigation", name="销售管理 侧边导航")
        expect(sales.get_by_text("线索管理", exact=True)).to_be_visible()
        expect(sales.get_by_text("项目管理", exact=True)).to_have_count(0)
    finally:
        assert page.request.put(endpoint, headers=admin, data={"deniedMenus": previous}).ok


def test_m01_matrix(page, login, base_url):
    login(page, "admin")
    with page.expect_response(api("/admin/rbac/matrix")) as matrix:
        page.goto(base_url + "/admin/system/portal-auth")
    assert matrix.value.ok
    # The initial role can finish loading after the user selects sales.
    grants = "/admin/roles/role%3Asales/menu-grants"
    with page.expect_response(api(grants)) as grant:
        page.get_by_text("销售职员", exact=True).first.click()
    previous = grant.value.json()["data"]
    page.get_by_text("数据范围与成员").click()
    save = page.get_by_role("button", name="保存配置", exact=True)
    mine = page.get_by_text("仅本人可见", exact=True).last
    related = page.get_by_text("按业务关联", exact=True).last
    assert previous["dataScope"] in ("SELF_ONLY", "BUSINESS_RELATED")
    target, restore = (related, mine) if previous["dataScope"] == "SELF_ONLY" else (mine, related)
    target.click()
    expect(save).to_be_enabled()
    page.get_by_text("重置", exact=True).click()
    expect(save).to_be_disabled()
    target.click()
    page.context.set_offline(True)
    try:
        save.click()
        expect(page.get_by_text("未保存", exact=True)).to_be_visible()
        expect(save).to_be_enabled()
    finally:
        page.context.set_offline(False)
    with page.expect_response(api(grants, "PUT")) as saved:
        save.click()
    assert saved.value.ok
    now = saved.value.json()["data"]
    assert now["dataScope"] != previous["dataScope"]
    for key in ("menuIds", "actionPerms", "deniedMenuKeys"):
        assert set(now[key] or []) == set(previous[key] or [])
    page.reload()
    with page.expect_response(grant.value.url) as loaded:
        page.get_by_text("销售职员", exact=True).first.click()
    assert loaded.value.json()["data"]["dataScope"] == now["dataScope"]
    page.get_by_text("数据范围与成员").click()
    restore.click()
    with page.expect_response(grant.value.url) as restored:
        save.click()
    assert restored.value.json()["data"]["dataScope"] == previous["dataScope"]
    expect(save).to_be_disabled()
    capture(page, "m01-matrix")


def test_m01_sessions(page, login, base_url):
    with page.expect_response(api("/auth/login", "POST")) as previous:
        login(page, "chenzy")
    sid = previous.value.json()["data"]["sessionId"]
    login(page, "admin")
    with page.expect_response(api("/auth/sessions")) as loaded:
        page.goto(base_url + "/admin/system/portal-auth")
    assert loaded.value.ok
    page.get_by_text("登录安全与在线会话").click()
    expect(page.locator("tr").get_by_text("当前会话", exact=True)).to_be_visible()
    page.get_by_placeholder("搜索用户、角色、IP 或终端").fill("chenzy")
    row = page.locator(f'tr[data-row-key="{sid}"]')
    row.get_by_text("强制下线").click()
    page.context.set_offline(True)
    try:
        with page.expect_event("requestfailed", predicate=lambda r: r.method == "DELETE"):
            page.get_by_text("确认下线", exact=True).click()
        expect(page.get_by_text("确认下线", exact=True)).to_be_hidden()
        expect(row).to_be_visible()
    finally:
        page.context.set_offline(False)
    row.get_by_text("强制下线").click()
    with page.expect_response(api("/auth/sessions/" + sid, "DELETE")) as kicked:
        page.get_by_text("确认下线", exact=True).click()
    assert kicked.value.ok
    with page.expect_response(api("/auth/sessions")) as refreshed:
        page.get_by_text("刷新", exact=True).click()
    assert all(r["id"] != sid for r in refreshed.value.json()["data"])
    expect(row).to_have_count(0)


def test_m01_override(page, login, base_url):
    login(page, "admin")
    with page.expect_response(api("/admin/rbac/matrix")) as matrix:
        page.goto(base_url + "/admin/system/portal-auth")
    bindings = matrix.value.json()["data"]["userActionOverrides"] or []
    assert not any(r["userName"] == "王海洋" and r["permission"] == "data:export" for r in bindings)
    page.get_by_text("个人特例", exact=True).click()
    page.get_by_text("添加个人特例", exact=True).first.click()
    page.get_by_role("combobox").last.click()
    page.locator(".ant-select-dropdown input:visible, .ant-select input:focus").first.fill("王海洋")
    page.locator(".ant-select-item-option").filter(has_text="王海洋").first.click()
    confirm = page.get_by_text("确认保存", exact=True)
    page.context.set_offline(True)
    try:
        with page.expect_event("requestfailed", predicate=lambda r: r.method == "PUT"):
            confirm.click()
        expect(confirm).to_be_visible()
        expect(page.get_by_text("已为王海洋", exact=False)).to_have_count(0)
    finally:
        page.context.set_offline(False)
    with page.expect_response(api("/admin/rbac/user-overrides", "PUT")) as result:
        confirm.click()
    assert result.value.ok and result.value.json()["data"]["effect"] == "DENY"
    page.reload()
    page.get_by_text("个人特例", exact=True).click()
    row = page.locator("tr").filter(has_text="王海洋").filter(has_text="特例禁止")
    row.get_by_text("恢复继承").click()
    with page.expect_response(api("/admin/rbac/user-overrides", "PUT")) as result:
        page.get_by_text("确认恢复").click()
    assert result.value.ok and result.value.json()["data"]["effect"] == "CLEAR"
    expect(row).to_have_count(0)


def test_m16_common_settings_retry(page, login):
    login(page, "admin")
    path = "/admin/system/settings"
    with page.expect_response(api(path)) as initial:
        page.goto("/admin/system/common-setting")
    previous = initial.value.json()["data"]["orgSync"]["corpName"]
    company = page.get_by_text("企业名称 *", exact=True).locator("..").locator("input")
    save = page.get_by_text("保存设置", exact=True)
    expect(company).to_have_value(previous)
    changed = "隔离企业" + uuid4().hex[:8]
    company.fill(changed)
    page.context.set_offline(True)
    try:
        with page.expect_event("requestfailed", predicate=lambda r: r.method == "PUT" and r.url.endswith(path)):
            save.click()
        expect(save).to_be_enabled()
        expect(company).to_have_value(changed)
        expect(page.get_by_text("设置已保存", exact=True)).to_have_count(0)
    finally:
        page.context.set_offline(False)
    with page.expect_response(api(path, "PUT")) as saved:
        save.click()
    assert saved.value.ok and saved.value.json()["data"]["orgSync"]["corpName"] == changed
    page.reload()
    expect(company).to_have_value(changed)
    company.fill(previous)
    with page.expect_response(api(path, "PUT")) as restored:
        save.click()
    assert restored.value.json()["data"]["orgSync"]["corpName"] == previous


def test_m16_admin_unknown_account(page, login):
    login(page, "admin")
    path = "/admin/system/admins"
    with page.expect_response(api(path)) as before:
        page.goto("/admin/system/manager-setting")
    assert before.value.ok
    original = before.value.json()["data"]
    page.get_by_text("新增管理员", exact=True).click()
    submit = page.get_by_role("button", name="确定", exact=True)
    submit.click()
    expect(page.get_by_text("请填写姓名与账号", exact=True).first).to_be_visible()
    account = "missing" + uuid4().hex[:10]
    page.get_by_placeholder("姓名", exact=True).fill("无对应成员")
    page.get_by_placeholder("账号", exact=True).fill(account)
    with page.expect_response(api(path, "POST")) as rejected:
        submit.click()
    assert rejected.value.status == 404
    expect(submit).to_be_visible()
    page.get_by_role("button", name="取消", exact=True).click()
    with page.expect_response(api(path)) as after:
        page.reload()
    assert after.value.json()["data"] == original
    page.get_by_placeholder("姓名 / 账号 / 部门").last.fill(account)
    expect(page.locator("tr").filter(has_text=account)).to_have_count(0)


def test_m16_admin_grant_revoke_and_resign(page, login):
    login(page, "admin")
    users, admins = "/admin/org/users", "/admin/system/admins"
    account = "qa" + uuid4().hex[:10]
    name = "经办人" + account
    with page.expect_response(api(users)):
        page.goto("/admin/organization/orguser")
    page.get_by_text("新建成员", exact=True).click()
    page.get_by_placeholder("请输入姓名", exact=True).fill(name)
    page.get_by_placeholder("例如：zhangsan").fill(account)
    with page.expect_response(api(users, "POST")) as created:
        page.get_by_role("button", name="保存", exact=True).click()
    assert created.value.ok
    user_id = created.value.json()["data"]["id"]
    page.goto("/admin/system/manager-setting")
    expect(page.locator("tr").get_by_title("系统至少保留一名系统管理员")).to_be_disabled()
    page.get_by_text("新增管理员", exact=True).click()
    page.get_by_placeholder("姓名", exact=True).fill(name)
    page.get_by_placeholder("账号", exact=True).fill(account)
    with page.expect_response(api(admins, "POST")) as granted:
        page.get_by_role("button", name="确定", exact=True).click()
    assert granted.value.ok
    grant = granted.value.json()["data"]
    assert grant["userId"] == user_id and grant["isSystem"]
    page.reload()
    row = page.locator("tr").filter(has_text=name)
    row.get_by_text("移除", exact=True).click()
    with page.expect_response(api(admins + "/" + grant["id"], "DELETE")) as revoked:
        page.locator(".ant-popconfirm-buttons .ant-btn-primary:visible").click()
    assert revoked.value.ok
    expect(row).to_have_count(0)
    with page.expect_response(api(users)) as reloaded:
        page.goto("/admin/organization/orguser")
    user = next(u for u in reloaded.value.json()["data"] if u["id"] == user_id)
    assert not user["isAdmin"] and user["status"] == "active"
    page.get_by_placeholder("搜姓名 / 账号").last.fill(account)
    member_action(page, row, "办理离职")
    page.get_by_role("button", name="取消", exact=True).click()
    expect(row).to_be_visible()
    member_action(page, row, "办理离职")
    with page.expect_response(api(users + "/" + user_id, "PUT")) as left:
        page.get_by_text("确认离职", exact=True).click()
    assert left.value.json()["data"]["status"] == "resigned"
    expect(row).to_have_count(0)
    page.get_by_role("button", name=re.compile("^离职")).click()
    with page.expect_response(api(users + "/" + user_id, "PUT")) as restored:
        row.get_by_text("恢复", exact=True).click()
    assert restored.value.json()["data"]["status"] == "active"
    expect(row).to_have_count(0)


def test_m16_dictionary(page, login):
    login(page, "admin")
    path = "/admin/system/dictionaries"
    with page.expect_response(api(path)) as loaded:
        page.goto("/admin/system/dataDictionary")
    assert loaded.value.ok
    code = "qa_" + uuid4().hex[:10]
    page.get_by_text("新增字典", exact=True).click()
    key = page.get_by_placeholder("例如 contractStage")
    key.fill("1" + code)
    page.get_by_placeholder("例如 合同履约阶段").fill("隔离字典" + code)
    create = page.get_by_text("创建并维护选项", exact=True)
    create.click()
    expect(page.get_by_text("字典编码仅支持字母开头及字母数字下划线").first).to_be_visible()
    key.fill(code)
    with page.expect_response(api(path, "POST")) as created:
        create.click()
    assert created.value.ok
    entry = page.get_by_placeholder("如 option_1")
    label = page.get_by_placeholder("如 重点客户")
    add = page.get_by_role("button", name="添加", exact=True)
    endpoint = path + "/" + code + "/items"
    entry.fill("opt")
    label.fill("选项原值")
    page.get_by_placeholder("序号", exact=True).fill("999")
    with page.expect_response(api(endpoint, "POST")) as added:
        add.click()
    assert added.value.ok
    expect(entry).to_have_value("")
    entry.fill("opt")
    label.fill("不应覆盖")
    with page.expect_response(api(endpoint, "POST")) as duplicate:
        add.click()
    assert duplicate.value.status == 409
    page.reload()
    page.get_by_placeholder("编码 / 名称 / 选项").last.fill(code)
    page.locator("tr").filter(has_text=code).get_by_text("维护选项").click()
    expect(page.get_by_text("字典选项清单", exact=True)).to_be_visible()
    row = page.locator("tr.oa-row").filter(has_text="选项原值")
    expect(row).to_have_count(1)
    expect(row).to_contain_text("999")
    expect(page.get_by_text("不应覆盖", exact=True)).to_have_count(0)


def test_m16_monitor(page, login):
    login(page, "admin")
    erp, events = api("/integrations/erp/outbox"), api("/admin/monitor/events")
    with page.expect_response(erp) as queue, page.expect_response(events) as logs:
        page.goto("/admin/system/erp-monitor")
    assert queue.value.ok and logs.value.ok
    page.get_by_placeholder("搜单号、类型或失败原因").fill(uuid4().hex)
    expect(page.get_by_text("暂无匹配的 ERP 同步任务").last).to_be_visible()
    page.get_by_text("事件投递日志", exact=True).click()
    page.get_by_placeholder("搜事件类型、通道或对象").fill(uuid4().hex)
    expect(page.get_by_text("暂无匹配的事件投递记录").last).to_be_visible()
    with page.expect_response(erp) as queue, page.expect_response(events) as logs:
        page.get_by_title("刷新队列数据").click()
    assert queue.value.ok and logs.value.ok
    expect(page.get_by_text("立即重试", exact=True)).to_have_count(0)


def test_m16_business_rules(page, login):
    login(page, "admin")
    page.goto("/admin/system/business-rules")
    expect(page.get_by_text("全局报价参数", exact=True)).to_be_visible()
    page.get_by_text("单号规则", exact=True).click()
    search = page.get_by_placeholder("搜索单据名称、前缀、样本...")
    expect(page.get_by_title("点击复制样本").first).to_be_visible()
    search.fill(uuid4().hex)
    expect(page.get_by_text("未找到匹配的编号规则").first).to_be_visible()
    search.clear()
    edit = page.locator("tr").get_by_text("编辑", exact=True).first
    edit.click()
    prefix = page.get_by_placeholder("如 ZA-XS")
    original = prefix.input_value()
    prefix.fill("QATEMP")
    page.get_by_role("button", name="取消", exact=True).click()
    expect(prefix).to_be_hidden()
    edit.click()
    expect(prefix).to_have_value(original)
    page.get_by_role("button", name="取消", exact=True).click()
    page.get_by_text("合同与财务", exact=True).click()
    expect(page.get_by_placeholder("搜索模板名、编码、签约主体...")).to_be_visible()
    page.get_by_text("原厂矩阵", exact=True).click()
    page.get_by_placeholder("搜索品牌名、编码、别名...").fill(uuid4().hex)
    expect(page.get_by_text("暂无匹配的原厂品牌").first).to_be_visible()
    page.get_by_text("交付与 SLA", exact=True).click()
    expect(page.get_by_text("保存交付规则", exact=True)).to_be_visible()
    page.get_by_text("日历与人资", exact=True).click()
    expect(page.get_by_text("工作日报提交与提醒规则", exact=True)).to_be_visible()


def test_m16_config_edit_cancel(page, login):
    login(page, "admin")
    page.goto("/admin/system/sales-methodology")
    expect(page.get_by_text("阶段名称", exact=True)).to_be_visible()
    page.get_by_text("方法论模板", exact=True).click()
    expect(page.get_by_placeholder("如：C631S 赢单分析")).to_be_visible()

    page.goto("/admin/system/workflow-studio")
    search = page.get_by_placeholder("搜索流程名称或编码")
    search.fill(uuid4().hex)
    expect(page.get_by_text("没有匹配的流程模板", exact=True)).to_be_visible()
    search.clear()
    expect(page.get_by_text("没有匹配的流程模板", exact=True)).to_be_hidden()
    new = page.get_by_role("button", name="新建流程", exact=True)
    new.click()
    create = page.get_by_text("创建并配置节点", exact=True)
    expect(create).to_be_disabled()
    name = page.get_by_placeholder("如：固定资产申购审批")
    name.fill("取消的审批")
    expect(create).to_be_enabled()
    page.get_by_role("button", name="取消", exact=True).click()
    expect(name).to_be_hidden()
    new.click()
    expect(name).to_have_value("")
    page.get_by_role("button", name="取消", exact=True).click()

    page.goto("/admin/system/ai-agents")
    expect(page.get_by_text("知识问答命中测试", exact=True)).to_be_visible()
    page.get_by_text("人设与快捷提问", exact=True).first.click()
    assistant = page.get_by_text("数字助理名称", exact=True).locator("..").locator("input")
    original = assistant.input_value()
    assistant.fill("仅编辑未保存")
    page.get_by_text("撤销编辑", exact=True).click()
    expect(assistant).to_have_value(original)
    page.get_by_text("模型与数据接入", exact=True).click()
    expect(page.get_by_text("推理模式与模型接口配置", exact=True)).to_be_visible()


def test_m16_storage(page, login, base_url):
    login(page, "admin")
    page.goto(base_url + "/admin/system/integration-setting")
    with page.expect_response("**/settings/test?channel=storage", timeout=6000) as result:
        page.get_by_text("测试连接", exact=True).click()
    # The isolated runner denies both probe routes before any outbound connection.
    assert result.value.status == 403
    assert not result.value.request.post_data
    expect(page.get_by_text("未获准测试连接").first).to_be_visible()
    capture(page, "m16-storage")
    for label, channel in [("附件预览", "preview"), ("邮件服务", "mail"), ("消息与短信", "notify")]:
        page.get_by_text(label, exact=True).click()
        with page.expect_response("**/settings/test?channel=" + channel) as blocked:
            page.get_by_text("测试连接", exact=True).click()
        assert blocked.value.status == 403 and not blocked.value.request.post_data
    page.get_by_text("文件存储", exact=True).click()
    access = page.get_by_placeholder("留空保持当前凭据", exact=True)
    secret = page.get_by_placeholder("留空保持当前密钥", exact=True)
    values = [uuid4().hex, uuid4().hex]
    endpoint = "storage-" + uuid4().hex[:8] + ".invalid"
    page.get_by_text("服务地址", exact=True).locator("..").locator("input").fill(endpoint)
    access.fill(values[0])
    secret.fill(values[1])
    page.get_by_text("测试连接", exact=True).click()
    expect(page.get_by_text("请先保存配置再测试").first).to_be_visible()
    page.get_by_text("邮件服务", exact=True).click()
    page.get_by_text("SMTP 服务器", exact=True).locator("..").locator("input").fill("mail-" + endpoint)
    with page.expect_response(api("/admin/system/settings", "PUT")) as saved:
        page.get_by_text("保存配置", exact=True).click()
    assert saved.value.ok
    page.get_by_text("文件存储", exact=True).click()
    if any(x in saved.value.text() for x in values):
        pytest.fail("storage credentials echoed")
    expect(access).to_have_value("")
    expect(secret).to_have_value("")
    with page.expect_response(api("/admin/system/settings")) as refreshed:
        page.reload()
    storage = refreshed.value.json()["data"]["storage"]
    if any(x in refreshed.value.text() for x in values):
        pytest.fail("storage credentials echoed")
    mail = refreshed.value.json()["data"]["mail"]
    assert mail["smtpHost"] == "mail-" + endpoint
    assert mail.get("smtpPort") == 465 and mail.get("useSsl") is True
    assert storage["endpoint"] == endpoint
    assert storage.get("protocol") == "MinIO / S3" and storage.get("useSSL") is False
    assert storage["accessKeyMasked"] == storage["secretKeyMasked"] == "****"
    expect(access).to_have_value("")
    expect(secret).to_have_value("")


def test_m16_external(page, login, base_url):
    login(page, "admin")
    page.goto(base_url + "/admin/system/integration-setting")
    with page.expect_response(api("/admin/system/external-configs")) as configs:
        page.get_by_text("外部服务", exact=True).click(timeout=6000)
    assert configs.value.ok

    code = "g1_" + uuid4().hex[:10]
    key, secret = uuid4().hex, uuid4().hex
    page.get_by_text("新增对接").click()
    page.get_by_placeholder("例如 amap_map").fill(code)
    page.get_by_placeholder("例如 高德地图服务").fill("停用联调" + code)
    page.get_by_placeholder("例如 高德开放平台").fill("隔离环境")
    page.get_by_placeholder("https://", exact=True).fill("https://g1.invalid/" + code)
    page.get_by_placeholder("留空保持当前 Key").fill(key)
    page.get_by_placeholder("留空保持当前 Secret").fill(secret)
    expect(page.get_by_text("启用状态").locator("..").get_by_role("switch")).not_to_be_checked()
    with page.expect_response(api("/admin/system/external-configs", "POST")) as created:
        page.get_by_text("保存配置", exact=True).click()
    assert created.value.ok
    item = created.value.json()["data"]
    assert item["code"] == code and item["enabled"] is False
    assert item["apiKeyMasked"] and item["apiSecretMasked"]
    if any(x in created.value.text() for x in (key, secret)):
        pytest.fail("credential in configuration response")
    with page.expect_response(api("/admin/system/external-configs")) as refreshed:
        page.reload()
    if any(x in refreshed.value.text() for x in (key, secret)):
        pytest.fail("credential in configuration list")
    page.get_by_placeholder("编码 / 服务名称 / 地址").last.fill(code)
    row = page.locator("tr").filter(has_text=code)
    row.get_by_text("配置", exact=True).click()
    for name in ["Key", "Secret"]:
        assert not page.get_by_placeholder("留空保持当前 " + name).input_value()
    page.get_by_placeholder("简述该接口服务的业务用途").fill("只保存配置")
    with page.expect_response(api("/admin/system/external-configs/" + item["id"], "PUT")) as edited:
        page.get_by_text("保存配置", exact=True).click()
    assert edited.value.ok and edited.value.json()["data"]["apiSecretMasked"]
    expect(page.get_by_text("保存配置", exact=True)).to_be_hidden()
    capture(page, "m16-external")
    expect(row.get_by_text("测试", exact=True)).to_be_disabled()
    page.get_by_text("新增对接").click()
    page.get_by_placeholder("例如 amap_map").fill(code)
    page.get_by_placeholder("例如 高德地图服务").fill("不应保存")
    page.get_by_placeholder("例如 高德开放平台").fill("隔离环境")
    page.get_by_placeholder("https://", exact=True).fill("https://g1.invalid/?query=invalid")
    page.get_by_text("保存配置", exact=True).click()
    expect(page.get_by_text("请输入不含凭据和参数的 HTTPS 地址")).to_be_visible()
    page.get_by_placeholder("https://", exact=True).fill("https://g1.invalid/")
    with page.expect_response(api("/admin/system/external-configs", "POST")) as duplicate:
        page.get_by_text("保存配置", exact=True).click()
    assert duplicate.value.status == 409
    expect(page.get_by_text("保存配置", exact=True)).to_be_enabled()
    page.get_by_text("取消", exact=True).last.click()
    expect(row).to_have_count(1)
    with page.expect_response(api("/admin/system/audit-logs")) as logs:
        page.goto(base_url + "/admin/system/log")
    if any(x in logs.value.text() for x in (key, secret)):
        pytest.fail("credential in audit response")


def test_m16_audit(page, login, base_url):
    login(page, "admin")
    page.goto(base_url + "/admin/system/log")
    expect(page.get_by_text("哈希链完整", exact=False)).to_be_visible()
    search = page.get_by_placeholder("操作人 / 对象 / IP").last
    delayed = []
    missing = uuid4().hex
    old = "**/admin/system/audit-logs?*keyword=" + missing + "*"
    page.route(old, lambda route: delayed.append(route), times=1)
    with page.expect_request(old):
        search.fill(missing)
    with page.expect_response(lambda r: api("/admin/system/audit-logs")(r) and "keyword=admin" in r.url) as logs:
        search.fill("admin")
    records = logs.value.json()["data"]
    assert records["summary"]["allValid"] and records["items"]
    with page.expect_response(old) as outdated:
        delayed.pop().continue_()
    assert not outdated.value.json()["data"]["items"]
    page.wait_for_load_state("networkidle")
    expect(page.locator("tr").get_by_text("#" + str(records["items"][0]["seqNo"]), exact=True)).to_be_visible()
    with page.expect_download() as download, page.expect_response(api("/admin/system/audit-logs/export")) as export:
        page.get_by_text("导出审计").click()
    assert export.value.ok and "keyword=admin" in export.value.url
    with download.value.path().open(encoding="utf-8-sig", newline="") as stream:
        items = list(csv.DictReader(stream))
    assert len(items) == records["total"]
    assert all(row["哈希校验"] == "通过" for row in items)
    assert [int(row["序号"]) for row in items[:len(records["items"])]] == [x["seqNo"] for x in records["items"]]
    capture(page, "m16-audit")


def test_m16_menu_canvas(page, login):
    login(page, "admin")
    path = "/admin/menus"
    with page.expect_response(api(path)) as loaded:
        page.goto("/admin/system/menu-manage")
    assert loaded.value.ok
    code = "g1_" + uuid4().hex[:10]
    name = "隔离目录" + code
    new = page.get_by_text("新建菜单", exact=True)
    title = page.get_by_placeholder("如：客户档案")
    new.click()
    title.fill(name)
    page.get_by_role("button", name="取消", exact=True).click()
    expect(title).to_be_hidden()
    new.click()
    expect(title).to_have_value("")
    title.fill(name)
    page.get_by_placeholder("crm_customer", exact=True).fill(code)
    with page.expect_response(api(path, "POST")) as created:
        page.get_by_text("创建节点", exact=True).click()
    assert created.value.ok
    item = created.value.json()["data"]
    assert item["menuType"] == "M" and item["menuKey"] == code
    node = page.locator(f'[data-dir-id="{item["id"]}"]')
    endpoint = path + "/" + item["id"]
    expect(node).to_contain_text(name)
    page.reload()
    node.click()
    editor = page.get_by_text("菜单名称", exact=True).locator("..").locator("input")
    expect(editor).to_have_value(name)
    editor.fill(name + "改")
    with page.expect_response(api(endpoint, "PUT")) as changed:
        page.get_by_text("保存修改", exact=True).click()
    assert changed.value.ok
    expect(node).to_contain_text(name + "改")
    page.reload()
    node.click()
    expect(editor).to_have_value(name + "改")
    page.get_by_role("button", name="删除" + name + "改", exact=True).click()
    with page.expect_response(api(endpoint, "DELETE")) as removed:
        page.get_by_text("确认删除", exact=True).click()
    assert removed.value.ok
    expect(node).to_have_count(0)
    with page.expect_response(api(path)) as refreshed:
        page.reload()
    assert refreshed.value.ok and code not in refreshed.value.text()


@pytest.mark.parametrize("kind,route,resource,key_hint,name_hint,search", [
    ("岗位", "organization/post", "posts", "如：POST_SALES_KA", "如：大客户销售经理", "搜岗位名称或编码"),
    ("参数", "system/param-config", "configs", "如：sales.margin.redline_pct", "如：销售报价毛利红线阈值", "搜参数名称或键名"),
])
def test_m16_foundation(page, login, base_url, kind, route, resource, key_hint, name_hint, search):
    login(page, "admin")
    path = "/admin/" + resource
    with page.expect_response(api(path)) as loaded:
        page.goto(base_url + "/admin/" + route)
    assert loaded.value.ok
    code = "g1_" + uuid4().hex[:10]
    name = "隔离" + kind + code
    new = page.get_by_text("新建" + kind, exact=True).first
    new.click()
    page.get_by_placeholder(name_hint).fill(name)
    page.get_by_text("取消", exact=True).last.click()
    expect(page.get_by_placeholder(name_hint)).to_be_hidden()
    new.click()
    expect(page.get_by_placeholder(name_hint)).to_have_value("")
    page.get_by_placeholder(key_hint).fill(code)
    page.get_by_placeholder(name_hint).fill(name)
    if resource == "configs":
        page.get_by_placeholder("请输入参数值").fill("初始值")
    with page.expect_response(api(path, "POST")) as created:
        page.get_by_text("创建" + kind, exact=True).click()
    assert created.value.ok
    item = created.value.json()["data"]
    expect(page.get_by_placeholder(name_hint)).to_be_hidden()
    page.reload()
    page.get_by_placeholder(search).last.fill(name)
    row = page.locator("tr").filter(has_text=name)
    row.get_by_text("编辑", exact=True).click()
    expect(page.get_by_placeholder(name_hint)).to_have_value(name)
    page.get_by_placeholder(name_hint).fill(name + "改")
    with page.expect_response(api(path + "/" + item["id"], "PUT")) as updated:
        page.get_by_text("保存修改").click()
    assert updated.value.ok
    expect(page.get_by_placeholder(name_hint)).to_be_hidden()
    page.reload()
    page.get_by_placeholder(search).last.fill(name)
    expect(row).to_contain_text(name + "改")
    capture(page, "m16-" + resource)
    row.get_by_text("删除", exact=True).click()
    with page.expect_response(api(path + "/" + item["id"], "DELETE")) as removed:
        page.locator(".ant-popconfirm-buttons .ant-btn-primary:visible").click(timeout=3500)
    assert removed.value.ok
    expect(row).to_have_count(0)
    with page.expect_response(api(path)) as refreshed:
        page.reload()
    assert refreshed.value.ok and code not in refreshed.value.text()
    page.get_by_placeholder(search).last.fill(name)
    expect(row).to_have_count(0)


def test_m16_oauth(page, login, base_url):
    login(page, "admin")
    page.goto(base_url + "/admin/system/apiConfiguration")
    code = "g1-" + uuid4().hex[:12]
    page.get_by_text("新增客户端").click()
    page.get_by_placeholder("例如 bi-sync-client").fill(code)
    page.get_by_placeholder("https://", exact=True).fill("https://g1.invalid/callback")
    path = "/admin/system/oauth-clients"
    with page.expect_response(api(path, "POST")) as created:
        page.get_by_text("创建并生成密钥").click()
    assert created.value.ok
    item = created.value.json()["data"]
    assert item["clientSecretMasked"] == "****"
    expect(page.get_by_text("客户端密钥已签发")).to_have_count(0)
    row = page.locator("tr").filter(has_text=code)
    row.get_by_text("重置", exact=True).click()
    endpoint = path + "/" + item["id"]
    with page.expect_response(api(endpoint + "/rotate-secret", "POST")) as rotated:
        page.locator(".ant-popconfirm-buttons .ant-btn-primary:visible").click()
    assert rotated.value.ok
    expect(page.get_by_text("复制密钥", exact=True)).to_be_visible()
    value = rotated.value.json()["data"]["oneTimeSecret"]
    if not value or value in page.content():
        pytest.fail("invalid or exposed secret")
    page.get_by_text("我已妥善保存").click()
    with page.expect_response(api(path)) as reopened:
        page.reload()
    if value in reopened.value.text() or value in page.content():
        pytest.fail("persisted secret")
    row.get_by_text("删除", exact=True).click()
    with page.expect_response(api(endpoint, "DELETE")) as removed:
        page.locator(".ant-popconfirm-buttons .ant-btn-primary:visible").click()
    assert removed.value.ok
    expect(row).to_have_count(0)


def test_m16_runtime(page, login, base_url):
    login(page, "admin")
    with page.expect_response(api("/admin/system/runtime")) as result:
        page.goto(base_url + "/admin/system/license")
    assert result.value.ok
    data = result.value.json()["data"]
    assert not data["minio"] and not data["rabbitmq"]
    table = page.locator(".ant-table-tbody")
    expect(table.get_by_text("MinIO 对象存储")).to_be_visible()
    expect(table.get_by_text(re.compile(r"^\d+ ms$"))).to_have_count(0)
    expect(page.get_by_text("授权席位", exact=True)).to_have_count(0)
    capture(page, "m16-runtime")

def test_external_config_staged_before_use(page, login):
    login(page, "admin")
    page.goto("/admin/system/integration-setting")
    with page.expect_response(api("/admin/system/external-configs")):
        page.get_by_text("外部服务", exact=True).click()
    code="ocr_"+uuid4().hex[:9]
    page.get_by_text("新增对接").click()
    page.get_by_placeholder("例如 amap_map").fill(code)
    page.get_by_placeholder("例如 高德地图服务").fill(code)
    page.get_by_placeholder("例如 高德开放平台").fill("测试配置")
    page.get_by_placeholder("https://", exact=True).fill("https://ocr.invalid/v1")
    page.get_by_label("服务类别", exact=True).click()
    page.locator(".ant-select-item-option-content").filter(has_text="截图识别").first.click()
    page.get_by_placeholder("留空保持当前 Key").fill(uuid4().hex)
    with page.expect_response(api("/admin/system/external-configs","POST")) as result:
        page.get_by_text("保存配置",exact=True).click()
    item=result.value.json()["data"]
    assert item["enabled"] is False and item["serviceType"]=="截图识别" and item["apiKeyMasked"]
    page.get_by_placeholder("编码 / 服务名称 / 地址").last.fill(code)
    row=page.locator("tr").filter(has_text=code)
    expect(row.get_by_text("测试",exact=True)).to_be_disabled()
    row.get_by_text("配置",exact=True).click()
    page.get_by_placeholder("https://",exact=True).fill("https://another.invalid")
    expect(page.get_by_text("更换地址后需重新填写凭据")).to_be_visible()
    with page.expect_response(api("/admin/system/external-configs/"+item["id"],"PUT")) as changed:
        page.get_by_text("保存配置",exact=True).click()
    assert not changed.value.json()["data"]["apiKeyMasked"]
