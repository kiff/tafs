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
  play_status.py --states  prints each production track's releases with Play's lifecycle state (PUBLISHED, IN_REVIEW...)
  play_status.py --store [--kept-countries N]
                           prints, as JSON, what the site's download pages show: whether the phone and the watch are
                           published on Google Play, and in how many countries production is offered. With
                           --kept-countries, the countries aren't read (no edit is opened) and N is printed as read before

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
# The only calls this script makes, by their exact shape: open an edit, read its tracks, listings and production's
# countries, delete it; and, outside any edit, the subscriptions and the production tracks' releases.
ALLOWED = (("POST", re.compile(r"^/edits$")), ("GET", re.compile(r"^/edits/[^/:?]+/tracks$")),
           ("GET", re.compile(r"^/edits/[^/:?]+/listings$")), ("DELETE", re.compile(r"^/edits/[^/:?]+$")),
           # The subscriptions, read outside any edit (Play's monetization API): never one written.
           ("GET", re.compile(r"^/subscriptions$")),
           # A production track's releases with their lifecycle state, read outside any edit, and production's countries.
           ("GET", re.compile(r"^/tracks/(production|wear:production)/releases$")),
           ("GET", re.compile(r"^/edits/[^/:?]+/countryavailability/production$")))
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
        reading = ("the listings" if path.endswith("/listings") else "the subscriptions" if path.startswith("/subscriptions")
                   else "the releases' states" if path.startswith("/tracks/") else "the countries" if "/countryavailability/" in path
                   else "the tracks")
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


# The tracks the site shows, by the key stores.json gives them.
STORE_TRACKS = {"phone": "production", "wear": "wear:production"}
PUBLISHED = "RELEASE_LIFECYCLE_STATE_PUBLISHED"
STATE = re.compile(r"^RELEASE_LIFECYCLE_STATE_[A-Z_]{1,40}$")
VERSION = re.compile(r"^[0-9A-Za-z][0-9A-Za-z.() -]{0,31}$")
IN_NAME = re.compile(r"\(([0-9][0-9A-Za-z.-]{0,30})\)$")


def releases(token: str, track: str) -> list:
    """A track's releases with their lifecycle state, from Play's releases list: no edit is opened."""
    return call("GET", f"{API}/tracks/{track}/releases", token).get("releases") or []


def version_of(name: str) -> str:
    """A release's version from its name ("185 (1.2.6)" is 1.2.6), or the name when it's a plain version itself."""
    m = IN_NAME.search(name or "")
    if m:
        return m.group(1)
    return name if VERSION.match(name or "") else ""


def top_code(r: dict) -> int:
    """A release's highest version code, from its active artifacts: 0 when it says none."""
    codes = [a.get("versionCode") for a in r.get("activeArtifacts") or [] if isinstance(a, dict)]
    return max([int(c) for c in codes if isinstance(c, (int, str)) and str(c).isdigit()], default=0)


def published(rs: list) -> dict:
    """Whether a release on the track is published (live on Google Play), and the newest such release's version: the one
    with the highest version code, whatever order Play lists them in. In review, approved and not yet published, or not
    approved: never live."""
    live = [r for r in rs if r.get("releaseLifecycleState") == PUBLISHED]
    if not live:
        return {"live": False}
    newest = max(live, key=top_code)
    v = version_of(str(newest.get("releaseName", "")))
    if not v:
        sys.exit("a published release has no plain version in its name")
    return {"live": True, "version": v}


def countries(token: str) -> int:
    """How many countries production is offered in, from one edit that is deleted unsaved."""
    edit = call("POST", f"{API}/edits", token, body={})["id"]
    try:
        got = call("GET", f"{API}/edits/{edit}/countryavailability/production", token)
    finally:
        call("DELETE", f"{API}/edits/{edit}", token)
    codes = {str(c.get("countryCode")) for c in got.get("countries") or [] if isinstance(c, dict) and re.match(r"^[A-Z]{2}$", str(c.get("countryCode", "")))}
    if got.get("restOfWorld") or not 0 < len(codes) <= 250:
        sys.exit("Play's countries for production aren't a plain list")
    return len(codes)


def store(token: str, kept_countries=None) -> dict:
    """What stores.json says of Google Play."""
    out = {key: published(releases(token, track)) for key, track in STORE_TRACKS.items()}
    if not out["phone"]["live"]:
        out["countries"] = 0
    elif kept_countries is not None:
        out["countries"] = kept_countries
    else:
        out["countries"] = countries(token)
    return out


def states(token: str) -> list:
    """One line per production release: track, release name, lifecycle state. Only those."""
    out = []
    for track in STORE_TRACKS.values():
        rs = releases(token, track)
        if not rs:
            out.append(f"{track}: no release")
        for r in rs:
            state = str(r.get("releaseLifecycleState", ""))
            out.append(f"{track}: {version_of(str(r.get('releaseName', ''))) or '(no plain name)'} · {state if STATE.match(state) else '?'}")
    return out


def main() -> None:
    token = os.environ.get("PLAY_ACCESS_TOKEN", "")
    if not token:
        sys.exit("PLAY_ACCESS_TOKEN is empty: run this from the workflow, signed in with workload identity")
    args = sys.argv[1:]
    if args == ["--states"]:
        for line in states(token):
            print(line)
        return
    if args[:1] == ["--store"]:
        kept = None
        if args[1:2] == ["--kept-countries"] and len(args) == 3 and args[2].isdigit():
            kept = int(args[2])
        elif len(args) != 1:
            sys.exit("usage: play_status.py --store [--kept-countries N]")
        print(json.dumps(store(token, kept)))
        return
    tracks, listings = read(token)
    for line in lines(tracks):
        print(line)
    print(languages(listings))
    for line in read_subscriptions(token):
        print(line)


if __name__ == "__main__":
    main()
