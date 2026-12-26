"""Opt-in tests. Never allow a write suite to point to the shared test tenant."""
import os
import re
from urllib.parse import urlsplit

import pytest
from playwright.sync_api import sync_playwright, expect, TimeoutError as BrowserTimeout


@pytest.fixture(scope="session")
def base_url():
    url = os.environ.get("OA_E2E_URL", "").rstrip("/")
    if not url:
        pytest.skip("set OA_E2E_URL to the isolated frontend")
    if not re.fullmatch(r"http://127\.0\.0\.1:\d+", url):
        pytest.fail("only a local isolated frontend is permitted")
    return url


@pytest.fixture(scope="session")
def browser():
    with sync_playwright() as pw:
        channel = os.environ.get("OA_BROWSER", "chrome")
        instance = pw.chromium.launch(headless=True, channel=channel or None)
        yield instance
        instance.close()


@pytest.fixture
def page(browser, base_url):
    if directory := os.getenv("OA_EVIDENCE_DIR"):
        from pathlib import Path
        Path(directory).mkdir(parents=True, exist_ok=True)
    ctx = browser.new_context(base_url=base_url, viewport={"width": 1536, "height": 960},
                              locale="zh-CN", timezone_id="Asia/Shanghai", service_workers="block")
    health = ctx.request.get(base_url + "/api/v1/health", timeout=20000)
    assert health.ok and re.fullmatch(r"page_[0-9a-f]{32}", health.headers.get("x-oa-isolated", "")), "isolated API required"
    assert health.json()["data"]["postgres"] and health.json()["data"]["redis"]
    def local_only(route):
        dest = urlsplit(route.request.url)
        if dest.scheme in ("http", "https") and dest.netloc != urlsplit(base_url).netloc:
            route.abort()
        else:
            route.continue_()
    ctx.route("**/*", local_only)
    expect.set_options(timeout=10000)
    ctx.set_default_timeout(25000)
    ctx.set_default_navigation_timeout(45000)
    p = ctx.new_page()
    errors = []
    p.on("pageerror", lambda exc: errors.append(type(exc).__name__))
    try:
        yield p
    finally:
        ctx.close()
        assert not errors, f"unhandled page errors: {errors}"


@pytest.fixture
def login(base_url):
    def sign_in(page, username="admin"):
        secret = os.environ.get("OA_E2E_PASSWORD")
        if not secret:
            pytest.fail("missing OA_E2E_PASSWORD")
        page.goto(base_url + "/login", wait_until="domcontentloaded")
        page.get_by_placeholder("请输入企业账号", exact=True).fill(username, timeout=45000)
        page.get_by_placeholder("请输入登录密码", exact=True).fill(secret)
        with page.expect_response(lambda r: r.url.endswith("/api/v1/auth/login") and r.request.method == "POST") as event:
            page.locator('button[type="submit"]').click()
        resp = event.value
        if not resp.ok or not resp.headers.get("x-oa-isolated") or resp.json()["data"]["user"]["username"] != username:
            pytest.fail("real isolated login failed")
        page.wait_for_url("**/application/synergy/enterprisePortal", timeout=25000)
        skip = page.get_by_role("button", name="跳过", exact=True)
        try:
            skip.wait_for(state="visible", timeout=1300)
        except BrowserTimeout:
            pass
        else:
            skip.click()
            expect(skip).not_to_be_visible()
        # The shell starts authenticated reads on the portal too. Wait before the
        # next navigation so its response listener cannot catch the old document.
        page.wait_for_load_state("networkidle")
    return sign_in
