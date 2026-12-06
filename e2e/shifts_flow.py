# The supervisor runs the rota: ends a shift early, which keeps that person out, adds one
# back, which lets them in, and adds, changes and removes a shift for tomorrow.
# Run the API with SHIFT_GRACE_MINUTES=0 so an ended shift locks staff out at once.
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

    sup = phone()
    sup.get_by_text("Demo Supervisor").click()
    expect(sup.get_by_text("On now: Demo DSP One, Demo DSP Two")).to_be_visible(timeout=15000)
    sup.get_by_role("button", name="Manage shifts").click()
    expect(sup.get_by_role("heading", name="Staff shifts")).to_be_visible(timeout=10000)
    expect(sup.get_by_text("On now", exact=True)).to_have_count(2)
    shot(sup, "h1_shifts")

    # End Demo DSP Two's shift. It takes a second tap, and then they can't sign in.
    sup.get_by_role("button", name="Demo DSP Two").click()
    expect(sup.get_by_text("On shift now")).to_be_visible(timeout=10000)
    sup.get_by_role("button", name="End this shift now").click()
    shot(sup, "h2_confirm_end")
    sup.get_by_role("button", name="Tap again to end it now").click()
    expect(sup.get_by_role("heading", name="Staff shifts")).to_be_visible(timeout=10000)
    expect(sup.get_by_role("button", name="Demo DSP Two")).to_have_count(0)

    dsp = phone()
    dsp.get_by_text("Demo DSP Two").click()
    expect(dsp.get_by_text("You can only use AideIQ during your scheduled shift.")).to_be_visible(timeout=15000)

    # Put them back on from the next minute, for eight hours. It can't start any earlier,
    # because the shift that was just ended still covers up to now.
    start = (datetime.now() + timedelta(minutes=1)).replace(second=0, microsecond=0)
    sup.get_by_role("button", name="Add a shift").click()
    sup.get_by_role("radio", name="Demo DSP Two").click()
    sup.get_by_label("Start time").fill(start.strftime("%H:%M"))
    sup.get_by_label("End time").fill((start + timedelta(hours=8)).strftime("%H:%M"))
    shot(sup, "h3_add_now")
    sup.get_by_role("button", name="Add shift").click()
    expect(sup.get_by_role("button", name="Demo DSP Two")).to_be_visible(timeout=10000)

    dsp.wait_for_timeout(max(0, (start - datetime.now()).total_seconds() * 1000) + 2000)
    dsp.get_by_text("Demo DSP Two").click()
    expect(dsp.get_by_text("New incident report")).to_be_visible(timeout=15000)

    # Tomorrow's day shift for DSP One, with the one tap preset.
    sup.get_by_role("button", name="Add a shift").click()
    sup.get_by_role("radio", name="Demo DSP One").click()
    sup.get_by_role("radio", name="Tomorrow").click()
    sup.get_by_role("radio", name="7 to 3").click()
    sup.get_by_role("button", name="Add shift").click()
    expect(sup.get_by_text("Tomorrow", exact=True)).to_be_visible(timeout=10000)
    expect(sup.get_by_text("7:00 AM to 3:00 PM", exact=True)).to_be_visible()

    # The same shift twice is refused, and the message says which shift is in the way.
    sup.get_by_role("button", name="Add a shift").click()
    sup.get_by_role("radio", name="Demo DSP One").click()
    sup.get_by_role("radio", name="Tomorrow").click()
    sup.get_by_role("radio", name="7 to 3").click()
    sup.get_by_role("button", name="Add shift").click()
    expect(sup.get_by_text("That overlaps another shift for Demo DSP One")).to_be_visible(timeout=10000)
    shot(sup, "h4_overlap")
    sup.get_by_role("link", name="Go back").click()

    # Move it to the overnight, then remove it.
    sup.get_by_text("7:00 AM to 3:00 PM", exact=True).click()
    sup.get_by_role("radio", name="11 to 7").click()
    sup.get_by_role("button", name="Save changes").click()
    expect(sup.get_by_text("11:00 PM to 7:00 AM next day")).to_be_visible(timeout=10000)
    shot(sup, "h5_overnight")
    sup.get_by_text("11:00 PM to 7:00 AM next day").click()
    sup.get_by_role("button", name="Remove shift").click()
    sup.get_by_role("button", name="Tap again to remove it").click()
    expect(sup.get_by_text("11:00 PM to 7:00 AM next day")).to_have_count(0, timeout=10000)
    shot(sup, "h6_removed")
    b.close()

print("CONSOLE ERRORS:", errors or "none")
