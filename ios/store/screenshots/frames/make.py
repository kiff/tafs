"""Store frames for the App Store: shots 1 to 5 in en-US, fr-FR and de-DE, at iPhone 6.9"
(1320 x 2868), iPad 13" (2064 x 2752) and Mac (1440 x 900), written as
`<out>/<locale>/<device>/0N.png` (8-bit RGB, no alpha), the folder the store workflow's
`screenshots` mode uploads.

The look is kiff.dev's own: its tokens, its typeface (Schibsted Grotesk, vendored in fonts/
under the SIL Open Font License), the giant word, the pill and tag stickers, the round badge and
the drawn device, as cloud's web/internal/assets/static/css/tafs.css and
web/internal/pages/tafs.templ draw them. The app area is always a real sample-mode capture from
this repo's CI; no pixel of the app is drawn here:

- `--full`: the iOS `screenshots: full` run's artifact (iPhone and iPad captures);
- `--mac`: the Mac screenshots run's artifact.

The headline and the giant word are fitted in the browser, so a longer French or German line
keeps the layout; a sticker that would reach the Mac window wraps, so it never covers app text.

    python3 make.py --full DIR --mac DIR --out ../1.1 [--only iphone:2,5] [--after-chrome]

`--only` renders some frames and leaves the rest of `--out` as it is. `--after-chrome` gives shot
5 its "it never sees your passwords" sticker, for once the Chrome fix is published. Needs Python 3
with Pillow, and Node with Playwright's Chromium.
"""
import argparse, html, json, os, pathlib, shutil, subprocess, sys, tempfile

D = os.path.dirname(os.path.abspath(__file__))

CSS = """
:root { --ink:#141318; --paper:#fff6ea; --white:#fff;
  --straw:#ff4f7b; --lemon:#ffd23f; --mint:#2fd8a0; --blue:#3f6bff; --grape:#9b4dff; --orange:#ff8a2a; --red:#ff4d3d;
  --tf-font:"Schibsted Grotesk", "Tafs kr", system-ui, sans-serif; }
@font-face { font-family:'Schibsted Grotesk'; font-weight:400 900; src:url(FONTS/schibsted-grotesk-latin-wght.woff2) format('woff2');
  unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD; }
@font-face { font-family:'Schibsted Grotesk'; font-weight:400 900; src:url(FONTS/schibsted-grotesk-latin-ext-wght.woff2) format('woff2');
  unicode-range: U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF; }
* { box-sizing:border-box; margin:0; padding:0; }
/* Korean wraps between words, never inside one */
:lang(ko) body { word-break:keep-all; }
html, body { width:var(--W); height:var(--H); overflow:hidden; }
body { background:var(--bg); color:var(--fg); font-family:var(--tf-font); position:relative; }
.giant { position:absolute; z-index:1; font-weight:900; text-transform:uppercase; letter-spacing:-.055em; line-height:.82;
  color:var(--g, currentColor); white-space:nowrap; }
.big { position:absolute; z-index:3; font-weight:800; letter-spacing:-.035em; line-height:1.02; text-wrap:balance; }
.big em { font-style:normal; background:linear-gradient(transparent .1em, var(--hl, var(--lemon)) .1em); color:var(--hlt, var(--ink));
  padding:0 .12em; border-radius:.14em; box-decoration-break:clone; -webkit-box-decoration-break:clone; }
.st { position:absolute; z-index:4; transform:rotate(var(--r0, 0deg)); }
.pill { display:inline-flex; align-items:center; border-radius:999px; font-weight:800; line-height:1.2; white-space:nowrap;
  background:var(--c); color:var(--t, var(--ink)); box-shadow:0 0 0 var(--bw) var(--ink); }
.tag { display:inline-block; font-weight:900; text-transform:uppercase; line-height:1; letter-spacing:-.01em; white-space:nowrap;
  background:var(--c); color:var(--t, var(--ink)); box-shadow:0 0 0 var(--bw) var(--ink); }
.badge text { font-family:var(--tf-font); font-weight:700; font-size:11.5px; letter-spacing:2.2px; text-transform:uppercase; }
.badge .mid { font-weight:900; font-size:24px; letter-spacing:-.5px; }
/* the drawn phone of tafs.css (.phone), holding a still; the iPad is the same drawing, wider */
.dev { position:absolute; z-index:2; border-radius:var(--pr); background:#0b0a0e; padding:var(--pp);
  box-shadow:0 0 0 calc(var(--pp) / 4.5) #3a3842, 0 60px 160px rgba(0,0,0,.45); }
.dev img { display:block; width:100%; height:auto; border-radius:calc(var(--pr) - var(--pp)); }
/* a Mac window: the capture already draws its own title bar */
.win { position:absolute; z-index:2; overflow:hidden; }
.win img { display:block; width:100%; height:auto; }
"""

