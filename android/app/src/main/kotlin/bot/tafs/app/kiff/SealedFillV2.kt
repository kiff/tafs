package bot.tafs.app.kiff

import java.util.Base64

/**
 * Sealed fill v2's release, as the card makes it (docs/chrome.md, "Release v2 and the seal"; design: sealed fill, §3): every
 * check first, then one touch. The touch signs the release with the approval key, and in its success, before the signature, the
 * saved sign-in is opened ([SavedSignIns.open], unlocked by that same touch), sealed to the Chrome's checked encryption key for
 * this release only, and wiped. The signature covers each seal's digest, so no one carrying the release can change a seal.
 *
 * Off ([SealedRelease.ENABLED]) until planque, KIFF and the extension take release v2; nothing calls it outside its tests yet.
 */
object SealedFillV2 {
  /** A held v2 fill, as the card reads it: the block's fields, by part only, never a saved sign-in's id (design §1). */
  data class Fill(
    val chromeId: String,
    val op: String,
    val origin: String,
    val readId: String,
    val fields: List<SealedReleaseV2.Field>,
    /** The hold's end (unix ms). */
    val expiresAt: Long,
    /** KIFF's `browser_sha256`, only when it's the served block's own hash; null otherwise, and then nothing is signed. */
    val blockSha256: String? = null,
  )

  /** Why nothing is sealed or signed. All but [CLOSED] and [NOT_SIGNED_HERE] are known before any touch. */
  sealed interface Refusal {
    /** The hold names no op, read or well-formed fields. */
    data object Incomplete : Refusal

    /** Not the block KIFF's answer covers. */
    data object Block : Refusal

    /** Not a Chrome this phone paired. */
    data object Chrome : Refusal

    data object Expired : Refusal

    /** Not an exact https origin. */
    data object Origin : Refusal

    /** No live connection of this phone's own signature names the site. */
    data object NotConnected : Refusal

    /** A site tafs never fills on (banks, health, government). */
    data object Sensitive : Refusal

    /** No saved sign-in for exactly this origin, or the one picked isn't for it. */
    data object NoSavedSignIn : Refusal

    /** The Chrome's encryption key wasn't taken ([ChromeSealKey.check]). */
    data class SealKey(val why: ChromeSealKey.Refusal) : Refusal

    /** The saved sign-in couldn't be opened after the touch: locked, gone, or to save again after a new enrolment. */
    data class Closed(val why: SavedSignIns.Closed) : Refusal

    /** A value over the seal's bucket, or the seal or signature failed: nothing went. */
    data object NotSignedHere : Refusal
  }

  /** What the hold's answer carries: the release v2 body with its signature, and the seals beside it. */
  data class Released(
    val chromeId: String,
    val op: String,
    val origin: String,
    val readId: String,
    val fields: List<SealedReleaseV2.Field>,
    val nonce: String,
    val exp: Long,
    val sig: String,
    val seals: List<String>,
  )

  sealed interface Outcome {
    data class Done(val release: Released) : Outcome
    data class Refused(val why: Refusal) : Outcome
  }

  /**
   * Why [fill] can't be released with saved sign-in [savedId], or null: every check that needs no touch. The sites come from this
   * phone's own signed connections, the key from the pin, the saved sign-in from this phone's exact origin.
   */
  fun refusal(
    fill: Fill,
    pairedChromes: Set<String>,
    grants: List<Grant>,
    approvalKeyDER: ByteArray,
    now: Long,
    sealKey: ChromeSealKey.SealKey?,
    pin: ChromePins.Pin?,
    store: SavedSignIns,
    savedId: String?,
  ): Refusal? {
    if (fill.op.isEmpty() || fill.readId.isEmpty() || !SealedReleaseV2.shaped(fill.fields)) return Refusal.Incomplete
    if (fill.fields.any { it.sealSha256 != null }) return Refusal.Incomplete
    if (fill.blockSha256.isNullOrEmpty()) return Refusal.Block
    if (fill.chromeId.isEmpty() || fill.chromeId !in pairedChromes) return Refusal.Chrome
    if (now >= fill.expiresAt) return Refusal.Expired
    val exact = SavedOrigin.exact(fill.origin)?.takeIf { it == fill.origin } ?: return Refusal.Origin
    val host = SealedRelease.httpsHost(exact) ?: return Refusal.Origin
    val signed = grants.filter { it.connected && it.request.browser?.chrome == fill.chromeId }
      .mapNotNull { ChromePairing.signedSites(it, approvalKeyDER) }
    if (signed.none { sites -> sites.any { SealedRelease.within(host, it) } }) return Refusal.NotConnected
    if (ChromePairing.isSensitive(host)) return Refusal.Sensitive
    val key = sealKey ?: return Refusal.SealKey(ChromeSealKey.Refusal.NOT_A_KEY)
    val checked = ChromeSealKey.check(key, pin, fill.chromeId, fill.chromeId)
    if (checked is ChromeSealKey.Checked.Refused) return Refusal.SealKey(checked.why)
    if (savedId == null || store.matching(exact).none { it.id == savedId }) return Refusal.NoSavedSignIn
    return null
  }

