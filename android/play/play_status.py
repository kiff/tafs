#!/usr/bin/env python3
"""
Reads where tafs stands on Google Play, for the owner's release board (docs/android-app.md, "Releases to Play"): each track
(production, internal, the watch's), and on it each release's name, status (with a staged rollout's share of users) and
version codes; the languages the store listing is in, by their codes; and each subscription's base plans with the number
of countries each is offered in to new subscribers. Nothing else is printed: no ids, no tokens, no countries' names, no
prices, no listing text.

Read only, always. Play's API reads tracks and listings only inside an edit, so this opens one, reads them and deletes
the edit unsaved: nothing is uploaded, changed or sent for review, and managed publishing never sees it. This file never names
Play's save call, and the workflow fails if it ever does (`.github/workflows/play-status.yml`).

  play_status.py           prints the tracks, one line per release

The token is the short-lived one from Google's workload identity federation (`google-github-actions/auth`), passed in
PLAY_ACCESS_TOKEN, as play_internal.py's. Standard library only: every call to Play is here, in the open.
"""
import json
import os
import re
import sys
import urllib.error
import urllib.request

PACKAGE = "dev.kiff.tafs"
API = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications/" + PACKAGE
# The only calls this script makes, by their exact shape: open an edit, read its tracks and its listings, delete it.
ALLOWED = (("POST", re.compile(r"^/edits$")), ("GET", re.compile(r"^/edits/[^/:?]+/tracks$")),
           ("GET", re.compile(r"^/edits/[^/:?]+/listings$")), ("DELETE", re.compile(r"^/edits/[^/:?]+$")),
           # The subscriptions, read outside any edit (Play's monetization API): never one written.
           ("GET", re.compile(r"^/subscriptions$")))
# A listing's language as Play names it (en-US, es-419, zh-TW, iw-IL): only a code that looks like one is printed.
LANGUAGE = re.compile(r"^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$")


def call(method: str, url: str, token: str, body=None) -> dict:
    path = url.replace(API, "")
    if not any(method == m and shape.match(path) for m, shape in ALLOWED):
        sys.exit(f"play_status.py makes only read calls; refused {method} {path}")
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={"Authorization": f"Bearer {token}", **({"Content-Type": "application/json"} if data is not None else {})})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        # The log is public: the step and Play's status code only, never a path with an id, Play's own words or the token.
        reading = "the listings" if path.endswith("/listings") else "the subscriptions" if path.startswith("/subscriptions") else "the tracks"
        step = {"POST": "opening the edit", "GET": "reading " + reading, "DELETE": "deleting the edit"}[method]
        sys.exit(f"Play answered {e.code} while {step}")


def share(r: dict) -> str:
    """A staged rollout's share of users, as Play gives it (userFraction), while it's in progress or halted: "" otherwise."""
    f = r.get("userFraction")
    if r.get("status") not in ("inProgress", "halted") or isinstance(f, bool) or not isinstance(f, (int, float)) or not 0 < f <= 1:
        return ""
    return f" · {round(f * 100, 2):g}% of users"


def lines(tracks: list) -> list:
    """One line per release: track, release name, status (with a staged rollout's share of users), version codes. Only those."""
    out = []
    for t in sorted(tracks, key=lambda t: t.get("track", "")):
        releases = t.get("releases") or []
        if not releases:
            out.append(f"{t.get('track', '?')}: no release")
        for r in releases:
            codes = ", ".join(str(c) for c in r.get("versionCodes") or []) or "-"
            out.append(f"{t.get('track', '?')}: {r.get('name') or '(no name)'} · {r.get('status', '?')}{share(r)} · {codes}")
    if any(production(t) and any(r.get("status") == "completed" for r in t.get("releases") or []) for t in tracks):
        out.append(IN_REVIEW_NOTE)
    return out


