/**
 * The sites Coach never reads a page from (docs/chat.md, "Coach reads the page you're on"): tafs cloud's own gate, beside
 * the Chrome extension's (`chrome/src/sites.js`, `asideRefusal`). The extension already never sends such a page; this
 * keeps the promise at the server too, whatever build sends one. The lists are the extension's own, word for word
 * (`page-sites.test.ts` holds them equal): a bank, a wallet, a password manager, a payment or investment
 * account, an adult or a pirated site, and Chrome's Web Store. Mail, health and government sites are read like any site.
 */

const IDEOGRAPHIC_DOTS = /[。．｡]/g;

/** Sensitive sites by name (each with its subdomains), and the labels that name a bank or adult content. */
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
  labels: /(^|[.-])(bank|banking|banque|bancaire|banca|banco|bancario|sparkasse|volksbank|bausparkasse|credit-?union|porn|xxx)([.-]|$)/,
});

/**
 * The mail sites the page consent's earlier words ("2") named among the sites never read: by name (each with its subdomains),
 * and a host's own label that says it's mail. The extension of those builds never sends one; tafs cloud still refuses one under
 * a "2" yes (consent.ts PAGE_CONSENT_EARLIER), and the list goes when "2" does.
 */
export const EARLIER_MAIL = Object.freeze({
  sites: [
    "mail.google.com", "gmail.com",
    "outlook.live.com", "outlook.office.com", "outlook.office365.com",
    "mail.yahoo.com", "mail.aol.com", "icloud.com",
    "tuta.com", "tutanota.com", "fastmail.com",
    "mail.zoho.com", "mail.zoho.eu",
    "gmx.net", "gmx.de", "gmx.com", "web.de",
    "mail.ru", "mail.yandex.ru", "laposte.net",
    "outlook.cloud.microsoft", "hey.com", "freemail.hu",
  ],
  labels: /(^|\.)(mail|webmail|owa|email|correo|correio|posta|poczta|messagerie|levelezes)\./,
});

/** Whether `host` (normalised) is a mail site by the earlier words' list. */
export function earlierMailSite(host: string): boolean {
  return EARLIER_MAIL.sites.some((s) => within(host, s)) || EARLIER_MAIL.labels.test(host);
}

/** A host as a browser reads it, as the extension's `hostOf`: lower case, ideographic dots as dots, no trailing dot. */
export function normalHost(hostname: string): string {
  return hostname.toLowerCase().replace(IDEOGRAPHIC_DOTS, ".").replace(/\.$/, "");
}

function within(host: string, site: string): boolean {
  return host === site || host.endsWith("." + site);
}

/** Whether `host` is one of `sites` or under one, as planque holds a browser connection to them. */
export function onSites(host: string, sites: readonly string[]): boolean {
  return sites.some((s) => within(host, s));
}

/**
 * Why Coach never reads a page at `host` (normalised) and `path`: "store" for Chrome's Web Store, "sensitive" for a bank,
 * wallet, password manager, payment, investment, adult or pirated site; else null.
 */
export function pageSiteRefused(host: string, path: string): "store" | "sensitive" | null {
  if (host === "chromewebstore.google.com" || (host === "chrome.google.com" && path.startsWith("/webstore"))) return "store";
  if (SENSITIVE.sites.some((s) => within(host, s)) || SENSITIVE.labels.test(host)) return "sensitive";
  return null;
}

/** What a path segment shaped like a key or a one-time token is replaced by, as the extension masks a secret. */
export const PATH_MASK = "[masked]";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One run of a segment between dots and tildes: a key or a token by its shape (see `tokenSegment`). */
function tokenPart(part: string): boolean {
  if (UUID.test(part)) return false;
  // A JWT's parts are base64url JSON: its header always starts `eyJ` (`{"`).
  if (/^eyJ[A-Za-z0-9_-]{8,}={0,2}$/.test(part)) return true;
  if (/^[A-Fa-f0-9]{32,}$/.test(part)) return true;
  if (/^[A-Za-z0-9_-]{24,}={0,2}$/.test(part) && /[A-Z]/.test(part) && /[a-z]/.test(part) && /[0-9]/.test(part)) return true;
  if (/^[A-Za-z0-9]{32,}$/.test(part) && /[0-9]/.test(part) && /[A-Za-z]/.test(part)) return true;
  // A token after a prefix (`tok_…`, `reset-…`): each piece between `_` and `-` by the two shapes above that a word never has.
  return part.split(/[_-]/).some((q) => /^[A-Fa-f0-9]{32,}$/.test(q) || (/^[A-Za-z0-9]{32,}$/.test(q) && /[0-9]/.test(q) && /[A-Za-z]/.test(q)));
}

/**
 * Whether one path segment (percent-decoded) holds a key or a one-time token rather than a name: any of its runs between `.` and
 * `~` that is a JWT's part, 32 or more hex digits, 24 or more base64url characters with upper case, lower case and digits
 * together, or 32 or more letters and digits mixed, alone or after a prefix (`tok_…`). The whole segment is masked then. A word,
 * a slug (`late-parcels-2024`), a number, a file name (`report.2024.pdf`), a version (`v1.2.3`) or a UUID (an id) is kept.
 */
export function tokenSegment(segment: string): boolean {
  if (UUID.test(segment)) return false;
  return segment.split(/[.~]/).some(tokenPart);
}

/**
 * The page's path as the run reads it in its `Address:` line: every segment shaped like a key or a one-time token masked (a
 * password reset's or a sign-in link's token, a share link's secret), the rest as sent. The query and fragment never come.
 */
export function maskedPath(pathname: string): string {
  return pathname
    .split("/")
    .map((s) => {
      let d = s;
      try {
        d = decodeURIComponent(s);
      } catch {
        // a segment that isn't valid percent-encoding is read as written
      }
      return tokenSegment(d) ? PATH_MASK : s;
    })
    .join("/");
}
