"""M14 command screen and progress report against the real isolated API."""

import os
import re
from pathlib import Path
from uuid import uuid4
from urllib.parse import parse_qs, urlsplit

import pytest
from playwright.sync_api import expect


SCREEN = "/screen/command"
REPORT = "/application/analysis/realtimeProgress"
COMMAND_API = "**/api/v1/analytics/command-screen*"
PROGRESS_API = "**/api/v1/analytics/realtime-progress*"


@pytest.fixture(autouse=True)
def isolated(base_url):
    assert base_url.startswith("http://127.0.0.1:")


def capture(page, name):
    if directory := os.getenv("OA_EVIDENCE_DIR"):
        # Wait for canvas chart transitions and the spring drawer to settle.
        page.wait_for_timeout(1100)
        page.screenshot(path=Path(directory) / f"{name}.png", animations="disabled")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")


def data(event):
    response = event.value
    assert response.ok and response.json()["code"] == 0
    return response.json()["data"]


def offline(route):
    route.abort("internetdisconnected")


def check_signed(page, result):
    amount = result["grandTotalWan"]
    shown = f"{amount:,.0f}" if abs(amount) >= 1000 else f"{amount:,.1f}"
    expect(page.get_by_text("已签约", exact=True).locator("..").filter(visible=True).first).to_contain_text(f"¥{shown}万")


def test_command_offline_then_recover(page, login, base_url):
    login(page, "admin")
    page.set_viewport_size({"width": 1280, "height": 720})
    page.route(COMMAND_API, offline)
    page.goto(base_url + SCREEN)
    expect(page.get_by_text("大屏数据加载失败", exact=True)).to_be_visible()
    expect(page.get_by_text("目标达成与序时对照", exact=True)).to_have_count(0)
    expect(page.get_by_text("LIVE", exact=True)).to_have_count(0)
    page.unroute(COMMAND_API)
    with page.expect_response(COMMAND_API) as event:
        page.get_by_role("button", name="重新加载").click()
    result = data(event)
    assert not result["channelEnabled"]
    expect(page.get_by_text("目标达成与序时对照", exact=True)).to_be_visible()
    check_signed(page, result)
    assert isinstance(result["riskAlerts"], list)
    assert isinstance(result["visibleEvents"], list)
    expect(page.get_by_text("风险预警与处置", exact=True)).to_be_visible()
    page.get_by_role("button", name="切换深浅色主题").click()
    page.keyboard.press("Space")
    expect(page.get_by_text("PAUSED", exact=True)).to_be_visible()
    capture(page, "m14-screen-light")
    page.get_by_role("button", name="切换深浅色主题").click()
    with page.expect_response(COMMAND_API) as resumed:
        page.keyboard.press("Space")
    data(resumed)
    expect(page.get_by_role("button", name="立即刷新数据")).to_be_enabled()
    expect(page.get_by_text("目标达成与序时对照", exact=True)).to_be_visible()
    expect(page.get_by_text("LIVE", exact=True)).to_be_visible()
    capture(page, "m14-screen")
    page.route(COMMAND_API, offline)
    page.get_by_role("button", name="立即刷新数据").click()
    expect(page.get_by_text("大屏数据加载失败", exact=True)).to_be_visible()
    expect(page.get_by_text("目标达成与序时对照", exact=True)).to_have_count(0)


def test_progress_offline_and_retry(page, login, base_url):
    login(page, "admin")
    page.route(PROGRESS_API, offline)
    page.goto(base_url + REPORT)
    error = page.get_by_text("进度数据加载失败", exact=True)
    expect(error).to_be_visible()
    expect(page.locator("tbody tr")).to_have_count(0)
    export = page.get_by_role("button", name="导出", exact=True)
    expect(export).to_be_disabled()
    page.unroute(PROGRESS_API)
    with page.expect_response(PROGRESS_API) as event:
        page.get_by_role("button", name="重新加载").click()
    result = data(event)
    assert result["rows"]
    expect(page.locator("tbody tr")).to_have_count(len(result["rows"]))
    capture(page, "m14-progress")
    page.route(PROGRESS_API, offline)
    page.get_by_role("button", name="刷新数据", exact=True).click()
    expect(error).to_be_visible()
    expect(page.get_by_text("已同步最新进度", exact=True)).to_have_count(0)
    expect(page.locator("tbody tr")).to_have_count(0)
    expect(export).to_be_disabled()
    capture(page, "m14-progress-offline")


