// Where a run may go, enforced in the extension itself, whatever a step says (docs/chrome.md, "Sites"). planque checks the
// same rules first (internal/browser Allowed); either alone stops a step that leaves the grant's sites. On top of planque's
// rules, the extension never opens Chrome's own pages, the Web Store, or a sensitive site (a bank, a wallet, a password
// manager, a payment, investment or crypto account, an adult or a pirated site) unless the owner allowed that one site by name on the
// phone. Mail, health and government sites aren't sensitive: a run opens one only when its grant lists it, as any site.

export const CODE = Object.freeze({
  badURL: "bad_url",
  addressPrivate: "address_private",
  siteNotListed: "site_not_listed",
  siteBlocked: "site_blocked",
  siteNotNamed: "site_not_named",
});

export const LOCAL_SUFFIXES = Object.freeze([".localhost", ".local", ".internal", ".home", ".lan", ".corp", ".intranet", ".arpa"]);
const IDEOGRAPHIC_DOTS = /[。．｡]/g;

/**
 * Never, for any grant: Chrome's own pages and the Web Store, Google's account and pay pages, and KIFF's own (kiff.dev and every
 * subdomain: its Cards, connections, keys and approvals, and tafs's). A taf never drives the controls it's held by. The
 * extension's own requests to KIFF, planque and tafs cloud aren't a tab's, so the fence, which holds only the run's tabs, never
 * touches them.
 */
const ALWAYS_BLOCKED = ["chrome.google.com", "chromewebstore.google.com", "accounts.google.com", "myaccount.google.com", "passwords.google.com", "pay.google.com", "kiff.dev"];

/**
 * Sensitive sites, blocked unless allowed one by one. Each entry is a site and its subdomains. The patterns catch what a
 * list can't name (every bank, every government): they err to blocking, and the owner can allow a site by name.
 */
