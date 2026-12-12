"""Write app-files.json: the list of web files the Android app keeps, with a SHA-256 for each.

The app compares this list with its own copy and downloads only files that changed, so a push to
main reaches phones without a new APK. Run by build.py and by the web-manifest workflow.
"""
import hashlib, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOP = ["index.html", "version.json", "manifest.webmanifest", "icon-192.png", "icon-512.png"]
DIRS = ["fonts", "sounds", "img"]
# Web-only files the phone app never uses, kept out of the APK and its updates. The five instrument photos
# (Wikimedia Commons, CC BY-SA / GFDL) only appear in classic.html, which credits them; Petaluma only in
# constellation.html. The Android build reads this list too (fretopia/build.gradle.kts), so the two always agree.
WEB_ONLY = ["img/bansuri.jpg", "img/harmonium.jpg", "img/sitar.jpg", "img/tabla.jpg", "img/tanpura.jpg",
            "fonts/petaluma-music.woff2", "fonts/petaluma-script.woff2", "fonts/OFL-Petaluma.txt"]
BRIDGE = 1  # bump when the page needs something new from the app's native side


def files():
    out = [f for f in TOP if os.path.isfile(os.path.join(ROOT, f))]
    for d in DIRS:
        for base, _, names in os.walk(os.path.join(ROOT, d)):
            for n in names:
                if n.startswith("."):
                    continue
                f = os.path.relpath(os.path.join(base, n), ROOT).replace(os.sep, "/")
                if f not in WEB_ONLY:
                    out.append(f)
    return sorted(out)


def build():
    v = json.load(open(os.path.join(ROOT, "version.json"), encoding="utf-8")).get("v", "")
    entries = {}
    for f in files():
        with open(os.path.join(ROOT, f), "rb") as fh:
            entries[f] = hashlib.sha256(fh.read()).hexdigest()
    return {"v": v, "bridge": BRIDGE, "files": entries}


def write():
    data = json.dumps(build(), indent=1, sort_keys=True) + "\n"
    p = os.path.join(ROOT, "app-files.json")
    old = open(p, encoding="utf-8").read() if os.path.exists(p) else None
    if old != data:
        open(p, "w", encoding="utf-8").write(data)
    return old != data


if __name__ == "__main__":
    if sys.argv[1:] == ["--web-only"]:
        print("\n".join(WEB_ONLY))
        sys.exit(0)
    changed = write()
    print("app-files.json", "updated" if changed else "unchanged")
    sys.exit(0)
