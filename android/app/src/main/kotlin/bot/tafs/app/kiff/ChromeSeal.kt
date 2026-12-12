package bot.tafs.app.kiff

import java.math.BigInteger
import java.security.AlgorithmParameters
import java.security.KeyFactory
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.MessageDigest
import java.security.PrivateKey
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.spec.ECPoint
import java.security.spec.ECPublicKeySpec
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * The sealed fill's seal (docs/chrome.md, "Release v2 and the seal"; vectors/chrome-seal.json): one value sealed to the paired
 * extension's own encryption key for one field of one release, so only that extension opens it and nothing between keeps it.
 *
 * RFC 9180 HPKE in base mode, DHKEM(P-256, HKDF-SHA256), HKDF-SHA256, AES-128-GCM, info `tafs-chrome/seal/v1`, single shot. A
 * seal is enc (65 bytes) then ciphertext and tag (256 + 16): the value is padded to one 256-byte bucket, so its length doesn't
 * show. Every seal takes a fresh ephemeral key ([freshEphemeral]): two seals under one key share an AES-GCM key and nonce.
 * Its AAD ([aad]) binds the release's seal context, the saved detail's origin, the field, the part and the field's place.
 *
 * Built and off: nothing calls it outside its tests until the sealed fill's switch is on.
 */
object ChromeSeal {
  const val INFO = "tafs-chrome/seal/v1"

  /** The padded plaintext: 2 bytes of length, the value, zeros. */
  const val BUCKET = 256

  /** The longest value, in UTF-8 bytes, that fits the bucket. */
  const val LONGEST = BUCKET - 2

  const val ENC_BYTES = 65
  const val SEAL_BYTES = ENC_BYTES + BUCKET + 16

  private val EMPTY = ByteArray(0)
  private val VERSION = "HPKE-v1".toByteArray(Charsets.US_ASCII)

  /** DHKEM(P-256, HKDF-SHA256) is KEM id 0x0010. */
  private val KEM_SUITE = "KEM".toByteArray(Charsets.US_ASCII) + byteArrayOf(0x00, 0x10)

  /** KEM 0x0010, KDF 0x0001 (HKDF-SHA256), AEAD 0x0001 (AES-128-GCM). */
  private val HPKE_SUITE = "HPKE".toByteArray(Charsets.US_ASCII) + byteArrayOf(0x00, 0x10, 0x00, 0x01, 0x00, 0x01)

  private val p256: ECParameterSpec by lazy {
    AlgorithmParameters.getInstance("EC").apply { init(ECGenParameterSpec("secp256r1")) }.getParameterSpec(ECParameterSpec::class.java)
  }

  /** The value as the seal carries it: its UTF-8 length in 2 bytes big-endian, the value, zeros to [BUCKET]; null over [LONGEST]. */
  fun pad(value: String): ByteArray? {
    val bytes = value.toByteArray(Charsets.UTF_8)
    return try { padBytes(bytes) } finally { bytes.fill(0) }
  }

  /** As [pad], for a value already in UTF-8 bytes (a saved sign-in's, which the caller wipes); null over [LONGEST]. */
  fun padBytes(bytes: ByteArray): ByteArray? {
    if (bytes.size > LONGEST) return null
    val out = ByteArray(BUCKET)
    out[0] = (bytes.size ushr 8).toByte()
    out[1] = bytes.size.toByte()
    bytes.copyInto(out, 2)
    return out
  }

  /**
   * The seal's AAD: each of the release's seal context bytes, the saved detail's origin, the field's ref and its part comes
   * after its length (4 bytes big-endian), then the field's place in the release (one byte).
   */
  fun aad(contextBytes: ByteArray, savedOrigin: String, fieldRef: String, part: String, index: Int): ByteArray {
    require(index in 0..255)
    return listOf(contextBytes, savedOrigin.toByteArray(Charsets.UTF_8), fieldRef.toByteArray(Charsets.UTF_8), part.toByteArray(Charsets.UTF_8))
      .fold(EMPTY) { acc, b -> acc + i2osp(b.size, 4) + b } + byteArrayOf(index.toByte())
  }

  /** A P-256 public key from its 65 uncompressed bytes (0x04, x, y), only when the point is on the curve; null otherwise. */
  fun publicKey(raw: ByteArray): ECPublicKey? {
    if (raw.size != ENC_BYTES || raw[0] != 0x04.toByte()) return null
    val x = BigInteger(1, raw.copyOfRange(1, 33))
    val y = BigInteger(1, raw.copyOfRange(33, 65))
    if (!onCurve(x, y)) return null
    return runCatching { KeyFactory.getInstance("EC").generatePublic(ECPublicKeySpec(ECPoint(x, y), p256)) as ECPublicKey }.getOrNull()
  }

  /** The 65 uncompressed bytes of a P-256 public key. */
  fun raw(key: ECPublicKey): ByteArray = byteArrayOf(0x04) + fixed(key.w.affineX) + fixed(key.w.affineY)

  /** A new ephemeral key pair, for one seal only. */
  fun freshEphemeral(): KeyPair = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()