export const SENSITIVE = Object.freeze({
  sites: [
    // password managers: no sign-in, ever
    "1password.com", "lastpass.com", "bitwarden.com", "dashlane.com", "keepersecurity.com", "nordpass.com", "pass.proton.me",
    // crypto: wallets and exchanges
    "coinbase.com", "binance.com", "kraken.com", "metamask.io", "blockchain.com", "crypto.com", "ledger.com", "bitstamp.net",
    // payments and money accounts
    "paypal.com", "wise.com", "revolut.com", "n26.com", "venmo.com", "cash.app", "klarna.com", "payoneer.com",
    // merchant consoles: where a business refunds, pays out and moves its money, outside any Card
    "stripe.com", "paddle.com", "adyen.com", "squareup.com", "braintreegateway.com", "gocardless.com",
    // investment
    "robinhood.com", "etoro.com", "interactivebrokers.com", "schwab.com", "fidelity.com", "vanguard.com", "degiro.com", "trading212.com",
    // banks, card issuers and money apps, by country (vectors/chrome-sensitive.json `bank_hosts` tests one of each)
    "bankaustria.at", "erstebank.at", "raiffeisen.at", "bawag.at", "easybank.at", "oberbank.at", // AT
    "kbc.be", "belfius.be", "bnpparibasfortis.be", "ing.be", "argenta.be", // BE
    "dskbank.bg", "unicreditbulbank.bg", "postbank.bg", "fibank.bg", "ubb.bg", // BG
    "zaba.hr", "pbz.hr", "erstebank.hr", "rba.hr", "otpbanka.hr", // HR
    "bankofcyprus.com", "hellenicbank.com", "eurobank.com.cy", // CY
    "csob.cz", "csas.cz", "kb.cz", "moneta.cz", "rb.cz", "fio.cz", "airbank.cz", // CZ
    "danskebank.dk", "nordea.dk", "jyskebank.dk", "sydbank.dk", "nykredit.dk", // DK
    "swedbank.ee", "seb.ee", "lhv.ee", "luminor.ee", "cooppank.ee", // EE
    "nordea.fi", "op.fi", "danskebank.fi", "s-pankki.fi", "handelsbanken.fi", "aktia.fi", // FI
    "mabanque.bnpparibas", "bnpparibas.fr", "credit-agricole.fr", "societegenerale.fr", "lcl.fr", "labanquepostale.fr", "boursorama.com", "boursobank.com", "creditmutuel.fr", "cic.fr", "caisse-epargne.fr", "banquepopulaire.fr", "hellobank.fr", "fortuneo.fr", "qonto.com", "lydia-app.com", // FR
    "commerzbank.de", "dkb.de", "ing.de", "comdirect.de", "postbank.de", "hypovereinsbank.de", "consorsbank.de", "targobank.de", "norisbank.de", "santander.de", // DE
    "nbg.gr", "eurobank.gr", "piraeusbank.gr", "alpha.gr", // GR
    "otpbank.hu", "kh.hu", "erstebank.hu", "mbhbank.hu", "raiffeisen.hu", // HU
    "aib.ie", "bankofireland.com", "ptsb.ie", // IE
    "intesasanpaolo.com", "unicredit.it", "bancobpm.it", "mps.it", "bper.it", "finecobank.com", "poste.it", "bancamediolanum.it", "ing.it", "credem.it", "bnl.it", "hype.it", // IT
    "swedbank.lv", "seb.lv", "citadele.lv", "luminor.lv", // LV
    "swedbank.lt", "seb.lt", "luminor.lt", "sb.lt", // LT
    "spuerkeess.lu", "bgl.lu", "raiffeisen.lu", "ing.lu", "bil.com", // LU
    "bov.com", "hsbc.com.mt", "apsbank.com.mt", // MT
    "ing.nl", "rabobank.nl", "abnamro.nl", "snsbank.nl", "asnbank.nl", "bunq.com", "knab.nl", "triodos.nl", // NL
    "pkobp.pl", "ipko.pl", "pekao.com.pl", "mbank.pl", "santander.pl", "ing.pl", "bankmillennium.pl", "aliorbank.pl", "credit-agricole.pl", "citihandlowy.pl", "bnpparibas.pl", "velobank.pl", // PL
    "cgd.pt", "millenniumbcp.pt", "novobanco.pt", "santander.pt", "bancobpi.pt", "activobank.pt", "montepio.pt", // PT
    "bancatransilvania.ro", "bcr.ro", "brd.ro", "ing.ro", "raiffeisen.ro", "cec.ro", // RO
    "slsp.sk", "vub.sk", "tatrabanka.sk", "csob.sk", "primabanka.sk", // SK
    "nlb.si", "nkbm.si", "skb.si", "otpbanka.si", // SI
    "bancosantander.es", "santander.es", "bbva.es", "caixabank.es", "bankinter.com", "bancsabadell.com", "ing.es", "unicajabanco.es", "kutxabank.es", "abanca.com", "openbank.es", "ibercaja.es", // ES
    "swedbank.se", "seb.se", "handelsbanken.se", "nordea.se", "danskebank.se", "lansforsakringar.se", "avanza.se", "nordnet.se", "sbab.se", "icabanken.se", "skandia.se", // SE
    "landsbankinn.is", "arionbanki.is", "islandsbanki.is", // IS
    "llb.li", "lgt.com", "vpbank.com", // LI
    "dnb.no", "nordea.no", "sparebank1.no", "handelsbanken.no", "danskebank.no", "vipps.no", // NO
    "hsbc.co.uk", "barclays.co.uk", "lloydsbank.com", "natwest.com", "santander.co.uk", "halifax.co.uk", "nationwide.co.uk", "tsb.co.uk", "rbs.co.uk", "monzo.com", "starlingbank.com", "metrobankonline.co.uk", "firstdirect.com", "virginmoney.com", "co-operativebank.co.uk", "nsandi.com", "hl.co.uk", "ajbell.co.uk", "chase.co.uk", // GB
    "ubs.com", "credit-suisse.com", "postfinance.ch", "raiffeisen.ch", "zkb.ch", "bcv.ch", "migrosbank.ch", "yuh.com", "twint.ch", "swissquote.ch", "neon-free.ch", // CH
    "kbstar.com", "shinhan.com", "wooribank.com", "hanabank.com", "ibk.co.kr", "nonghyup.com", "kakaobank.com", "tossbank.com", "toss.im", // KR
    "mufg.jp", "smbc.co.jp", "mizuhobank.co.jp", "jp-bank.japanpost.jp", "rakuten-bank.co.jp", "paypay-bank.co.jp", "sonybank.net", "resonabank.co.jp", "aeonbank.co.jp", "sbisec.co.jp", "rakuten-sec.co.jp", "jcb.co.jp", "smbc-card.com", "saisoncard.co.jp", // JP
    "bankhapoalim.co.il", "leumi.co.il", "discountbank.co.il", "mizrahi-tefahot.co.il", "fibi.co.il", "isracard.co.il", "max.co.il", "cal-online.co.il", // IL
    "chase.com", "bankofamerica.com", "wellsfargo.com", "citi.com", "citibank.com", "usbank.com", "pnc.com", "capitalone.com", "truist.com", "tdbank.com", "ally.com", "americanexpress.com", "discover.com", "navyfederal.org", "usaa.com", "synchrony.com", "sofi.com", "chime.com", "zellepay.com", "regions.com", "citizensbank.com", "53.com", "key.com", "huntington.com", "mtb.com", "becu.org", "penfed.org", "marcus.com", // US
    "rbc.com", "rbcroyalbank.com", "td.com", "scotiabank.com", "bmo.com", "cibc.com", "desjardins.com", "nbc.ca", "tangerine.ca", "simplii.com", "eqbank.ca", "wealthsimple.com", "questrade.com", // CA
    "bbva.mx", "banorte.com", "santander.com.mx", "banamex.com", "hsbc.com.mx", "scotiabank.com.mx", "bancoazteca.com.mx", "inbursa.com", "mercadopago.com.mx", // MX
    "bgeneral.com", "banistmo.com", "globalbank.com.pa", "cajadeahorros.com.pa", // PA
    "itau.com.br", "bb.com.br", "bradesco.com.br", "caixa.gov.br", "santander.com.br", "nubank.com.br", "bancointer.com.br", "c6bank.com.br", "picpay.com", "mercadopago.com.br", "btgpactual.com", "xpi.com.br", // BR
    "bancogalicia.com", "santander.com.ar", "bbva.com.ar", "bna.com.ar", "macro.com.ar", "bancoprovincia.com.ar", "hsbc.com.ar", "mercadopago.com.ar", "naranjax.com", "uala.com.ar", "brubank.com", // AR
    "bancochile.cl", "santander.cl", "bancoestado.cl", "bci.cl", "scotiabankchile.cl", "itau.cl", "bice.cl", // CL
    "viabcp.com", "bbva.pe", "interbank.pe", "scotiabank.com.pe", "yape.com.pe", "banbif.com.pe", // PE
    "bancolombia.com", "davivienda.com", "bancodebogota.com", "bbva.com.co", "bancodeoccidente.com.co", "nequi.com.co", "avvillas.com.co", "scotiabankcolpatria.com", // CO
    "commbank.com.au", "westpac.com.au", "anz.com.au", "nab.com.au", "macquarie.com.au", "ing.com.au", "bendigobank.com.au", "suncorp.com.au", "stgeorge.com.au", "ubank.com.au", "boq.com.au", "up.com.au", "afterpay.com", // AU
    "anz.co.nz", "asb.co.nz", "bnz.co.nz", "westpac.co.nz", "kiwibank.co.nz", "tsb.co.nz", // NZ
    "dbs.com.sg", "posb.com.sg", "ocbc.com", "uob.com.sg", "citibank.com.sg", "trustbank.sg", "gxs.com.sg", "maribank.sg", // SG
    "maybank2u.com.my", "cimbclicks.com.my", "cimb.com.my", "publicbank.com.my", "pbebank.com", "rhbgroup.com", "hlb.com.my", "ambank.com.my", "bankislam.com", "tngdigital.com.my", // MY
    "onlinesbi.sbi", "sbi.co.in", "hdfcbank.com", "icicibank.com", "axisbank.com", "kotak.com", "pnbindia.in", "bankofbaroda.in", "canarabank.com", "unionbankofindia.co.in", "yesbank.in", "idfcfirstbank.com", "indusind.com", "paytm.com", "phonepe.com", "zerodha.com", "groww.in", // IN
    "fnb.co.za", "standardbank.co.za", "absa.co.za", "nedbank.co.za", "capitecbank.co.za", "investec.com", "tymebank.co.za", "africanbank.co.za", // ZA
    "popularenlinea.com", "banreservas.com", "bhd.com.do", // DO
    "banrural.com.gt", "bi.com.gt", "bam.com.gt", // GT
    "bancoatlantida.com", "ficohsa.com", "banpais.hn", // HN
    "bancounion.com.bo", "bnb.com.bo", "bcp.com.bo", "bancosol.com.bo", // BO
    "itau.com.py", "ueno.com.py", "continental.com.py", "visionbanco.com", // PY
    "bancoagricola.com", "bancocuscatlan.com", "davivienda.com.sv", // SV
    "banpro.com.ni", "lafise.com", "bdfnet.com", // NI
    "republictt.com", "firstcitizenstt.com", // TT
    "bankbahamas.com", // BS
    "belizebank.com", // BZ
    "emiratesnbd.com", "adcb.com", "bankfab.com", "mashreq.com", "dib.ae", "adib.ae", "rakbank.ae", "wio.io", // AE
    "qnb.com", "cbq.qa", "dohabank.qa", "qib.com.qa", // QA
    "nbk.com", "kfh.com", "bankboubyan.com", "gulfbank.com", // KW
    "nbbonline.com", "bbkonline.com", "bisb.com", // BH
    "bankmuscat.com", "nbo.om", "bankdhofar.com", // OM
    "arabbank.com", "hbtf.com", "cab.jo", "jkb.com", // JO
    "cathaybk.com.tw", "ctbcbank.com", "esunbank.com.tw", "fubon.com", "taishinbank.com.tw", "megabank.com.tw", "bot.com.tw", "landbank.com.tw", "linebank.com.tw", // TW
    "unicredit.ba", "raiffeisenbank.ba", "nlb.ba", "asabanka.ba", // BA
    "khanbank.com", "golomtbank.com", "tdbm.mn", "xacbank.mn", // MN
    "nabilbank.com", "nicasiabank.com", "globalimebank.com", "esewa.com.np", "khalti.com", // NP
    "ababank.com", "acledabank.com.kh", "wingbank.com.kh", // KH
    "bcel.com.la", // LA
    "combank.lk", "sampath.lk", "hnb.net", "boc.lk", "peoplesbank.lk", "ndbbank.com", // LK
    "eskhata.com", "alif.tj", // TJ
    "bankofmaldives.com.mv", "mib.com.mv", // MV
    "hbl.com", "ubldigital.com", "mcb.com.pk", "meezanbank.com", "bankalfalah.com", "easypaisa.com.pk", "jazzcash.com.pk", // PK
    "mcb.mu", "sbmgroup.mu", // MU
    "nouvobank.sc", // SC
    "fnbnamibia.com.na", "bankwindhoek.com.na", // NA
    "millenniumbim.co.mz", "bci.co.mz", // MZ
    "bsp.com.pg", "kinabank.com.pg", // PG
    "bsp.com.fj", "hfc.com.fj", // FJ
    "hakrinbank.com", "finabank.sr", // SR
    "carisp.sm", // SM
    // groups and issuers that serve many countries under one address
    "hsbc.com", "santander.com", "ing.com", "bbva.com", "bnpparibas.com", "societegenerale.com", "unicredit.eu", "barclays.com", "sc.com", "dbs.com", "uob.com", "anz.com", "ecobank.com", "ubagroup.com", "gtbank.com", "cibcfcib.com", "republicbank.com", "baccredomatic.com", "dinersclub.com", "global.jcb",
    // adult content
    "pornhub.com", "xvideos.com", "xnxx.com", "xhamster.com", "onlyfans.com", "chaturbate.com", "stripchat.com", "youporn.com",
    // pirated content
    "thepiratebay.org", "1337x.to", "rarbg.to", "yts.mx", "fitgirl-repacks.site", "z-lib.org", "libgen.is", "nyaa.si",
  ],
  // A label of the host that names a bank or adult content.
  labels: /(^|[.-])(bank|banking|banque|bancaire|banca|banco|bancario|sparkasse|volksbank|bausparkasse|credit-?union|porn|xxx)([.-]|$)/,
});

