# Staff who cover two houses pick one after the password, and every screen then names it.
# Adds a second made up house with one client, links Demo DSP Two to it, moves their shift
# there, and checks: a one house account is never asked, the house without a shift is refused
# on the picker itself, and the house picked decides the clients offered.
# Run on a fresh seed, with the API's database in DATABASE_URL:
#   DATABASE_URL=postgres://localhost/aideiq_dev python3 houses_flow.py <screenshot dir>
import os, subprocess, sys
from playwright.sync_api import sync_playwright, expect

OUT = sys.argv[1]
DB = os.environ["DATABASE_URL"]
MAPLE, BIRCH = "Maple House (demo)", "Birch House (demo)"
errors = []

DSP2 = "(SELECT id FROM users WHERE email = 'dsp2@demo.aideiq.app')"
house = lambda name: f"(SELECT id FROM residences WHERE name = '{name}')"
subprocess.run(["psql", DB, "-v", "ON_ERROR_STOP=1", "-q", "-c", f"""
INSERT INTO residences (agency_id, name) SELECT agency_id, '{BIRCH}' FROM residences WHERE name = '{MAPLE}';
INSERT INTO clients (agency_id, residence_id, agency_client_id, initials)
  SELECT agency_id, id, 'DEMO-101', 'E.F.' FROM residences WHERE name = '{BIRCH}';
INSERT INTO user_residences (user_id, residence_id) VALUES ({DSP2}, {house(BIRCH)});
-- Their shift today is at Birch. The one at Maple ended hours ago, well past the grace period.
UPDATE shifts SET starts_at = now() - interval '7 hours', ends_at = now() - interval '5 hours'
  WHERE user_id = {DSP2} AND residence_id = {house(MAPLE)};
INSERT INTO shifts (user_id, residence_id, starts_at, ends_at)
  VALUES ({DSP2}, {house(BIRCH)}, now() - interval '1 hour', now() + interval '8 hours');
"""], check=True)

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    page = browser.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2)
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    def shot(name):
        page.wait_for_timeout(400); page.screenshot(path=f"{OUT}/{name}.png")
    # Screens left behind in the stack stay in the page, hidden, so only count what shows.
    at = lambda house: page.get_by_label(f"At {house}", exact=True).filter(visible=True)

    page.goto("http://localhost:8090/")

    # One house: straight in, and the house is named on the home screen.
    page.get_by_text("Demo DSP One").click()
    expect(page.get_by_text("New incident report")).to_be_visible(timeout=15000)
    expect(at(MAPLE)).to_be_visible()
    expect(page.get_by_text("Which house are you at?")).to_have_count(0)
    page.get_by_role("button", name="Sign out").click()

    # Two houses: asked which, after the password.
    page.get_by_text("Demo DSP Two").click()
    expect(page.get_by_role("heading", name="Which house are you at?")).to_be_visible(timeout=15000)
    expect(page.get_by_role("button", name=f"{MAPLE}, Home house")).to_be_visible()
    expect(page.get_by_role("button", name=BIRCH, exact=True)).to_be_visible()
    shot("h1_pick_house")

    # No shift at the home house today: refused on the picker, which stays open.
    page.get_by_role("button", name=f"{MAPLE}, Home house").click()
    expect(page.get_by_text(f"You don't have a shift at {MAPLE} right now.")).to_be_visible(timeout=15000)
    expect(page.get_by_role("heading", name="Which house are you at?")).to_be_visible()
    shot("h2_no_shift_here")

    # Back returns to the form; signing in again asks again.
    page.get_by_role("button", name="Back").click()
    expect(page.get_by_role("heading", name="Sign in")).to_be_visible()
    page.get_by_label("Work email").fill("dsp2@demo.aideiq.app")
    page.get_by_label("Password", exact=True).fill("aideiq-demo-2026")
    page.get_by_role("button", name="Sign in", exact=True).click()
    page.get_by_role("button", name=BIRCH, exact=True).click()

    expect(page.get_by_text("New incident report")).to_be_visible(timeout=15000)
    expect(at(BIRCH)).to_be_visible()
    shot("h3_home_at_birch")

    # Birch's client only, and the house named in the top bar of each screen.
    page.get_by_text("New incident report").click()
    expect(page.get_by_text("E.F.")).to_be_visible(timeout=10000)
    expect(page.get_by_text("A.B.")).to_have_count(0)
    expect(at(BIRCH)).to_be_visible()
    shot("h4_birch_clients")

    page.get_by_text("E.F.").click()
    expect(page.get_by_role("button", name="Send to supervisor")).to_be_visible(timeout=10000)
    expect(at(BIRCH)).to_be_visible()
    expect(at(MAPLE)).to_have_count(0)
    shot("h5_report_at_birch")

    browser.close()

# The refused house shows as one failed request (403) in the console; anything else is a problem.
print("CONSOLE ERRORS:", errors or "none")