# Play's tracks API shows a production release that was sent for review as completed, the same as one that passed review
# and is live: Wear 0.4.0 read "completed" here from 22 to 26 Nov while Google reviewed it, then rejected it. Only Play
# Console's Publishing overview says which, so the board says so under any completed production release.
IN_REVIEW_NOTE = ("note: a completed production release may still be in Google's review or rejected; Play's API reads them the "
                  "same as live. Publishing overview in Play Console says which.")


def production(track: dict) -> bool:
    """The phone's production track or another form factor's (wear:production)."""
    name = track.get("track", "")
    return name == "production" or name.endswith(":production")


def languages(listings: list) -> str:
    """The store listing's languages, by their codes alone and sorted: never a title, description or anything else."""
    codes = sorted({str(x.get("language")) for x in listings if isinstance(x, dict) and LANGUAGE.match(str(x.get("language", "")))})
    # One that isn't printed is still counted, so the count never reads short.
    unread = len(listings) - len(codes)
    return f"listing: {len(codes)} languages: {', '.join(codes) or '-'}" + (f" (and {unread} entries not shown)" if unread > 0 else "")


# A product's or base plan's id as Play allows it: letters, digits, dots, underscores and hyphens. Any other is never printed.
PRODUCT = re.compile(r"^[A-Za-z0-9._-]{1,150}$")


def offers(subscriptions: list) -> list:
    """
    One line per subscription's base plan: its product and base plan ids, its state, and how many countries it's offered in to
    new subscribers (`regionalConfigs` with `newSubscriberAvailability`), and whether new countries Play adds get it too
    (`otherRegionsConfig`). Never a country's name or a price.
    """
    out = []
    for s in sorted((s for s in subscriptions if isinstance(s, dict)), key=lambda s: str(s.get("productId", ""))):
        product = str(s.get("productId", ""))
        product = product if PRODUCT.match(product) else "?"
        plans = [b for b in s.get("basePlans") or [] if isinstance(b, dict)]
        if not plans:
            out.append(f"subscription: {product} · no base plan")
        for b in sorted(plans, key=lambda b: str(b.get("basePlanId", ""))):
            plan = str(b.get("basePlanId", ""))
            plan = plan if PRODUCT.match(plan) else "?"
            regions = [r for r in b.get("regionalConfigs") or [] if isinstance(r, dict)]
            offered = sum(1 for r in regions if r.get("newSubscriberAvailability") is True)
            others = " · and new countries" if isinstance(b.get("otherRegionsConfig"), dict) else ""
            out.append(f"subscription: {product} · {plan} · {b.get('state', '?')} · offered in {offered} of {len(regions)} countries{others}")
    return out or ["subscription: none"]


def read_subscriptions(token: str) -> list:
    """The app's subscriptions, or one line saying why Play didn't give them: the board's other lines still print."""
    try:
        return offers(call("GET", f"{API}/subscriptions", token).get("subscriptions") or [])
    except SystemExit as e:
        return [f"subscription: {e}"]


def read(token: str) -> tuple:
    """The tracks, and the store listing's entries, from one edit that is deleted unsaved."""
    edit = call("POST", f"{API}/edits", token, body={})["id"]
    try:
        tracks = call("GET", f"{API}/edits/{edit}/tracks", token).get("tracks") or []
        listings = call("GET", f"{API}/edits/{edit}/listings", token).get("listings") or []
        return tracks, listings
    finally:
        # Unsaved, always: the edit only held the read.
        call("DELETE", f"{API}/edits/{edit}", token)


def main() -> None:
    token = os.environ.get("PLAY_ACCESS_TOKEN", "")
    if not token:
        sys.exit("PLAY_ACCESS_TOKEN is empty: run this from the workflow, signed in with workload identity")
    tracks, listings = read(token)
    for line in lines(tracks):
        print(line)
    print(languages(listings))
    for line in read_subscriptions(token):
        print(line)


if __name__ == "__main__":
    main()