/** The host a URL's browser reads, lower case, or "" when it isn't a URL. */
export function hostOf(raw) {
  try {
    return new URL(String(raw).trim()).hostname.toLowerCase().replace(IDEOGRAPHIC_DOTS, ".").replace(/\.$/, "");
  } catch {
    return "";
  }
}

/** A browser reads a host as an IPv4 address when its last label is a number: decimal, octal (0…) or hexadecimal (0x…). */
export function endsInANumber(host) {
  const labels = host.split(".");
  const last = labels[labels.length - 1];
  if (last === "") return false;
  if (last.startsWith("0x")) return /^[0-9a-f]*$/.test(last.slice(2));
  return /^[0-9]+$/.test(last);
}

function isAddress(host) {
  return /^\[.*\]$/.test(host) || /^[0-9a-f:]+$/i.test(host) && host.includes(":") || endsInANumber(host);
}

export function local(host) {
  if (host === "localhost" || !host.includes(".")) return true;
  return LOCAL_SUFFIXES.some((s) => host.endsWith(s));
}

/**
 * The addresses `refuseURL` refuses as `address_private`, as patterns Chrome's own rules can hold (`Runner.fence`; one pattern
 * for all of it is more than Chrome takes): a host that is an IPv6 literal, ends in a number (an IPv4 address, as Chrome writes
 * every form of one) or is a single label (`localhost`, `router`); and a host ending in a local suffix (`LOCAL_SUFFIXES`). Either
 * with or without a trailing dot, any port.
 */
