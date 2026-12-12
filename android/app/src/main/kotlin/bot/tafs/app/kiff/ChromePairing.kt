package bot.tafs.app.kiff

import bot.tafs.app.model.Words
import bot.tafs.app.signing.SignerException
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject

/**
 * The phone's side of pairing a Chrome (docs/chrome.md, "Pairing"), as iOS's `ChromePairing`: the code it shows, the check
 * of the extension's proof, and the confirmation it signs. The code's last six characters are a secret this phone makes
 * and never sends: the extension proves its key under it, and this phone proves its own key under it, so planque, which
 * relays both, can't put another key on either side. Nothing here asks for the fingerprint: the approval key signs the
 * bytes this builds, behind its own prompt. The shared vectors (vectors/chrome-pairing.json) hold it to the extension and iOS.
 */
object ChromePairing {
  /** The code's characters: no 0, 1, I, L, O or U. */
  const val ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ"
  /** 17 characters of 30, about 83 bits: planque keeps the extension's proof under it, so it must not be guessable offline. */
  const val SECRET_LENGTH = 17

  const val PAIR_LABEL = "tafs-chrome/pair/v1"
  const val EXTENSION_PROOF_LABEL = "tafs-chrome/ext/v1"

  /** The extension's proof that it checks one fingerprint for the pairing and its KIFF device (`one_touch`). */
  const val ONE_TOUCH_PROOF_LABEL = "tafs-chrome/ext-one-touch/v1"
  const val PHONE_PROOF_LABEL = "tafs-chrome/phone/v1"

  /** What the phone signs when the owner approves a browser grant: its sites, and each sensitive site allowed by name. */
  const val SITES_LABEL = "tafs-chrome/sites/v1"

  /**
   * The label of the statement a phone signs for a grant on a paired Chrome with no site list, whose Card limits it (docs/chrome.md
   * "Crypto", v2): `{chrome_id, grant, scope, sites: [{site, acts}]}`, the Card's named sites and the kinds of write each takes.
   * A Chrome that knows only v1 checks it as v1 and refuses: that's the fail-closed edge.
   */
  const val SITES_V2_LABEL = "tafs-chrome/sites/v2"

  /** The scope a v2 statement names for a grant with no site list. */
  const val SCOPE_FULL = "full"

  /** The kinds of write a named site takes, told apart by markup alone (a file field, a password field, every other write). */
  val ACTS: List<String> = listOf("sign_in", "submit", "upload")
  const val SENSITIVE_LABEL = "tafs-chrome/sensitive/v1"

  /** A name the owner gives a Chrome is at most this long. */
  const val NAME_MAX = 40

  private val random = SecureRandom()

  /** A new secret, from the system's secure random source. */
  fun newSecret(): String = String(CharArray(SECRET_LENGTH) { ALPHABET[random.nextInt(ALPHABET.length)] })

  /**
   * The code as the phone shows it: the lookup planque gave, then the secret in groups of four ("K7QF-29XM-DPQR-STVW-XYZ2-3"),
   * as iOS shows it. The extension takes it with or without the dashes.
   */
  fun code(lookup: String, secret: String): String = (listOf(lookup) + secret.chunked(4)).joinToString("-")

  /** HMAC-SHA256 under the secret, over label ‖ 0x00 ‖ data. */
  fun hmac(secret: String, label: String, data: ByteArray): ByteArray =
    Mac.getInstance("HmacSHA256").run {
      init(SecretKeySpec(secret.toByteArray(Charsets.UTF_8), "HmacSHA256"))
      update(label.toByteArray(Charsets.UTF_8))
      update(0)
      doFinal(data)
    }

  /**
   * Whether [proof] is the extension's proof of [key] (its SPKI DER) and [kiffOffer] (its KIFF device's `kiff.pair.v1` offer, as
   * its text; empty when it sent none) under our secret: HMAC(secret, ext label ‖ key ‖ kiff_offer). A wrong one means another
   * extension used the code's lookup, or planque swapped a key: nothing is paired.
   */
  fun extensionProofHolds(secret: String, key: ByteArray, proof: String, kiffOffer: String = ""): Boolean {
    val given = base64UrlDecoded(proof) ?: return false
    return MessageDigest.isEqual(given, hmac(secret, EXTENSION_PROOF_LABEL, key + kiffOffer.toByteArray(Charsets.UTF_8)))
  }

