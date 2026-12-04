"""The frames' typeface for scripts Schibsted Grotesk doesn't draw (Korean first): Noto Sans, under the SIL Open Font
License (OFL.txt), cut down to the characters the frames' words use, so a store image never falls back to whatever
typeface the computer has.

    python3 subset.py

reads the words in ../make.py, fetches each script's pinned typeface (checked by its sha256), and writes
`<script>-<weight>.woff2` beside this file. Run it again after a language's words change: make.py refuses to draw a
character that no vendored typeface has. Needs fontTools and brotli (pip install fonttools brotli).
"""
import hashlib, io, os, sys, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import make  # noqa: E402

# Each script: its family, and its faces (the weights it stands for, the pinned file, its sha256).
NPM = "https://cdn.jsdelivr.net/npm/@expo-google-fonts/noto-sans-kr@0.2.3/"
SOURCES = {
    "kr": [
        ("700", NPM + "NotoSansKR_700Bold.ttf", "e7be1cdb169344a75bdf09f8563dcf5e662194be3064873b6b4ca57e0ba0774f"),
        ("900", NPM + "NotoSansKR_900Black.ttf", "c8b8177658067ef2a8e809bb40b50e2c206b868552d5ca213af2e379271ad4da"),
    ],
}


def main():
    from fontTools import subset
    from fontTools.ttLib import TTFont
    for script, faces in SOURCES.items():
        text = "".join(make.words_text(lang) for lang, s in make.SCRIPT.items() if s == script)
        chars = sorted({c for c in text if ord(c) > 0x2FF})
        if not chars:
            print(f"{script}: no language uses it; nothing written")
            continue
        for weight, url, sha in faces:
            data = urllib.request.urlopen(url).read()
            if hashlib.sha256(data).hexdigest() != sha:
                sys.exit(f"{url}: not the pinned file (sha256 differs); nothing written")
            font = TTFont(io.BytesIO(data))
            opts = subset.Options()
            opts.flavor = "woff2"
            opts.layout_features = ["*"]
            opts.name_IDs = ["*"]  # keeps the OFL notice in the file
            s = subset.Subsetter(opts)
            s.populate(unicodes=[ord(c) for c in chars])
            s.subset(font)
            to = os.path.join(HERE, f"{script}-{weight}.woff2")
            font.flavor = "woff2"
            font.save(to)
            print(f"{script} {weight}: {len(chars)} characters, {os.path.getsize(to)} bytes -> {os.path.basename(to)}")


if __name__ == "__main__":
    main()