# fit.js: the giant word as large as it fits (its width at most --gw, its
# height at most the room between the headline and the device), and the
# stickers placed against the headline's real height.
FIT = """
<script>
document.fonts.ready.then(() => {
  const g = document.querySelector('.giant'), big = document.querySelector('.big');
  const gw = +g.dataset.w, gmax = +g.dataset.max, kind = document.body.dataset.kind;
  g.style.fontSize = '100px';
  let size = Math.min(gmax, 100 * gw / g.scrollWidth);
  const headBottom = big.offsetTop + big.offsetHeight;
  if (kind !== 'mac' && kind !== 'feature') {
    const dev = document.querySelector('.dev');
    const lines = g.querySelectorAll('br').length + 1;
    if (kind === 'ipad') {
      // the iPad has room below: the device moves down for the giant word, never the word shrinks for it
      size = Math.min(size, 560);
      dev.style.top = Math.max(dev.offsetTop, headBottom + 30 + 0.82 * size * lines - +g.dataset.under) + 'px';
      for (const el of document.querySelectorAll('.st:not(.badge)')) el.style.top = (dev.offsetTop - el.offsetHeight * 0.9) + 'px';
    } else {
      // on Play, an accent over a capital (S\u00cd, \u00a1ADI\u00d3S) gets its own room above the word
      const acc = kind === 'play' && /[\u00c0-\u00cf\u00d1-\u00d6\u00d9-\u00dd]/.test(g.textContent) ? 0.2 : 0;
      g.dataset.acc = acc;
      const room = dev.offsetTop + +g.dataset.under - headBottom - 30;
      // a script beyond Latin inks a whole em, not a capital's height, so it's measured as one
      const ink = +(g.dataset.ink || 0.82);
      size = Math.min(size, room / (ink * lines + acc));
    }
    g.style.fontSize = size + 'px';
    g.style.top = (headBottom + 30 + (+g.dataset.acc || 0) * size) + 'px';
  } else {
    g.style.fontSize = size + 'px';
    for (const el of document.querySelectorAll('[data-below]')) el.style.top = (headBottom + +el.dataset.below) + 'px';
    // a sticker never covers app text: one that would reach the window wraps onto two lines, at the same size
    const win = document.querySelector('.win, .dev').getBoundingClientRect();
    for (const el of document.querySelectorAll('.st.pill, .st.tag')) {
      const ring = parseFloat(getComputedStyle(el).getPropertyValue('--bw'));
      if (el.getBoundingClientRect().right + ring + 8 <= win.left) continue;
      Object.assign(el.style, { whiteSpace: 'normal', textWrap: 'balance', textAlign: 'center', borderRadius: '18px',
        maxWidth: (win.left - 24 - ring - el.offsetLeft) + 'px' });
    }
  }
  document.body.dataset.fitted = '1';
});
</script>"""

