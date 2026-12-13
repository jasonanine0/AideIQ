# Staff lose the connection while typing a report. The answers stay in the app, the screen says
# they're not saved yet, and they reach the server once the connection is back: first while the
# report is still open, then after going back to the list. Run on a fresh seed.
import json, re, sys, urllib.request
from playwright.sync_api import sync_playwright, expect

OUT = sys.argv[1]
API = "http://localhost:4000"
errors = []
# The footer after a save, for example "Saved 4:52 PM". Not "Not saved yet".
SAVED = re.compile(r"^Saved \d")

def call(method, path, body=None, token=None):
    req = urllib.request.Request(API + path, method=method, data=json.dumps(body).encode() if body is not None else None)
    req.add_header("content-type", "application/json")
    if token: req.add_header("authorization", f"Bearer {token}")
    with urllib.request.urlopen(req) as r:
        return json.load(r)

users = call("GET", "/dev/users")["users"]
staff = next(u for u in users if u["display_name"] == "Demo DSP One")
tok = call("POST", "/dev/token", {"user_id": staff["id"]})["token"]

def server_fields():
    drafts = [r for r in call("GET", "/reports", token=tok)["reports"] if r["status"] == "draft"]
    assert len(drafts) == 1, drafts
    return drafts[0]["fields"]

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    context = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
    page = context.new_page()
    # While offline every fetch fails, and the browser logs each one. Those are expected here.
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "ERR_INTERNET_DISCONNECTED" not in m.text else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    def shot(name):
        page.wait_for_timeout(400); page.screenshot(path=f"{OUT}/{name}.png", full_page=True)

    page.goto("http://localhost:8090/")
    page.get_by_text("Demo DSP One").click()
    page.get_by_text("New incident report").click()
    page.get_by_text("A.B.").click()
    page.get_by_placeholder("For example, kitchen").fill("Living room")
    expect(page.get_by_text(SAVED)).to_be_visible(timeout=5000)
    assert server_fields().get("location") == "Living room"

    # The signal drops while staff type what happened.
    context.set_offline(True)
    page.locator("textarea").nth(0).fill("A.B. stood up from the couch, lost balance and sat back down. No fall.")
    expect(page.get_by_text("Not saved yet.", exact=False)).to_be_visible(timeout=5000)
    shot("1_offline_waiting")
    assert "description" not in server_fields()

    # It comes back with the report still open: the app tries again by itself.
    context.set_offline(False)
    expect(page.get_by_text(SAVED)).to_be_visible(timeout=30000)
    expect(page.get_by_text("Not saved yet.", exact=False)).to_have_count(0)
    shot("2_back_online_saved")
    assert server_fields()["description"].startswith("A.B. stood up")

    # Offline again, and this time staff clear one answer, add another and leave the report.
    context.set_offline(True)
    page.get_by_placeholder("For example, kitchen").fill("")
    page.locator("textarea").nth(2).fill("Sat with A.B. and checked for pain.")
    expect(page.get_by_text("Not saved yet.", exact=False)).to_be_visible(timeout=5000)
    page.get_by_role("link", name="Go back").click()
    expect(page.get_by_text("Not sent yet")).to_be_visible(timeout=10000)
    shot("3_list_not_sent_yet")
    fields = server_fields()
    assert fields.get("location") == "Living room" and "actions_taken" not in fields, fields

    # Back online, the list sends them without staff opening the report again.
    context.set_offline(False)
    expect(page.get_by_text("Not sent yet")).to_have_count(0, timeout=40000)
    expect(page.get_by_text("Ready to send").or_(page.get_by_text("questions left"))).to_be_visible()
    shot("4_list_sent")
    fields = server_fields()
    assert "location" not in fields, fields
    assert fields["actions_taken"] == "Sat with A.B. and checked for pain.", fields

    browser.close()

print("CONSOLE ERRORS:", errors if errors else "none")
