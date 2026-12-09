# The supervisor leaves the review list open. Staff send a report the recording marked A+, and
# within a minute it appears without a refresh: marked New, the count on the list and in the
# browser tab, and the A+ suggestion in red. Opening it shows the suggestion loudly there too.
# Run on a fresh seed. Takes a little over a minute, since the list checks once a minute.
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

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    page = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2).new_page()
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    def shot(name):
        page.wait_for_timeout(400); page.screenshot(path=f"{OUT}/{name}.png")

    page.goto("http://localhost:8090/")
    page.get_by_text("Demo Supervisor").click()
    expect(page.get_by_text("Waiting for you (0)")).to_be_visible(timeout=15000)
    assert not page.title().startswith("("), page.title()
    shot("a1_queue_empty")

    # Staff send a report while the list is open. The recording suggested A+.
    users = call("GET", "/dev/users")["users"]
    staff = next(u for u in users if u["display_name"] == "Demo DSP One")
    tok = call("POST", "/dev/token", {"user_id": staff["id"]})["token"]
    client = call("GET", "/clients", token=tok)["clients"][0]
    r = call("POST", "/reports", {"client_id": client["id"], "fields": {
        "incident_date": "2026-12-09", "incident_time": "07:40", "location": "Bathroom", "incident_type": "Fall",
        "description": "Made up demo: slipped getting out of the shower and hit their head on the sink.",
        "actions_taken": "Kept them still, called 911, stayed with them until the ambulance came.",
        "injury_occurred": True, "injury_level": "major", "injury_description": "Cut above the eye, dizzy.",
        "medical_attention": True, "called_911": True}}, tok)
    call("PATCH", f"/reports/{r['id']}", {"suggested_level": "A+"}, tok)
    call("POST", f"/reports/{r['id']}/submit", token=tok)

    # No pull to refresh: the minute check finds it.
    expect(page.get_by_text("Waiting for you (1)")).to_be_visible(timeout=75000)
    expect(page.get_by_text("1 new")).to_be_visible()
    expect(page.get_by_text("New", exact=True)).to_be_visible()
    expect(page.get_by_text("Suggested A+")).to_be_visible()
    expect(page).to_have_title("(1) Reports to review · AideIQ")
    shot("a2_queue_new_report")

    # Opening it clears New, and the review screen says what A+ means.
    page.get_by_text("Suggested A+").click()
    expect(page.get_by_text("The recording suggests A+")).to_be_visible(timeout=10000)
    expect(page.get_by_text("If you agree: Phone DDD right away.")).to_be_visible()
    # Still the supervisor's decision: nothing is picked for them.
    for level in ["A+", "A", "B"]:
        assert page.get_by_role("radio", name=level, exact=True).get_attribute("aria-checked") == "false"
    shot("a3_review_suggestion")
    page.get_by_role("link", name="Go back").click()
    expect(page.get_by_text("Waiting for you (1)")).to_be_visible(timeout=10000)
    expect(page.get_by_text("1 new")).to_have_count(0)
    expect(page.get_by_text("New", exact=True)).to_have_count(0)

    browser.close()

if errors:
    print("console errors:", *errors, sep="\n  ")
    sys.exit(1)
print("review alerts flow passed")