# The words: the approved lines; the App Store takes English, French and German, Play all eight. Captions only: the app in each
# capture speaks for itself.
WORDS = {
    "en": {
        1: ("Go home on time. <em>The agents stay late.</em>", "BYE!", "your yes still decides"),
        2: ("Say the job. <em>Coach builds the agent.</em>", "SAY IT", "no code"),
        3: ("Nothing big happens without your yes.", "YES/NO", ("signed by you", "yes/no")),
        4: ("Every move, <em>on the record.</em>", "RECEIPTS", "nothing hidden"),
        5: ("Works in the apps you already use.", "YOUR APPS", "your own sign-ins"),
    },
    "fr": {
        1: ("Rentrez \u00e0 l'heure. <em>Les agents font les heures sup.</em>", "SALUT\u202f!", "c'est votre oui qui d\u00e9cide"),
        2: ("Dites la tâche. <em>Coach crée l'agent.</em>", "DITES-LE", "sans code"),
        3: ("Rien d'important sans votre oui.", "OUI/NON", ("signé par vous", "oui/non")),
        4: ("Chaque action, <em>au Registre.</em>", "REÇUS", "rien de caché"),
        5: ("Travaille dans les apps que vous utilisez déjà.", "VOS APPS", "vos propres connexions"),
    },
    "de": {
        1: ("Mach p\u00fcnktlich Feierabend. <em>Die Agenten bleiben l\u00e4nger.</em>", "TSCH\u00dcSS!", "dein Ja entscheidet weiterhin"),
        2: ("Sag die Aufgabe. <em>Coach baut den Agenten.</em>", "SAG ES", "ohne Code"),
        3: ("Nichts Großes ohne dein Ja.", "JA/NEIN", ("von dir unterschrieben", "ja/nein")),
        4: ("Jeder Schritt <em>im Protokoll.</em>", "BELEGE", "nichts versteckt"),
        5: ("Arbeitet in den Apps, die du schon nutzt.", "DEINE APPS", "deine eigenen Logins"),
    },
    # Play only: the Android app and its listing speak these too.
    "es": {
        1: ("Vete a casa a tu hora. <em>Los agentes se quedan hasta tarde.</em>", "¡ADIÓS!", "tu sí sigue decidiendo"),
        2: ("Di la tarea. <em>Coach crea el agente.</em>", "DILO", "sin código"),
        3: ("Nada importante sin tu sí.", "SÍ/NO", ("firmada por ti", "sí/no")),
        4: ("Cada acción, <em>en el Registro.</em>", "RECIBOS", "nada oculto"),
        5: ("Funciona en las apps que ya usas.", "TUS APPS", "tus propias cuentas"),
    },
    "it": {
        1: ("Esci in orario. <em>Gli agenti restano fino a tardi.</em>", "CIAO!", "decide sempre il tuo sì"),
        2: ("Descrivi l'attività. <em>Coach crea l'agente.</em>", "DILLO", "senza codice"),
        3: ("Niente di importante senza il tuo sì.", "SÌ/NO", ("firmata da te", "sì/no")),
        4: ("Ogni azione, <em>nel Registro.</em>", "RICEVUTE", "niente di nascosto"),
        5: ("Funziona nelle app che usi già.", "LE TUE APP", "i tuoi accessi"),
    },
    "nl": {
        1: ("Op tijd naar huis. <em>De agents blijven langer.</em>", "DOEI!", "jouw ja beslist nog steeds"),
        2: ("Noem de taak. <em>Coach bouwt de agent.</em>", "ZEG HET", "zonder code"),
        3: ("Niets groots zonder jouw ja.", "JA/NEE", ("door jou ondertekend", "ja/nee")),
        4: ("Elke stap <em>in het Logboek.</em>", "BEWIJS", "niets verborgen"),
        5: ("Werkt in de apps die je al gebruikt.", "JOUW APPS", "je eigen logins"),
    },
    "pl": {
        1: ("Wyjdź z pracy o czasie. <em>Agenci zostają dłużej.</em>", "PA!", "Twoje tak nadal decyduje"),
        2: ("Powiedz, co zrobić. <em>Coach zbuduje agenta.</em>", "POWIEDZ", "bez kodu"),
        3: ("Nic ważnego bez Twojego tak.", "TAK/NIE", ("podpisana przez Ciebie", "tak/nie")),
        4: ("Każdy krok <em>w Rejestrze.</em>", "PARAGONY", "nic ukrytego"),
        5: ("Działa w aplikacjach, których już używasz.", "TWOJE APLIKACJE", "Twoje własne logowania"),
    },
    "pt": {
        1: ("Saia a horas. <em>Os agentes ficam até tarde.</em>", "ADEUS!", "o seu sim continua a decidir"),
        2: ("Diga a tarefa. <em>O Coach cria o agente.</em>", "DIGA", "sem código"),
        3: ("Nada importante sem o seu sim.", "SIM/NÃO", ("assinado por si", "sim/não")),
        4: ("Cada ação, <em>no Registo.</em>", "RECIBOS", "nada escondido"),
        5: ("Funciona nas apps que já usa.", "AS SUAS APPS", "as suas próprias contas"),
    },
    # Brazilian Portuguese, by its own tag: você, and the listing's own nouns.
    "pt-BR": {
        1: ("Saia no horário. <em>Os agentes ficam até mais tarde.</em>", "TCHAU!", "seu sim continua decidindo"),
        2: ("Diga a tarefa. <em>O Coach cria o agente.</em>", "DIGA", "sem código"),
        3: ("Nada importante sem o seu sim.", "SIM/NÃO", ("assinado por você", "sim/não")),
        4: ("Cada ação, <em>no Registro.</em>", "RECIBOS", "nada escondido"),
        5: ("Funciona nos apps que você já usa.", "SEUS APPS", "seus próprios logins"),
    },
    # Korean: the ko listing's own register and nouns; Coach keeps its name.
    "ko-KR": {
        1: ("제시간에 퇴근하세요. <em>에이전트가 남아서 일합니다.</em>", "퇴근!", "결정은 여전히 내 몫"),
        2: ("업무를 말하세요. <em>Coach가 에이전트를 만듭니다.</em>", "말만 하세요", "코드 없이"),
        3: ("중요한 일은 내 승인 없이 일어나지 않습니다.", "예/아니오", ("내가 서명", "예/아니오")),
        4: ("모든 작업이 <em>기록에 남습니다.</em>", "영수증", "숨기는 것 없음"),
        5: ("이미 쓰는 앱에서 일합니다.", "내 앱", "내 로그인 그대로"),
    },
}
# Latin American Spanish: es-ES's lines as they are (tú, Registro, apps), over the es app's own captures.
WORDS["es-419"] = WORDS["es"]
# How each shot looks: background, text, giant colour, sticker kind and colour,
# and the capture on each device (None: no capture yet, so no frame).
LOOK = {
    1: dict(bg="var(--red)", fg="var(--white)", g="#fff", st=("pill", "var(--lemon)", "var(--ink)"),
            iphone="2-tafs.png", ipad="ref-overview.png", mac="overview.png", play="2-tafs.png"),
    2: dict(bg="var(--lemon)", fg="var(--ink)", g="var(--ink)", hl="var(--ink)", hlt="var(--lemon)", st=("pill", "var(--ink)", "#fff"),
            iphone="9d-coach-chat.png", ipad="ref-coach-chat.png", mac="coach-chat.png", play="4-coach.png"),
    3: dict(bg="var(--red)", fg="var(--white)", g="#fff", badge=("var(--white)", "var(--red)"),
            iphone="3-needs-you.png", ipad="ref-needs-you.png", mac="needs-you.png", play="3-needs-you.png"),
    4: dict(bg="var(--blue)", fg="var(--white)", g="#fff", st=("pill", "var(--lemon)", "var(--ink)"),
            iphone="4-record.png", ipad="ref-record.png", mac="record.png", play="7-record.png"),
    5: dict(bg="var(--straw)", fg="var(--ink)", g="var(--ink)", st=("tag", "var(--lemon)", "var(--ink)"),
            iphone="9c-connect-apps.png", ipad="ref-connect-apps.png", mac="connect-apps.png", play="8-connect-apps.png"),
}

