"""Stage the standalone build for Cloudflare: build/app -> deploy/cloudflare/public, plus the branded sign-in page,
robots.txt, the dashboard's own app icons (replacing the DHIS2 defaults) and an updated install manifest.

Usage (from the mars/ folder):
    DHIS2_BASE_URL=https://eregisters.health.go.ug npx d2-app-scripts build --standalone
    python deploy/cloudflare/stage.py
    cd deploy/cloudflare && npx wrangler deploy
"""
import json
import shutil
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent.parent
SRC = APP / "build" / "app"
PUB = HERE / "public"
ICONS = HERE / "icons"

if not (SRC / "index.html").exists():
    raise SystemExit("build/app is missing - run the standalone build first")
if PUB.exists():
    shutil.rmtree(PUB)
shutil.copytree(SRC, PUB)
(PUB / "d2.config.json").unlink(missing_ok=True)
shutil.copy2(HERE / "signin.html", PUB / "signin.html")
(PUB / "robots.txt").write_text("User-agent: *\nDisallow: /\n", encoding="utf-8")
for f in ICONS.glob("*.png"):
    if f.name != "moh-logo-source.png":  # the owner's original; moh-logo.png / moh-emblem.png are made from it
        shutil.copy2(f, PUB / f.name)
(PUB / "bg").mkdir(exist_ok=True)
for f in (HERE / "bg").glob("*.jpg"):
    shutil.copy2(f, PUB / "bg" / f.name)
for extra in ("favicon.ico", "icon.svg"):
    if (ICONS / extra).exists():
        shutil.copy2(ICONS / extra, PUB / extra)

for name in ("manifest.json", "manifest.webapp"):
    mp = PUB / name
    if not mp.exists():
        continue
    try:
        m = json.loads(mp.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        continue
    if name == "manifest.json":
        m["short_name"] = "MARS"
        m["id"] = "/"
        m["start_url"] = "/"
        m["scope"] = "/"
        m["display"] = "standalone"
        # title bar matches the dashboard's green bar; the splash is a soft light card with the emblem (owner, 15 Dec 2026)
        m["name"] = "MARS · Malaria surveillance"
        m["theme_color"] = "#12332f"
        m["background_color"] = "#faf8f1"
        m["icons"] = [
            {"src": "android-chrome-192x192.png", "type": "image/png", "sizes": "192x192", "purpose": "any"},
            {"src": "android-chrome-384x384.png", "type": "image/png", "sizes": "384x384", "purpose": "any"},
            {"src": "android-chrome-512x512.png", "type": "image/png", "sizes": "512x512", "purpose": "any"},
            {"src": "android-chrome-maskable-512x512.png", "type": "image/png", "sizes": "512x512", "purpose": "maskable"},
            {"src": "apple-touch-icon.png", "type": "image/png", "sizes": "180x180"},
        ]
    mp.write_text(json.dumps(m, indent=2), encoding="utf-8")

idx = PUB / "index.html"
html = idx.read_text(encoding="utf-8")
if 'name="theme-color"' in html:
    import re
    html = re.sub(r'<meta name="theme-color" content="[^"]*"', '<meta name="theme-color" content="#12332f"', html)
else:
    html = html.replace("</head>", '<meta name="theme-color" content="#12332f"></head>', 1)
idx.write_text(html, encoding="utf-8")
print(f"staged {sum(1 for _ in PUB.rglob('*'))} files into {PUB}")