const HOST_END = "\\.?(:[0-9]*)?([/?#]|$)";
export const ADDRESS_URLS = Object.freeze([
  "^[a-z][a-z0-9+.-]*://([^/?#]*@)?(\\[[^/?#\\]]*\\]|([^/?#:@]*\\.)?[0-9]+|[^/?#:@.]+)" + HOST_END,
  "^[a-z][a-z0-9+.-]*://([^/?#]*@)?[^/?#:@]*\\.(" + LOCAL_SUFFIXES.map((s) => s.slice(1)).join("|") + ")" + HOST_END,
]);

/**
 * The site [host] is part of, as far as a rule can tell without the public suffix list: its last two labels, or three under a
 * public suffix this file knows (`PUBLIC_SUFFIXES`). A service worker of any of its hosts sends as that site.
 */
export function siteOf(host) {
  const h = String(host || "").toLowerCase().replace(/\.$/, "");
  const labels = h.split(".");
  if (labels.length <= 2) return h;
  const two = labels.slice(-2).join(".");
  return PUBLIC_SUFFIXES.has(two) ? labels.slice(-3).join(".") : two;
}

/**
 * Public suffixes a grant must never list as a site, since every site under them would be reached: any single label
 * ("com"), and the common multi-part ones. planque refuses such a grant too; this holds without it.
 */
