# A phone set to another time zone still reads and sends times on the house clock. The browser
# here is set to Kolkata, ten and a half hours ahead of New Jersey in winter, so for most of the
# New Jersey day "today" on the phone is already tomorrow at the house. The supervisor adds
# tomorrow's 7 to 3 and staff tap Now and type a guardian call, and the API must store each one
# at that time in New Jersey.
# Run on a fresh seed, with the API's database in DATABASE_URL:
#   DATABASE_URL=postgres://localhost/aideiq_dev python3 timezone_flow.py <screenshot dir>
import json, os, subprocess, sys, urllib.request
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from playwright.sync_api import sync_playwright, expect

OUT = sys.argv[1]
DB = os.environ["DATABASE_URL"]
API = "http://localhost:4000"
HOUSE = ZoneInfo("America/New_York")
PHONE_ZONE = "Asia/Kolkata"
errors = []

def call(method, path, body=None, token=None):
    req = urllib.request.Request(API + path, method=method, data=json.dumps(body).encode() if body is not None else None)
    req.add_header("content-type", "application/json")
    if token: req.add_header("authorization", f"Bearer {token}")
    with urllib.request.urlopen(req) as r:
        return json.load(r)

def sql(query):
    return subprocess.run(["psql", DB, "-v", "ON_ERROR_STOP=1", "-qtA", "-c", query], check=True, capture_output=True, text=True).stdout.strip()

def on_house_clock(iso):
    return datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone(HOUSE)

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    def phone():
        page = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, timezone_id=PHONE_ZONE).new_page()
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto("http://localhost:8090/")
        return page
    def shot(page, name):
        page.wait_for_timeout(400); page.screenshot(path=f"{OUT}/{name}.png")

    # The browser really is on the other zone (UTC+5:30, so -330 minutes in JavaScript's terms).
    sup = phone()
    assert sup.evaluate("new Date().getTimezoneOffset()") == -330

    # Tomorrow's 7 to 3 is tomorrow at the house, whatever day the phone thinks it is.
    sup.get_by_text("Demo Supervisor").click()
    sup.get_by_role("button", name="Manage shifts").click()
    expect(sup.get_by_role("heading", name="Staff shifts")).to_be_visible(timeout=10000)
    sup.get_by_role("button", name="Add a shift").click()
    sup.get_by_role("radio", name="Demo DSP One").click()
    sup.get_by_role("radio", name="Tomorrow").click()
    sup.get_by_role("radio", name="7 to 3").click()
    sup.get_by_role("button", name="Add shift").click()
    expect(sup.get_by_text("Tomorrow", exact=True)).to_be_visible(timeout=10000)
    expect(sup.get_by_text("7:00 AM to 3:00 PM", exact=True)).to_be_visible()
    shot(sup, "z1_shift_tomorrow")

    tomorrow = (datetime.now(HOUSE) + timedelta(days=1)).date()
    stored = sql("""SELECT to_char(s.starts_at AT TIME ZONE 'America/New_York', 'YYYY-MM-DD HH24:MI') || ' to ' ||
                           to_char(s.ends_at AT TIME ZONE 'America/New_York', 'YYYY-MM-DD HH24:MI')
                      FROM shifts s JOIN users u ON u.id = s.user_id
                     WHERE u.email = 'dsp1@demo.aideiq.app' ORDER BY s.starts_at DESC LIMIT 1""")
    assert stored == f"{tomorrow} 07:00 to {tomorrow} 15:00", stored

    # Staff tap Now for the incident and type the guardian call.
    dsp = phone()
    dsp.get_by_text("Demo DSP One").click()
    dsp.get_by_text("New incident report").click()
    dsp.get_by_text("A.B.").click()
    expect(dsp.get_by_role("button", name="Send to supervisor")).to_be_visible(timeout=10000)
    house_now = datetime.now(HOUSE)
    dsp.get_by_role("button", name="Use the time right now").first.click()
    shown = dsp.get_by_label("What time did it happen?").input_value()
    assert abs((datetime.strptime(shown, "%H:%M") - datetime.strptime(house_now.strftime("%H:%M"), "%H:%M")).total_seconds()) <= 60, shown

    dsp.get_by_text("Have you told the guardian?", exact=True).locator("xpath=../..").get_by_role("radio", name="Yes").click()
    dsp.get_by_role("radio", name="Phone").click()
    called = shown
    dsp.get_by_label("What time?").fill(called)
    dsp.get_by_label("What time?").blur()
    dsp.wait_for_timeout(1800)
    expect(dsp.get_by_text("Saved")).to_be_visible()
    shot(dsp, "z2_report_times")

    users = call("GET", "/dev/users")["users"]
    staff = next(u for u in users if u["display_name"] == "Demo DSP One")
    tok = call("POST", "/dev/token", {"user_id": staff["id"]})["token"]
    report = call("GET", "/reports", token=tok)["reports"][0]
    fields = call("GET", f"/reports/{report['id']}", token=tok)["fields"]
    assert fields["incident_date"] == house_now.strftime("%Y-%m-%d"), fields["incident_date"]
    assert fields["incident_time"] == shown, fields["incident_time"]
    told = on_house_clock(fields["guardian_notified_at"])
    assert (told.strftime("%Y-%m-%d"), told.strftime("%H:%M")) == (house_now.strftime("%Y-%m-%d"), called), fields["guardian_notified_at"]
    browser.close()

print("CONSOLE ERRORS:", errors or "none")
