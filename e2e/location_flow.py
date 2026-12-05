# The supervisor sets the house location; staff can then sign in at the house but not from home.
import sys
from playwright.sync_api import sync_playwright, expect

OUT = sys.argv[1]
HOUSE = {"latitude": 40.7959, "longitude": -74.3149, "accuracy": 12}
HOME = {"latitude": 40.7357, "longitude": -74.1724, "accuracy": 10}
errors = []

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    def phone(where):
        ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, geolocation=where, permissions=["geolocation"])
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto("http://localhost:8090/")
        return page

    sup = phone(HOUSE)
    sup.get_by_text("Demo Supervisor").click()
    expect(sup.get_by_text("House location")).to_be_visible(timeout=15000)
    sup.get_by_text("House location").scroll_into_view_if_needed()
    sup.get_by_role("button", name="Set to where I'm standing").click()
    expect(sup.get_by_text("On, within 150 m")).to_be_visible(timeout=10000)
    sup.wait_for_timeout(300); sup.screenshot(path=f"{OUT}/g1_house_set.png")

    away = phone(HOME)
    away.get_by_text("Demo DSP One").click()
    expect(away.get_by_text("You can only use AideIQ at Maple House (demo)")).to_be_visible(timeout=15000)
    away.wait_for_timeout(300); away.screenshot(path=f"{OUT}/g2_from_home.png")

    there = phone(HOUSE)
    there.get_by_text("Demo DSP One").click()
    expect(there.get_by_text("New incident report")).to_be_visible(timeout=15000)
    there.get_by_text("New incident report").click()
    expect(there.get_by_text("A.B.")).to_be_visible(timeout=10000)

    sup.get_by_role("button", name="Turn location check off").click()
    expect(sup.get_by_text("Off", exact=True)).to_be_visible(timeout=10000)
    b.close()
print("CONSOLE ERRORS:", errors or "none")
