# Records with Chrome's fake microphone, sends it, and checks the answers fill in.
import sys
from playwright.sync_api import sync_playwright, expect

OUT = sys.argv[1]
errors = []

with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path="/usr/bin/google-chrome",
        args=["--no-sandbox", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
    )
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, permissions=["microphone"])
    page = ctx.new_page()
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))

    # What the app sent and got back for the recording, to check it uses background processing.
    uploads, checks = [], []
    def seen(response):
        if response.request.method == "POST" and response.url.endswith("/recording"):
            uploads.append((response.status, response.request.headers.get("prefer")))
        elif response.request.method == "GET" and "/recordings/" in response.url:
            checks.append(response.json()["status"])
    page.on("response", seen)

    def shot(name, full=False):
        page.wait_for_timeout(400)
        page.screenshot(path=f"{OUT}/{name}.png", full_page=full)

    page.goto("http://localhost:8090/")
    page.get_by_text("Demo DSP Two").click()
    page.get_by_text("New incident report").click()
    page.get_by_text("A.B.").click()
    expect(page.get_by_text("Tell it in your own words")).to_be_visible(timeout=15000)

    # Staff typed this before recording. The recording must not overwrite it.
    page.get_by_placeholder("For example, kitchen").fill("Kitchen")
    shot("v1_ready")

    page.get_by_role("button", name="Record", exact=True).click()
    expect(page.get_by_text("Recording 0:0")).to_be_visible()
    page.wait_for_timeout(3200)
    shot("v2_recording")
    page.get_by_role("button", name="Done").click()

    # The upload answers at once and the app waits for the server to finish, saying so.
    expect(page.get_by_text("Filling in your answers")).to_be_visible(timeout=15000)
    expect(page.get_by_text("The recording stays on this phone")).to_be_visible()
    shot("v3_processing")

    expect(page.get_by_text("Filled in")).to_be_visible(timeout=30000)
    shot("v3_filled")
    assert uploads == [(202, "respond-async")], f"recording was not sent for background processing: {uploads}"
    assert checks and checks[-1] == "done" and "processing" in checks, f"app did not check on the recording: {checks}"
    assert page.get_by_placeholder("For example, kitchen").input_value() == "Kitchen", "recording overwrote a typed answer"
    expect(page.get_by_text("From recording").first).to_be_visible()
    expect(page.get_by_text('You said: \u201cI called her guardian\u201d')).to_be_visible()
    assert page.locator("textarea").nth(0).input_value().startswith("The individual tripped")

    page.get_by_role("button", name="Show what you said").click()
    expect(page.get_by_text("hallway rug and landed").first).to_be_visible()
    shot("v4_filled_full", full=True)

    # Editing an answer clears its marker.
    before = page.get_by_text("From recording").count()
    page.locator("textarea").nth(0).fill("The individual tripped on the hallway rug and landed on her left knee at the doorway.")
    page.wait_for_timeout(300)
    assert page.get_by_text("From recording").count() == before - 1, "marker did not clear after edit"

    page.get_by_role("button", name="Send to supervisor").click()
    expect(page.get_by_role("heading", name="Sent to your supervisor")).to_be_visible(timeout=15000)
    shot("v5_sent")
    browser.close()

print("CONSOLE ERRORS:", errors or "none")