const PUBLIC_SUFFIXES = new Set([
  "co.uk", "org.uk", "ac.uk", "gov.uk", "me.uk", "ltd.uk", "plc.uk", "com.au", "net.au", "org.au", "co.nz", "co.jp", "ne.jp",
  "or.jp", "co.kr", "com.br", "com.mx", "com.ar", "com.co", "com.tr", "com.cn", "com.hk", "com.sg", "com.tw", "co.in",
  "co.za", "co.il", "com.pl", "com.es", "com.pt", "co.it", "github.io", "herokuapp.com", "web.app", "pages.dev",
  "vercel.app", "netlify.app", "blogspot.com", "appspot.com", "cloudfront.net", "azurewebsites.net",
]);

/** Whether `site` names one site, never a public suffix. */
export function siteOK(site) {
  return typeof site === "string" && site.includes(".") && !PUBLIC_SUFFIXES.has(site.toLowerCase().replace(/\.$/, ""));
}

function within(host, site) {
  return host === site || host.endsWith("." + site);
}

export function sensitive(host) {
  return SENSITIVE.sites.some((s) => within(host, s)) || SENSITIVE.labels.test(host);
}

/**
 * `SENSITIVE.labels` as patterns Chrome's fence can hold on a request's address (declarativeNetRequest `regexFilter`s, RE2): the
 * host, from just after `://`, has a label that names a bank or adult content, exactly as `sensitive()` tests the
 * host (a label ends at a dot, a hyphen, the port, the path or the end). Built from the label words of that one regex, so the two
 * never drift; a test checks they agree. Chrome holds a pattern only within a small memory budget (one with every word is refused,
 * `memoryLimitExceeded`), so the words are split over a few patterns, each well inside it; any one matching blocks.
 * (`SENSITIVE.sites` go to the fence as domains: they match a site and its subdomains, as `within` does.)
 */
export const SENSITIVE_LABELS_URLS = (() => {
  const words = /^\(\^\|\[\.-\]\)\((.*)\)\(\[\.-\]\|\$\)$/.exec(SENSITIVE.labels.source);
  if (!words) throw new Error("SENSITIVE.labels changed shape: rebuild SENSITIVE_LABELS_URLS");
  const pattern = (ws) => "^https?://(?:[^/?#:]*[.-])?(?:" + ws.join("|") + ")(?:[.:/?#-]|$)";
  const chunks = [[]];
  for (const w of words[1].split("|")) {
    const last = chunks[chunks.length - 1];
    if (last.length && pattern([...last, w]).length > 110) chunks.push([w]);
    else last.push(w);
  }
  return Object.freeze(chunks.map(pattern));
})();

