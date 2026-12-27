"""Customer opportunity page against the disposable group 1 backend."""
import os
from pathlib import Path
from uuid import uuid4

import pytest
from playwright.sync_api import expect


PATH = "/application/operation/customerManageOperation"
API = "/api/v1/operations/customer-operations"


def response(path, method="GET"):
    return lambda r: r.request.method == method and r.url.split("?")[0].endswith(path)


@pytest.fixture
def operations(page, login, base_url):
    login(page, "admin")
    with page.expect_response(response(API)) as result:
        page.goto(base_url + PATH)
    assert result.value.ok
    return result.value.json()["data"]


def test_m13_empty_and_reconnect(operations, page):
    expect(page.locator("tbody tr").filter(has_text="详情")).to_have_count(len(operations))
    if not operations:
        expect(page.get_by_text("暂无匹配单据").filter(visible=True)).to_be_visible()
    search = page.get_by_placeholder("搜索编号、项目或客户")
    search.fill(uuid4().hex)
    expect(page.get_by_text("暂无匹配单据").filter(visible=True)).to_be_visible()
    search.clear()
    refresh = page.get_by_role("button", name="刷新经营机会")
    page.context.set_offline(True)
    try:
        with page.expect_event("requestfailed", predicate=lambda r: r.url.endswith(API)):
            refresh.click(timeout=4000)
        expect(page.get_by_text("经营机会加载失败").filter(visible=True)).to_be_visible()
        expect(page.locator("tbody tr").filter(has_text="详情")).to_have_count(0)
        expect(page.get_by_text("JY-202612-122")).to_have_count(0)
    finally:
        page.context.set_offline(False)
    with page.expect_response(response(API)) as restored:
        refresh.click()
    assert restored.value.ok
    expect(page.get_by_text("经营机会加载失败")).to_have_count(0)
    expect(page.locator("tbody tr").filter(has_text="详情")).to_have_count(len(operations))


def test_m13_create_cancel_and_advance(operations, page):
    title = "经营验证" + uuid4().hex[:10]
    create = page.get_by_role("button", name="发起经营", exact=True)
    create.click()
    field = page.get_by_placeholder("请输入机会名称")
    field.fill(title, timeout=4000)
    page.get_by_text("取消", exact=True).last.click()
    expect(field).to_have_count(0)
    with page.expect_response(response("/api/v1/customers")) as customers:
        create.click()
    assert customers.value.ok and customers.value.json()["data"]["items"]
    expect(field).to_have_value("")
    field.fill(title)
    page.get_by_placeholder("0.00").fill("-20")
    page.get_by_role("dialog").get_by_role("combobox").click()
    page.locator(".ant-select-item-option:visible").first.click()
    page.get_by_text("创建机会", exact=True).click()
    expect(page.get_by_text("请输入非负金额，最多两位小数")).to_be_visible()
    page.get_by_placeholder("0.00").fill("123.45")
    with page.expect_response(response(API, "POST")) as created:
        page.get_by_text("创建机会", exact=True).click()
    assert created.value.ok
    item = created.value.json()["data"]
    assert item["title"] == title and item["stage"] == "机会分析"
    row = page.locator("tbody tr").filter(has_text=title)
    expect(row).to_have_count(1)
    row.get_by_text("详情", exact=True).click()
    note = page.get_by_placeholder("记录最新跟进情况...")
    note.fill("取消测试")
    page.keyboard.press("Escape")
    expect(note).to_have_count(0)
    row.get_by_text("详情", exact=True).click()
    expect(note).not_to_have_value("取消测试")
    note.fill(title)
    url = API + "/" + item["id"]
    with page.expect_response(response(url, "PATCH")) as saved:
        page.get_by_text("保存说明", exact=True).click()
    assert saved.value.ok
    advance = page.get_by_text("推进至「机会验证」", exact=True)
    page.context.set_offline(True)
    try:
        with page.expect_event("requestfailed", predicate=lambda r: r.url.endswith(url + "/stage")):
            advance.click()
        expect(page.get_by_text("阶段推进失败", exact=False).first).to_be_visible()
        expect(row).to_contain_text("机会分析")
    finally:
        page.context.set_offline(False)
    with page.expect_response(response(url + "/stage", "PATCH")) as updated:
        advance.click()
    assert updated.value.ok and updated.value.json()["data"]["stage"] == "机会验证"
    page.wait_for_load_state("networkidle")
    # Unload the writing document first. Its automatic refetch may otherwise win the response race.
    target_url = page.url
    page.goto("about:blank")
    with page.expect_response(response(API)) as reloaded:
        page.goto(target_url)
    match = next(x for x in reloaded.value.json()["data"] if x["id"] == item["id"])
    assert match["extra"] == title and match["status"] == "机会验证"
    expect(row).to_contain_text("机会验证")
    row.get_by_text("详情", exact=True).click()
    expect(page.get_by_text("推进至「机会跟进」", exact=True)).to_be_visible()
    folder = Path(os.environ.get("OA_EVIDENCE_DIR", Path(os.environ.get("TEMP", ".")) / "oa-evidence"))
    folder.mkdir(parents=True, exist_ok=True)
    page.get_by_text("推进至「机会跟进」", exact=True).hover()
    page.screenshot(path=folder / "m13-operation.png", animations="disabled")

    # The lead exists before the browser receives a response. A retry must reuse it.
    receipts = []
    def lose_ack(route):
        committed = route.fetch(max_redirects=0)
        assert committed.ok
        receipts.append(committed.json()["data"]["createdIds"])
        route.abort("connectionreset")
    page.route("**/operations/brand-actions", lose_ack, times=1)
    page.get_by_text("一键转销售线索", exact=True).click()
    expect(page.get_by_text("未能确认转入结果", exact=False)).to_be_visible()
    with page.expect_response(response("/api/v1/operations/brand-actions", "POST")) as lead:
        with page.expect_response(response(url, "PATCH")) as advanced:
            page.get_by_text("一键转销售线索", exact=True).click()
    assert lead.value.ok and lead.value.json()["data"]["processedCount"] == 1
    assert receipts == [lead.value.json()["data"]["createdIds"]]
    assert advanced.value.ok and advanced.value.json()["data"]["stage"] == "机会跟进"
    expect(row).to_contain_text("机会跟进")
    page.reload()
    expect(row).to_contain_text("已转销售线索")
    row.get_by_text("详情", exact=True).click()
    expect(page.get_by_text("推进至「机会成交」")).to_be_visible()
    expect(page.get_by_text("一键转销售线索")).to_have_count(0)
