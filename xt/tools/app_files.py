"""Write app-files.json: the list of web files the Android app keeps, with a SHA-256 for each.

The app compares this list with its own copy and downloads only files that changed, so a push to
main reaches phones without a new APK. Run by build.py and by the web-manifest workflow.
"""
import hashlib, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOP = ["index.html", "version.json", "manifest.webmanifest", "icon-192.png", "icon-512.png"]
DIRS = ["fonts", "sounds", "img"]
BRIDGE = 1  # bump when the page needs something new from the app's native side


def files():
    out = [f for f in TOP if os.path.isfile(os.path.join(ROOT, f))]
    for d in DIRS:
        for base, _, names in os.walk(os.path.join(ROOT, d)):
            for n in names:
                if n.startswith("."):
                    continue
                out.append(os.path.relpath(os.path.join(base, n), ROOT).replace(os.sep, "/"))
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
    changed = write()
    print("app-files.json", "updated" if changed else "unchanged")
    sys.exit(0)