  /**
   * Whether the extension's `one_touch` flag is its own: the same HMAC as [extensionProofHolds], under its own label, so only
   * someone with the code's secret could add it. Only then does the phone sign the pairing and its KIFF device as one.
   */
  fun oneTouchProofHolds(secret: String, key: ByteArray, proof: String, kiffOffer: String = ""): Boolean {
    val given = base64UrlDecoded(proof) ?: return false
    return MessageDigest.isEqual(given, hmac(secret, ONE_TOUCH_PROOF_LABEL, key + kiffOffer.toByteArray(Charsets.UTF_8)))
  }

  /** The SHA-256 of the extension's SPKI DER, in lowercase hex, as the signed body names it. */
  fun chromeKeyHash(key: ByteArray): String = sha256(key).joinToString("") { "%02x".format(it) }

  /** This phone's proof of its key and the extension's under the secret: HMAC(secret, phone label ‖ phone key ‖ sha256(chrome key)). */
  fun phoneProof(secret: String, phoneKey: ByteArray, chromeKey: ByteArray): String =
    base64Url(hmac(secret, PHONE_PROOF_LABEL, phoneKey + sha256(chromeKey)))

  /** What the phone signs to confirm the pairing, and sends with its signature. */
  data class Confirmation(
    val chromeKeySha256: String,
    val name: String,
    val phoneKey: String,
    val phoneProof: String,
    /**
     * A re-pairing's carried connections (docs/chrome.md "Your Chrome" 1): each grant that moves to this Chrome and its sites,
     * read from the old Chrome's signed copy, in the order the phone writes them. Empty for a first pairing, and then not in
     * the signed body at all, so a first pairing's bytes are as they always were.
     */
    val carried: List<Carried> = emptyList(),
  )

  /** One connection a re-pairing carries: its grant and its sites, as signed. */
  data class Carried(val grant: String, val sites: List<String>)

  fun confirmation(secret: String, chromeKey: ByteArray, name: String, phoneKey: ByteArray): Confirmation =
    Confirmation(chromeKeyHash(chromeKey), name, base64Url(phoneKey), phoneProof(secret, phoneKey, chromeKey))

  /**
   * The bytes the phone signs for [c] of pairing [pairing]: label ‖ 0x00 ‖ JCS of
   * `{pairing, chrome_key_sha256, name, phone_key, phone_proof}`, and `carried: [{grant, sites}]` when a re-pairing carries
   * connections, as the extension rebuilds it (`checkConfirmation`).
   */
  fun signedBytes(pairing: String, c: Confirmation): ByteArray {
    val body = buildJsonObject {
      put("pairing", JsonPrimitive(pairing))
      put("chrome_key_sha256", JsonPrimitive(c.chromeKeySha256))
      put("name", JsonPrimitive(c.name))
      put("phone_key", JsonPrimitive(c.phoneKey))
      put("phone_proof", JsonPrimitive(c.phoneProof))
      if (c.carried.isNotEmpty()) {
        put("carried", kotlinx.serialization.json.JsonArray(c.carried.map { e ->
          buildJsonObject {
            put("grant", JsonPrimitive(e.grant))
            put("sites", kotlinx.serialization.json.JsonArray(e.sites.map { JsonPrimitive(it) }))
          }
        }))
      }
    }
    return PAIR_LABEL.toByteArray(Charsets.UTF_8) + byteArrayOf(0) + Jcs.canonical(body).toByteArray(Charsets.UTF_8)
  }

