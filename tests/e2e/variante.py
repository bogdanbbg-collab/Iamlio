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
copy("copie-fara-mp3", [])
shutil.copytree("build/site", "build/copie")
