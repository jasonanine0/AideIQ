# The supervisor sends a report back, staff change two answers and send it again, and the
# review screen shows each change before and after, under the note staff were answering.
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
tok = call("POST", "/dev/token", {"user_id": staff["id"]})["token"]
client = next(c for c in call("GET", "/clients", token=tok)["clients"] if c["initials"] == "A.B.")
r = call("POST", "/reports", {"client_id": client["id"], "fields": {
    "incident_date": "2026-12-11", "incident_time": "15:40", "location": "Living room", "incident_type": "Medical",
    "description": "A.B. felt dizzy standing up and sat back down. No fall.",
    "actions_taken": "Sat with her, took her pulse, called the on call nurse.",
    "injury_occurred": False, "medical_attention": True}}, tok)
call("POST", f"/reports/{r['id']}/submit", token=tok)

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    page = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2).new_page()
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    def shot(name):
        page.wait_for_timeout(400); page.screenshot(path=f"{OUT}/{name}.png", full_page=True)

    page.goto("http://localhost:8090/")
    page.get_by_text("Demo Supervisor").click()
    expect(page.get_by_text("Waiting for you (1)")).to_be_visible(timeout=15000)

    # The first send has nothing to compare with, so there is no card.
    page.get_by_text("A.B.: Medical").click()
    expect(page.get_by_text("Staff's account")).to_be_visible(timeout=10000)
    expect(page.get_by_role("heading", name="What staff changed")).to_have_count(0)
    page.get_by_role("button", name="Send back").click()
    page.get_by_placeholder("For example, add what time").fill("Say where in the living room, and what she was doing just before.")
    page.get_by_role("button", name="Send back to Demo DSP One").click()
    expect(page.get_by_role("heading", name="Sent back to Demo DSP One")).to_be_visible(timeout=10000)
    page.get_by_role("button", name="Back to reports").click()
    expect(page.get_by_text("Waiting for you (0)")).to_be_visible(timeout=10000)

    # Staff answer the note: one answer changed, one added, and the rest left alone.
    call("PATCH", f"/reports/{r['id']}", {"fields": {
        "location": "Living room, by the window", "antecedent": "She had just finished lunch and stood up quickly."}}, tok)
    call("POST", f"/reports/{r['id']}/submit", token=tok)

    # The browser keeps the session in memory only, so a reload means signing in again.
    page.reload()
    page.get_by_text("Demo Supervisor").click()
    expect(page.get_by_text("Waiting for you (1)")).to_be_visible(timeout=15000)
    page.get_by_text("A.B.: Medical").click()
    expect(page.get_by_role("heading", name="What staff changed")).to_be_visible(timeout=10000)
    expect(page.get_by_text("Demo DSP One sent this again after it was sent back.")).to_be_visible()
    expect(page.get_by_text("Say where in the living room, and what she was doing just before.")).to_be_visible()
    expect(page.get_by_label("Where did it happen? Before: Living room. After: Living room, by the window.")).to_be_visible()
    expect(page.get_by_label("What was going on just before? Before: Blank. After: She had just finished lunch and stood up quickly.")).to_be_visible()
    # Only what staff changed is listed.
    expect(page.get_by_text("Before:")).to_have_count(2)
    shot("h1_changes")

    # The report below shows the new answer too.
    expect(page.get_by_text("Living room, by the window")).to_have_count(2)
    browser.close()

print("CONSOLE ERRORS:", errors or "none")
if errors:
    sys.exit(1)
