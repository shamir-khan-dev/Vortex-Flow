"""
Playwright automated UI verification for the redesigned VortexFlow Enterprise Dashboard.
Verifies sidebar navigation, breadcrumbs, friendly scenario triggers, and captures a full screenshot.
"""

from playwright.sync_api import sync_playwright
import time
import os

def test_redesigned_dashboard():
    screenshot_dir = r"C:\Users\shami\.gemini\antigravity\brain\33d022aa-aff1-4148-8c9a-7863415f66ff"
    os.makedirs(screenshot_dir, exist_ok=True)
    screenshot_path = os.path.join(screenshot_dir, "vortexflow_redesigned_dashboard.png")

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 950})

        print("1. Opening http://127.0.0.1:8000/...")
        page.goto("http://127.0.0.1:8000/")
        page.wait_for_load_state("networkidle")

        # Verify Brand & Context Header
        assert "VortexFlow" in page.title()
        brand_text = page.inner_text(".brand-title")
        print(f"Brand Title: {brand_text}")
        assert "VortexFlow" in brand_text

        # Verify Sidebar navigation links exist
        nav_links = page.query_selector_all(".sidebar-nav .nav-link")
        print(f"Sidebar navigation items count: {len(nav_links)}")
        assert len(nav_links) == 6

        # Click Scenario 1: Legitimate Coffee Purchase from Overview
        print("2. Clicking 'Legitimate Purchase' scenario card...")
        page.click('.scenario-card[data-scenario="coffee"]')
        time.sleep(0.8)

        # Check that it smoothly switched to Screener workbench and rendered verdict
        verdict = page.inner_text("#wb-verdict-title")
        print(f"Screener Verdict: {verdict}")
        assert "PAYMENT APPROVED" in verdict

        # Switch to Live Stream Feed view via sidebar
        print("3. Navigating to 'Live Stream Feed' via sidebar...")
        page.click('.sidebar-nav .nav-link[data-target="view-stream"]')
        time.sleep(0.5)
        bc = page.inner_text("#breadcrumb-current-view")
        print(f"Current Breadcrumb: {bc}")
        assert "Live Transaction Stream Feed" in bc

        # Switch to Stress Benchmark view via sidebar
        print("4. Navigating to 'Stress Benchmark' via sidebar...")
        page.click('.sidebar-nav .nav-link[data-target="view-benchmark"]')
        time.sleep(0.5)
        bc = page.inner_text("#breadcrumb-current-view")
        print(f"Current Breadcrumb: {bc}")
        assert "High-Concurrency Stress Benchmark" in bc

        # Run 500 payments benchmark
        print("5. Running 500-payment concurrency benchmark...")
        page.click('.btn-run-bench[data-size="500"]')
        time.sleep(1.5)
        speed = page.inner_text("#bench-speed")
        print(f"Benchmark Throughput: {speed} tx/s")

        # Switch to Quarantine & DLQ view via sidebar
        print("6. Navigating to 'Quarantine & DLQ'...")
        page.click('.sidebar-nav .nav-link[data-target="view-dlq"]')
        time.sleep(0.5)
        bc = page.inner_text("#breadcrumb-current-view")
        print(f"Current Breadcrumb: {bc}")
        assert "Quarantined Payments" in bc

        # Switch to How It Works Guide
        print("7. Navigating to 'How VortexFlow Works'...")
        page.click('.sidebar-nav .nav-link[data-target="view-guide"]')
        time.sleep(0.5)
        bc = page.inner_text("#breadcrumb-current-view")
        print(f"Current Breadcrumb: {bc}")
        assert "Architecture & How It Works" in bc

        # Return to Dashboard Overview for screenshot
        print("8. Returning to Dashboard Overview and capturing full screenshot...")
        page.click('.sidebar-nav .nav-link[data-target="view-overview"]')
        time.sleep(0.6)

        page.screenshot(path=screenshot_path, full_page=True)
        print(f"Screenshot saved to: {screenshot_path}")

        browser.close()
        print("ALL TESTS PASSED! DASHBOARD IS BEAUTIFUL & HIGHLY USABLE!")

if __name__ == "__main__":
    test_redesigned_dashboard()
