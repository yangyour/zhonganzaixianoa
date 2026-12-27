"""同一年度的权重和业绩，在录入页、弹窗和各分析口径下必须一致。"""
from decimal import Decimal, ROUND_HALF_UP
from urllib.parse import parse_qs, urlsplit

import pytest
from playwright.sync_api import expect

from test_group0 import api, capture, open_ratio, SAVE

ANALYSIS = "/application/analysis/"
MATRIX = "/analytics/bi-matrix"


def test_ratio_full_range_round_trip(page, login):
    login(page)
    boxes = open_ratio(page)
    year = page.get_by_label("目标年度").input_value()
    for index, value in enumerate(["100", "0", "0", "0"]):
        boxes.nth(index).fill(value)
    with page.expect_response(api(SAVE, "PUT")) as saved:
        page.get_by_role("button", name="保存配置").click()
    assert saved.value.ok and saved.value.json()["data"]["year"] == int(year)
    with page.expect_response(api(SAVE)) as config:
        page.goto(ANALYSIS + "salesBoardQuarterlyStatistics")
    assert config.value.json()["data"]["q1"] == 100
    page.get_by_role("button", name="季度比例", exact=True).click()
    fields = page.locator('input[type="number"]:visible')
    sliders = page.locator('input[type="range"]:visible')
    expect(fields.first).to_have_value("100")
    expect(sliders.first).to_have_value("100", timeout=2000)
    fields.first.fill("50")
    expect(page.get_by_role("button", name="应用并刷新")).to_be_disabled()
    page.keyboard.press("Escape")
    expect(fields.first).not_to_be_visible()
    expect(open_ratio(page).first).to_have_value("100")


@pytest.mark.parametrize("route,mode,label", [
    ("originalTargetStatistics", "originalTarget", "原厂实际签约总额"),
    ("strategicProductsStatistics", "strategicTarget", "战略产品签约完成"),
    ("customerOperationPortal", "customerOp", "客户总家数"),
    ("productOperation", "productOp", "品牌实际完成"),
])
def test_bi_reconnect_and_totals(page, login, route, mode, label):
    login(page)
    pattern = "**/analytics/bi-matrix*"
    page.route(pattern, lambda intercept: intercept.abort("connectionreset"))
    page.goto(ANALYSIS + route)
    retry = page.get_by_role("button", name="重新加载")
    expect(retry).to_be_visible()
    heading = page.get_by_text(label, exact=True).first
    expect(heading).not_to_be_visible()
    page.wait_for_load_state("networkidle")
    page.unroute(pattern)
    with page.expect_response(api(MATRIX)) as event:
        retry.click()
    res = event.value
    assert res.ok and parse_qs(urlsplit(res.url).query)["mode"] == [mode]
    data = res.json()["data"]
    if mode == "customerOp":
        expected = str(data["customerOp"]["totalCustomers"])
    else:
        amount = Decimal(str(data["total"]["total"]["signedWan"]))
        rounded = amount.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        expected = "¥" + f"{rounded:,.2f}".rstrip("0").rstrip(".")
    if mode == "customerOp":
        expect(heading.locator("../..")).to_contain_text(expected)
    else:
        tile = heading.locator("xpath=ancestor::div[.//*[contains(@class,'oa-metric-val')]][1]")
        expect(tile.locator(".oa-metric-val")).to_contain_text(expected)
    capture(page, "M14-" + mode)
