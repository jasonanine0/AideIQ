# Signs in by typing an email and password: wrong first, then right. Then changes the password.
import sys
from playwright.sync_api import sync_playwright, expect

OUT = sys.argv[1]
errors = []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    page = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2)
    page.on("pageerror", lambda e: errors.append(str(e)))
    def shot(n): page.wait_for_timeout(400); page.screenshot(path=f"{OUT}/{n}.png")

    page.goto("http://localhost:8090/")
    expect(page.get_by_role("heading", name="Sign in")).to_be_visible(timeout=20000)
    shot("s1_sign_in")
    page.get_by_role("button", name="Sign in", exact=True).click()
    expect(page.get_by_text("Enter your email and password.")).to_be_visible()

    page.get_by_label("Work email").fill("dsp1@demo.aideiq.app")
    page.get_by_label("Password", exact=True).fill("not the password")
    page.get_by_role("button", name="Sign in", exact=True).click()
    expect(page.get_by_text("That email and password don't match.")).to_be_visible(timeout=10000)
    shot("s2_wrong_password")

    page.get_by_label("Password", exact=True).fill("aideiq-demo-2026")
    page.get_by_label("Password", exact=True).press("Enter")
    expect(page.get_by_text("New incident report")).to_be_visible(timeout=10000)

    page.get_by_role("button", name="Password", exact=True).click()
    page.get_by_label("Current password").fill("aideiq-demo-2026")
    page.get_by_label("New password", exact=True).fill("a brand new pass phrase")
    page.get_by_label("New password again").fill("a brand new pass phrase")
    page.get_by_role("button", name="Change password").click()
    expect(page.get_by_role("heading", name="Password changed")).to_be_visible(timeout=10000)
    shot("s3_changed")
    b.close()
print("CONSOLE ERRORS:", errors or "none")
