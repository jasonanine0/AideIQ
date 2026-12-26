# Draws the app icons from the AideIQ mark. Run from mobile/: python3 scripts/icons.py
# The mark is three spoken bars, then a written line, the same as Logo in src/ui/index.tsx.
from playwright.sync_api import sync_playwright

NIGHT, HIGHLIGHT, WHITE = "#0F2F28", "#D9F28B", "#FFFFFF"

def mark(size, scale, bars, line, background):
    s = size * scale
    x = (size - s * 0.72) / 2
    out = []
    for h in (0.26, 0.54, 0.36):
        out.append(f'<rect x="{x}" y="{size/2 - s*h/2}" width="{s*0.09}" height="{s*h}" rx="{s*0.045}" fill="{bars}"/>')
        x += s * 0.16
    out.append(f'<rect x="{x}" y="{size/2 - s*0.045}" width="{s*0.24}" height="{s*0.09}" rx="{s*0.045}" fill="{line}"/>')
    bg = f'<rect width="{size}" height="{size}" fill="{background}"/>' if background else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}">{bg}{"".join(out)}</svg>'

# Android masks its foreground to the middle two thirds, so the mark is smaller there.
# The launch screen is the canvas colour of the first screen with the mark in night, no tile and
# no highlighter, so opening the app doesn't flash dark then light. Android 12 and later crop the
# launch image to a circle, so the mark sits well inside it.
ICONS = {
    "icon": (1024, mark(1024, 0.95, HIGHLIGHT, WHITE, NIGHT)),
    "favicon": (48, mark(48, 1.05, HIGHLIGHT, WHITE, NIGHT)),
    "splash-icon": (1024, mark(1024, 0.6, NIGHT, NIGHT, None)),
    "android-icon-foreground": (512, mark(512, 0.62, HIGHLIGHT, WHITE, None)),
    "android-icon-background": (512, f'<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="{NIGHT}"/></svg>'),
    "android-icon-monochrome": (432, mark(432, 0.62, WHITE, WHITE, None)),
}

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    for name, (size, svg) in ICONS.items():
        page = browser.new_page(viewport={"width": size, "height": size})
        page.set_content(f"<style>*{{margin:0}}svg{{display:block}}</style>{svg}")
        page.screenshot(path=f"assets/{name}.png", omit_background=True)
    browser.close()
