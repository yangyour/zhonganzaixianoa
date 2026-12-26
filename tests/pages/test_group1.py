"""Run only against the disposable group 1 schema and browser gateway."""
import csv
import os
import re
from pathlib import Path
from uuid import uuid4

import pytest
from playwright.sync_api import expect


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
    expect(page.get_by_text("暂无访问权限", exact=True)).to_be_visible()
    expect(page.get_by_text("保存权限配置")).to_have_count(0)
    expect(page.get_by_text("登录安全与在线会话")).to_have_count(0)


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
        page.get_by_text("销售管理", exact=True).first.click()
        expect(page.get_by_text("线索管理", exact=True).first).to_be_visible()
        expect(page.get_by_text("项目管理", exact=True)).to_have_count(0)
    finally:
        assert page.request.put(endpoint, headers=admin, data={"deniedMenus": previous}).ok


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
    page.get_by_placeholder("编码 / 服务名称 / 地址").fill(code)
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
    with page.expect_response(lambda r: api("/admin/system/audit-logs")(r) and "keyword=admin" in r.url) as logs:
        page.get_by_placeholder("操作人 / 对象 / IP").fill("admin")
    records = logs.value.json()["data"]
    assert records["summary"]["allValid"] and records["items"]
    with page.expect_download() as download, page.expect_response(api("/admin/system/audit-logs/export")) as export:
        page.get_by_text("导出审计").click()
    assert export.value.ok and "keyword=admin" in export.value.url
    with download.value.path().open(encoding="utf-8-sig", newline="") as stream:
        items = list(csv.DictReader(stream))
    assert len(items) == records["total"]
    assert all(row["哈希校验"] == "通过" for row in items)
    assert [int(row["序号"]) for row in items[:len(records["items"])]] == [x["seqNo"] for x in records["items"]]
    capture(page, "m16-audit")


@pytest.mark.parametrize("kind,route,resource,key_hint,name_hint,search", [
    ("菜单", "system/menu-manage", "menus", "如：crm_customer_list", "如：客户档案", "搜菜单名、路由或权限标识"),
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
    page.get_by_placeholder(search).fill(name)
    row = page.locator("tr").filter(has_text=name)
    row.get_by_text("编辑", exact=True).click()
    expect(page.get_by_placeholder(name_hint)).to_have_value(name)
    page.get_by_placeholder(name_hint).fill(name + "改")
    with page.expect_response(api(path + "/" + item["id"], "PUT")) as updated:
        page.get_by_text("保存修改").click()
    assert updated.value.ok
    expect(page.get_by_placeholder(name_hint)).to_be_hidden()
    page.reload()
    page.get_by_placeholder(search).fill(name)
    expect(row).to_contain_text(name + "改")
    capture(page, "m16-" + resource)
    row.get_by_text("删除", exact=True).click()
    with page.expect_response(api(path + "/" + item["id"], "DELETE")) as removed:
        page.locator(".ant-popconfirm-buttons .ant-btn-primary:visible").click(timeout=3500)
    assert removed.value.ok
    expect(row).to_have_count(0)
    page.reload()
    page.get_by_placeholder(search).fill(name)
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
    page.get_by_placeholder("编码 / 服务名称 / 地址").fill(code)
    row=page.locator("tr").filter(has_text=code)
    expect(row.get_by_text("测试",exact=True)).to_be_disabled()
    row.get_by_text("配置",exact=True).click()
    page.get_by_placeholder("https://",exact=True).fill("https://another.invalid")
    expect(page.get_by_text("更换地址后需重新填写凭据")).to_be_visible()
    with page.expect_response(api("/admin/system/external-configs/"+item["id"],"PUT")) as changed:
        page.get_by_text("保存配置",exact=True).click()
    assert not changed.value.json()["data"]["apiKeyMasked"]
