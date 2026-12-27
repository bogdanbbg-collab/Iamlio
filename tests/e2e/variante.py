# Probă temporară: câte o copie a site-ului pentru fiecare suspect.
import re, shutil
from pathlib import Path
def copy(name, edits):
    root = Path("build") / name
    shutil.copytree("build/site", root, ignore=shutil.ignore_patterns("*.mp3", "stories"))
    for file, old, new in edits:
        for path in root.glob(file):
            text = path.read_text()
            changed = re.sub(old, new, text)
            print(name, path, "schimbat" if changed != text else "NESCHIMBAT")
            path.write_text(changed)
copy("fara-abort", [("assets/js/iamlio.js", r"window\.AbortController \? new AbortController\(\) : null", "null")])
copy("fetch-simplu", [("assets/js/joaca.js", r"Iamlio\.fetchWithTimeout\(([^;]*?), 20000\)", r"fetch(\1)")])
copy("fara-css", [("*/index.html", r'<link rel="stylesheet" href="assets/css/tehnici[^>]*>', "")])
copy("fara-tehnici", [("*/index.html", r'<link rel="stylesheet" href="assets/css/tehnici[^>]*>', ""), ("jocuri/index.html", r'<script src="assets/js/tehnici[^>]*></script>', "")])