def badge(ring, mid, fill, ink, size, style):
    ring = (ring + " · ") * 3
    adjust = "spacingAndGlyphs" if len(ring) * 9.2 > 360 else "spacing"
    return f"""<svg class="st badge" viewBox="0 0 160 160" width="{size}" height="{size}" style="{style}" aria-hidden="true">
  <circle cx="80" cy="80" r="78" fill="{fill}"/>
  <defs><path id="ring" d="M80 80 m-58 0 a58 58 0 1 1 116 0 a58 58 0 1 1 -116 0"/></defs>
  <text fill="{ink}"><textPath href="#ring" textLength="360" lengthAdjust="{adjust}">{html.escape(ring)}</textPath></text>
  <text class="mid" x="80" y="88" text-anchor="middle" fill="{ink}">{html.escape(mid)}</text>
</svg>"""

def sticker(look, text, size, bw, pad, style):
    kind, c, t = look["st"]
    rad = "" if kind == "pill" else f"border-radius:{int(size * .6)}px;"
    words = html.escape(text)
    if kind == "tag" and " " in text:  # a tag stacks its words on two lines, as the site's do
        # at the space that balances the two lines; a tie keeps the longer first line
        i = min((i for i, c in enumerate(text) if c == " "), key=lambda i: (max(i, len(text) - i - 1), -i))
        a, b = text[:i], text[i + 1:]
        words = html.escape(a) + "<br>" + html.escape(b)
    return f'<p class="st {kind}" style="--c:{c};--t:{t};--bw:{bw}px;padding:{pad};{rad}font-size:{size}px;{style}">{words}</p>'

