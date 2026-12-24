# The supervisor opens a report and sees who has been in it, from the audit log: staff
# starting and sending it, then their own look. Once it's approved and they download the
# PDF, the download shows at the top without leaving the screen. Run on a fresh seed.
import json, re, sys, urllib.request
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
sup = next(u for u in users if u["display_name"] == "Demo Supervisor")
tok = call("POST", "/dev/token", {"user_id": staff["id"]})["token"]
sup_tok = call("POST", "/dev/token", {"user_id": sup["id"]})["token"]
client = next(c for c in call("GET", "/clients", token=tok)["clients"] if c["initials"] == "C.D.")
r = call("POST", "/reports", {"client_id": client["id"], "fields": {
    "incident_date": "2026-12-24", "incident_time": "10:15", "location": "Kitchen", "incident_type": "Medical",
    "description": "C.D. coughed hard at breakfast and was short of breath for a minute. Settled after sitting up.",
    "actions_taken": "Stayed with him, had him sit upright, called the on call nurse.",
    "injury_occurred": False, "medical_attention": True,
    "guardian_notified_by": "phone", "guardian_notified_at": "2026-12-24T11:00"}}, tok)
call("POST", f"/reports/{r['id']}/submit", token=tok)

def row(name, did):
    # Each row is one item for screen readers: "who, role, what they did. when."
    return page.get_by_label(re.compile(rf"^{re.escape(name)}, \w+, {re.escape(did)}\. "))

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    page = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, accept_downloads=True).new_page()
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    def shot(name):
        # The card sits below the report, so bring it into view first.
        page.get_by_text("Who opened this").scroll_into_view_if_needed()
        page.wait_for_timeout(400); page.screenshot(path=f"{OUT}/{name}.png")

    page.goto("http://localhost:8090/")
    page.get_by_text("Demo Supervisor").click()
    expect(page.get_by_text("Waiting for you (1)")).to_be_visible(timeout=15000)

    # Waiting for review: staff started and sent it, and this look is already in the list.
    page.get_by_text("C.D.: Medical").click()
    expect(page.get_by_text("Who opened this")).to_be_visible(timeout=10000)
    expect(page.get_by_text("2 people have been in this report.", exact=False)).to_be_visible()
    expect(row("Demo DSP One", "started the report")).to_be_visible()
    expect(row("Demo DSP One", "sent it for review")).to_be_visible()
    expect(row("You", "opened it")).to_be_visible()
    expect(row("You", "looked at who opened it")).to_be_visible()
    # The newest is at the top.
    first = page.get_by_label(re.compile(r"^(You|Demo DSP One), \w+, ")).first
    expect(first).to_have_attribute("aria-label", re.compile(r"^You, supervisor, "))
    shot("a1_waiting")

    # Approved elsewhere (another device, say), then opened again from the list. The browser
    # keeps the session in memory only, so a reload means signing in again.
    call("PATCH", f"/reports/{r['id']}", {"fields": {"ddd_code": "MD220"}}, sup_tok)
    call("POST", f"/reports/{r['id']}/approve", {"confirmed_level": "A"}, sup_tok)
    page.reload()
    page.get_by_text("Demo Supervisor").click()
    expect(page.get_by_text("Recently approved")).to_be_visible(timeout=15000)
    page.get_by_text("C.D.: Medical").click()
    expect(page.get_by_text("Approved as level A")).to_be_visible(timeout=10000)
    expect(row("You", "approved it")).to_be_visible(timeout=10000)
    expect(row("You", "changed answers")).to_be_visible()
    expect(row("You", "downloaded the PDF")).to_have_count(0)

    # The download is logged, and the list picks it up straight away.
    with page.expect_download() as dl:
        page.get_by_role("button", name="Download PDF").click()
    assert dl.value.suggested_filename.endswith(".pdf"), dl.value.suggested_filename
    expect(row("You", "downloaded the PDF")).to_be_visible(timeout=10000)
    shot("a2_after_pdf")

    browser.close()

print("CONSOLE ERRORS:", errors or "none")
if errors:
    sys.exit(1)
