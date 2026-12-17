package bot.tafs.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.SavedSignIns
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.SAVED_SIGNINS_ADD
import bot.tafs.app.views.SAVED_SIGNINS_CLEARED
import bot.tafs.app.views.SAVED_SIGNINS_PASSWORD
import bot.tafs.app.views.SAVED_SIGNINS_REMOVE
import bot.tafs.app.views.SAVED_SIGNINS_REMOVE_CONFIRM
import bot.tafs.app.views.SAVED_SIGNINS_SAVE
import bot.tafs.app.views.SAVED_SIGNINS_SITE
import bot.tafs.app.views.SAVED_SIGNINS_USERNAME
import bot.tafs.app.views.SavedSignInsSheet
import bot.tafs.app.views.parentOf
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.spec.GCMParameterSpec
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Account › Saved sign-ins (design/saved-signins-mockup): the sheet draws what the store says and seals only after the app's
 * own strong prompt said yes. None yet, adding one for an exact site, the line that says saving replaces one, removing (asked
 * first, no touch), and the line after the key went with a fingerprint change. The list shows sites, never a username.
 */
/**
 * How long a step may take to draw on a slow CI runner: the sheet reads the store off the main thread, and a shared
 * runner has taken longer than 5 s for the first list. A wait ends as soon as its condition holds, so
 * a longer cap costs nothing when it passes.
 */
