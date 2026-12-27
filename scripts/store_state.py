#!/usr/bin/env python3
"""
Writes stores.json, the file kiff.dev's download pages read (kiff/cloud web/internal/content/stores): for Google Play,
whether the phone and the watch are published and in how many countries production is offered; for the App Store,
whether the iPhone and iPad app and the Mac App Store's are on sale. Each with its version, and when each store was read.

  store_state.py LAST APPLE PLAY NOW    prints the new stores.json

LAST is the stores.json now attached to the store-state prerelease ("" when there's none yet). APPLE and PLAY are what
asc-status.rb --json and play_status.py --store printed ("" when that read didn't run or failed): a store not read keeps
what LAST said and when, so one store's failed read never changes what the page says of it. NOW is the read's time
(RFC 3339, UTC). Standard library only.
"""
import json
import re
import sys

VERSION = re.compile(r"^[0-9A-Za-z][0-9A-Za-z.() -]{0,31}$")
# What a version that isn't on sale yet waits for: the store's review; our release, since the store said yes; us, since
# it said no; or a word of the store's that its reader doesn't know.
STATES = ("in_review", "approved", "refused", "unknown")
TIME = re.compile(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$")


def app(a) -> dict:
    """One store app, as stores.json holds it: live with its version, or not live; and in "next" the version that waits."""
    if not isinstance(a, dict) or not isinstance(a.get("live"), bool):
        raise ValueError("an app isn't {live, version}")
    out = {"live": a["live"]}
    if a["live"]:
        if not VERSION.match(str(a.get("version", ""))):
            raise ValueError("a live app has no plain version")
        out["version"] = a["version"]
    if "next" in a:
        n = a["next"]
        if not isinstance(n, dict) or not VERSION.match(str(n.get("version", ""))) or n.get("state") not in STATES:
            raise ValueError("a next version isn't {version, state}")
        out["next"] = {"version": n["version"], "state": n["state"]}
    return out


def play_of(p: dict, at: str) -> dict:
    out = {"read_at": at, "phone": app(p.get("phone")), "wear": app(p.get("wear"))}
    n = p.get("countries")
    if isinstance(n, bool) or not isinstance(n, int) or not (0 < n <= 250 if out["phone"]["live"] else n == 0):
        raise ValueError("the countries aren't a count for the phone app")
    out["countries"] = n
    return out


def apple_of(a: dict, at: str) -> dict:
    return {"read_at": at, "iphone": app(a.get("iphone")), "mac": app(a.get("mac"))}


def merge(last, apple, play, now: str) -> dict:
    """The new stores.json: each store read now, else as LAST had it. With neither read nor kept, there's no file."""
    if not TIME.match(now):
        raise ValueError("NOW isn't a UTC time")
    last = last if isinstance(last, dict) and last.get("version") == 1 else {}
    out = {"version": 1, "read_at": now}
    if play is not None:
        out["play"] = play_of(play, now)
    elif "play" in last:
        out["play"] = play_of(last["play"], last["play"]["read_at"])
    if apple is not None:
        out["app_store"] = apple_of(apple, now)
    elif "app_store" in last:
        out["app_store"] = apple_of(last["app_store"], last["app_store"]["read_at"])
    if "play" not in out or "app_store" not in out:
        raise ValueError("a store has never been read: no stores.json is written")
    return out


def parse(text: str):
    text = text.strip()
    return json.loads(text) if text else None


def main() -> None:
    if len(sys.argv) != 5:
        sys.exit("usage: store_state.py LAST APPLE PLAY NOW")
    try:
        print(json.dumps(merge(parse(sys.argv[1]), parse(sys.argv[2]), parse(sys.argv[3]), sys.argv[4]), indent=2))
    except (ValueError, KeyError, json.JSONDecodeError) as e:
        sys.exit(f"stores.json not written: {e}")


if __name__ == "__main__":
    main()