  /**
   * The bytes the phone signs for a browser grant's sites on one paired Chrome: label ‖ 0x00 ‖ JCS of
   * `{chrome_id, grant, sites}`. The extension runs a step only on sites inside them (`protocol.checkSites`).
   */
  fun sitesBytes(chromeId: String, grant: String, sites: List<String>): ByteArray = labelled(
    SITES_LABEL,
    buildJsonObject {
      put("chrome_id", JsonPrimitive(chromeId))
      put("grant", JsonPrimitive(grant))
      put("sites", JsonArray(sites.map { JsonPrimitive(it) }))
    },
  )

  /** One of a v2 grant's named sites, with the kinds of write it takes there ([ACTS]); none names it to read only (mail, health). */
  data class NamedSite(val site: String, val acts: List<String>)

  /**
   * The bytes a phone signs for a v2 grant: label ‖ 0x00 ‖ JCS of `{chrome_id, grant, scope, sites}`, `sites` sorted by site, each
   * once, with its acts sorted, unique and only [ACTS], or none for a site named to read only. Null for anything else, so nothing is
   * signed over a list the extension and planque would read another way; an empty `sites` is a job that only reads.
   */
  fun sitesV2Bytes(chromeId: String, grant: String, scope: String, sites: List<NamedSite>): ByteArray? {
    if (scope != SCOPE_FULL || chromeId.isEmpty() || grant.isEmpty()) return null
    if (sites.map { it.site }.toSet().size != sites.size) return null
    if (sites.any { it.site.isEmpty() || it.acts.toSet().size != it.acts.size || !ACTS.containsAll(it.acts) }) return null
    val sorted = sites.sortedBy { it.site }.map { n -> n.site to n.acts.sorted() }
    return labelled(
      SITES_V2_LABEL,
      buildJsonObject {
        put("chrome_id", JsonPrimitive(chromeId))
        put("grant", JsonPrimitive(grant))
        put("scope", JsonPrimitive(scope))
        put("sites", JsonArray(sorted.map { (site, acts) -> buildJsonObject { put("acts", JsonArray(acts.map { JsonPrimitive(it) })); put("site", JsonPrimitive(site)) } }))
      },
    )
  }

  /**
   * The v2 signature `chrome_sites_sig` carries when the owner approves a grant planque offered with no site list
   * (`chrome_scope_offered: "full"`), or adds a named site at a hold: [sign] signs [sitesV2Bytes] with the approval key, behind
   * that approval's fingerprint, and the answer goes as raw r‖s. Refused for a grant that isn't on the owner's Chrome or a list
   * [sitesV2Bytes] won't sign.
   */
  suspend fun sitesV2Signature(browser: GrantBrowser?, grant: String, sites: List<NamedSite>, sign: suspend (built: () -> ByteArray) -> String): String {
    if (browser?.driver != GrantBrowser.EXTENSION) throw PlanqueError.DigestMismatch
    val chrome = browser.chrome?.takeIf { it.isNotEmpty() } ?: throw PlanqueError.DigestMismatch
    val bytes = sitesV2Bytes(chrome, grant, SCOPE_FULL, sites) ?: throw PlanqueError.DigestMismatch
    val der = sign { bytes }
    return rawSignature(Base64.getMimeDecoder().decode(der)) ?: throw SignerException(Words.Approval.keyCouldNotSign)
  }

  /**
   * The bytes the phone signs to allow one sensitive site for one grant on one paired Chrome: label ‖ 0x00 ‖ JCS of
   * `{chrome_id, grant, site}`. Without it, the extension never opens that site (`protocol.checkAllowances`).
   */
  fun sensitiveBytes(chromeId: String, grant: String, site: String): ByteArray = labelled(
    SENSITIVE_LABEL,
    buildJsonObject {
      put("chrome_id", JsonPrimitive(chromeId))
      put("grant", JsonPrimitive(grant))
      put("site", JsonPrimitive(site))
    },
  )

