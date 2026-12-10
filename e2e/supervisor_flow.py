# Supervisor review: approve one report, send one back, and record a missing guardian call.
# Run after staff_flow.py and voice_flow.py so there are reports waiting.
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

# A report sent without the guardian call recorded.
users = call("GET", "/dev/users")["users"]
staff = next(u for u in users if u["display_name"] == "Demo DSP One")
tok = call("POST", "/dev/token", {"user_id": staff["id"]})["token"]
client = next(c for c in call("GET", "/clients", token=tok)["clients"] if c["initials"] == "C.D.")
r = call("POST", "/reports", {"client_id": client["id"], "fields": {
    "incident_date": "2026-12-05", "incident_time": "09:15", "location": "Dining room", "incident_type": "Medical",
    "description": "C.D. said their stomach hurt after breakfast and lay down on the couch.",
    "actions_taken": "Took temperature, normal. Called the on call nurse, who said to monitor.",
    "injury_occurred": False, "medical_attention": True}}, tok)
call("POST", f"/reports/{r['id']}/submit", token=tok)

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    page = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, accept_downloads=True).new_page()
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    def shot(name):
        page.wait_for_timeout(400); page.screenshot(path=f"{OUT}/{name}.png")

    page.goto("http://localhost:8090/")
    page.get_by_text("Demo Supervisor").click()
    expect(page.get_by_text("Waiting for you (3)")).to_be_visible(timeout=15000)
    shot("r1_queue")

    # 1. Approve the voice report (A.B. fall, guardian already told).
    page.get_by_text("A.B.: Fall").click()
    expect(page.get_by_text("Staff's account")).to_be_visible()
    expect(page.get_by_text("From the recording: \u201cI helped her sit up").first).to_be_visible()
    shot("r2_review_top")
    page.get_by_role("button", name="Approve").click()
    expect(page.get_by_text("Pick the reporting level first.")).to_be_visible()
    # The code comes from the Circular #14 list, each with its level. Picking a level lower
    # than the code's gets a warning, and it goes once the two agree.
    page.get_by_role("radio", name=re.compile(r"^IN216, level A,")).click()
    page.get_by_role("radio", name="B", exact=True).click()
    expect(page.get_by_text("Circular #14 lists IN216 as level A, higher than the B you picked")).to_be_visible()
    page.get_by_role("radio", name=re.compile(r"^IN214, level B,")).click()
    expect(page.get_by_text("Circular #14 lists IN216")).to_have_count(0)
    shot("r3_review_ready")
    page.get_by_role("button", name="Approve").click()
    expect(page.get_by_role("heading", name="Approved as level B")).to_be_visible(timeout=10000)
    shot("r4_approved")
    with page.expect_download() as dl:
        page.get_by_role("button", name="Download PDF").click()
    pdf = dl.value
    assert pdf.suggested_filename.startswith("incident-DEMO-001-") and pdf.suggested_filename.endswith(".pdf"), pdf.suggested_filename
    pdf.save_as(f"{OUT}/approved.pdf")
    assert open(f"{OUT}/approved.pdf", "rb").read(5) == b"%PDF-", "download is not a PDF"
    page.get_by_role("button", name="Back to reports").click()
    expect(page.get_by_text("Waiting for you (2)")).to_be_visible(timeout=10000)
    expect(page.get_by_text("Recently approved")).to_be_visible()

    # 2. The report with no guardian call: approval must be blocked until it's recorded.
    page.get_by_text("C.D.: Medical").click()
    expect(page.get_by_text("Staff didn't record this")).to_be_visible()
    # A medical report offers the medical and Danielle's Law codes first, the rest on request.
    expect(page.get_by_role("radio", name=re.compile(r"^IN216,"))).to_have_count(0)
    page.get_by_text("Show every code").click()
    expect(page.get_by_role("radio", name=re.compile(r"^IN216,"))).to_have_count(1)
    page.get_by_text('Show only codes for "Medical"').click()
    page.get_by_role("radio", name=re.compile(r"^MD220, level A,")).click()
    page.get_by_role("radio", name="A", exact=True).click()
    page.get_by_role("button", name="Approve").click()
    expect(page.get_by_text("Still needed before approving")).to_be_visible(timeout=10000)
    shot("r5_blocked")
    page.get_by_role("radio", name="Phone").click()
    page.get_by_label("What time?").fill("1000")
    page.get_by_label("What time?").blur()
    page.wait_for_timeout(800)
    page.get_by_role("button", name="Approve").click()
    expect(page.get_by_role("heading", name="Approved as level A")).to_be_visible(timeout=10000)
    page.get_by_role("button", name="Back to reports").click()

    # 3. Send the typed report back with a note.
    page.get_by_text("A.B.: Injury").click()
    page.get_by_role("button", name="Send back").click()
    page.get_by_placeholder("For example, add what time").fill("Please add what time the house nurse checked the knee.")
    shot("r6_send_back")
    page.get_by_role("button", name="Send back to Demo DSP One").click()
    expect(page.get_by_role("heading", name="Sent back to Demo DSP One")).to_be_visible(timeout=10000)
    page.get_by_role("button", name="Back to reports").click()
    expect(page.get_by_text("Waiting for you (0)")).to_be_visible(timeout=10000)
    expect(page.get_by_text("Sent back, waiting on staff (1)")).to_be_visible()
    shot("r7_queue_after")

    # An approved report opens read only.
    page.get_by_text("Level B", exact=False).first.click()
    expect(page.get_by_text("It can't be changed")).to_be_visible()
    assert page.get_by_role("button", name="Approve").count() == 0
    browser.close()

print("CONSOLE ERRORS:", errors or "none")
