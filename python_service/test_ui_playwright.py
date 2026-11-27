"""
Playwright automated UI verification for VortexFlow Web Console.
Screenshots the UI and verifies live interactions.
"""

from playwright.sync_api import sync_playwright
import time
import os

def test_vortex_ui():
    screenshot_dir = r"C:\Users\shami\.gemini\antigravity\brain\33d022aa-aff1-4148-8c9a-7863415f66ff"
    os.makedirs(screenshot_dir, exist_ok=True)
    screenshot_path = os.path.join(screenshot_dir, "vortexflow_dashboard.png")

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 950})
        
        # 1. Navigate to Console
        print("Navigating to http://127.0.0.1:8000/...")
        page.goto("http://127.0.0.1:8000/")
        page.wait_for_load_state("networkidle")
        assert "VortexFlow" in page.title()

        # 2. Test Preset 1: Coffee Purchase
        print("Clicking Coffee Preset...")
        page.click('button[data-preset="coffee"]')
        time.sleep(0.5)
        verdict = page.inner_text("#outcome-verdict-pill")
        print(f"Preset Coffee Result: {verdict}")
        assert "APPROVED" in verdict

        # 3. Test Preset 2: Velocity Burst (triggers 6 rapid events)
        print("Clicking Velocity Burst Preset...")
        page.click('button[data-preset="velocity"]')
        time.sleep(1.0)
        verdict = page.inner_text("#outcome-verdict-pill")
        print(f"Preset Velocity Result: {verdict}")
        assert "FLAGGED" in verdict or "REJECTED" in verdict

        # 4. Test Preset 4: Sanctioned Geo
        print("Clicking Sanctioned Geo Preset...")
        page.click('button[data-preset="sanction"]')
        time.sleep(0.5)
        verdict = page.inner_text("#outcome-verdict-pill")
        print(f"Preset Sanctioned Result: {verdict}")
        assert "FLAGGED" in verdict or "REJECTED" in verdict

        # 5. Test Preset 6: Idempotency Retest
        print("Clicking Idempotent Preset (First time)...")
        page.click('button[data-preset="idempotent"]')
        time.sleep(0.5)
        print("Clicking Idempotent Preset (Second time - should be cache hit)...")
        page.click('button[data-preset="idempotent"]')
        time.sleep(0.5)
        s1 = page.inner_text("#stage-1-badge")
        print(f"Stage 1 Badge: {s1}")
        assert "CACHE HIT" in s1

        # 6. Test Preset 7: Downstream Timeout (DLQ)
        print("Clicking Downstream Timeout Preset...")
        page.click('button[data-preset="timeout"]')
        time.sleep(0.5)
        verdict = page.inner_text("#outcome-verdict-pill")
        print(f"Preset Timeout Result: {verdict}")
        assert "DLQ" in verdict or "QUARANTINED" in verdict

        # 7. Check Dead Letter Queue tab
        print("Opening DLQ Tab...")
        page.click('button[data-subtab="dlq-tab"]')
        time.sleep(0.5)
        dlq_text = page.inner_text("#dlq-table-body")
        print(f"DLQ contains: {dlq_text[:120]}...")
        assert "FAULT_SIMULATED" in dlq_text or "DOWNSTREAM" in dlq_text

        # 8. Run Benchmark
        print("Switching to Load Benchmark Suite...")
        page.click('button[data-tab="bench-tab"]')
        time.sleep(0.3)
        page.click('button[data-count="500"]')
        time.sleep(1.5)
        tp = page.inner_text("#bench-val-throughput")
        print(f"Benchmark Throughput: {tp} tx/s")

        # 9. Switch back to live stream tab and take full screenshot
        page.click('button[data-tab="stream-tab"]')
        page.click('button[data-subtab="windows-tab"]')
        time.sleep(0.5)

        page.screenshot(path=screenshot_path, full_page=True)
        print(f"Screenshot captured at: {screenshot_path}")

        browser.close()
        print("ALL UI TESTS PASSED SUCCESSFULLY!")

if __name__ == "__main__":
    test_vortex_ui()