  /**
   * The signature `chrome_sites_sig` carries when the owner approves a grant that uses their own Chrome, as iOS's
   * `ChromePairing.sitesSignature`: [sign] signs the bytes of `{chrome_id, grant, sites}` with the approval key, behind the
   * fingerprint of that approval, and the answer goes as raw r‖s. Null for a grant that doesn't use the owner's Chrome.
   * Refused when the grant names no Chrome or no sites: nothing is signed over an open list, and planque never approves such a grant.
   */
  suspend fun sitesSignature(browser: GrantBrowser?, grant: String, sign: suspend (built: () -> ByteArray) -> String): String? {
    if (browser?.driver != GrantBrowser.EXTENSION) return null
    val chrome = browser.chrome?.takeIf { it.isNotEmpty() } ?: throw PlanqueError.DigestMismatch
    val sites = browser.sites?.takeIf { it.isNotEmpty() } ?: throw PlanqueError.DigestMismatch
    val der = sign { sitesBytes(chrome, grant, sites) }
    return rawSignature(Base64.getMimeDecoder().decode(der)) ?: throw SignerException(Words.Approval.keyCouldNotSign)
  }

  /**
   * The sites [grant] may move to another Chrome with ("Your Chrome" 2), as iOS's `ChromeSwitch.signedSites`: the ones this
   * phone signed for it on the Chrome it uses now, checked with [approvalKeyDER] (its approval key), never planque's list as
   * given. Null when its signature doesn't hold: a list planque widened, another Chrome's or another grant's signature, or a
   * connection carried here from an earlier Chrome, which has none of its own. The phone never signs sites it didn't sign.
   */
  fun signedSites(grant: Grant, approvalKeyDER: ByteArray): List<String>? {
    val b = grant.request.browser ?: return null
    if (b.driver != GrantBrowser.EXTENSION) return null
    val chrome = b.chrome?.takeIf { it.isNotEmpty() } ?: return null
    val sites = b.sites?.takeIf { it.isNotEmpty() && it.size <= 100 } ?: return null
    val sig = grant.chromeSitesSig?.takeIf { it.isNotEmpty() } ?: return null
    return sites.takeIf { verifiesRaw(approvalKeyDER, sitesBytes(chrome, grant.id, sites), sig) }
  }

  private fun labelled(label: String, body: JsonObject): ByteArray =
    label.toByteArray(Charsets.UTF_8) + byteArrayOf(0) + Jcs.canonical(body).toByteArray(Charsets.UTF_8)

  /**
   * The sites the extension blocks unless the phone allows them one by one (`chrome/src/sites.js` `SENSITIVE`,
   * vectors/chrome-sensitive.json): each a site and its subdomains. The approval card marks a grant's sensitive sites from
   * this, and signs an allowance only for one the owner ticked.
   */
  val SENSITIVE_SITES: List<String> = listOf(
    "1password.com", "lastpass.com", "bitwarden.com", "dashlane.com", "keepersecurity.com", "nordpass.com", "pass.proton.me",
    "coinbase.com", "binance.com", "kraken.com", "metamask.io", "blockchain.com", "crypto.com", "ledger.com", "bitstamp.net",
    "paypal.com", "wise.com", "revolut.com", "n26.com", "venmo.com", "cash.app", "klarna.com", "payoneer.com",
    "stripe.com", "paddle.com", "adyen.com", "squareup.com", "braintreegateway.com", "gocardless.com",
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
    "pornhub.com", "xvideos.com", "xnxx.com", "xhamster.com", "onlyfans.com", "chaturbate.com", "stripchat.com", "youporn.com",
    "thepiratebay.org", "1337x.to", "rarbg.to", "yts.mx", "fitgirl-repacks.site", "z-lib.org", "libgen.is", "nyaa.si",
  )

  /** A host with one of these labels names a bank or adult content. The extension's own pattern. */
  const val SENSITIVE_LABELS =
    "(^|[.-])(bank|banking|banque|bancaire|banca|banco|bancario|sparkasse|volksbank|bausparkasse|credit-?union|porn|xxx)([.-]|$)"

  private val sensitiveLabels = Regex(SENSITIVE_LABELS)

