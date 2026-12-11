"""
Browser test of the static GitHub-Pages build in DEMO mode (data in memory, no Firebase).

    NEXT_PUBLIC_DEMO=1 NEXT_PUBLIC_BASE_PATH=/ghar-hisab npx next build
    mkdir -p /tmp/site && ln -s "$PWD/out" /tmp/site/ghar-hisab && (cd /tmp/site && python3 -m http.server 3600 &)
    python3 tests/ui_smoke.py http://localhost:3600/ghar-hisab /tmp/shots

Demo data lives in memory, so the test moves between pages with in-app navigation
(like a user clicking), never full reloads.
"""
import sys, os, re
from playwright.sync_api import sync_playwright, expect

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3600/ghar-hisab"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/tmp/shots"
PREFIX = re.sub(r"^https?://[^/]+", "", BASE)
os.makedirs(OUT, exist_ok=True)
errors = []


def attach(page, label):
    page.on("console", lambda m: m.type == "error" and errors.append(f"[{label}] console: {m.text}"))
    page.on("pageerror", lambda e: errors.append(f"[{label}] pageerror: {e}"))


def go(page, path):
    """Client-side navigation (keeps the in-memory demo data)."""
    page.evaluate("p => window.next.router.push(p)", PREFIX + path if False else path)
    page.wait_for_timeout(700)


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, locale="en-IN", timezone_id="Asia/Kolkata", accept_downloads=True)
    page = ctx.new_page()
    attach(page, "desktop")
    page.goto(BASE + "/")
    page.wait_for_selector("text=Use suggested sections")
    page.screenshot(path=f"{OUT}/01-empty.png")
    page.get_by_role("button", name="Use suggested sections").click()
    page.wait_for_selector("text=Total expenditure")
    print("✓ static site loads under base path; suggested sections")

    # quick add with a receipt photo (compressed in the browser)
    from PIL import Image
    Image.new("RGB", (3000, 4000), (240, 236, 220)).save("/tmp/bill.jpg", quality=95)
    page.get_by_role("button", name="Add expense").last.click()
    page.wait_for_selector("#qa-amount")
    page.fill("#qa-amount", "12500")
    page.fill("#qa-title", "Excavation advance work")
    page.locator("[role=dialog] button[role=combobox]").first.click()
    page.keyboard.type("Excavation")
    page.keyboard.press("Enter")
    page.locator("[role=dialog] input[type=file]").set_input_files("/tmp/bill.jpg")
    page.get_by_role("button", name="Save expense").click()
    page.wait_for_selector("text=Saved ₹12,500.00")
    page.wait_for_timeout(600)
    expect(page.get_by_text("₹12,500.00").first).to_be_visible()
    print("✓ quick add saved, dashboard updated")

    # full form
    go(page, "/expenses/new")
    page.wait_for_selector("#ef-title")
    page.fill("#ef-title", "OPC Cement 53 grade")
    page.locator("button[role=combobox]").first.click()
    page.keyboard.type("Foundation Cement")
    page.keyboard.press("Enter")
    page.fill("#ef-qty", "100")
    page.fill("#ef-unit", "bag")
    page.fill("#ef-rate", "410")
    page.fill("#ef-paid", "20000")
    page.keyboard.press("Tab")
    page.wait_for_timeout(200)
    assert page.input_value("#ef-amount").replace(",", "") == "41000"
    page.get_by_role("button", name="Save expense").click()
    page.wait_for_url(re.compile(r"/expenses/view/?\?id=\d+"))
    page.wait_for_selector("text=Payment history")
    page.get_by_role("button", name="Record payment").click()
    page.locator("div[role=dialog] input[inputmode=decimal]").first.fill("21000")
    page.get_by_role("button", name="Save", exact=True).click()
    page.wait_for_selector("text=Payment of ₹21,000.00 recorded")
    print("✓ full form 100 × ₹410 = ₹41,000; payment recorded")

    # the receipt from quick add: compressed + viewable
    go(page, "/receipts")
    page.wait_for_selector("text=Excavation advance work")
    page.wait_for_selector("main img")
    size_txt = page.locator("main p").first.inner_text()
    page.screenshot(path=f"{OUT}/02-receipts.png")
    page.locator("main button.group").first.click()
    page.wait_for_selector("[role=dialog] img")
    with page.expect_download() as dl:
        page.get_by_role("button", name="Download").last.click()
    path = dl.value.path()
    kb = os.path.getsize(path) / 1024
    assert kb < 950, kb
    page.keyboard.press("Escape")
    print(f"✓ 3000×4000 photo stored at {kb:.0f} KB, previews and downloads ({size_txt})")

    # exports in the browser
    go(page, "/reports")
    page.wait_for_selector("text=GRAND TOTAL")
    for label, ext in [("Excel", "xlsx"), ("CSV", "csv"), ("PDF", "pdf")]:
        with page.expect_download() as dl:
            page.get_by_role("button", name=label).click()
        assert dl.value.suggested_filename.endswith("." + ext), dl.value.suggested_filename
        dl.value.save_as(f"{OUT}/report.{ext}")
    print("✓ Excel, CSV and PDF exports download from the browser")

    # backup
    go(page, "/settings")
    page.wait_for_selector("text=Download full backup")
    with page.expect_download() as dl:
        page.get_by_role("button", name="Download full backup").click()
    dl.value.save_as(f"{OUT}/backup.zip")
    import zipfile
    names = zipfile.ZipFile(f"{OUT}/backup.zip").namelist()
    assert "data.json" in names and any(n.startswith("uploads/") for n in names), names
    print("✓ backup zip includes records and receipts")

    # sample project + screenshots of every page
    go(page, "/settings?tab=projects")
    page.get_by_role("tab", name="Projects").click()
    page.get_by_role("button", name="Create sample project").click()
    page.wait_for_timeout(1500)
    go(page, "/")
    page.wait_for_selector("text=Sample House (demo)")
    page.wait_for_timeout(800)
    page.screenshot(path=f"{OUT}/05-dashboard.png", full_page=True)
    pages = ["/expenses", "/sections", "/budget", "/suppliers", "/labour", "/pending", "/receipts", "/reports", "/trash", "/settings", "/calendar", "/materials", "/activity"]
    for i, pth in enumerate(pages):
        go(page, pth)
        page.wait_for_timeout(300)
        assert "Something went wrong" not in page.content(), pth
        page.screenshot(path=f"{OUT}/1{i:02d}-{pth.strip('/')}.png", full_page=True)
    print("✓ every page renders with sample data")

    # mobile
    m = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    mp = m.new_page()
    attach(mp, "mobile")
    mp.goto(BASE + "/settings/")
    mp.get_by_role("tab", name="Projects").click()
    mp.get_by_role("button", name="Create sample project").click()
    mp.wait_for_timeout(1500)
    for pth in ["/", "/expenses", "/labour", "/pending"]:
        go(mp, pth)
        mp.wait_for_timeout(400)
        mp.screenshot(path=f"{OUT}/3{pth.strip('/') or 'dashboard'}-mobile.png")
        w = mp.evaluate("document.documentElement.scrollWidth")
        assert w <= 392, f"{pth} overflows on mobile: {w}px"
    print("✓ mobile layouts, no horizontal overflow")
    browser.close()

real = [e for e in errors if "favicon" not in e and "DevTools" not in e]
if real:
    print("\nCONSOLE ERRORS:")
    for e in real[:30]:
        print(" ", e)
    sys.exit(1)
print("\nUI TEST PASSED")