  /**
   * The release for [fill] with saved sign-in [savedId]: [refusal] first, with no touch; then [sign] (the approval key's
   * `signCritical`, which never signs without the touch) asks for one. Only in its success, before the signature, the unlock for
   * this release's nonce is made, the values opened, sealed into this release and wiped; the signed bytes carry the seals'
   * digests. Nothing records the seal key's `created` in [ChromePins.took] yet, so `ChromeSealKey.check`'s refusal of an older seal
   * key from the same Chrome doesn't fire in the app: wiring it, with a test that a done release reports it, comes before
   * [SealedRelease.ENABLED] is turned on.
   */
  suspend fun release(
    fill: Fill,
    pairedChromes: Set<String>,
    grants: List<Grant>,
    approvalKeyDER: ByteArray,
    now: Long,
    sealKey: ChromeSealKey.SealKey?,
    pin: ChromePins.Pin?,
    store: SavedSignIns,
    savedId: String?,
    sign: suspend (built: () -> ByteArray) -> String,
    nonce: String = SealedRelease.newNonce(),
    clock: () -> Long = { now },
    ephemeral: (Int) -> java.security.KeyPair = { ChromeSeal.freshEphemeral() },
  ): Outcome {
    refusal(fill, pairedChromes, grants, approvalKeyDER, now, sealKey, pin, store, savedId)?.let { return Outcome.Refused(it) }
    val sealPub = (ChromeSealKey.check(sealKey!!, pin, fill.chromeId, fill.chromeId) as ChromeSealKey.Checked.Taken).sealPub
    val savedOrigin = fill.origin
    var exp = 0L
    var sealed: Pair<List<ByteArray>, List<SealedReleaseV2.Field>>? = null
    var closed: SavedSignIns.Closed? = null
    val der = try {
      sign {
        // The touch succeeded: the unlock is this release's, made here and nowhere else, and nothing waits before it's used.
        val unlock = SavedSignIns.ApprovalUnlock(nonce)
        exp = clock() + SealedRelease.VALID_MS
        val opened = when (val read = store.open(savedId!!, unlock)) {
          is SavedSignIns.Read.Values -> read.opened
          is SavedSignIns.Read.Refused -> {
            closed = read.why
            throw NotOpened()
          }
        }
        try {
          val values = fill.fields.map { if (it.part == "password") opened.password else opened.username }
          val made = SealedReleaseV2.sealBytes(
            fill.chromeId, fill.op, fill.origin, fill.readId, fill.fields, nonce, exp, savedOrigin, values, sealPub, ephemeral,
          ) ?: throw NotOpened()
          sealed = made
          SealedReleaseV2.signedBytes(fill.chromeId, fill.op, fill.origin, fill.readId, made.second, nonce, exp)
        } finally {
          opened.wipe()
        }
      }
    } catch (e: kotlinx.coroutines.CancellationException) {
      throw e
    } catch (e: Exception) {
      closed?.let { return Outcome.Refused(Refusal.Closed(it)) }
      // The prompt closed or the finger wasn't taken: the caller says so as for any approval.
      if (generateSequence<Throwable>(e) { it.cause }.none { it is NotOpened }) throw e
      return Outcome.Refused(Refusal.NotSignedHere)
    }
    val made = sealed ?: return Outcome.Refused(Refusal.NotSignedHere)
    val sig = ChromePairing.rawSignature(Base64.getMimeDecoder().decode(der)) ?: return Outcome.Refused(Refusal.NotSignedHere)
    return Outcome.Done(
      Released(fill.chromeId, fill.op, fill.origin, fill.readId, made.second, nonce, exp, sig, made.first.map { ChromePairing.base64Url(it) }),
    )
  }

  /** Thrown inside the touch's success when nothing may be signed: no signature is made. */
  private class NotOpened : IllegalStateException()
}
