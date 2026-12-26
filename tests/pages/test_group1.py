"""Run only against the disposable group 1 schema and browser gateway."""
import os
from pathlib import Path
from uuid import uuid4

import pytest
from playwright.sync_api import expect


@pytest.fixture(autouse=True)
def isolated(base_url):
    assert base_url.rstrip("/") == "http://127.0.0.1:18111"


def capture(page, name):
    folder = Path(os.environ["TEMP"]) / "oa-dispatch-febe29a/pages/evidence/g1"
    folder.mkdir(parents=True, exist_ok=True)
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
    expect(page.get_by_text("请输入企业账号和登录密码").first).to_be_visible()
    capture(page, "m01-login")
    page.get_by_placeholder("请输入企业账号").fill("admin")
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
    expect(page.get_by_text("保存权限配置")).to_have_count(0)
    expect(page.get_by_text("登录安全与在线会话")).to_have_count(0)


def test_m01_matrix(page, login, base_url):
    login(page, "admin")
    with page.expect_response(api("/admin/rbac/matrix")) as matrix:
        page.goto(base_url + "/admin/system/portal-auth")
    assert matrix.value.ok
    with page.expect_response("**/menu-grants") as grant:
        page.get_by_text("销售职员", exact=True).first.click()
    previous = grant.value.json()["data"]
    page.get_by_text("数据范围与成员").click()
    save = page.get_by_text("保存权限配置")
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
    with page.expect_response("**/menu-grants") as saved:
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
    expect(page.get_by_text("当前会话", exact=True)).to_be_visible()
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
    page.get_by_text("个人特例（全公司生效）").click()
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
    page.get_by_text("个人特例（全公司生效）").click()
    row = page.locator("tr").filter(has_text="王海洋").filter(has_text="特例禁止")
    row.get_by_text("恢复继承").click()
    with page.expect_response(api("/admin/rbac/user-overrides", "PUT")) as result:
        page.get_by_text("确认恢复").click()
    assert result.value.ok and result.value.json()["data"]["effect"] == "CLEAR"
    expect(row).to_have_count(0)
