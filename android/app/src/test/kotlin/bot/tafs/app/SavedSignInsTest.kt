package bot.tafs.app

import android.security.keystore.KeyProperties
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.kiff.SavedSignIns
import bot.tafs.app.kiff.SavedSignIns.Closed
import bot.tafs.app.kiff.SavedSignIns.Read
import java.io.File
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.spec.GCMParameterSpec
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Saved sign-ins (sealed fill, "Where the value lives"): one ciphertext each under a key one strong touch unlocks for at most
 * 5 s, read only with the fill's approval unlock, exact origins only, wiped bytes, and never in a backup.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class SavedSignInsTest {
  /** A software AES-GCM in place of the Keystore's, which can be told to be locked or made invalid. */
  private class SoftCipher : SavedSignIns.ValueCipher {
    val key = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()
    var state: SavedSignIns.ValueCipher.Result? = null
    var sealing: SavedSignIns.ValueCipher.Encrypted? = null
    var fresh = false
    var decrypts = 0
    var keyState = SavedSignIns.ValueCipher.KeyState.USABLE
    override fun keyState() = keyState
    override fun encrypt(plain: ByteArray, aad: ByteArray): SavedSignIns.ValueCipher.Encrypted {
      sealing?.let { return it }
      if (state != null) return SavedSignIns.ValueCipher.Encrypted.Locked
      val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key); updateAAD(aad) }
      return SavedSignIns.ValueCipher.Encrypted.Sealed(c.iv + c.doFinal(plain), fresh)
    }
    override fun decrypt(sealed: ByteArray, aad: ByteArray): SavedSignIns.ValueCipher.Result {
      decrypts++
      state?.let { return it }
      return try {
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, sealed, 0, 12)); updateAAD(aad) }
        SavedSignIns.ValueCipher.Result.Plain(c.doFinal(sealed, 12, sealed.size - 12))
      } catch (_: javax.crypto.AEADBadTagException) {
        SavedSignIns.ValueCipher.Result.Locked
      }
    }
  }

  private val context = ApplicationProvider.getApplicationContext<android.content.Context>()
  private val prefs = context.getSharedPreferences(SavedSignIns.FILE, android.content.Context.MODE_PRIVATE)
  private val cipher = SoftCipher()
  private var clock = 1_765_000_000_000L
  private val store = SavedSignIns(prefs, cipher) { clock }
  private val site = "https://www.decathlon.fr"
  private fun unlock(fill: String = "n_1") = SavedSignIns.ApprovalUnlock(fill)

  @Test fun theKeyIsOneStrongTouchForAtMostFiveSecondsInvalidOnEnrolment() {
    assertTrue(SavedSignIns.UNLOCK_SECONDS in 1..5)
    for (strongBox in listOf(true, false)) {
      val spec = SavedSignIns.keySpec("a", strongBox)
      assertTrue(spec.isUserAuthenticationRequired)
      assertEquals(SavedSignIns.UNLOCK_SECONDS, spec.userAuthenticationValidityDurationSeconds)
      assertEquals(KeyProperties.AUTH_BIOMETRIC_STRONG, spec.userAuthenticationType)
      assertTrue(spec.isInvalidatedByBiometricEnrollment)
      assertEquals(strongBox, spec.isStrongBoxBacked)
      assertEquals(256, spec.keySize)
      assertArrayEquals(arrayOf(KeyProperties.BLOCK_MODE_GCM), spec.blockModes)
    }
  }

  /** Each saved sign-in keeps when it was saved, for the list (frame 4), outside the ciphertext; one saved before that reads 0. */
  @Test fun aSavedSignInKeepsWhenItWasSavedOutsideItsCiphertext() {
    val a = store.save(site, "a".toByteArray(), "pass-one".toByteArray())!!
    clock += 86_400_000L
    val b = store.save("https://shop.example", "b".toByteArray(), "pass-two".toByteArray())!!
    assertEquals(1_765_000_000_000L, a.saved)
    assertEquals(1_765_000_000_000L + 86_400_000L, b.saved)
    assertEquals(listOf(a.saved, b.saved), store.list().map { it.saved })
    // Saving the same site again replaces it, with the new date.
    clock += 1_000L
    val again = store.save(site, "a2".toByteArray(), "pass-three".toByteArray())!!
    assertEquals(clock, store.list().single { it.origin == site }.saved)
    assertEquals(again.id, store.list().single { it.origin == site }.id)
    // The date is no part of what the ciphertext is bound to: the entry still opens.
    assertTrue(store.open(again.id, unlock()) is SavedSignIns.Read.Values)
    // An entry written before the date was kept reads as 0, never fails the list.
    val raw = prefs.getString("entries", null)!!.replace(Regex(",?\"saved\":[0-9]+"), "")
    prefs.edit().putString("entries", raw).commit()
    assertEquals(listOf(0L, 0L), store.list().map { it.saved })
  }

  /**
   * Settings' check as it opens (frame 6): a key made invalid, or gone while entries remain, clears every saved sign-in and says
   * so once; a usable key, or nothing saved, changes nothing. It never reads a value.
   */
  @Test fun aKeyMadeInvalidClearsTheListOnceWithNoTouch() {
    assertFalse("nothing saved: nothing to clear", store.clearIfKeyGone())
    store.save(site, "a".toByteArray(), "pass-one".toByteArray())!!
    assertFalse(store.clearIfKeyGone())
    assertEquals(1, store.list().size)
    val reads = cipher.decrypts
    cipher.keyState = SavedSignIns.ValueCipher.KeyState.INVALIDATED
    assertTrue(store.clearIfKeyGone())
    assertTrue(store.list().isEmpty())
    assertFalse("once: the list is already empty", store.clearIfKeyGone())
    assertEquals("no value read", reads, cipher.decrypts)
    // A key that's gone while entries remain is the same: they can never open.
    cipher.keyState = SavedSignIns.ValueCipher.KeyState.USABLE
    store.save(site, "a".toByteArray(), "pass-one".toByteArray())!!
    cipher.keyState = SavedSignIns.ValueCipher.KeyState.MISSING
    assertTrue(store.clearIfKeyGone())
    assertTrue(store.list().isEmpty())
  }

  @Test fun aSavedSignInIsOneCiphertextAndItsFileHoldsNoValue() {
    val user = "rae@example.com".toByteArray()
    val pass = "hunter2-long-pass".toByteArray()
    val entry = store.save("https://WWW.decathlon.fr/", user.copyOf(), pass.copyOf())!!
    assertEquals(site, entry.origin)
    assertEquals(listOf(entry), store.list())
    val file = prefs.all.values.joinToString()
    assertFalse(file.contains("rae@example.com"))
    assertFalse(file.contains("hunter2"))
    // One ciphertext holds both parts: one decrypt opens them.
    val read = store.open(entry.id, unlock()) as Read.Values
    assertEquals(1, cipher.decrypts)
    assertArrayEquals(user, read.opened.username)
    assertArrayEquals(pass, read.opened.password)
    read.opened.wipe()
    assertTrue(read.opened.username.all { it == 0.toByte() } && read.opened.password.all { it == 0.toByte() })
  }

  @Test fun theArraysGivenToSaveAreWiped() {
    val user = "rae".toByteArray()
    val pass = "pw".toByteArray()
    store.save(site, user, pass)
    assertTrue(user.all { it == 0.toByte() } && pass.all { it == 0.toByte() })
  }

  @Test fun onlyTheExactOriginIsListedForARelease() {
    val a = store.save(site, "a".toByteArray(), "1".toByteArray())!!
    val b = store.save("https://www.decathlon.fr:8443", "b".toByteArray(), "2".toByteArray())!!
    store.save("https://login.decathlon.fr", "c".toByteArray(), "3".toByteArray())!!
    assertEquals(listOf(a), store.matching("https://www.decathlon.fr/"))
    assertEquals(listOf(b), store.matching("https://www.decathlon.fr:8443"))
    assertTrue(store.matching("https://decathlon.fr").isEmpty())
  }

  /** One saved sign-in per site: a second save for it replaces the first, and every other origin's stays. */
  @Test fun aSecondSaveForASiteLeavesOneEntryTheNewOne() {
    val first = store.save(site, "a".toByteArray(), "1".toByteArray())!!
    val port = store.save("https://www.decathlon.fr:8443", "p".toByteArray(), "9".toByteArray())!!
    val other = store.save("https://shop.example.com", "c".toByteArray(), "3".toByteArray())!!
    val second = store.save("https://www.decathlon.fr/", "b".toByteArray(), "2".toByteArray())!!
    assertEquals(listOf(second), store.matching(site))
    assertEquals(setOf(port, other, second), store.list().toSet())
    assertEquals(3, store.list().size)
    assertEquals(Read.Refused(Closed.GONE), store.open(first.id, unlock()))
    val opened = (store.open(second.id, unlock()) as Read.Values).opened
    assertEquals("b", String(opened.username))
    assertEquals("2", String(opened.password))
    opened.wipe()
  }

  @Test fun whatIsntAnExactOriginOrFitsNoSealIsNeverSaved() {
    assertNull(store.save("http://www.decathlon.fr", "a".toByteArray(), "1".toByteArray()))
    assertNull(store.save("https://www.decathlon.fr/login", "a".toByteArray(), "1".toByteArray()))
    assertNull(store.save(site, ByteArray(SavedSignIns.MAX_PART + 1) { 1 }, "1".toByteArray()))
    assertNull(store.save(site, "a".toByteArray(), ByteArray(SavedSignIns.MAX_PART + 1) { 1 }))
    assertTrue(store.list().isEmpty())
    // A part of exactly the seal's most is kept.
    assertTrue(store.save(site, ByteArray(SavedSignIns.MAX_PART) { 1 }, "1".toByteArray()) != null)
  }

  @Test fun aKeyWithNoTouchInItsWindowSavesAndOpensNothing() {
    val entry = store.save(site, "a".toByteArray(), "1".toByteArray())!!
    cipher.state = SavedSignIns.ValueCipher.Result.Locked
    assertNull(store.save(site, "b".toByteArray(), "2".toByteArray()))
    assertEquals(Read.Refused(Closed.LOCKED), store.open(entry.id, unlock()))
    assertEquals(1, store.list().size)
  }

  @Test fun aNewEnrolmentRemovesEverySavedSignIn() {
    val entry = store.save(site, "a".toByteArray(), "1".toByteArray())!!
    cipher.state = SavedSignIns.ValueCipher.Result.Invalidated
    assertEquals(Read.Refused(Closed.SAVE_AGAIN), store.open(entry.id, unlock()))
    assertTrue(store.list().isEmpty())
  }

  @Test fun anUnlockForNoFillOrAGoneEntryOpensNothing() {
    val entry = store.save(site, "a".toByteArray(), "1".toByteArray())!!
    assertEquals(Read.Refused(Closed.LOCKED), store.open(entry.id, unlock("")))
    assertEquals(Read.Refused(Closed.GONE), store.open("nope", unlock()))
    store.remove(entry.id)
    assertEquals(Read.Refused(Closed.GONE), store.open(entry.id, unlock()))
    assertEquals(0, cipher.decrypts)
  }

  /** An entry's origin edited in the file (two sites' swapped) opens nothing: the id and origin are bound to the ciphertext. */
  @Test fun anEntryWhoseOriginWasEditedOpensNothing() {
    val a = store.save(site, "a".toByteArray(), "1".toByteArray())!!
    val b = store.save("https://shop.example.com", "b".toByteArray(), "2".toByteArray())!!
    val raw = prefs.getString("entries", null)!!
    prefs.edit().putString("entries", raw.replace(site, "@@").replace("https://shop.example.com", site).replace("@@", "https://shop.example.com")).commit()
    assertEquals(listOf(a.id), store.matching("https://shop.example.com").map { it.id })
    assertEquals(Read.Refused(Closed.LOCKED), store.open(a.id, unlock()))
    assertEquals(Read.Refused(Closed.LOCKED), store.open(b.id, unlock()))
  }

  /** Two entries with their ciphertexts swapped in the file open nothing: the id is bound too. */
  @Test fun twoEntriesWithTheirCiphertextsSwappedOpenNothing() {
    val a = store.save(site, "a".toByteArray(), "1".toByteArray())!!
    val b = store.save("https://shop.example.com", "b".toByteArray(), "2".toByteArray())!!
    val list = kotlinx.serialization.json.Json.parseToJsonElement(prefs.getString("entries", null)!!).jsonArray.map { it.jsonObject }
    val swapped = kotlinx.serialization.json.JsonArray(
      list.mapIndexed { n, o -> kotlinx.serialization.json.JsonObject(o + ("sealed" to list[1 - n].getValue("sealed"))) },
    )
    prefs.edit().putString("entries", swapped.toString()).commit()
    assertEquals(Read.Refused(Closed.LOCKED), store.open(a.id, unlock()))
    assertEquals(Read.Refused(Closed.LOCKED), store.open(b.id, unlock()))
  }

  /** A key made invalid when saving removes what it sealed; a key made new drops what the old one sealed. */
  @Test fun aKeyMadeInvalidOrNewLeavesNoEntryThatCantOpen() {
    store.save(site, "a".toByteArray(), "1".toByteArray())!!
    cipher.sealing = SavedSignIns.ValueCipher.Encrypted.Invalidated
    assertNull(store.save(site, "b".toByteArray(), "2".toByteArray()))
    assertTrue(store.list().isEmpty())
    cipher.sealing = null
    store.save(site, "c".toByteArray(), "3".toByteArray())!!
    cipher.fresh = true
    val d = store.save("https://shop.example.com", "d".toByteArray(), "4".toByteArray())!!
    assertEquals(listOf(d), store.list())
  }

  @Test fun packingRefusesWhatIsntTwoWholeParts() {
    assertNull(SavedSignIns.unpack(byteArrayOf(0, 1)))
    assertNull(SavedSignIns.unpack(SavedSignIns.pack("a".toByteArray(), "b".toByteArray()) + 0))
    val back = SavedSignIns.unpack(SavedSignIns.pack(ByteArray(0), "pw".toByteArray()))!!
    assertEquals(0, back.username.size)
    assertArrayEquals("pw".toByteArray(), back.password)
  }

  /** The values are read only by open(), and only the fill's approval prompt can make its unlock: nothing in the app does yet. */
  @Test fun theValuesAreReadOnlyByOpenWithTheApprovalsUnlock() {
    val main = File("src/main/kotlin").walkTopDown().filter { it.isFile && it.extension == "kt" }.toList()
    val store = File("src/main/kotlin/bot/tafs/app/kiff/SavedSignIns.kt").readText()
    // One call to the cipher's decrypt, inside open().
    assertEquals(1, Regex("""cipher\.decrypt\(""").findAll(store).count())
    val open = store.substringAfter("fun open(id: String, unlock: ApprovalUnlock)").substringBefore("\n  fun ")
    assertTrue(open.contains("cipher.decrypt("))
    // The Keystore's own cipher binds the AAD both ways: the tests' cipher does it itself, so it's checked here, in the source.
    val keystore = store.substringAfter("class Keystore : ValueCipher")
    for (way in listOf("override fun encrypt(", "override fun decrypt(")) {
      val body = keystore.substringAfter(way).substringBefore("override fun ").substringBefore("private fun key(")
      assertTrue("$way binds the AAD", body.contains("updateAAD(aad)"))
      assertTrue("$way binds it before doFinal", body.indexOf("updateAAD(aad)") < body.indexOf("doFinal("))
    }
    for (f in main) {
      val text = f.readText()
      if (f.name != "SavedSignIns.kt") {
        // The one maker is the fill's release, in the touch's success (SealedFillV2Test pins where).
        if (f.name != "SealedFillV2.kt") assertFalse("${f.name} makes an unlock", text.contains("ApprovalUnlock("))
        assertFalse("${f.name} decrypts saved sign-ins", text.contains("ValueCipher") && text.contains(".decrypt("))
      }
    }
  }

  @Test fun theSavedSignInsFileNeverLeavesThePhone() {
    val file = "${SavedSignIns.FILE}.xml"
    fun excluded(xml: String, section: String?): Boolean {
      val doc = javax.xml.parsers.DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(File("src/main/res/xml/$xml"))
      val root = section?.let { doc.getElementsByTagName(it).item(0) as org.w3c.dom.Element } ?: doc.documentElement
      val ex = root.getElementsByTagName("exclude")
      return (0 until ex.length).map { ex.item(it) as org.w3c.dom.Element }.any { it.getAttribute("domain") == "sharedpref" && it.getAttribute("path") == file }
    }
    assertTrue(excluded("data_extraction_rules.xml", "cloud-backup"))
    assertTrue(excluded("data_extraction_rules.xml", "device-transfer"))
    assertTrue(excluded("backup_rules.xml", null))
  }
}