def giant_html(word, two_lines):
    w = html.escape(word)
    if two_lines and " " in word:
        w = "<br>".join(html.escape(p) for p in word.split(" ", 1))
    return w

def tall(kind, n, look, head, giant, st, script=False):
    """iPhone and iPad: headline, giant word, the device, its sticker."""
    if kind == "iphone":
        W, H, pad, hs, dw, dtop, pr, pp = 1320, 2868, 90, 128, 900, 1150, 120, 26
        sts, sbw, spad = 64, 8, "34px 52px"
        bsize = 400
    elif kind == "play":
        W, H, pad, hs, dw, dtop, pr, pp = 1080, 1920, 64, 84, 620, 800, 78, 18
        sts, sbw, spad = 44, 6, "24px 36px"
        bsize = 280
    else:
        W, H, pad, hs, dw, dtop, pr, pp = 2064, 2752, 130, 150, 1560, 1000, 70, 30
        sts, sbw, spad = 80, 9, "40px 62px"
        bsize = 500
    src = f"PLAY/{look[kind]}" if kind == "play" else f"FULL/{look[kind]}"
    two = kind in ("iphone", "play") and len(giant) > 7 and " " in giant
    # how far the giant word tucks under the device; on Play a word on two lines, or one in a script beyond
    # Latin (as large as a short Hangul word gets), ends above the sticker instead, or the sticker and the
    # phone hide much of it
    under = int(dw * (.07 if kind == "ipad" else .18))
    if kind == "play" and (two or script) and "badge" not in look and st:
        under = -int(sts * 1.4)
    body = f"""<div class="big" style="left:{pad}px;top:{int(pad * 1.6)}px;width:{W - 2 * pad}px;font-size:{hs}px">{head}</div>
<div class="giant" data-w="{int(W * 1.01)}" data-max="{int(H * .25)}" data-under="{under}"{' data-ink="1"' if script else ''} style="left:-{int(pad * .3)}px">{giant_html(giant, two)}</div>
<div class="dev" style="--pr:{pr}px;--pp:{pp}px;width:{dw}px;left:{(W - dw) // 2}px;top:{dtop}px"><img src="{src}" alt=""></div>"""
    if "badge" in look:
        ring, mid = st
        body += badge(ring, mid, *look["badge"], bsize, f"left:{int(pad * .35)}px;top:{int(H * (.72 if kind == 'ipad' else .80))}px;--r0:-12deg")
    else:
        body += sticker(look, st, sts, sbw, spad, f"right:{int(pad * .55)}px;top:{dtop - int(sts * 1.4)}px;--r0:{'-6deg' if n % 2 else '6deg'}")
    return W, H, body

