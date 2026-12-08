# A staff member locks themselves out with wrong passwords. The supervisor sees it on the
# review list, unlocks the account, and the old password works again. Then the supervisor
# resets the password: the old one stops working and the one shown on screen signs in.
# Run on a fresh seed.
import sys
from playwright.sync_api import sync_playwright, expect

OUT = sys.argv[1]
DEMO_PASSWORD = "aideiq-demo-2026"
errors = []

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    def phone():
        page = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto("http://localhost:8090/")
        return page
    def shot(page, n): page.wait_for_timeout(400); page.screenshot(path=f"{OUT}/{n}.png")
    def sign_in(page, password, email="dsp1@demo.aideiq.app"):
        page.get_by_label("Work email").fill(email)
        page.get_by_label("Password", exact=True).fill(password)
        page.get_by_role("button", name="Sign in", exact=True).click()

    # Five wrong passwords lock the account, and the sixth try says so.
    dsp = phone()
    for _ in range(5):
        sign_in(dsp, "not-my-password")
        expect(dsp.get_by_text("That email and password don't match.")).to_be_visible(timeout=10000)
    sign_in(dsp, DEMO_PASSWORD)
    expect(dsp.get_by_text("Too many wrong passwords.")).to_be_visible(timeout=10000)
    shot(dsp, "p1_locked")

    sup = phone()
    sup.get_by_text("Demo Supervisor").click()
    expect(sup.get_by_text("2 staff accounts. 1 locked out.")).to_be_visible(timeout=15000)
    sup.get_by_role("button", name="Manage staff").click()
    sup.get_by_role("button", name="Demo DSP One, dsp1@demo.aideiq.app, Locked out").click()
    expect(sup.get_by_text("typed a wrong password too many times")).to_be_visible(timeout=10000)
    shot(sup, "p2_locked_account")

    sup.get_by_role("button", name="Unlock Demo's account").click()
    expect(sup.get_by_text("Unlocked. Demo can sign in now with the same password.")).to_be_visible(timeout=10000)
    expect(sup.get_by_role("button", name="Unlock Demo's account")).to_have_count(0)
    shot(sup, "p3_unlocked")

    dsp = phone()
    sign_in(dsp, DEMO_PASSWORD)
    expect(dsp.get_by_text("New incident report")).to_be_visible(timeout=15000)

    # The reset takes a second tap, then shows the new password with no way back but Done.
    sup.get_by_role("button", name="Reset password").click()
    sup.get_by_role("button", name="Tap again to reset the password").click()
    expect(sup.get_by_role("heading", name="Password reset")).to_be_visible(timeout=10000)
    expect(sup.get_by_text("This is the only time it's shown")).to_be_visible()
    expect(sup.get_by_role("link", name="Go back")).to_have_count(0)
    password = sup.get_by_text("Temporary password", exact=True).locator("xpath=following-sibling::*[1]").inner_text().strip()
    assert len(password) == 20, password
    shot(sup, "p4_new_password")
    sup.get_by_role("button", name="Done").click()
    expect(sup.get_by_role("heading", name="Staff accounts")).to_be_visible(timeout=10000)
    expect(sup.get_by_role("button", name="Demo DSP One, dsp1@demo.aideiq.app")).to_be_visible()

    dsp = phone()
    sign_in(dsp, DEMO_PASSWORD)
    expect(dsp.get_by_text("That email and password don't match.")).to_be_visible(timeout=10000)
    sign_in(dsp, password)
    expect(dsp.get_by_text("New incident report")).to_be_visible(timeout=15000)
    shot(dsp, "p5_signed_in_with_new_password")
    b.close()

print("CONSOLE ERRORS:", errors or "none")
if errors:
    sys.exit(1)