  /**
   * [plaintext] (a [pad]ded value, exactly [BUCKET] bytes) sealed to [recipient] (the extension's 65-byte encryption key) under
   * [aad]; null when the key isn't a P-256 point or the plaintext isn't one bucket, so no value's length ever shows.
   * [ephemeral] is the seal's own key pair, fresh unless a test fixes it.
   */
  fun seal(recipient: ByteArray, aad: ByteArray, plaintext: ByteArray, ephemeral: KeyPair = freshEphemeral()): ByteArray? =
    if (plaintext.size != BUCKET) null else sealWith(INFO.toByteArray(Charsets.UTF_8), recipient, aad, plaintext, ephemeral)

  internal fun sealWith(info: ByteArray, recipient: ByteArray, aad: ByteArray, plaintext: ByteArray, ephemeral: KeyPair): ByteArray? {
    val pkR = publicKey(recipient) ?: return null
    val enc = raw(ephemeral.public as ECPublicKey)
    val dh = dh(ephemeral.private, pkR)
    val shared = sharedSecret(dh, enc + recipient)
    val (key, nonce) = keySchedule(shared, info)
    return try {
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, nonce))
      cipher.updateAAD(aad)
      enc + cipher.doFinal(plaintext)
    } finally {
      dh.fill(0)
      shared.fill(0)
      key.fill(0)
    }
  }

  /** A seal's digest as the release signs it: SHA-256 of all its bytes, base64url without padding. */
  fun digest(seal: ByteArray): String = ChromePairing.base64Url(MessageDigest.getInstance("SHA-256").digest(seal))

  internal fun dh(private: PrivateKey, public: ECPublicKey): ByteArray =
    KeyAgreement.getInstance("ECDH").run {
      init(private)
      doPhase(public, true)
      generateSecret()
    }

  /** DHKEM's ExtractAndExpand: the shared secret from the Diffie-Hellman output and the KEM context (enc, then the recipient's key). */
  internal fun sharedSecret(dh: ByteArray, kemContext: ByteArray): ByteArray =
    labeledExpand(KEM_SUITE, labeledExtract(KEM_SUITE, EMPTY, "eae_prk", dh), "shared_secret", kemContext, 32)

  /** The base mode's key schedule: the AES-128 key and the base nonce (sequence 0's nonce). */
  internal fun keySchedule(shared: ByteArray, info: ByteArray): Pair<ByteArray, ByteArray> {
    val context = byteArrayOf(0) + labeledExtract(HPKE_SUITE, EMPTY, "psk_id_hash", EMPTY) + labeledExtract(HPKE_SUITE, EMPTY, "info_hash", info)
    val secret = labeledExtract(HPKE_SUITE, shared, "secret", EMPTY)
    return try {
      labeledExpand(HPKE_SUITE, secret, "key", context, 16) to labeledExpand(HPKE_SUITE, secret, "base_nonce", context, 12)
    } finally {
      secret.fill(0)
    }
  }

  internal fun kemExtract(label: String, ikm: ByteArray): ByteArray = labeledExtract(KEM_SUITE, EMPTY, label, ikm)

  internal fun kemExpand(prk: ByteArray, label: String, info: ByteArray, length: Int): ByteArray = labeledExpand(KEM_SUITE, prk, label, info, length)

  private fun labeledExtract(suite: ByteArray, salt: ByteArray, label: String, ikm: ByteArray): ByteArray =
    extract(salt, VERSION + suite + label.toByteArray(Charsets.US_ASCII) + ikm)

  private fun labeledExpand(suite: ByteArray, prk: ByteArray, label: String, info: ByteArray, length: Int): ByteArray =
    expand(prk, i2osp(length, 2) + VERSION + suite + label.toByteArray(Charsets.US_ASCII) + info, length)

  /** HKDF-Extract (RFC 5869); an empty salt is HashLen zeros, which HMAC reads the same as no key. */
  private fun extract(salt: ByteArray, ikm: ByteArray): ByteArray =
    hmac(if (salt.isEmpty()) ByteArray(32) else salt, ikm)

  /** HKDF-Expand (RFC 5869), at most 255 blocks. */
  private fun expand(prk: ByteArray, info: ByteArray, length: Int): ByteArray {
    require(length in 1..255 * 32)
    val out = ByteArray(length)
    var block = EMPTY
    var done = 0
    var counter = 1
    while (done < length) {
      block = hmac(prk, block + info + byteArrayOf(counter.toByte()))
      val take = minOf(block.size, length - done)
      block.copyInto(out, done, 0, take)
      done += take
      counter++
    }
    return out
  }

  private fun hmac(key: ByteArray, data: ByteArray): ByteArray =
    Mac.getInstance("HmacSHA256").run {
      init(SecretKeySpec(key, "HmacSHA256"))
      doFinal(data)
    }

  private fun i2osp(value: Int, length: Int): ByteArray = ByteArray(length) { i -> (value ushr (8 * (length - 1 - i))).toByte() }

  private fun fixed(n: BigInteger): ByteArray {
    val b = n.toByteArray()
    return when {
      b.size == 32 -> b
      b.size > 32 -> b.copyOfRange(b.size - 32, b.size)
      else -> ByteArray(32 - b.size) + b
    }
  }

  private fun onCurve(x: BigInteger, y: BigInteger): Boolean {
    val field = (p256.curve.field as java.security.spec.ECFieldFp).p
    if (x.signum() < 0 || y.signum() < 0 || x >= field || y >= field) return false
    val left = y.modPow(BigInteger.valueOf(2), field)
    val right = x.modPow(BigInteger.valueOf(3), field).add(p256.curve.a.multiply(x)).add(p256.curve.b).mod(field)
    return left == right
  }
}
