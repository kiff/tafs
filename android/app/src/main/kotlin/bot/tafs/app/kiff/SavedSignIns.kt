package bot.tafs.app.kiff

import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.security.keystore.StrongBoxUnavailableException
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/**
 * The person's saved sign-ins (design: sealed fill, "Where the value lives"): made on this phone, in Settings, never imported,
 * never on a server and never listed to a taf. Each is `{id, origin, parts}` for one exact https origin ([SavedOrigin]); both
 * parts are one ciphertext under a Keystore key that a strong biometric unlocks for [UNLOCK_SECONDS], made invalid by a new
 * enrolment, in StrongBox where the phone has it. Its file is out of every backup, so a new phone starts with none.
 *
 * The values are read in one place only, [open], which takes an [ApprovalUnlock]: the fill's approval prompt makes one when the
 * person's touch succeeds, for that fill, and nothing else can. What [open] gives is bytes, wiped by the caller once sealed, on a
 * cancel or on a failure ([Opened.wipe]).
 */
class SavedSignIns(
  private val prefs: SharedPreferences,
  private val cipher: ValueCipher,
  private val now: () -> Long = System::currentTimeMillis,
) {
  /**
   * One saved sign-in as Settings lists it on this phone: its id, exact origin and when it was saved ([saved], epoch ms; 0 for
   * one saved before the date was kept), never its values. The date isn't secret and isn't bound to the ciphertext.
   */
  data class Entry(val id: String, val origin: String, val saved: Long)

  /** Proof that the fill's approval prompt succeeded, for [fill] (its release's nonce): made only there. */
  class ApprovalUnlock internal constructor(val fill: String)

  /** A saved sign-in's values, as bytes the caller wipes. */
  class Opened(val username: ByteArray, val password: ByteArray) {
    fun wipe() {
      username.fill(0)
      password.fill(0)
    }
  }

  /** Why [open] gave nothing. */
  enum class Closed {
    /** No such saved sign-in. */
    GONE,

    /** The key is gone with a new fingerprint enrolled: every saved sign-in was removed and must be saved again. */
    SAVE_AGAIN,

    /** The touch's window passed, or the key couldn't be used. */
    LOCKED,
  }

  sealed interface Read {
    class Values(val opened: Opened) : Read
    data class Refused(val why: Closed) : Read
  }

  fun list(): List<Entry> = entries().map { Entry(it.id, it.origin, it.saved) }

  /**
   * Settings' check as it opens, with no touch: when the values' key was made invalid (a new fingerprint or face, the last one
   * removed, the screen lock off or reset), or is gone while entries remain, none of them can ever be opened, so all go now and
   * this is true, once, for the screen to say so (`settings.saved_signins.cleared`). False with nothing saved, or the key usable.
   */
  fun clearIfKeyGone(): Boolean {
    if (entries().isEmpty()) return false
    return when (cipher.keyState()) {
      ValueCipher.KeyState.USABLE -> false
      ValueCipher.KeyState.INVALIDATED, ValueCipher.KeyState.MISSING -> { clear(); true }
    }
  }

  /** The saved sign-ins a release for [releaseOrigin] may use: exactly its origin. Empty means the card refuses before any touch. */
  fun matching(releaseOrigin: String): List<Entry> = list().filter { SavedOrigin.matches(it.origin, releaseOrigin) }

  /**
   * Saves [username] and [password] for [origin] (exact, else null and nothing kept), once the person's touch unlocked the key.
   * One per site: it replaces that origin's earlier one in the same write, and only once sealed, so a save that fails keeps it.
   * The arrays are the caller's, and wiped here once encrypted.
   */
  fun save(origin: String, username: ByteArray, password: ByteArray): Entry? {
    val packed = pack(username, password)
    try {
      val exact = SavedOrigin.exact(origin) ?: return null
      if (username.size > MAX_PART || password.size > MAX_PART) return null
      val id = java.util.UUID.randomUUID().toString()
      val sealed = when (val r = cipher.encrypt(packed, aad(id, exact))) {
        is ValueCipher.Encrypted.Sealed -> r
        // The key went with a new enrolment: what it sealed can't be read, so it goes, and the person saves again.
        ValueCipher.Encrypted.Invalidated -> { clear(); return null }
        ValueCipher.Encrypted.Locked -> return null
      }
      val entry = Stored(id, exact, ChromePairing.base64Url(sealed.bytes), now())
      // A key made new can't read what the old one sealed: those entries go, never left to fail as locked.
      write((if (sealed.freshKey) emptyList() else entries().filterNot { it.origin == exact }) + entry)
      return Entry(entry.id, entry.origin, entry.saved)
    } finally {
      packed.fill(0)
      username.fill(0)
      password.fill(0)
    }
  }

  /** The values of saved sign-in [id], for the fill [unlock] was made for. The only read of them. */
  fun open(id: String, unlock: ApprovalUnlock): Read {
    if (unlock.fill.isEmpty()) return Read.Refused(Closed.LOCKED)
    val entry = entries().firstOrNull { it.id == id } ?: return Read.Refused(Closed.GONE)
    val sealed = ChromePairing.base64UrlDecoded(entry.sealed) ?: return Read.Refused(Closed.GONE)
    // The entry's id and origin are bound to its ciphertext: one moved to another site's entry opens nothing.
    val plain = when (val r = cipher.decrypt(sealed, aad(entry.id, entry.origin))) {
      is ValueCipher.Result.Plain -> r.bytes
      ValueCipher.Result.Invalidated -> { clear(); return Read.Refused(Closed.SAVE_AGAIN) }
      ValueCipher.Result.Locked -> return Read.Refused(Closed.LOCKED)
    }
    try {
      return unpack(plain)?.let { Read.Values(it) } ?: Read.Refused(Closed.GONE)
    } finally {
      plain.fill(0)
    }
  }

  fun remove(id: String) = write(entries().filterNot { it.id == id })

  /** Signed out, or the key made invalid: none kept. */
  fun clear() {
    prefs.edit().clear().commit()
  }

  private data class Stored(val id: String, val origin: String, val sealed: String, val saved: Long)

  private fun entries(): List<Stored> = runCatching {
    kotlinx.serialization.json.Json.parseToJsonElement(prefs.getString(KEY, null) ?: return emptyList()).jsonArray.map {
      val o = it.jsonObject
      Stored(
        o.getValue("id").jsonPrimitive.content,
        o.getValue("origin").jsonPrimitive.content,
        o.getValue("sealed").jsonPrimitive.content,
        o["saved"]?.jsonPrimitive?.content?.toLongOrNull() ?: 0L,
      )
    }
  }.getOrDefault(emptyList())

  private fun write(list: List<Stored>) {
    val json = JsonArray(
      list.map { s ->
        buildJsonObject {
          put("id", JsonPrimitive(s.id))
          put("origin", JsonPrimitive(s.origin))
          put("sealed", JsonPrimitive(s.sealed))
          put("saved", JsonPrimitive(s.saved))
        }
      },
    )
    prefs.edit().putString(KEY, json.toString()).commit()
  }

  /** The values' cipher: the Keystore's in the app ([Keystore]), a software one in tests. */
  interface ValueCipher {
    sealed interface Result {
      class Plain(val bytes: ByteArray) : Result
      data object Invalidated : Result
      data object Locked : Result
    }

    sealed interface Encrypted {
      /** The IV and ciphertext; [freshKey] when the key was made for it, so nothing sealed before can be read. */
      class Sealed(val bytes: ByteArray, val freshKey: Boolean) : Encrypted
      data object Invalidated : Encrypted
      data object Locked : Encrypted
    }

    /** [plain] sealed with [aad] bound to it, or why not (no touch in the key's window, or the key made invalid). */
    fun encrypt(plain: ByteArray, aad: ByteArray): Encrypted

    /** [sealed] opened, only under the [aad] it was sealed with. */
    fun decrypt(sealed: ByteArray, aad: ByteArray): Result

    /** The key's state, read with no touch: never opens anything. */
    enum class KeyState { USABLE, INVALIDATED, MISSING }

    fun keyState(): KeyState
  }

  /** AES-256-GCM under [ALIAS] in the Android Keystore, made by [keySpec]. */
  class Keystore : ValueCipher {
    /** Opened at its first use, never as a screen is built: a store made for Account's row reads only the list (no Keystore). */
    private val store by lazy { KeyStore.getInstance(PROVIDER).apply { load(null) } }

    override fun encrypt(plain: ByteArray, aad: ByteArray): ValueCipher.Encrypted = try {
      val fresh = store.getKey(ALIAS, null) == null
      val c = Cipher.getInstance(TRANSFORM).apply {
        init(Cipher.ENCRYPT_MODE, key())
        updateAAD(aad)
      }
      ValueCipher.Encrypted.Sealed(c.iv + c.doFinal(plain), fresh)
    } catch (_: KeyPermanentlyInvalidatedException) {
      store.deleteEntry(ALIAS)
      ValueCipher.Encrypted.Invalidated
    } catch (_: java.security.GeneralSecurityException) {
      ValueCipher.Encrypted.Locked
    }

    override fun decrypt(sealed: ByteArray, aad: ByteArray): ValueCipher.Result {
      if (sealed.size <= IV_BYTES) return ValueCipher.Result.Locked
      val key = store.getKey(ALIAS, null) as? SecretKey ?: return ValueCipher.Result.Invalidated
      return try {
        val c = Cipher.getInstance(TRANSFORM).apply {
          init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TAG_BITS, sealed, 0, IV_BYTES))
          updateAAD(aad)
        }
        ValueCipher.Result.Plain(c.doFinal(sealed, IV_BYTES, sealed.size - IV_BYTES))
      } catch (_: KeyPermanentlyInvalidatedException) {
        store.deleteEntry(ALIAS)
        ValueCipher.Result.Invalidated
      } catch (_: java.security.GeneralSecurityException) {
        ValueCipher.Result.Locked
      }
    }

    // The Keystore checks the key's validity before its authentication, so an init with no touch says invalid, or throws that
    // the person isn't authenticated, which means the key is still there to be used: no value is read either way.
    override fun keyState(): ValueCipher.KeyState {
      val key = store.getKey(ALIAS, null) as? SecretKey ?: return ValueCipher.KeyState.MISSING
      return try {
        Cipher.getInstance(TRANSFORM).init(Cipher.ENCRYPT_MODE, key)
        ValueCipher.KeyState.USABLE
      } catch (_: KeyPermanentlyInvalidatedException) {
        store.deleteEntry(ALIAS)
        ValueCipher.KeyState.INVALIDATED
      } catch (_: java.security.GeneralSecurityException) {
        ValueCipher.KeyState.USABLE
      }
    }

    private fun key(): SecretKey {
      (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
      return try {
        generate(strongBox = true)
      } catch (_: StrongBoxUnavailableException) {
        generate(strongBox = false)
      } catch (_: java.security.ProviderException) {
        generate(strongBox = false)
      }
    }

    private fun generate(strongBox: Boolean): SecretKey =
      KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER).run {
        init(keySpec(ALIAS, strongBox))
        generateKey()
      }
  }

  companion object {
    /** The preferences file, excluded from backups and device transfer. */
    const val FILE = "tafs_saved_signins"

    /** How long one strong biometric touch unlocks the values' key: the fill's own approval, and at most 5 s. */
    const val UNLOCK_SECONDS = 5

    /** A part's longest, in UTF-8 bytes: a value over the seal's bucket (254) could never be sealed. */
    const val MAX_PART = 254

    const val ALIAS = "tafs.saved-signins"
    private const val KEY = "entries"
    private const val PROVIDER = "AndroidKeyStore"
    private const val TRANSFORM = "AES/GCM/NoPadding"
    private const val IV_BYTES = 12
    private const val TAG_BITS = 128

    /** The values' key: AES-256-GCM, a strong biometric for [UNLOCK_SECONDS], invalid with a new enrolment, StrongBox if asked. */
    fun keySpec(alias: String, strongBox: Boolean): KeyGenParameterSpec =
      KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .setUserAuthenticationRequired(true)
        .setUserAuthenticationParameters(UNLOCK_SECONDS, KeyProperties.AUTH_BIOMETRIC_STRONG)
        .setInvalidatedByBiometricEnrollment(true)
        .apply { if (strongBox) setIsStrongBoxBacked(true) }
        .build()

    fun of(context: android.content.Context): SavedSignIns =
      SavedSignIns(context.getSharedPreferences(FILE, android.content.Context.MODE_PRIVATE), Keystore())

    /** What a saved sign-in's ciphertext is bound to: a label, its id and its exact origin, each on its own line. */
    internal fun aad(id: String, origin: String): ByteArray {
      val line = 10.toChar()
      return "tafs-saved-signin/v1$line$id$line$origin".toByteArray(Charsets.UTF_8)
    }

    /** Both parts as one plaintext: each as a 2-byte big-endian length and its bytes. */
    internal fun pack(username: ByteArray, password: ByteArray): ByteArray {
      val out = ByteArray(4 + username.size + password.size)
      var at = 0
      for (part in listOf(username, password)) {
        out[at] = (part.size ushr 8).toByte()
        out[at + 1] = part.size.toByte()
        part.copyInto(out, at + 2)
        at += 2 + part.size
      }
      return out
    }

    internal fun unpack(plain: ByteArray): Opened? {
      val parts = ArrayList<ByteArray>(2)
      var at = 0
      repeat(2) {
        if (at + 2 > plain.size) return null.also { parts.forEach { p -> p.fill(0) } }
        val n = ((plain[at].toInt() and 0xff) shl 8) or (plain[at + 1].toInt() and 0xff)
        if (at + 2 + n > plain.size) return null.also { parts.forEach { p -> p.fill(0) } }
        parts += plain.copyOfRange(at + 2, at + 2 + n)
        at += 2 + n
      }
      if (at != plain.size) return null.also { parts.forEach { p -> p.fill(0) } }
      return Opened(parts[0], parts[1])
    }
  }
}
