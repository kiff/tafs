package bot.tafs.app

import bot.tafs.app.kiff.ChromeSeal
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.SealedReleaseV2
import bot.tafs.app.kiff.SealedReleaseV2.Field
import java.io.File
import java.math.BigInteger
import java.security.AlgorithmParameters
import java.security.KeyFactory
import java.security.KeyPair
import java.security.PrivateKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.spec.ECPrivateKeySpec
import java.util.Base64
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * The sealed fill's seal on the phone (docs/chrome.md, "Release v2 and the seal"), byte for byte against the shared vectors the
 * extension checks itself with (vectors/chrome-seal.json, vectors/chrome-release.json `v2`), and against RFC 9180's own A.3.1.
 * The vectors' ephemeral keys come from their seeds (RFC 9180 DeriveKeyPair, here in the test); the app makes a fresh one for
 * every seal. The opener here plays the extension's part with the vector's test key: the app never opens a seal.
 */
class ChromeSealTest {
  private fun repoJson(path: String): JsonObject = KiffClient.json.parseToJsonElement(File("../../$path").readText()).jsonObject
  private val sealV = repoJson("vectors/chrome-seal.json")
  private val releaseV = repoJson("vectors/chrome-release.json")["v2"]!!.jsonObject

  private fun JsonObject.s(k: String) = this[k]!!.jsonPrimitive.content
  private fun hex(s: String): ByteArray = ByteArray(s.length / 2) { s.substring(2 * it, 2 * it + 2).toInt(16).toByte() }
  private fun b64u(s: String): ByteArray = Base64.getUrlDecoder().decode(s)

  private val p256: ECParameterSpec =
    AlgorithmParameters.getInstance("EC").apply { init(ECGenParameterSpec("secp256r1")) }.getParameterSpec(ECParameterSpec::class.java)
  private val n: BigInteger = p256.order
  private val p: BigInteger = (p256.curve.field as java.security.spec.ECFieldFp).p

  // P-256 in affine coordinates, for DeriveKeyPair's public key only (a test needs the vector's exact ephemeral keys).
  private fun add(a: Pair<BigInteger, BigInteger>?, b: Pair<BigInteger, BigInteger>?): Pair<BigInteger, BigInteger>? {
    if (a == null) return b
    if (b == null) return a
    if (a.first == b.first && a.second.add(b.second).mod(p).signum() == 0) return null
    val l = if (a == b) {
      a.first.pow(2).multiply(BigInteger.valueOf(3)).add(p256.curve.a).multiply(a.second.shiftLeft(1).modInverse(p)).mod(p)
    } else {
      b.second.subtract(a.second).multiply(b.first.subtract(a.first).modInverse(p)).mod(p)
    }
    val x = l.pow(2).subtract(a.first).subtract(b.first).mod(p)
    return x to l.multiply(a.first.subtract(x)).subtract(a.second).mod(p)
  }

  private fun times(k: BigInteger): Pair<BigInteger, BigInteger> {
    var r: Pair<BigInteger, BigInteger>? = null
    var q: Pair<BigInteger, BigInteger>? = p256.generator.affineX to p256.generator.affineY
    for (i in 0 until k.bitLength()) {
      if (k.testBit(i)) r = add(r, q)
      q = add(q, q)
    }
    return r!!
  }

  private fun fixed(b: BigInteger): ByteArray = b.toByteArray().let { if (it.size > 32) it.copyOfRange(it.size - 32, it.size) else ByteArray(32 - it.size) + it }

  /** RFC 9180 DeriveKeyPair for P-256: the scalar and the key pair from [ikm]. */
  private fun derive(ikm: ByteArray): Pair<BigInteger, KeyPair> {
    val prk = ChromeSeal.kemExtract("dkp_prk", ikm)
    for (counter in 0..255) {
      val sk = BigInteger(1, ChromeSeal.kemExpand(prk, "candidate", byteArrayOf(counter.toByte()), 32))
      if (sk.signum() > 0 && sk < n) {
        val (x, y) = times(sk)
        val public = ChromeSeal.publicKey(byteArrayOf(0x04) + fixed(x) + fixed(y))!!
        val private = KeyFactory.getInstance("EC").generatePrivate(ECPrivateKeySpec(sk, p256))
        return sk to KeyPair(public, private)
      }
    }
    error("no key")
  }

  private fun privateKey(raw: ByteArray): PrivateKey = KeyFactory.getInstance("EC").generatePrivate(ECPrivateKeySpec(BigInteger(1, raw), p256))