/** Chrome's own pages and the Web Store, which no grant opens: for the fence too. */
export const NEVER_OPENED = Object.freeze([...ALWAYS_BLOCKED]);

const OURS = Object.freeze([
    "kiff.dev", "composio.dev",
  ]);
const SIGN_IN = Object.freeze([
    "accounts.google.com", "myaccount.google.com", "console.cloud.google.com", "login.microsoftonline.com", "login.live.com", "login.microsoft.com", "account.microsoft.com", "portal.azure.com", "appleid.apple.com", "idmsa.apple.com", "signin.aws.amazon.com", "console.aws.amazon.com", "login.yahoo.com", "id.atlassian.com", "login.salesforce.com", "okta.com", "auth0.com", "onelogin.com", "dash.cloudflare.com", "app.netlify.com", "console.firebase.google.com", "dashboard.heroku.com", "cloud.digitalocean.com", "auth.openai.com", "platform.openai.com", "console.anthropic.com", "business.facebook.com", "admin.google.com", "admin.microsoft.com", "entra.microsoft.com", "account.apple.com", "dashboard.stripe.com",
  ]);
const PERSONAL = Object.freeze([
    "mail.google.com", "drive.google.com", "docs.google.com", "photos.google.com", "contacts.google.com", "calendar.google.com", "outlook.live.com", "outlook.office.com", "outlook.office365.com", "onedrive.live.com", "mail.yahoo.com", "mail.proton.me", "icloud.com", "dropbox.com", "box.com", "teams.microsoft.com", "web.whatsapp.com", "messenger.com", "web.telegram.org", "discord.com", "app.qonto.com", "notion.so", "app.hubspot.com", "slack.com", "notion.com",
  ]);
const HEALTH = Object.freeze([
    "nhs.uk", "ameli.fr", "doctolib.fr", "doctolib.de", "doctolib.it", "mychart.com", "mychartweb.com", "patientaccess.com", "myhealth.va.gov", "healthvault.com", "zocdoc.com", "teladoc.com", "livi.fr", "kry.se", "jameda.de", "topdoctors.es", "miodottore.it", "znanylekarz.pl", "e-sante.fr", "monespacesante.fr", "gesund.bund.de",
  ]);
const GOVERNMENT = Object.freeze([
    "europa.eu", "gc.ca", "canada.ca", "admin.ch", "bund.de", "gv.at", "belgium.be", "overheid.nl", "rijksoverheid.nl", "mijnoverheid.nl", "digid.nl", "service-public.fr", "franceconnect.fr", "ants.fr", "elster.de", "agenziaentrate.it", "inps.it", "seg-social.es", "agenciatributaria.es", "portaldasfinancas.pt", "ssa.gov", "irs.gov", "usa.gov", "login.gov", "id.me", "govt.nz", "my.gov.au", "mygov.in", "skatteverket.se", "skat.dk", "borger.dk", "suomi.fi", "vero.fi", "altinn.no", "nav.no", "revenue.ie", "gov.ie", "mygovid.ie",
  ]);
const LABELS = "(^|\\.)(gov|gouv|gob|govt|gub|go\\.(jp|kr|th|id|ke|tz|ug|cr)|gv|gc|nhs|health|sante|salud|saude|gesundheit|hospital|hopital|clinic|clinique|klinik|klinikum|pharmacy|pharmacie|apotheke|farmacia|patient|patients)(\\.|$)";

/**
 * Where a run with the owner's full scope may go (docs/chrome.md, "Full scope"; vectors/chrome-full-scope.json, the same lists
 * planque holds). No site list fences it: any public site opens, but `never` (our own sites and the connection service, and
 * pages where a person signs in to an account or runs a cloud's console) never does, named or not, and `named_only` (a
 * person's mail, files and messages, health and government sites, a host with one of the labels, and the sensitive sites)
 * opens only where the Card names it. The labels err to naming: a site they catch opens once named.
 */
export const FULL = Object.freeze({
  ours: OURS,
  signIn: SIGN_IN,
  personal: PERSONAL,
  health: HEALTH,
  government: GOVERNMENT,
  labels: new RegExp(LABELS),
});

/** Why `host` opens under the full scope only where the Card names it, or "": the reason in words. */
export function namedOnly(host) {
  if (FULL.personal.some((s) => within(host, s))) return host + " is a person's mail, files or messages";
  if (FULL.health.some((s) => within(host, s)) || FULL.government.some((s) => within(host, s)) || FULL.labels.test(host)) return host + " is a health or government site";
  if (sensitive(host)) return host + " is a sensitive site";
  return "";
}