  /**
   * Whether the extension treats [host] as sensitive, read as its `hostOf` reads a host: lower case, an ideographic full stop
   * as a dot, and no trailing dot. So the card marks exactly the sites the extension blocks.
   */
  fun isSensitive(host: String): Boolean {
    val h = host.lowercase().replace(Regex("[。．｡]"), ".").removeSuffix(".")
    return SENSITIVE_SITES.any { h == it || h.endsWith(".$it") } || sensitiveLabels.containsMatchIn(h)
  }

  /**
   * A signature as the contract sends it: raw r‖s (IEEE P1363, 64 bytes), base64url without padding, from the DER the
   * Android Keystore gives (`SHA256withECDSA`). Null for anything that isn't a P-256 ECDSA signature in DER.
   */
  fun rawSignature(der: ByteArray): String? {
    // SEQUENCE { INTEGER r, INTEGER s }, each at most 33 bytes (a leading zero keeps it positive).
    if (der.size < 8 || der[0] != 0x30.toByte()) return null
    var i = 1
    val seqLen = der[i++].toInt() and 0xff
    if (seqLen and 0x80 != 0 || 2 + seqLen != der.size) return null
    fun integer(): ByteArray? {
      if (i + 2 > der.size || der[i++] != 0x02.toByte()) return null
      val len = der[i++].toInt() and 0xff
      if (len == 0 || len > 33 || i + len > der.size) return null
      val v = der.copyOfRange(i, i + len)
      i += len
      val trimmed = v.dropWhile { it == 0.toByte() }.toByteArray()
      if (trimmed.size > 32) return null
      return ByteArray(32 - trimmed.size) + trimmed
    }
    val r = integer() ?: return null
    val s = integer() ?: return null
    if (i != der.size) return null
    return base64Url(r + s)
  }

  /** [raw] r‖s (64 bytes, base64url) as the DER `SHA256withECDSA` verifies; null when it isn't 64 bytes. */
  fun derSignature(raw: String): ByteArray? {
    val b = base64UrlDecoded(raw)?.takeIf { it.size == 64 } ?: return null
    fun integer(v: ByteArray): ByteArray {
      val trimmed = v.dropWhile { it == 0.toByte() }.toByteArray()
      val t = if (trimmed.isEmpty()) byteArrayOf(0) else trimmed
      val body = if (t[0].toInt() and 0x80 != 0) byteArrayOf(0) + t else t
      return byteArrayOf(0x02, body.size.toByte()) + body
    }
    val seq = integer(b.copyOfRange(0, 32)) + integer(b.copyOfRange(32, 64))
    return byteArrayOf(0x30, seq.size.toByte()) + seq
  }

  /** Whether [raw] (r‖s, base64url) is the key [publicKeyDER]'s P-256 signature of [message]. Anything malformed is false. */
  fun verifiesRaw(publicKeyDER: ByteArray, message: ByteArray, raw: String): Boolean = runCatching {
    val der = derSignature(raw) ?: return false
    val key = java.security.KeyFactory.getInstance("EC").generatePublic(java.security.spec.X509EncodedKeySpec(publicKeyDER))
    java.security.Signature.getInstance("SHA256withECDSA").run { initVerify(key); update(message); verify(der) }
  }.getOrDefault(false)

  /**
   * What a re-pairing carries from [old] (docs/chrome.md "Your Chrome" 1): of the live connections planque lists on it
   * (`connections`, planque's rule, never the app's), each whose sites this phone signed for it, read from the phone's own
   * signature (`chrome_sites_sig`) and checked here with [approvalKeyDER], never from planque's word. One whose signature doesn't
   * hold, or that has none (one carried before), isn't carried: it ends with the old Chrome. At most the extension's limits
   * (50 connections, 100 sites each).
   */
  fun carriedFrom(old: Chrome, grants: List<Grant>, approvalKeyDER: ByteArray): List<Carried> {
    val live = old.connections.orEmpty().map { it.grant }.toSet()
    // A connection carried here before has no signature of its own: the pairing that carried it vouches for it, once that
    // pairing holds under this phone's own key (planque#373, "Your Chrome" 1).
    val vouched = old.pairedWith?.takeIf { pairingVouches(it, approvalKeyDER) }?.body?.carried.orEmpty()
    return grants.mapNotNull { g ->
      val b = g.request.browser
      val sites = b?.sites.orEmpty()
      val sig = g.chromeSitesSig
      when {
        g.id !in live || b?.driver != GrantBrowser.EXTENSION || b.chrome != old.id -> null
        sites.isEmpty() || sites.size > 100 -> null
        !sig.isNullOrEmpty() -> Carried(g.id, sites).takeIf { verifiesRaw(approvalKeyDER, sitesBytes(old.id, g.id, sites), sig) }
        // Carried before: only with exactly the sites that pairing named for it.
        g.chromeSitesCarried == old.id && vouched.any { it.grant == g.id && it.sites == sites } -> Carried(g.id, sites)
        else -> null
      }
    }.take(50)
  }

