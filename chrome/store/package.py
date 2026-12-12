#!/usr/bin/env python3
"""Packages the extension for the Chrome Web Store: python3 chrome/store/package.py [--check] [--out DIR]

Writes tafs-chrome-<version>.zip, the extension's files with manifest.json at the root, and prints what it would upload:
the file name, size and SHA-256, the file count, and the SHA-256 of manifest.json in the two forms planque's allowlist
knows (64 lower-case hex, which is what the extension sends). It uploads nothing and needs no key.

The zip is the same bytes every time for the same files (sorted names, fixed times and modes), so a second build can be
compared with the first. `--check` only checks: that every file the manifest names, and every file the extension's own
modules import, is in the package, and that no test, store paper or package.json is.
"""
import argparse
import hashlib
import json
import re
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent  # chrome/
# What goes in: the extension itself. What stays out: its tests, this folder's paper and the npm file.
INCLUDE_DIRS = ("_locales", "icons", "sidepanel", "src")
EXCLUDE_NAMES = {".DS_Store", "package.json", "package-lock.json"}
IMPORT = re.compile(r"""(?:from|import)\s*\(?\s*["'](\.{1,2}/[^"']+)["']""")


def files(root=ROOT):
    """The package's files, relative to the extension's folder, sorted."""
    found = ["manifest.json"]
    for d in INCLUDE_DIRS:
        base = root / d
        if base.is_dir():
            found += [str(p.relative_to(root)) for p in base.rglob("*") if p.is_file() and p.name not in EXCLUDE_NAMES]
    return sorted(set(found))


def referenced(root=ROOT):
    """(file, where it is named) for each file the manifest names and each relative import of a script in the package."""
    manifest = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
    named = [(manifest["background"]["service_worker"], "background.service_worker"), (manifest["side_panel"]["default_path"], "side_panel.default_path")]
    for key in ("icons",):
        named += [(v, key) for v in manifest.get(key, {}).values()]
    named += [(v, "action.default_icon") for v in manifest.get("action", {}).get("default_icon", {}).values()]
    if manifest.get("default_locale"):
        named.append((f"_locales/{manifest['default_locale']}/messages.json", "default_locale"))
    found = []
    for rel in files(root):
        if not rel.endswith((".js", ".mjs")):
            continue
        text = (root / rel).read_text(encoding="utf-8")
        for target in IMPORT.findall(text):
            found.append((str((Path(rel).parent / target).as_posix()), rel))
    # An html page's scripts.
    for rel in files(root):
        if rel.endswith(".html"):
            for src in re.findall(r"""<script[^>]*\ssrc=["']([^"']+)["']""", (root / rel).read_text(encoding="utf-8")):
                found.append((str((Path(rel).parent / src).as_posix()), rel))
    return named + found


def normal(path):
    out = []
    for part in Path(path).parts:
        if part == "..":
            if out:
                out.pop()
        elif part != ".":
            out.append(part)
    return "/".join(out)


def problems(root=ROOT):
    """Everything wrong with the package: a file named or imported that isn't in it, or one that must not be."""
    have = set(files(root))
    bad = []
    for target, where in referenced(root):
        if normal(target) not in have:
            bad.append(f"{where} names {normal(target)}, which is not in the package")
    for name in have:
        if name.startswith(("test/", "e2e/", "store/")) or Path(name).name in EXCLUDE_NAMES:
            bad.append(f"{name} must not be in the package")
    return sorted(set(bad))


def build(out_dir, root=ROOT):
    manifest = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
    out = Path(out_dir) / f"tafs-chrome-{manifest['version']}.zip"
    out.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for rel in files(root):
            info = zipfile.ZipInfo(rel, date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            z.writestr(info, (root / rel).read_bytes())
    return out


def sha256(data):
    return hashlib.sha256(data).hexdigest()


# What the Chrome Web Store (update_url) and Chrome at install (key) add to a manifest: never part of a build's name.
MANIFEST_ADDED = ("key", "update_url")


def build_name(manifest_bytes):
    """A build's name for planque's allowlist, as the extension sends it (chrome/src/crypto.js manifestHashOf): the
    SHA-256 of the manifest's canonical JSON (RFC 8785) without key and update_url. A manifest holds only strings,
    integers, booleans, lists and objects with ASCII keys, for which sorted keys, no spaces and UTF-8 are RFC 8785."""
    manifest = json.loads(manifest_bytes)
    for k in MANIFEST_ADDED:
        manifest.pop(k, None)

    def plain(v):
        if isinstance(v, float):
            raise ValueError("a manifest number that isn't an integer")
        if isinstance(v, dict):
            if not all(k.isascii() for k in v):
                raise ValueError("a manifest key that isn't ASCII")
            return all(plain(x) for x in v.values())
        if isinstance(v, list):
            return all(plain(x) for x in v)
        return True

    plain(manifest)
    return sha256(json.dumps(manifest, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode())


# The marks a builds-list line carries after the version, in this order: each is on when production's config.js says so.
MARKS = ("screenshots", "look", "full")


def marks(root=ROOT):
    """The marks of this build, from production's settings in src/config.js (`screenshots: true`, `look: true`, `full: true`):
    what planque reads from its builds list to know which pictures a build takes, and whether it runs a full-scope grant. A flag that isn't written `true` or `false` is refused,
    so a build never ships with a mark nobody read."""
    text = (root / "src" / "config.js").read_text(encoding="utf-8")
    block = re.search(r"\n  production: \{\n(.*?)\n  \},", text, re.S)
    if not block:
        raise ValueError("src/config.js has no production environment where it was")
    out = []
    for mark in MARKS:
        flag = re.findall(rf"^\s*{mark}: (\w+),", block.group(1), re.M)
        if len(flag) != 1 or flag[0] not in ("true", "false"):
            raise ValueError(f"src/config.js: production's {mark} isn't written once as true or false")
        if flag[0] == "true":
            out.append(mark)
    return out


def builds_line(manifest_bytes, root=ROOT):
    """planque's deploy/chrome-builds.txt line for this build: the build name, the version, then its marks."""
    version = json.loads(manifest_bytes)["version"]
    return " ".join([build_name(manifest_bytes), version, *marks(root)])


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="only check the package's files")
    ap.add_argument("--out", default="dist", help="where the zip is written (default: dist)")
    args = ap.parse_args(argv)
    bad = problems()
    for line in bad:
        print("problem:", line, file=sys.stderr)
    if bad:
        return 1
    if args.check:
        print(f"ok: {len(files())} files, nothing missing, nothing that shouldn't be there")
        return 0
    out = build(args.out)
    manifest = (ROOT / "manifest.json").read_bytes()
    print(f"package        {out.name}")
    print(f"size           {out.stat().st_size} bytes, {len(files())} files")
    print(f"zip sha256     {sha256(out.read_bytes())}")
    print(f"manifest.json  sha256 {sha256(manifest)} (the file's bytes)")
    print(f"build name     {build_name(manifest)} (the same for a store install)")
    print(f"builds line    {builds_line(manifest)} (planque's deploy/chrome-builds.txt, marks from src/config.js)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
