# Staff send two made up reports and the supervisor sends one of them back. The review list's
# pilot numbers card then says two were sent and one sent back, and the full screen shows the
# same for the last 30 and the last 90 days, with the times from start to send.
# Run on a fresh seed.
import json, sys, urllib.request
from playwright.sync_api import sync_playwright, expect

OUT = sys.argv[1]
API = "http://localhost:4000"
errors = []

def call(method, path, body=None, token=None):
    req = urllib.request.Request(API + path, method=method, data=json.dumps(body).encode() if body is not None else None)
    req.add_header("content-type", "application/json")
    if token: req.add_header("authorization", f"Bearer {token}")
    with urllib.request.urlopen(req) as r:
        return json.load(r)

users = call("GET", "/dev/users")["users"]
staff = next(u for u in users if u["display_name"] == "Demo DSP One")
boss = next(u for u in users if u["display_name"] == "Demo Supervisor")
tok = call("POST", "/dev/token", {"user_id": staff["id"]})["token"]
sup = call("POST", "/dev/token", {"user_id": boss["id"]})["token"]
client = call("GET", "/clients", token=tok)["clients"][0]

def send(description):
    r = call("POST", "/reports", {"client_id": client["id"], "fields": {
        "incident_date": "2026-12-20", "incident_time": "09:15", "location": "Kitchen", "incident_type": "Behavioral",
        "description": description, "actions_taken": "Made up demo: talked it through and moved to the lounge.",
        "injury_occurred": False, "medical_attention": False}}, tok)
    call("POST", f"/reports/{r['id']}/submit", token=tok)
    return r["id"]

send("Made up demo: raised voice at dinner over the TV remote.")
back = send("Made up demo: refused morning medication, took it ten minutes later.")
call("POST", f"/reports/{back}/return", {"reason": "Say who offered it the second time."}, sup)
call("PATCH", f"/reports/{back}", {"fields": {"actions_taken": "Made up demo: second offer by the shift lead, taken."}}, tok)
call("POST", f"/reports/{back}/submit", token=tok)
# A draft never sent is not counted.
call("POST", "/reports", {"client_id": client["id"], "fields": {"location": "Garden"}}, tok)

numbers = call("GET", "/reports/pilot-numbers", token=sup)
assert numbers["sent"] == 2 and numbers["sent_back"] == 1, numbers

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    page = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2).new_page()
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    def shot(name):
        page.wait_for_timeout(400); page.screenshot(path=f"{OUT}/{name}.png", full_page=True)

    page.goto("http://localhost:8090/")
    page.get_by_text("Demo Supervisor").click()
    expect(page.get_by_text("Waiting for you (2)")).to_be_visible(timeout=15000)

    # Both reports went straight through the API, so they took well under a minute.
    expect(page.get_by_text("2 reports sent in the last 30 days, under 1 min from start to send on average. 1 was sent back (50%).")).to_be_visible(timeout=10000)
    page.get_by_role("button", name="See pilot numbers").scroll_into_view_if_needed()
    shot("p1_card")

    page.get_by_role("button", name="See pilot numbers").click()
    expect(page.get_by_role("heading", name="Start to send")).to_be_visible(timeout=10000)
    expect(page.get_by_text("Under 1 min", exact=True)).to_have_count(2)
    expect(page.get_by_text("50%", exact=True)).to_be_visible()
    expect(page.get_by_text("1 of 2", exact=True)).to_be_visible()
    expect(page.get_by_text("From 2 reports first sent between")).to_be_visible()
    expect(page.get_by_role("radio", name="Last 30 days")).to_have_attribute("aria-checked", "true")
    shot("p2_screen_30")

    page.get_by_role("radio", name="Last 90 days").click()
    expect(page.get_by_role("radio", name="Last 90 days")).to_have_attribute("aria-checked", "true")
    expect(page.get_by_text("From 2 reports first sent between")).to_be_visible(timeout=10000)
    expect(page.get_by_text("50%", exact=True)).to_be_visible()
    shot("p3_screen_90")
    browser.close()

print("CONSOLE ERRORS:", errors or "none")
if errors:
    sys.exit(1)