def mac(n, look, head, giant, st):
    W, H = 1440, 900
    body = f"""<div class="big" style="left:44px;top:70px;width:300px;font-size:44px">{head}</div>
<div class="giant" data-w="{W - 30}" data-max="330" style="left:-16px;bottom:-34px">{html.escape(giant)}</div>
<div class="win" style="width:1060px;right:34px;top:60px;border-radius:13px;box-shadow:0 0 0 3px var(--ink), 12px 12px 0 var(--ink)"><img src="MAC/{look['mac']}" alt=""></div>"""
    if "badge" in look:
        ring, mid = st
        body += f'<div data-below="60" style="position:absolute;left:100px;width:170px;height:170px;z-index:4">' + badge(ring, mid, *look["badge"], 170, "left:0;top:0;--r0:-12deg") + "</div>"
    else:
        body += sticker(look, st, 24, 3, "13px 20px" if look["st"][0] == "pill" else "15px 17px", "left:44px;--r0:-6deg").replace('<p class="st', '<p data-below="60" class="st', 1)
    return W, H, body

def feature(look, head, giant, st):
    """Play's feature graphic: shot 1's line and giant word, the phone cut by the right edge."""
    W, H = 1024, 500
    body = f"""<div class="big" style="left:40px;top:40px;width:600px;font-size:46px">{head}</div>
<div class="giant" data-w="{W - 370}" data-max="190" style="left:-10px;bottom:-26px">{html.escape(giant)}</div>
<div class="dev" style="--pr:44px;--pp:10px;width:300px;left:{W - 340}px;top:40px"><img src="PLAY/{look['play']}" alt=""></div>"""
    body += sticker(look, st, 22, 3, "12px 18px", "left:44px;--r0:-6deg").replace('<p class="st', '<p data-below="18" class="st', 1)
    return W, H, body


# The script each language needs beyond Schibsted Grotesk's Latin, drawn by fonts/<script>-<weight>.woff2 (Noto Sans, cut
# down to the frames' words by fonts/subset.py): a face stands for the weights up to its own.
SCRIPT = {"ko-KR": "kr"}
FACES = {"700": "400 700", "900": "800 900"}


def script_css():
    css = ""
    for name in sorted(os.listdir(os.path.join(D, "fonts"))):
        script, _, rest = name.partition("-")
        weight = rest.removesuffix(".woff2")
        if name.endswith(".woff2") and weight in FACES and script in set(SCRIPT.values()):
            css += f"@font-face {{ font-family:'Tafs {script}'; font-weight:{FACES[weight]}; src:url(FONTS/{name}) format('woff2'); }}\n"
    return css


def words_text(lang):
    """Every character a language's frames draw: its lines, giant words and stickers, as written and in capitals."""
    import re
    parts = []
    for head, giant, st in WORDS[lang].values():
        parts += [re.sub(r"<[^>]+>", "", head), giant, *(st if isinstance(st, tuple) else (st,))]
    parts.append(AFTER_CHROME.get(lang, ""))
    text = html.unescape("".join(parts))
    return text + text.upper()


