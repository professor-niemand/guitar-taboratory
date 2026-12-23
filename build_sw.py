#!/usr/bin/env python3
"""Rebuilds sw.js: lists every app file and stamps a version made from their contents.
Run this from the app folder after you change any file:  python3 build_sw.py"""
import hashlib, json, os
skip = {"sw.js", "sw.js.template", "build_sw.py", "README.md", "TESTING-CHECKLIST.md", "CLAUDE.md"}
files, h = [], hashlib.sha256()
for root, _, names in os.walk("."):
    for n in sorted(names):
        p = os.path.join(root, n)[2:]
        if n in skip or p.startswith((".", "log/")) or "/." in p:
            continue
        files.append(p)
files.sort()
for p in files:
    h.update(p.encode()); h.update(open(p, "rb").read())
urls = ["./"] + files
tpl = open("sw.js.template").read()
open("sw.js", "w").write(tpl.replace("__VERSION__", h.hexdigest()[:12]).replace("__FILES__", json.dumps(urls, indent=1)))
print("sw.js written:", len(urls), "files, version", h.hexdigest()[:12])
