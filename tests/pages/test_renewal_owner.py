"""专项验收单独使用新建的隔离测试库，不修改在用人员授权。"""
from urllib.parse import urlsplit

from playwright.sync_api import expect


def test_renewal_owner(page, login, base_url):
    api = base_url + "/api/v1"
    root = "/operations/renewals"
    board = root + "/board"

    def auth():
        return {"Authorization": "Bearer " + page.evaluate("localStorage.getItem('zhonganoa_jwt_token')")}

    login(page, "admin")
    admin = auth()
    initial = page.request.get(api + board, headers=admin).json()["data"]["items"]
    # Two operators may trigger the same scan. A competing request may return busy
    # or see that no new assets remain. Neither outcome can create extra rows.
    scans = page.evaluate("""async path => {
        const headers = {
            Authorization: 'Bearer ' + localStorage.getItem('zhonganoa_jwt_token'),
            'Content-Type': 'application/json'
        };
        return Promise.all([1, 2].map(async () => {
            const res = await fetch(path, {method: 'POST', headers, body: '{}'});
            const body = await res.json();
            return [res.status, body.data?.createdCount];
        }));
    }""", api + root + "/scan-expiring")
    assert all(status in (200, 409) for status, _ in scans)
    counts = [count for status, count in scans if status == 200]
    assert counts and sum(count > 0 for count in counts) <= 1
    renewals = page.request.get(api + board, headers=admin).json()["data"]["items"]
    assert len(renewals) == len(initial) + sum(counts)
    assert len({row["id"] for row in renewals}) == len(renewals)
    assert len(renewals) >= 2
    page.evaluate("localStorage.clear()")
    login(page, "wanghy")
    owner = auth()
    profile = page.request.get(api + "/auth/me", headers=owner).json()["data"]
    denied = page.request.get(api + board, headers=owner)
    assert denied.status == 403
    for permission in ("operation.renewal:view", "operation.renewal:update", "operation.renewal:confirm",
                       "field:unmaskAmount", "commerce.salesContract:view", "commerce.salesContract:edit"):
        saved = page.request.put(api + "/admin/rbac/user-overrides", headers=admin, data={
            "userId": profile["id"], "userName": profile["name"], "permission": permission, "effect": "ALLOW"
        })
        assert saved.ok, (permission, saved.status)
    with page.expect_response("**" + board + "*") as response:
        page.goto(base_url + "/application/operation/renewProjectManage")
    assert response.value.ok
    mine = response.value.json()["data"]["items"]
    assert 0 < len(mine) < len(renewals)
    assert all(row["owner"] == profile["name"] for row in mine)
    row = mine[0]
    path = root + "/" + row["id"]
    page.get_by_role("button", name="参与跟进池", exact=False).click()
    page.get_by_text(row["customer"], exact=True).filter(visible=True).first.click()

    def patch(action):
        with page.expect_response(lambda r: r.request.method == "PATCH" and urlsplit(r.url).path == "/api/v1" + path) as result:
            action()
        assert result.value.ok
        page.wait_for_load_state("networkidle")

    page.get_by_role("button", name="确认续签", exact=True).click()
    expect(page.get_by_text("请先填写大于零的续费金额")).to_be_visible()
    page.get_by_label("续费金额（元）").fill("1860.25")
    patch(page.get_by_role("button", name="保存金额").click)
    for text in ("已覆盖原在保核心设备", "客户年度维保预算"):
        patch(page.get_by_role("checkbox", name=text).click)
    with page.expect_response("**" + path + "/confirm-win") as result:
        page.get_by_role("button", name="确认续签", exact=True).click()
    assert result.value.ok, result.value.status
    won = result.value.json()["data"]
    assert won["contractCode"] and won["workflowId"]
    replay = page.request.post(api + path + "/confirm-win", headers=owner, data={})
    assert replay.ok and replay.json()["data"]["workflowId"] == won["workflowId"]
    refreshed = page.request.get(api + board, headers=owner).json()["data"]["items"]
    saved = next(r for r in refreshed if r["id"] == row["id"])
    assert saved["amount"] == 1860.25 and saved["renewalContractCode"] == won["contractCode"]
    assert saved["progress"] == 100
    assert page.request.post(api + root + "/scan-expiring", headers=admin, data={}).json()["data"]["createdCount"] == 0

def test_abandoned_renewal_is_archived(page, login, base_url):
    login(page)
    root = base_url + "/api/v1/operations/renewals"
    headers = {"Authorization": "Bearer " + page.evaluate("localStorage.getItem('zhonganoa_jwt_token')")}
    assert page.request.post(root + "/scan-expiring", headers=headers, data={}).ok
    with page.expect_response("**/operations/renewals/board*") as loaded:
        page.goto("/application/operation/renewProjectManage")
    rows = loaded.value.json()["data"]["items"]
    row = next(r for r in rows if r["status"] == "参与" and r["progress"] < 100)
    page.get_by_role("button", name="参与跟进池").click()
    page.locator("div.group.cursor-pointer:visible").filter(has_text=row["code"]).get_by_text(row["customer"], exact=True).click()
    abandon = page.get_by_role("button", name="弃续", exact=True)
    abandon.click()
    reason = page.get_by_placeholder("补充客户反馈、价格差距或后续二次激活时机")
    reason.fill("取消后应清空")
    page.get_by_role("button", name="取消", exact=True).click()
    abandon.click()
    expect(reason).to_have_value("")
    reason.fill("设备已撤场")
    page.get_by_role("button", name="设备下线停用").click()
    target = root + "/" + row["id"]
    with page.expect_response(target + "/mark-lost") as closed:
        page.get_by_role("button", name="确认弃续归档").click()
    assert closed.value.ok
    page.wait_for_load_state("networkidle")
    stale = page.request.patch(target, headers=headers, data={"extra": "迟到的备注"})
    assert stale.status == 409
    page.reload(wait_until="networkidle")
    expect(page.get_by_role("button", name="参与跟进池")).to_be_visible()
    expect(page.get_by_text(row["code"], exact=True)).to_have_count(0)
    fresh = page.request.get(root + "/board", headers=headers)
    assert fresh.ok and row["id"] not in {r["id"] for r in fresh.json()["data"]["items"]}
    history = page.request.get(root, headers=headers).json()["data"]["pools"]
    saved, = [r for pool in history.values() for r in pool["items"] if r["id"] == row["id"]]
    assert saved["stage"] == "已弃续"
    assert "设备下线停用" in saved["extra"] and "设备已撤场" in saved["extra"]
    assert page.request.post(root + "/scan-expiring", headers=headers, data={}).json()["data"]["createdCount"] == 0