def uncovered(langs):
    """The characters each language draws that no vendored typeface has, so the browser would pick another."""
    try:
        from fontTools.ttLib import TTFont
    except ImportError:
        sys.exit("checking the frames' characters needs fontTools and brotli: pip install fonttools brotli")
    cmaps = {}
    def cmap(name):
        if name not in cmaps:
            path = os.path.join(D, "fonts", name)
            cmaps[name] = set(TTFont(path).getBestCmap()) if os.path.exists(path) else set()
        return cmaps[name]
    latin = cmap("schibsted-grotesk-latin-wght.woff2") | cmap("schibsted-grotesk-latin-ext-wght.woff2")
    missing = {}
    for lang in langs:
        have = set(latin)
        if lang in SCRIPT:
            # every weight's face has to draw it, not only one
            have = latin | set.intersection(*(cmap(f"{SCRIPT[lang]}-{w}.woff2") for w in FACES))
        # a space the typeface lacks only changes its width, never what reads
        gone = sorted({c for c in words_text(lang) if not c.isspace() and ord(c) not in have})
        if gone:
            missing[lang] = gone
    return missing


def page(kind, W, H, look, body, lang):
    tag = LOCALES[lang]
    return f"""<!doctype html><html lang="{tag}"><head><meta charset="utf-8"><style>{CSS}{script_css()}
:root {{ --W:{W}px; --H:{H}px; --bg:{look['bg']}; --fg:{look['fg']}; --g:{look['g']}; --hl:{look.get('hl', 'var(--lemon)')}; --hlt:{look.get('hlt', 'var(--ink)')}; }}</style></head>
<body data-kind="{kind}">{body}{FIT}</body></html>"""


# Shot 5's sticker once the Chrome fix is published.
AFTER_CHROME = {"en": "it never sees your passwords", "fr": "ne voit jamais vos mots de passe",
                "de": "sieht nie deine Passw\u00f6rter", "es": "nunca ve tus contrase\u00f1as",
                "it": "non vede mai le tue password", "nl": "ziet nooit je wachtwoorden",
                "pl": "nigdy nie widzi Twoich hase\u0142", "pt": "nunca v\u00ea as suas palavras-passe",
                "pt-BR": "nunca v\u00ea suas senhas", "ko-KR": "비밀번호를 절대 보지 않음"}
AFTER_CHROME["es-419"] = AFTER_CHROME["es"]
LOCALES = {"en": "en-US", "fr": "fr-FR", "de": "de-DE", "es": "es-ES", "it": "it-IT", "nl": "nl-NL", "pl": "pl-PL",
           "pt": "pt-PT", "pt-BR": "pt-BR",
           "es-419": "es-419", "ko-KR": "ko-KR"}
APP_STORE = ("en", "fr", "de")
SIZES = {"iphone": (1320, 2868), "ipad": (2064, 2752), "mac": (1440, 900), "play": (1080, 1920), "feature": (1024, 500)}


def wanted(only):
    """`--only iphone:2,5 mac:1`: the (device, shot) pairs to render; none given, every one."""
    if not only:
        return None
    pairs = set()
    for part in only:
        kind, _, shots = part.partition(":")
        if kind not in SIZES:
            sys.exit(f"--only: {kind!r} isn't iphone, ipad, mac, play or feature")
        for n in (shots.split(",") if shots else "12345"):
            pairs.add((kind, int(n)))
    return pairs


