package bot.tafs.app.kiff

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject

/**
 * Release v2 (docs/chrome.md, "Release v2 and the seal"; vectors/chrome-release.json `v2`): 1 or 2 fields of one read on one
 * origin, under one sheet and one fingerprint, each field with its seal's digest. The phone's approval key signs
 * `tafs-chrome/release/v2` ‖ 0x00 ‖ JCS of `{chrome_id, op, origin, read_id, fields: [{field_ref, part, seal_sha256}], nonce, exp}`.
 *
 * HPKE's base mode has no sender: anyone holding the extension's encryption key can make a seal that opens. So the phone
 * signs each seal it made ([ChromeSeal.digest] of its bytes), and a seal made by anyone else fails the signature. The seals'
 * AAD binds the seal context ([contextBytes]): the same body with each field as `{field_ref, part}` only.
 *
 * Built and off, behind [SealedRelease.ENABLED].
 */
object SealedReleaseV2 {
  const val LABEL = "tafs-chrome/release/v2"

  /** The two parts a field can be, as the release names them. */
  val PARTS = setOf("username", "password")

  /** One field of the release: its place on the page, its part and, once sealed, its seal's digest. */
  data class Field(val fieldRef: String, val part: String, val sealSha256: String? = null)

  /** Whether [fields] is a release's: 1 or 2 fields with distinct refs and distinct parts, each part username or password. */
  fun shaped(fields: List<Field>): Boolean =
    fields.size in 1..2 && fields.map { it.fieldRef }.toSet().size == fields.size && fields.map { it.part }.toSet().size == fields.size &&
      fields.all { it.part in PARTS && it.fieldRef.isNotEmpty() }

  /** The bytes each seal's AAD binds: the release's body with each field as `{field_ref, part}` only. */
  fun contextBytes(chromeId: String, op: String, origin: String, readId: String, fields: List<Field>, nonce: String, exp: Long): ByteArray =
    bytes(chromeId, op, origin, readId, fields.map { it.copy(sealSha256 = null) }, nonce, exp)

  /** The bytes the approval key signs: every field carries its seal's digest, or this refuses. */
  fun signedBytes(chromeId: String, op: String, origin: String, readId: String, fields: List<Field>, nonce: String, exp: Long): ByteArray {
    require(fields.all { it.sealSha256 != null })
    return bytes(chromeId, op, origin, readId, fields, nonce, exp)
  }

  private fun bytes(chromeId: String, op: String, origin: String, readId: String, fields: List<Field>, nonce: String, exp: Long): ByteArray {
    require(shaped(fields))
    val body: JsonObject = buildJsonObject {
      put("chrome_id", JsonPrimitive(chromeId))
      put("op", JsonPrimitive(op))
      put("origin", JsonPrimitive(origin))
      put("read_id", JsonPrimitive(readId))
      put(
        "fields",
        JsonArray(
          fields.map { f ->
            buildJsonObject {
              put("field_ref", JsonPrimitive(f.fieldRef))
              put("part", JsonPrimitive(f.part))
              f.sealSha256?.let { put("seal_sha256", JsonPrimitive(it)) }
            }
          },
        ),
      )
      put("nonce", JsonPrimitive(nonce))
      put("exp", JsonPrimitive(exp))
    }
    return LABEL.toByteArray(Charsets.UTF_8) + byteArrayOf(0) + Jcs.canonical(body).toByteArray(Charsets.UTF_8)
  }

  /**
   * The seals for [values] (one per field, in the fields' order), each to [sealPub] under its own fresh key, and the fields with
   * their digests. Null when any value is over [ChromeSeal.LONGEST] bytes, the key isn't a P-256 point or the fields aren't a
   * release's: then nothing is sealed or signed. [ephemeral] gives each seal's key pair; fresh unless a test fixes them.
   */
  fun seal(
    chromeId: String,
    op: String,
    origin: String,
    readId: String,
    fields: List<Field>,
    nonce: String,
    exp: Long,
    savedOrigin: String,
    values: List<String>,
    sealPub: ByteArray,
    ephemeral: (Int) -> java.security.KeyPair = { ChromeSeal.freshEphemeral() },
  ): Pair<List<ByteArray>, List<Field>>? {
    val bytes = values.map { it.toByteArray(Charsets.UTF_8) }
    return try {
      sealBytes(chromeId, op, origin, readId, fields, nonce, exp, savedOrigin, bytes, sealPub, ephemeral)
    } finally {
      bytes.forEach { it.fill(0) }
    }
  }

  /** As [seal], for values already in UTF-8 bytes (a saved sign-in's, which the caller wipes). */
  fun sealBytes(
    chromeId: String,
    op: String,
    origin: String,
    readId: String,
    fields: List<Field>,
    nonce: String,
    exp: Long,
    savedOrigin: String,
    values: List<ByteArray>,
    sealPub: ByteArray,
    ephemeral: (Int) -> java.security.KeyPair = { ChromeSeal.freshEphemeral() },
  ): Pair<List<ByteArray>, List<Field>>? {
    if (!shaped(fields) || values.size != fields.size) return null
    val padded = values.mapNotNull { ChromeSeal.padBytes(it) }
    if (padded.size != values.size) {
      padded.forEach { it.fill(0) }
      return null
    }
    val context = contextBytes(chromeId, op, origin, readId, fields, nonce, exp)
    try {
      val seals = fields.mapIndexed { i, f ->
        ChromeSeal.seal(sealPub, ChromeSeal.aad(context, savedOrigin, f.fieldRef, f.part, i), padded[i], ephemeral(i)) ?: return null
      }
      if (seals.map { ChromePairing.base64Url(it.copyOfRange(0, ChromeSeal.ENC_BYTES)) }.toSet().size != seals.size) return null
      return seals to fields.mapIndexed { i, f -> f.copy(sealSha256 = ChromeSeal.digest(seals[i])) }
    } finally {
      padded.forEach { it.fill(0) }
    }
  }
}