  /**
   * Whether [pw], a pairing planque kept on a Chrome (`paired_with`), is one this phone signed: its `phone_key` is this phone's
   * approval key ([approvalKeyDER]), and its signature holds over the extension's pairing bytes, alone (`tafs-chrome/pair/v1`)
   * or, for a one-touch pairing, in `kiff.requests.v1` beside KIFF's request (never beside itself). False for anything else.
   */
  fun pairingVouches(pw: ChromePairedWith, approvalKeyDER: ByteArray): Boolean = runCatching {
    val body = pw.body
    if (approvalKeyDER.isEmpty() || body.phoneKey != base64Url(approvalKeyDER)) return false
    val confirmation = Confirmation(
      chromeKeySha256 = body.chromeKeySha256, name = body.name, phoneKey = body.phoneKey, phoneProof = body.phoneProof,
      carried = body.carried.map { Carried(it.grant, it.sites) },
    )
    val bytes = signedBytes(body.pairing, confirmation)
    val together = listOf(pw.tenant, pw.signedAt, pw.kiffRequestSha256)
    val message = when {
      together.all { it.isNullOrEmpty() } -> bytes
      together.any { it.isNullOrEmpty() } -> return false
      else -> {
        val pairHash = KiffClient.messageHash(bytes)
        if (pw.kiffRequestSha256 == pairHash) return false
        KiffClient.requestsMessage(pw.tenant!!, pw.signedAt!!, pairHash, pw.kiffRequestSha256!!)
      }
    }
    verifiesRaw(approvalKeyDER, message, pw.phoneSig)
  }.getOrDefault(false)

  /**
   * What the pick starts on, as iOS's `ChromeReplace.preselect`: the paired Chrome whose profile id is the offer's; else the one
   * paired Chrome on the same browser and system, whatever its id: a reinstalled extension has a new one (docs/chrome.md, "Your
   * Chrome" 1), and one from before ids has none. None otherwise ("a new Chrome"), never a guess between two.
   */
  fun replacedBy(offer: ChromeOffer, chromes: List<Chrome>): Chrome? {
    if (offer.profileId.isNotEmpty()) chromes.firstOrNull { it.profileId == offer.profileId }?.let { return it }
    val alike = chromes.filter { offer.browser.isNotEmpty() && it.browser == offer.browser && offer.os.isNotEmpty() && it.os == offer.os }
    return alike.singleOrNull()
  }

  /** A name for the Chrome: the owner's, trimmed, at most [NAME_MAX] characters; the browser's own words when they gave none. */
  fun name(typed: String, browser: String): String = typed.trim().ifEmpty { browser }.take(NAME_MAX)

  fun base64Url(data: ByteArray): String = Base64.getUrlEncoder().withoutPadding().encodeToString(data)

  /** Base64url without padding only; null for anything else. */
  fun base64UrlDecoded(text: String): ByteArray? {
    if (text.any { !(it in 'A'..'Z' || it in 'a'..'z' || it in '0'..'9' || it == '-' || it == '_') }) return null
    return runCatching { Base64.getUrlDecoder().decode(text) }.getOrNull()
  }

  private fun sha256(data: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").digest(data)
}
