# The supervisor adds a new staff member from the app, reads the temporary password off the
# screen, and gives them a shift. The new person signs in with that password: kept out before
# the shift, let in once it starts. Run on a fresh seed.
import sys
from datetime import datetime, timedelta
from playwright.sync_api import sync_playwright, expect

OUT = sys.argv[1]
errors = []

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    def phone():
        page = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto("http://localhost:8090/")
        return page
    def shot(page, n): page.wait_for_timeout(400); page.screenshot(path=f"{OUT}/{n}.png")
    def sign_in(page, email, password):
        page.get_by_label("Work email").fill(email)
        page.get_by_label("Password", exact=True).fill(password)
        page.get_by_role("button", name="Sign in", exact=True).click()

    sup = phone()
    sup.get_by_text("Demo Supervisor").click()
    expect(sup.get_by_text("2 staff accounts.")).to_be_visible(timeout=15000)
    sup.get_by_role("button", name="Manage staff").click()
    expect(sup.get_by_role("heading", name="Staff accounts")).to_be_visible(timeout=10000)
    expect(sup.get_by_role("button", name="Demo DSP One, dsp1@demo.aideiq.app")).to_be_visible()
    shot(sup, "a1_staff")

    sup.get_by_role("button", name="Add a staff member").click()
    sup.get_by_role("button", name="Add account").click()
    expect(sup.get_by_text("Enter their full name")).to_be_visible()

    # Someone else's email is refused by the server, with a plain reason.
    sup.get_by_label("Full name").fill("Robin Demo")
    sup.get_by_label("Work email").fill("DSP1@demo.aideiq.app")
    sup.get_by_role("button", name="Add account").click()
    expect(sup.get_by_text("There's already an account with that email.")).to_be_visible(timeout=10000)
    shot(sup, "a2_email_taken")

    sup.get_by_label("Work email").fill("robin@demo.aideiq.app")
    sup.get_by_role("button", name="Add account").click()
    expect(sup.get_by_role("heading", name="Account added")).to_be_visible(timeout=10000)
    expect(sup.get_by_text("This is the only time it's shown")).to_be_visible()
    # No back arrow while the password is up, so it can't be lost by a stray tap.
    expect(sup.get_by_role("link", name="Go back")).to_have_count(0)
    password = sup.get_by_text("Temporary password", exact=True).locator("xpath=following-sibling::*[1]").inner_text().strip()
    assert len(password) == 20, password
    shot(sup, "a3_password")

    # The new person can sign in with it, but not before they have a shift.
    robin = phone()
    sign_in(robin, "robin@demo.aideiq.app", password)
    expect(robin.get_by_text("You can only use AideIQ during your scheduled shift.")).to_be_visible(timeout=15000)

    # Straight on to a shift, with Robin already picked, from this minute for eight hours.
    sup.get_by_role("button", name="Add a shift for Robin").click()
    expect(sup.get_by_role("radio", name="Robin Demo")).to_be_checked(timeout=10000)
    start = datetime.now().replace(second=0, microsecond=0)
    sup.get_by_label("Start time").fill(start.strftime("%H:%M"))
    sup.get_by_label("End time").fill((start + timedelta(hours=8)).strftime("%H:%M"))
    shot(sup, "a4_shift_for_new_staff")
    sup.get_by_role("button", name="Add shift").click()
    expect(sup.get_by_role("heading", name="Staff accounts")).to_be_visible(timeout=10000)
    expect(sup.get_by_role("button", name="Robin Demo, robin@demo.aideiq.app")).to_be_visible()

    sign_in(robin, "robin@demo.aideiq.app", password)
    expect(robin.get_by_text("New incident report")).to_be_visible(timeout=15000)
    shot(robin, "a5_new_staff_signed_in")
    b.close()

print("CONSOLE ERRORS:", errors or "none")
if errors:
    sys.exit(1)