def main():
    a = argparse.ArgumentParser(description="App Store frames over real captures")
    a.add_argument("--full", help="the iOS screenshots: full artifact's folder (iPhone and iPad frames)")
    a.add_argument("--mac", help="the Mac screenshots artifact's folder (Mac frames)")
    a.add_argument("--play", help="the Android phone captures, one folder per locale (Play frames)")
    a.add_argument("--out", help="the App Store set's folder, as ios/store/screenshots/1.1")
    a.add_argument("--play-out", help="Play's folder, android/play: writes phone-frames/<locale>/0N.png and "
                   "feature-graphic/<locale>.png")
    a.add_argument("--only", nargs="*", help="device:shots to render, as iphone:2,5")
    a.add_argument("--after-chrome", action="store_true", help="shot 5's after-Chrome sticker")
    a.add_argument("--locales", nargs="*", help="only these languages, by key or tag, as pt-BR or ja (a batch's own)")
    args = a.parse_args()
    pairs = wanted(args.only)
    url = lambda p: pathlib.Path(p).resolve().as_uri()
    roots = {"iphone": args.full, "ipad": args.full, "mac": args.mac, "play": args.play, "feature": args.play}
    if not any(roots.values()):
        sys.exit("give --full, --mac or --play: the frames are drawn over captures")
    if (args.full or args.mac) and not args.out or args.play and not args.play_out:
        sys.exit("--full and --mac write to --out; --play writes to --play-out")
    swap = {"FONTS/": url(os.path.join(D, "fonts")) + "/"}
    build = tempfile.mkdtemp(prefix="frames-")
    made = []
    if args.locales:
        unknown = [l for l in args.locales if l not in WORDS and l not in LOCALES.values()]
        if unknown:
            sys.exit(f"--locales: no words for {', '.join(unknown)}")
    langs = [l for l in WORDS if not args.locales or l in args.locales or LOCALES[l] in args.locales]
    missing = uncovered(langs)
    if missing:
        sys.exit("no vendored typeface draws " + "; ".join(f"{l}: {''.join(c)}" for l, c in missing.items())
                 + " (fonts/subset.py cuts a script's typeface to the words; add the language to SCRIPT)")
    for lang, shots in WORDS.items():
        if args.locales and lang not in args.locales and LOCALES[lang] not in args.locales:
            continue
        for n, (head, giant, st) in shots.items():
            if n == 5 and args.after_chrome:
                st = AFTER_CHROME[lang]
            look = LOOK[n]
            for kind in SIZES:
                if not roots[kind] or (pairs is not None and (kind, n) not in pairs) or (kind == "feature" and n != 1):
                    continue
                if look.get("play" if kind == "feature" else kind) is None:
                    continue
                if kind not in ("play", "feature") and lang not in APP_STORE:
                    continue
                # Android's captures are in each locale's words; the iOS runs take English only
                root = os.path.join(args.play, LOCALES[lang]) if kind in ("play", "feature") else roots[kind]
                src = os.path.join(root, look["play" if kind == "feature" else kind])
                if not os.path.exists(src):
                    sys.exit(f"{lang} {n} {kind}: no capture at {src}")
                W, H, body = (mac(n, look, head, giant, st) if kind == "mac" else feature(look, head, giant, st)
                              if kind == "feature" else tall(kind, n, look, head, giant, st, lang in SCRIPT))
                text = page(kind, W, H, look, body, lang)
                for k, v in {**swap, "FULL/": url(root) + "/", "MAC/": url(root) + "/", "PLAY/": url(root) + "/"}.items():
                    text = text.replace(k, v)
                name = f"{lang}-{n}-{kind}"
                open(os.path.join(build, name + ".html"), "w").write(text)
                made.append([name, W, H])
    json.dump(made, open(os.path.join(build, "set.json"), "w"))
    subprocess.run(["node", os.path.join(D, "shoot.js"), build], check=True)
    from PIL import Image
    for name, W, H in made:
        lang, n, kind = name.rsplit("-", 2)  # a language's own tag can hold a hyphen (pt-BR)
        im = Image.open(os.path.join(build, name + ".png")).convert("RGB")
        assert im.size == SIZES[kind], (name, im.size)
        if kind == "play":
            to = os.path.join(args.play_out, "phone-frames", LOCALES[lang], f"0{n}.png")
        elif kind == "feature":
            to = os.path.join(args.play_out, "feature-graphic", f"{LOCALES[lang]}.png")
        else:
            to = os.path.join(args.out, LOCALES[lang], kind, f"0{n}.png")
        os.makedirs(os.path.dirname(to), exist_ok=True)
        im.save(to)
    shutil.rmtree(build)
    print(len(made), "frames written to", " and ".join(p for p in (args.out, args.play_out) if p))


if __name__ == "__main__":
    main()
