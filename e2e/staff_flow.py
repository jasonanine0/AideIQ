import sys
from playwright.sync_api import sync_playwright, expect

OUT = sys.argv[1]
errors = []

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    page = browser.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2)
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))

    def shot(name, full=False):
        page.wait_for_timeout(400)
        page.screenshot(path=f"{OUT}/{name}.png", full_page=full)

    page.goto("http://localhost:8090/")
    expect(page.get_by_text("Demo DSP One")).to_be_visible(timeout=20000)
    shot("1_sign_in")

    page.get_by_text("Demo DSP One").click()
    expect(page.get_by_text("New incident report")).to_be_visible()
    shot("2_reports_empty")

    page.get_by_text("New incident report").click()
    expect(page.get_by_text("A.B.")).to_be_visible()
    shot("3_pick_client")

    page.get_by_text("A.B.").click()
    expect(page.get_by_role("button", name="Send to supervisor")).to_be_visible()
    shot("4_report_blank")

    # Try to send with nothing filled in: should list the questions, not send.
    page.get_by_role("button", name="Send to supervisor").click()
    expect(page.get_by_text("before sending")).to_be_visible()
    shot("5_missing_questions")

    page.get_by_role("radio", name="Today").first.click()
    page.get_by_label("What time did it happen?").fill("1430")
    page.get_by_label("What time did it happen?").blur()
    page.get_by_role("radio", name="Injury", exact=True).click()
    page.get_by_placeholder("For example, kitchen").fill("Living room")
    boxes = page.locator("textarea")
    boxes.nth(0).fill("A.B. stood up from the couch, lost balance and fell onto the left knee.")
    boxes.nth(2).fill("Checked A.B. for injury, helped to a chair, applied ice, told the house nurse.")
    yes_no = lambda q, ans: page.get_by_text(q, exact=True).locator("xpath=../..").get_by_role("radio", name=ans).click()
    yes_no("Did you call 911?", "No")
    yes_no("Were the police contacted?", "No")
    yes_no("Was anyone hurt?", "Yes")
    page.get_by_role("radio", name="Minor: first aid only").click()
    page.locator("textarea").nth(3).fill("Small red mark on left knee, no swelling.")
    yes_no("Did anyone get medical attention?", "No")
    shot("6_report_filled", full=True)

    yes_no("Have you told the guardian?", "Yes")
    page.get_by_role("radio", name="Phone").click()
    page.get_by_label("What time?").fill("15:05")
    page.get_by_label("What time?").blur()
    page.wait_for_timeout(1800)
    expect(page.get_by_text("Saved")).to_be_visible()
    shot("7_guardian_saved", full=True)

    page.get_by_role("button", name="Send to supervisor").click()
    expect(page.get_by_role("heading", name="Sent to your supervisor")).to_be_visible()
    shot("8_sent")

    page.get_by_role("button", name="Done").click()
    expect(page.get_by_text("No drafts", exact=True)).to_be_visible()
    shot("9_reports_after")

    browser.close()

print("CONSOLE ERRORS:", errors if errors else "none")
