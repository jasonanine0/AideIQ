# Builds one self contained demo page from the Expo web export and demo-api.js.
import base64, glob, os, re, sys
dist, out = sys.argv[1], sys.argv[2]
here = os.path.dirname(os.path.abspath(__file__))
js_path = glob.glob(os.path.join(dist, "_expo/static/js/web/*.js"))[0]
js = open(js_path, encoding="utf-8").read()
for rel in set(re.findall(r'"(/assets/[^"]+\.(?:png|ttf))"', js)):
    kind = "font/ttf" if rel.endswith(".ttf") else "image/png"
    data = base64.b64encode(open(os.path.join(dist, rel.lstrip("/")), "rb").read()).decode()
    js = js.replace(f'"{rel}"', f'"data:{kind};base64,{data}"')
js = js.replace("</script", "<\\/script")
shim = open(os.path.join(here, "demo-api.js"), encoding="utf-8").read()
page = f"""<title>AideIQ Demo</title>
<meta name="claude:viewport-fit-sides" content="cover">
<style>
:root{{color-scheme:light}}
html,body{{height:100%;background:#F4F6F5}}
body{{overflow:hidden;display:flex;flex-direction:column;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}}
#demo-bar{{flex:none;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:4px 12px;padding:8px max(16px,env(safe-area-inset-left,0px));padding-top:calc(8px + env(safe-area-inset-top,0px));background:#17211F;color:#fff;font-size:13px;line-height:1.35;text-align:center}}
#demo-bar button{{font:inherit;font-weight:600;color:#9FD8D3;background:none;border:0;padding:4px;cursor:pointer;text-decoration:underline}}
#root{{display:flex;flex:1;min-height:0}}
</style>
<div id="demo-bar"><span>Demo with made up clients and staff. Nothing leaves this browser.</span><button type="button" onclick="window.aideiqDemoReset()">Start over</button></div>
<div id="root"></div>
<script>{shim}</script>
<script>{js}</script>
"""
open(out, "w", encoding="utf-8").write(page)
print(f"{len(page)/1024:.0f} KB")