private const val LOAD_MS = 20_000L

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class SavedSignInsSheetTest {
  @get:Rule val compose = createComposeRule()

  /** A software AES-GCM in place of the Keystore's; [keyState] stands for what the Keystore says with no touch. */
  private class SoftCipher : SavedSignIns.ValueCipher {
    val key = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()
    var keyState = SavedSignIns.ValueCipher.KeyState.USABLE
    override fun keyState() = keyState
    override fun encrypt(plain: ByteArray, aad: ByteArray): SavedSignIns.ValueCipher.Encrypted {
      val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key); updateAAD(aad) }
      return SavedSignIns.ValueCipher.Encrypted.Sealed(c.iv + c.doFinal(plain), false)
    }
    override fun decrypt(sealed: ByteArray, aad: ByteArray): SavedSignIns.ValueCipher.Result {
      val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, sealed, 0, 12)); updateAAD(aad) }
      return SavedSignIns.ValueCipher.Result.Plain(c.doFinal(sealed, 12, sealed.size - 12))
    }
  }

  private val context = ApplicationProvider.getApplicationContext<android.content.Context>()
  private val cipher = SoftCipher()
  private val store = SavedSignIns(context.getSharedPreferences(SavedSignIns.FILE, android.content.Context.MODE_PRIVATE).also { it.edit().clear().commit() }, cipher)
  private val asked = mutableListOf<String>()
  private var touch = true

  @Before fun phone() {
    RuntimeEnvironment.setQualifiers("en-w393dp-h852dp-xxhdpi")
    Res.install(bot.tafs.app.design.AndroidWords(context))
  }

  private fun sheet() {
    compose.setContent {
      TafsTheme { SavedSignInsSheet(store, askToSave = { site -> asked += site; touch }, onClose = {}, dateOf = { "12 Dec 2026" }) }
    }
    compose.waitForIdle()
  }

  @Test fun noneYetSaysWhereTheyStayAndOffersOneButton() {
    sheet()
    compose.onNodeWithText(Words.Settings.SavedSignins.lead).assertIsDisplayed()
    compose.onNodeWithText(Words.Settings.SavedSignins.none).assertIsDisplayed()
    compose.onNodeWithTag(SAVED_SIGNINS_ADD).assertIsDisplayed()
  }

  @Test fun addingOneAsksForTheExactSiteThenSealsItOnlyAfterTheTouch() {
    sheet()
    compose.onNodeWithTag(SAVED_SIGNINS_ADD).performClick()
    compose.onNodeWithTag(SAVED_SIGNINS_SITE).performTextInput("www.decathlon.fr")
    // The hint names the one address it's for, and its parent as not included.
    compose.onNodeWithText(Words.Settings.SavedSignins.siteHint(origin = "https://www.decathlon.fr", parent = "decathlon.fr")).assertIsDisplayed()
    compose.onNodeWithTag(SAVED_SIGNINS_USERNAME).performTextInput("rae@example.com")
    compose.onNodeWithTag(SAVED_SIGNINS_PASSWORD).performTextInput("hunter2-long-pass")
    compose.onNodeWithTag(SAVED_SIGNINS_SAVE).performClick()
    compose.waitUntil(LOAD_MS) { store.list().isNotEmpty() }
    assertEquals(listOf("https://www.decathlon.fr"), asked)
    assertEquals(listOf("https://www.decathlon.fr"), store.list().map { it.origin })
    // The list shows the site and the day, never the username or the password. Waited for by the list's own line: the add
    // form's site field holds "www.decathlon.fr" too, so waiting on that could pass before the list is drawn.
    val savedOn = Words.Settings.SavedSignins.savedOn(date = "12 Dec 2026")
    compose.waitUntil(LOAD_MS) { compose.onAllNodesWithText(savedOn).fetchSemanticsNodes().isNotEmpty() }
    compose.onNodeWithText(savedOn).assertIsDisplayed()
    assertTrue(compose.onAllNodesWithText("rae@example.com", substring = true).fetchSemanticsNodes().isEmpty())
  }

  @Test fun aTouchThatDoesNotMatchSealsNothing() {
    touch = false
    sheet()
    compose.onNodeWithTag(SAVED_SIGNINS_ADD).performClick()
    compose.onNodeWithTag(SAVED_SIGNINS_SITE).performTextInput("shop.example")
    compose.onNodeWithTag(SAVED_SIGNINS_USERNAME).performTextInput("a")
    compose.onNodeWithTag(SAVED_SIGNINS_PASSWORD).performTextInput("pass-one")
    compose.onNodeWithTag(SAVED_SIGNINS_SAVE).performClick()
    compose.waitUntil(LOAD_MS) { asked.isNotEmpty() }
    compose.waitForIdle()
    assertTrue(store.list().isEmpty())
  }

  @Test fun aSiteAlreadySavedSaysSavingReplacesIt() {
    store.save("https://shop.example", "a".toByteArray(), "pass-one".toByteArray())!!
    sheet()
    compose.onNodeWithTag(SAVED_SIGNINS_ADD).performClick()
    compose.onNodeWithTag(SAVED_SIGNINS_SITE).performTextInput("shop.example")
    compose.onNodeWithText(Words.Settings.SavedSignins.siteReplaces(origin = "https://shop.example")).assertIsDisplayed()
  }

  @Test fun removingAsksFirstAndTakesNoTouch() {
    val entry = store.save("https://shop.example", "a".toByteArray(), "pass-one".toByteArray())!!
    sheet()
    compose.waitUntil(LOAD_MS) { compose.onAllNodesWithText("shop.example").fetchSemanticsNodes().isNotEmpty() }
    compose.onNodeWithTag(SAVED_SIGNINS_REMOVE + entry.id).performClick()
    compose.onNodeWithText(Words.Settings.SavedSignins.removeTitle(site = "shop.example")).assertIsDisplayed()
    assertEquals("asked first: nothing removed yet", 1, store.list().size)
    compose.onNodeWithTag(SAVED_SIGNINS_REMOVE_CONFIRM).performClick()
    compose.waitUntil(LOAD_MS) { store.list().isEmpty() }
    assertTrue("no touch asked", asked.isEmpty())
  }

  @Test fun aKeyGoneWithAFingerprintChangeClearsThemAndSaysSoOnce() {
    store.save("https://shop.example", "a".toByteArray(), "pass-one".toByteArray())!!
    cipher.keyState = SavedSignIns.ValueCipher.KeyState.INVALIDATED
    sheet()
    compose.waitUntil(LOAD_MS) { compose.onAllNodesWithTag(SAVED_SIGNINS_CLEARED).fetchSemanticsNodes().isNotEmpty() }
    compose.onNodeWithText(Words.Settings.SavedSignins.cleared).assertIsDisplayed()
    assertTrue(store.list().isEmpty())
  }

  @Test fun theHintsParentIsOneLabelUpOnlyWhenThereIsOne() {
    assertEquals("decathlon.fr", parentOf("https://www.decathlon.fr"))
    assertEquals("shop.example", parentOf("https://shop.example"))
    assertEquals("example.com", parentOf("https://a.example.com:8443"))
  }
}