def test_progress_source_and_filter(page, login, base_url):
    login(page, "admin")
    with page.expect_response(PROGRESS_API) as event:
        page.goto(base_url + REPORT)
    result = data(event)
    project = next(r for r in result["rows"] if r["sourceType"] == "project" and r["progress"] < 100)
    search = page.get_by_placeholder("搜索编号、事项或负责人").filter(visible=True)
    with page.expect_response(PROGRESS_API) as empty:
        search.fill(uuid4().hex)
    assert not data(empty)["rows"]
    expect(page.get_by_text("当前筛选条件下暂无进度事项").filter(visible=True)).to_be_visible()
    with page.expect_response(PROGRESS_API) as found:
        search.fill(project["code"])
    assert [r["id"] for r in data(found)["rows"]] == [project["id"]]
    row = page.locator("tbody tr").filter(has_text=project["title"])
    expect(row.get_by_text(f'{project["progress"]}%', exact=True)).to_be_visible()
    row.locator("td").nth(1).click()
    expect(page.get_by_text("当前里程碑", exact=True)).to_be_visible()
    expect(page.get_by_text("推进 +10%", exact=True)).to_have_count(0)
    expect(page.get_by_text("标记已验收闭环", exact=True)).to_have_count(0)
    capture(page, "m14-progress-detail")
    page.get_by_role("button", name="前往项目管理").click()
    page.wait_for_url(re.compile(r"/application/sales/projectManage\?open="))
    assert parse_qs(urlsplit(page.url).query)["open"] == [project["sourceId"]]
    expect(page.get_by_role("dialog").locator("h2").first).to_have_text(project["title"], timeout=15000)
    with page.expect_response(PROGRESS_API) as reloaded:
        page.goto(base_url + REPORT)
    unchanged = next(r for r in data(reloaded)["rows"] if r["id"] == project["id"])
    assert unchanged["progress"] == project["progress"]


@pytest.mark.parametrize("kind,label,route,placeholder", [
    ("delivery", "前往项目交付", "/application/consign/projectDeliveryOverview", "单号 / 项目 / 客户"),
    ("contract", "前往销售合同", "/application/commerce/contractsOverview", "合同号、采购单号、客户"),
])
def test_progress_board_link(page, login, base_url, kind, label, route, placeholder):
    login(page, "admin")
    with page.expect_response(PROGRESS_API) as event:
        page.goto(base_url + REPORT)
    records = data(event)["rows"]
    index = next(i for i, r in enumerate(records) if r["sourceType"] == kind and r["progress"] < 100)
    page.locator("tbody tr").nth(index).locator("td").nth(1).click()
    link = page.get_by_role("button", name=label)
    expect(link).to_be_visible()
    expect(page.get_by_text("推进 +10%", exact=True)).to_have_count(0)
    expect(page.get_by_text("标记已验收闭环", exact=True)).to_have_count(0)
    link.click()
    page.wait_for_url("**" + route)
    expect(page.get_by_placeholder(placeholder, exact=True)).to_be_visible(timeout=15000)


def test_command_access_scope(page, login, base_url):
    login(page, "wanghy")
    with page.expect_response(COMMAND_API) as event:
        page.goto(base_url + SCREEN)
    if event.value.status == 403:
        expect(page.get_by_text("无权查看经营大屏", exact=True)).to_be_visible()
        expect(page.get_by_text("目标达成与序时对照", exact=True)).to_have_count(0)
        expect(page.locator("canvas")).to_have_count(0)
    else:
        result = data(event)
        check_signed(page, result)
    capture(page, "m14-screen-scope")


def test_command_partial_disconnect(page, login, base_url):
    login(page, "admin")
    # The screen now receives its risks and events in the snapshot itself.
    # An incomplete response must not turn missing alerts into a healthy status.
    with page.expect_response(COMMAND_API) as event:
        page.goto(base_url + SCREEN)
    check_signed(page, data(event))

    def incomplete(route):
        response = route.fetch()
        body = response.json()
        del body["data"]["riskAlerts"]
        route.fulfill(response=response, json=body)

    page.route(COMMAND_API, incomplete)
    page.get_by_role("button", name="立即刷新数据").click()
    expect(page.get_by_text("大屏数据加载失败", exact=True)).to_be_visible()
    expect(page.get_by_text("运行正常", exact=True)).to_have_count(0)
    expect(page.get_by_text("当前分类无异常经营风险")).to_have_count(0)
    expect(page.get_by_text("LIVE", exact=True)).to_have_count(0)
    expect(page.locator("canvas")).to_have_count(0)
    page.unroute(COMMAND_API)
    with page.expect_response(COMMAND_API) as refreshed:
        page.get_by_role("button", name="重新加载").click()
    check_signed(page, data(refreshed))
    expect(page.get_by_text("LIVE", exact=True)).to_be_visible()


def test_progress_filter_race(page, login, base_url):
    login(page, "admin")
    with page.expect_response(PROGRESS_API) as first:
        page.goto(base_url + REPORT)
    records = data(first)["rows"]
    assert len(records) >= 2
    search = page.get_by_placeholder("搜索编号、事项或负责人").filter(visible=True)
    held = []
    page.route(PROGRESS_API, lambda route: held.append(route), times=1)
    with page.expect_request(PROGRESS_API):
        search.fill(records[0]["code"])
    expect(page.get_by_role("button", name="导出", exact=True)).to_be_disabled()
    with page.expect_response(PROGRESS_API) as current:
        search.fill(records[1]["code"])
    latest = data(current)["rows"]
    assert len(held) == 1 and latest[0]["id"] == records[1]["id"]
    held[0].abort()
    rows = page.locator("tbody tr")
    expect(rows).to_have_count(len(latest))
    expect(rows.first).to_contain_text(latest[0]["title"])
    expect(page.get_by_text("进度数据加载失败")).to_have_count(0)
