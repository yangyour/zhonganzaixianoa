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