  /** The extension's part: open [seal] with its private key [skR] (whose public key is [pkR]) under [aad]. */
  private fun open(skR: PrivateKey, pkR: ByteArray, seal: ByteArray, aad: ByteArray, info: ByteArray = ChromeSeal.INFO.toByteArray()): ByteArray {
    val enc = seal.copyOfRange(0, ChromeSeal.ENC_BYTES)
    val shared = ChromeSeal.sharedSecret(ChromeSeal.dh(skR, ChromeSeal.publicKey(enc)!!), enc + pkR)
    val (key, nonce) = ChromeSeal.keySchedule(shared, info)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, nonce))
    cipher.updateAAD(aad)
    return cipher.doFinal(seal, ChromeSeal.ENC_BYTES, seal.size - ChromeSeal.ENC_BYTES)
  }

  private fun unpad(padded: ByteArray): String {
    val length = ((padded[0].toInt() and 0xff) shl 8) or (padded[1].toInt() and 0xff)
    assertTrue(length <= ChromeSeal.LONGEST)
    assertTrue("zeros after the value", padded.copyOfRange(2 + length, padded.size).all { it == 0.toByte() })
    return padded.copyOfRange(2, 2 + length).toString(Charsets.UTF_8)
  }

  private val ext = sealV["extension_key"]!!.jsonObject
  private val sealPub = b64u(ext.s("seal_pub"))
  private val extSk = privateKey(hex(ext.s("sk")))
  private val context = releaseV["seal_context"]!!.jsonObject
  private val body = releaseV["body"]!!.jsonObject
  private fun fields(o: JsonObject, withDigest: Boolean) = o["fields"]!!.jsonArray.map {
    val f = it.jsonObject
    Field(f.s("field_ref"), f.s("part"), if (withDigest) f.s("seal_sha256") else null)
  }
  private fun contextBytes() = SealedReleaseV2.contextBytes(
    context.s("chrome_id"), context.s("op"), context.s("origin"), context.s("read_id"), fields(context, false), context.s("nonce"), context["exp"]!!.jsonPrimitive.long,
  )

  @Test fun rfc9180A31SealsAsTheRfcDoes() {
    val a = sealV["rfc9180_a3_1"]!!.jsonObject
    val (skE, eph) = derive(hex(a.s("ikmE")))
    assertEquals("DeriveKeyPair gives the RFC's skEm", BigInteger(1, hex(a.s("skEm"))), skE)
    assertArrayEquals("and its pkEm", hex(a.s("pkEm")), ChromeSeal.raw(eph.public as java.security.interfaces.ECPublicKey))
    assertEquals("the recipient's key too", BigInteger(1, hex(a.s("skRm"))), derive(hex(a.s("ikmR"))).first)
    val sealed = ChromeSeal.sealWith(hex(a.s("info")), hex(a.s("pkRm")), hex(a.s("aad")), hex(a.s("pt")), eph)!!
    assertArrayEquals("enc is pkEm", hex(a.s("pkEm")), sealed.copyOfRange(0, 65))
    assertArrayEquals("ciphertext and tag", hex(a.s("ct")), sealed.copyOfRange(65, sealed.size))
  }

  @Test fun theSealContextAndTheSignedBytesAreTheVectors() {
    val ctx = contextBytes()
    assertArrayEquals(b64u(releaseV.s("seal_context_bytes")), ctx)
    assertArrayEquals("the same bytes the seal vector binds", b64u(sealV.s("release_v2_seal_context_bytes")), ctx)
    val signed = SealedReleaseV2.signedBytes(
      body.s("chrome_id"), body.s("op"), body.s("origin"), body.s("read_id"), fields(body, true), body.s("nonce"), body["exp"]!!.jsonPrimitive.long,
    )
    assertArrayEquals(b64u(releaseV.s("signed_bytes")), signed)
  }

  @Test fun eachVectorSealIsMadeByteForByteAndItsDigestIsTheReleases() {
    val ctx = contextBytes()
    val digests = fields(body, true).map { it.sealSha256 }
    val seals = sealV["seals"]!!.jsonArray.map { it.jsonObject }
    assertEquals(2, seals.size)
    seals.forEachIndexed { i, c ->
      val aad = ChromeSeal.aad(ctx, sealV.s("saved_origin"), c.s("field_ref"), c.s("part"), c["index"]!!.jsonPrimitive.content.toInt())
      assertArrayEquals("aad ${c.s("field_ref")}", b64u(c.s("aad")), aad)
      val made = ChromeSeal.seal(sealPub, aad, ChromeSeal.pad(c.s("value"))!!, derive(b64u(c.s("phone_ephemeral_ikm"))).second)!!
      assertEquals(ChromeSeal.SEAL_BYTES, made.size)
      assertArrayEquals("seal ${c.s("field_ref")}", b64u(c.s("seal")), made)
      assertEquals("the release signs this seal", digests[i], ChromeSeal.digest(made))
      assertEquals(c.s("value"), unpad(open(extSk, sealPub, made, aad)))
    }
  }

  @Test fun theReleaseSealsEveryFieldAndSignsTheirDigests() {
    val seals = sealV["seals"]!!.jsonArray.map { it.jsonObject }
    val made = SealedReleaseV2.seal(
      context.s("chrome_id"), context.s("op"), context.s("origin"), context.s("read_id"), fields(context, false), context.s("nonce"),
      context["exp"]!!.jsonPrimitive.long, sealV.s("saved_origin"), seals.map { it.s("value") }, sealPub,
      ephemeral = { i -> derive(b64u(seals[i].s("phone_ephemeral_ikm"))).second },
    )
    assertNotNull(made)
    val (sealBytes, signedFields) = made!!
    sealBytes.forEachIndexed { i, s -> assertArrayEquals(b64u(seals[i].s("seal")), s) }
    assertEquals(fields(body, true), signedFields)
  }

  @Test fun theExtensionOpensASealTheAppMadeWithAFreshKey() {
    val ctx = contextBytes()
    val aad = ChromeSeal.aad(ctx, "https://shop.example", "f2", "password", 1)
    val value = "correct horse – ünïcode ✓"
    val seal = ChromeSeal.seal(sealPub, aad, ChromeSeal.pad(value)!!)!!
    assertEquals(value, unpad(open(extSk, sealPub, seal, aad)))
    try {
      open(extSk, sealPub, seal, ChromeSeal.aad(ctx, "https://shop.example", "f2", "password", 0))
      fail("another place opens nothing")
    } catch (e: AEADBadTagException) {
      // the AAD binds the field's place
    }
  }

  @Test fun everySealTakesAFreshKey() {
    val aad = ChromeSeal.aad(contextBytes(), "https://shop.example", "f1", "username", 0)
    val one = ChromeSeal.seal(sealPub, aad, ChromeSeal.pad("same")!!)!!
    val two = ChromeSeal.seal(sealPub, aad, ChromeSeal.pad("same")!!)!!
    assertFalse("a different enc", one.copyOfRange(0, 65).contentEquals(two.copyOfRange(0, 65)))
    assertFalse("a different seal", one.contentEquals(two))
    val ctx = context
    val both = SealedReleaseV2.seal(
      ctx.s("chrome_id"), ctx.s("op"), ctx.s("origin"), ctx.s("read_id"), fields(ctx, false), ctx.s("nonce"), ctx["exp"]!!.jsonPrimitive.long,
      "https://shop.example", listOf("ana_test", "a password"), sealPub,
    )!!.first
    assertFalse("the release's two seals never share an enc", both[0].copyOfRange(0, 65).contentEquals(both[1].copyOfRange(0, 65)))
  }

  @Test fun aReleaseWhoseKeysRepeatSealsNothing() {
    val one = ChromeSeal.freshEphemeral()
    val ctx = context
    assertNull(
      SealedReleaseV2.seal(
        ctx.s("chrome_id"), ctx.s("op"), ctx.s("origin"), ctx.s("read_id"), fields(ctx, false), ctx.s("nonce"), ctx["exp"]!!.jsonPrimitive.long,
        "https://shop.example", listOf("ana_test", "a password"), sealPub, ephemeral = { one },
      ),
    )
  }

  @Test fun aValueOverTheBucketIsRefusedNeverCut() {
    assertNotNull("254 bytes fit", ChromeSeal.pad("a".repeat(254)))
    assertNull("255 don't", ChromeSeal.pad("a".repeat(255)))
    assertNotNull("127 two-byte letters are 254 bytes", ChromeSeal.pad("é".repeat(127)))
    assertNull("128 are 256", ChromeSeal.pad("é".repeat(128)))
    assertEquals("a".repeat(254), unpad(ChromeSeal.pad("a".repeat(254))!!))
    val ctx = context
    assertNull(
      "a release with one value too long seals nothing",
      SealedReleaseV2.seal(
        ctx.s("chrome_id"), ctx.s("op"), ctx.s("origin"), ctx.s("read_id"), fields(ctx, false), ctx.s("nonce"), ctx["exp"]!!.jsonPrimitive.long,
        "https://shop.example", listOf("ana_test", "a".repeat(255)), sealPub,
      ),
    )
  }

  @Test fun aKeyThatIsntAP256PointSealsNothing() {
    val aad = ByteArray(1)
    val pad = ChromeSeal.pad("x")!!
    val offCurve = sealPub.copyOf().also { it[64] = (it[64].toInt() xor 1).toByte() }
    assertNull("off the curve", ChromeSeal.seal(offCurve, aad, pad))
    assertNull("compressed", ChromeSeal.seal(byteArrayOf(0x02) + sealPub.copyOfRange(1, 33), aad, pad))
    assertNull("not 0x04", ChromeSeal.seal(sealPub.copyOf().also { it[0] = 0x05 }, aad, pad))
    assertNull("empty", ChromeSeal.seal(ByteArray(0), aad, pad))
  }

  @Test fun aPlaintextThatIsntOneBucketSealsNothing() {
    val aad = ChromeSeal.aad(contextBytes(), "https://shop.example", "f1", "username", 0)
    assertNull("an unpadded value", ChromeSeal.seal(sealPub, aad, "ana_test".toByteArray()))
    assertNull("one byte short", ChromeSeal.seal(sealPub, aad, ByteArray(ChromeSeal.BUCKET - 1)))
    assertNull("one byte over", ChromeSeal.seal(sealPub, aad, ByteArray(ChromeSeal.BUCKET + 1)))
    assertNotNull("one bucket", ChromeSeal.seal(sealPub, aad, ByteArray(ChromeSeal.BUCKET)))
  }

  @Test fun theSignedBytesRefuseAFieldWithNoDigest() {
    val f = fields(body, true)
    val one = listOf(f[0], f[1].copy(sealSha256 = null))
    try {
      SealedReleaseV2.signedBytes(body.s("chrome_id"), body.s("op"), body.s("origin"), body.s("read_id"), one, body.s("nonce"), body["exp"]!!.jsonPrimitive.long)
      fail("a field with no digest is never signed")
    } catch (e: IllegalArgumentException) {
      // refused
    }
  }

  @Test fun theSealContextIsTheSameWhateverTheFieldsCarry() {
    val withDigests = SealedReleaseV2.contextBytes(
      body.s("chrome_id"), body.s("op"), body.s("origin"), body.s("read_id"), fields(body, true), body.s("nonce"), body["exp"]!!.jsonPrimitive.long,
    )
    assertArrayEquals(contextBytes(), withDigests)
    assertArrayEquals(b64u(releaseV.s("seal_context_bytes")), withDigests)
  }

  @Test fun aReleasesFieldsAreOneOrTwoDistinctParts() {
    assertTrue(SealedReleaseV2.shaped(listOf(Field("f1", "password"))))
    assertTrue(SealedReleaseV2.shaped(listOf(Field("f1", "username"), Field("f2", "password"))))
    assertFalse("none", SealedReleaseV2.shaped(emptyList()))
    assertFalse("three", SealedReleaseV2.shaped(listOf(Field("f1", "username"), Field("f2", "password"), Field("f3", "password"))))
    assertFalse("one ref twice", SealedReleaseV2.shaped(listOf(Field("f1", "username"), Field("f1", "password"))))
    assertFalse("one part twice", SealedReleaseV2.shaped(listOf(Field("f1", "password"), Field("f2", "password"))))
    assertFalse("another part", SealedReleaseV2.shaped(listOf(Field("f1", "token"))))
  }

  @Test fun theVectorsSealsMadeElsewhereDontOpenHere() {
    val cases = sealV["must_fail_to_open"]!!.jsonArray.map { it.jsonObject }
    assertTrue(cases.size >= 10)
    cases.forEach { c ->
      val seal = b64u(c.s("seal"))
      val opened = runCatching {
        ChromeSeal.publicKey(seal.copyOfRange(0, 65))?.let { open(extSk, sealPub, seal, b64u(c.s("aad"))) }
      }.getOrNull()
      assertNull(c.s("name"), opened)
    }
  }
}
