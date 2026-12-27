"""在企业版隔离租户逐页确认菜单入口可用，禁用的模块只出现停用提示。"""
import re
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import TimeoutError, expect


def navigation_paths():
    src = Path(__file__).resolve().parents[2] / "src"
    config = (src / "config/navigation.ts").read_text(encoding="utf-8")
    paths = set(re.findall(r"path: '(/[^']+)'", config))
    system = (src / "pages/admin/AdminSystemPage.tsx").read_text(encoding="utf-8")
    paths.update("/admin/system/" + key for key in re.findall(r"\bsub === '([\w-]+)'", system))
    paths.update(("/admin/organization/orgrole", "/application/sales/projectFeatureItem"))
    return sorted(paths)


def test_enterprise_menu_routes(page, login):
    login(page)
    disabled = {
        "/application/basics/channelManage", "/application/operation/channelOperation",
        "/application/analysis/channelAnalytics", "/application/commerce/loanContractsOverview",
    }
    paths = navigation_paths()
    assert disabled.issubset(paths)
    errors = []
    page.on("response", lambda r: errors.append((urlsplit(r.url).path, r.status)) if r.status >= 500 else None)
    problems = []
    for path in paths:
        errors.clear()
        try:
            response = page.goto(path, wait_until="domcontentloaded")
            assert response.ok
            page.wait_for_load_state("networkidle")
            assert urlsplit(page.url).path == path
            main = page.locator("main").first
            expect(main).to_be_visible()
            expect(main).to_contain_text(re.compile(r"\S"))
            content = main.inner_text()
            assert ("在当前版本未启用" in content) == (path in disabled)
            assert not re.search("NaN%|Infinity%|页面发生错误|加载失败，请重试", content)
            assert not errors
            print(path, "locked" if path in disabled else "ok", flush=True)
        except (AssertionError, TimeoutError) as exc:
            problems.append((path, type(exc).__name__, errors.copy()))
            print(path, "failed", errors, flush=True)
    assert not problems, problems