/**
 * `FULL.labels` as patterns Chrome's fence can hold on a request's address (RE2 `regexFilter`s), as `SENSITIVE_LABELS_URLS` is
 * for the sensitive labels: the host, from just after `://`, has one of the labels, exactly as `namedOnly()` tests it. The
 * alternatives are split at the top level only, so a group inside one (`go\.(jp|kr)`) stays whole.
 */
export const NAMED_ONLY_LABELS_URLS = (() => {
  const words = /^\(\^\|\\\.\)\((.*)\)\(\\\.\|\$\)$/.exec(FULL.labels.source);
  if (!words) throw new Error("FULL.labels changed shape: rebuild NAMED_ONLY_LABELS_URLS");
  const alts = [];
  let depth = 0;
  let at = 0;
  for (let i = 0; i < words[1].length; i++) {
    const c = words[1][i];
    if (c === "\\") i++;
    else if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "|" && depth === 0) {
      alts.push(words[1].slice(at, i));
      at = i + 1;
    }
  }
  alts.push(words[1].slice(at));
  const pattern = (ws) => "^https?://(?:[^/?#:]*\\.)?(?:" + ws.join("|") + ")(?:[.:/?#]|$)";
  const chunks = [[]];
  for (const w of alts) {
    const last = chunks[chunks.length - 1];
    if (last.length && pattern([...last, w]).length > 110) chunks.push([w]);
    else last.push(w);
  }
  return Object.freeze(chunks.map(pattern));
})();

/** Whether `host` is never opened under the full scope, named or not: our own sites, and sign-in and console pages. */
export function neverFull(host) {
  return FULL.ours.some((s) => within(host, s)) || FULL.signIn.some((s) => within(host, s));
}

/**
 * What Chrome's fence may let a run's tab reach, exactly as `refuseURL` would: `granted`, the grant's sites that name one site
 * (`siteOK`), never a local name or an address; `allowed`, the sensitive sites the phone allowed by name, only those within a
 * granted site (an allowance outside the grant reaches nothing, as in `refuseURL`).
 */
export function fenceDomains(sites, allowed = []) {
  const clean = (s) => String(s || "").toLowerCase().replace(IDEOGRAPHIC_DOTS, ".").replace(/\.$/, "");
  const granted = [...new Set((Array.isArray(sites) ? sites : []).filter((s) => siteOK(s)).map(clean))].filter((h) => h && !isAddress(h) && !local(h) && ![...h].some((c) => c.charCodeAt(0) > 0x7f));
  const kept = [...new Set((Array.isArray(allowed) ? allowed : []).map(clean))].filter((h) => h && siteOK(h) && !isAddress(h) && !local(h) && granted.some((g) => within(h, g)));
  return { granted, allowed: kept };
}

/**
 * Why `raw` isn't a URL this run may open: `{code, why}`, or null when it may. `sites` are the grant's sites (and their
 * subdomains); `allowed` the sensitive sites the owner allowed by name. An empty `sites` reaches nothing: the extension
 * never takes an all-sites grant.
 */
export function refuseURL(raw, sites, allowed = [], full = false) {
  let u;
  try {
    u = new URL(String(raw).trim());
  } catch {
    return { code: CODE.badURL, why: "not a URL" };
  }
  if (u.protocol !== "https:" || !u.hostname || u.username || u.password) {
    return { code: CODE.badURL, why: "the URL must be https, with a host and no user info" };
  }
  const host = hostOf(u.href);
  if (isAddress(host)) return { code: CODE.addressPrivate, why: "the browser opens sites by name, never an address" };
  if ([...host].some((c) => c.charCodeAt(0) > 0x7f)) return { code: CODE.badURL, why: "the site's name must be in ASCII (its xn-- form)" };
  if (local(host)) return { code: CODE.addressPrivate, why: host + " is a local name, not a site" };
  if (ALWAYS_BLOCKED.some((s) => within(host, s))) return { code: CODE.siteBlocked, why: host + " is never opened by a taf" };
  if (full === true) {
    // The full scope: no list fences the run, the Card's named sites lift only what's named-only (FULL), and nothing lifts
    // `never`. A sensitive site opens only where the Card names it: the phone's one-site allowance is a listed grant's.
    if (neverFull(host)) return { code: CODE.siteBlocked, why: host + " is a sign-in, console or our own page, which a taf never opens, named or not" };
    const why = namedOnly(host);
    const named = Array.isArray(sites) && sites.some((s) => siteOK(s) && within(host, s));
    if (why && !named) return { code: CODE.siteNotNamed, why: why + ", which opens only where the Card names it" };
    return null;
  }
  if (!Array.isArray(sites) || !sites.some((s) => siteOK(s) && within(host, s))) {
    return { code: CODE.siteNotListed, why: host + " isn't one of this run's sites" };
  }
  if (sensitive(host) && !allowed.some((s) => within(host, s))) {
    return { code: CODE.siteBlocked, why: host + " looks like a bank, wallet, password, payment, investment, adult or pirated site" };
  }
  return null;
}

/** A URL as the record and the taf see it: no query and no fragment, which can carry a token. */
export function bareURL(raw) {
  try {
    const u = new URL(raw);
    // A page that isn't on the web (about:blank, a browser page) has no origin to keep: "" rather than "nullblank".
    if (u.protocol !== "https:" && u.protocol !== "http:") return "";
    return u.origin + u.pathname;
  } catch {
    return "";
  }
}

/** Chrome's own store: never read for Coach, whatever its address says. */
const WEB_STORE = (u) => u.hostname === "chromewebstore.google.com" || (u.hostname === "chrome.google.com" && u.pathname.startsWith("/webstore"));

/**
 * Whether Coach may read [tab] with the person's message (docs/chrome.md, "Coach reads the page you're on"): `null` when it
 * may, else why not ("not_front", "not_https", "store", "incognito", "sensitive", "off"). Only the tab in front of the panel's
 * own window ([windowId]); only https; never Chrome's store or an incognito tab; never a sensitive site (the same list a run
 * needs the phone's signed allowance for); never a host the person switched off ([off]).
 */
export function asideRefusal(tab, { windowId, off = [] } = {}) {
  if (!tab || !tab.active || typeof windowId !== "number" || tab.windowId !== windowId) return "not_front";
  if (tab.incognito) return "incognito";
  let u;
  try {
    u = new URL(String(tab.url || ""));
  } catch {
    return "not_https";
  }
  if (u.protocol !== "https:" || u.username || u.password) return "not_https";
  // As hostOf normalises it (lowercase, ideographic dots, no trailing dot): "paypal.com." is paypal.com, so no form of a host
  // gets past the lists, and the person's switch is checked in the form it's kept in.
  const host = hostOf(tab.url);
  if (!host) return "not_https";
  if (WEB_STORE({ hostname: host, pathname: u.pathname })) return "store";
  if (sensitive(host)) return "sensitive";
  if ((off || []).includes(host)) return "off";
  return null;
}

// A step's code for why the person's own tab may not be a run's (asideRefusal's reasons): a page that isn't https is a bad URL;
// Chrome's store, a private tab, a sensitive site, or a site the person switched off is blocked.
const JOINED_CODE = { not_https: CODE.badURL, store: CODE.siteBlocked, incognito: CODE.siteBlocked, sensitive: CODE.siteBlocked, off: CODE.siteBlocked };

/**
 * Why the person's tab, joined to a run (docs/chrome.md, "A taf works where you are"), may not be worked on now: a step's code, or
 * null. Both gates at once: the run's own (`refuseURL`: the phone's signed sites, the sensitive sites it allowed) and Coach's
 * (`asideRefusal`: never a private tab, the store, or a sensitive site, even one the phone allowed, nor a site the
 * person switched off).
 */
export function joinedRefusal(tab, { sites, allowed = [], off = [], full = false } = {}) {
  if (!tab) return "no_page";
  const run = refuseURL(String(tab.url || ""), sites, allowed, full);
  if (run) return run.code;
  const why = asideRefusal({ ...tab, active: true, windowId: -1 }, { windowId: -1, off });
  return why ? JOINED_CODE[why] || CODE.siteBlocked : null;
}

/**
 * Why the tab in front of the panel's window may not join a run, or null when it may: it must be that window's active tab
 * ([windowId]), not pinned, and pass `joinedRefusal`. A tab in any other window, a private one, Chrome's own pages or a page
 * that isn't https never joins.
 */
export function joinRefusal(tab, { windowId, sites, allowed = [], off = [], full = false } = {}) {
  if (!tab || !tab.active || typeof windowId !== "number" || tab.windowId !== windowId) return "not_front";
  if (tab.pinned) return "pinned";
  return joinedRefusal(tab, { sites, allowed, off, full });
}
