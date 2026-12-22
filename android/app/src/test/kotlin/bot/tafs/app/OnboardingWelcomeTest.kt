package bot.tafs.app

import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.text.LinkAnnotation
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.model.ConsentTick
import bot.tafs.app.model.Legal
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.OnboardingView
import bot.tafs.app.views.linked
import bot.tafs.app.views.ContinueOutcome
import bot.tafs.app.views.continueOutcome
import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.AppSignInRefused
import bot.tafs.app.kiff.VendorSignInCancelled
import androidx.compose.ui.test.onAllNodesWithTag
import org.junit.Assert.fail
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.setValue
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The welcome with one tick (docs/onboarding.md, step 1): Continue waits on it, the sample never does, and off it's as it ships. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class OnboardingWelcomeTest {
  @get:Rule val compose = createComposeRule()

  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  @Test fun continueWaitsOnTheTick() {
    var signIn = 0
    var sample = 0
    compose.setContent { TafsTheme { OnboardingView(onSample = { sample += 1 }, signInInApp = { _, _ -> signIn += 1 }) } }
    compose.onNodeWithTag("onboarding.continue").assertIsNotEnabled().performClick()
    assertEquals("Continue does nothing before the tick", 0, signIn)
    // The sample never waits on the tick.
    compose.onNodeWithText(Words.Sample.tryIt).performClick()
    assertEquals(1, sample)
    compose.onNodeWithTag("onboarding.tick").performScrollTo().performClick()
    compose.onNodeWithTag("onboarding.continue").assertIsEnabled().performClick()
    compose.waitForIdle()
    assertEquals(1, signIn)
    // Unticked again, Continue waits again.
    compose.onNodeWithTag("onboarding.tick").performScrollTo().performClick()
    compose.onNodeWithTag("onboarding.continue").assertIsNotEnabled()
  }

  /** Unticked while Continue waits on KIFF's page: the wait ends, the sign-in reads the tick off, and nothing is said. */
  @Test fun untickingWhileItWaitsEndsTheSignInQuietly() {
    var ended = 0
    var ticked: () -> Boolean = { true }
    val waiting = kotlinx.coroutines.CompletableDeferred<Unit>()
    compose.setContent {
      TafsTheme {
        OnboardingView(onSample = {}, termsVersion = { "v" },
          // As the app's: ending the wait replaces the tab, and the sign-in ends with VendorSignInReplaced.
          signInInApp = { _, stillTicked -> ticked = stillTicked; waiting.await() },
          endSignIn = { ended += 1; waiting.completeExceptionally(bot.tafs.app.kiff.VendorSignInReplaced()) })
      }
    }
    compose.onNodeWithTag("onboarding.tick").performScrollTo().performClick()
    compose.onNodeWithTag("onboarding.continue").performClick()
    compose.waitForIdle()
    assertTrue("ticked while it waits", ticked())
    compose.onNodeWithTag("onboarding.tick").performScrollTo().performClick()
    compose.waitForIdle()
    assertEquals("the wait ended", 1, ended)
    assertFalse("the sign-in reads the tick off", ticked())
    assertTrue(compose.onAllNodesWithTag("onboarding.problem").fetchSemanticsNodes().isEmpty())
  }

  /** A tablet's phone way, unticked while it reads the terms: nothing opens. */
  @Test fun thePhoneWayReadsTheTickAfterItsWait() {
    var opened = 0
    val terms = kotlinx.coroutines.CompletableDeferred<String>()
    var reads = 0
    compose.setContent {
      TafsTheme {
        OnboardingView(onSample = {}, signInInApp = { _, _ -> }, termsVersion = { reads += 1; if (reads == 1) throw java.io.IOException("offline") else terms.await() },
          onSignInWithPhone = { _ -> opened += 1 })
      }
    }
    compose.waitForIdle()
    compose.onNodeWithTag("onboarding.tick").performScrollTo().performClick()
    compose.onNodeWithTag("onboarding.with_phone").performClick()
    compose.waitForIdle()
    compose.onNodeWithTag("onboarding.tick").performScrollTo().performClick()
    terms.complete("v2")
    compose.waitForIdle()
    assertEquals("unticked while the terms were read: nothing opens", 0, opened)
  }

  /** Continue signs in inside tafs with the terms version the tick showed, and its button waits while it runs. */
  @Test fun continueSignsInWithTheTermsTheTickShowed() {
    val sent = mutableListOf<String?>()
    compose.setContent {
      TafsTheme {
        OnboardingView(onSample = {},
          signInInApp = { t, _ -> sent += t }, termsVersion = { "2026-11-14" })
      }
    }
    compose.onNodeWithTag("onboarding.tick").performScrollTo().performClick()
    compose.onNodeWithTag("onboarding.continue").performClick()
    compose.waitForIdle()
    assertEquals(listOf<String?>("2026-11-14"), sent)
  }

  /** Terms that changed since the tick untick the box and say so; Continue then waits on the new tick, with the new version. */
  @Test fun termsThatChangedUntickTheBoxAndSaySo() {
    val sent = mutableListOf<String?>()
    var version = "2026-11-14"
    compose.setContent {
      TafsTheme {
        OnboardingView(onSample = {},
          signInInApp = { t, _ -> sent += t; if (sent.size == 1) { version = "2026-11-20"; throw AppSignInRefused(AppModel.TERMS_OUTDATED) } },
          termsVersion = { version })
      }
    }
    compose.onNodeWithTag("onboarding.tick").performScrollTo().performClick()
    compose.onNodeWithTag("onboarding.continue").performClick()
    compose.waitForIdle()
    compose.onNodeWithTag("onboarding.terms_changed").assertExists()
    compose.onNodeWithText(Words.Onboarding.termsChanged).assertExists()
    compose.onNodeWithTag("onboarding.continue").assertIsNotEnabled()
    compose.onNodeWithTag("onboarding.tick").performScrollTo().performClick()
    compose.onNodeWithTag("onboarding.continue").performClick()
    compose.waitForIdle()
    assertEquals(listOf<String?>("2026-11-14", "2026-11-20"), sent)
  }

  /** Closing KIFF's page says nothing; anything else says signing in didn't work, and the tick stays. */
  @Test fun aSignInThatDidntWorkSaysSoAndAClosedPageSaysNothing() {
    var fail: Exception = VendorSignInCancelled()
    compose.setContent {
      TafsTheme { OnboardingView(onSample = {}, signInInApp = { _, _ -> throw fail }, termsVersion = { "v" }) }
    }
    compose.onNodeWithTag("onboarding.tick").performScrollTo().performClick()
    compose.onNodeWithTag("onboarding.continue").performClick()
    compose.waitForIdle()
    assertTrue(compose.onAllNodesWithTag("onboarding.problem").fetchSemanticsNodes().isEmpty())
    fail = AppSignInRefused(AppSignInRefused.STATE_MISMATCH)
    compose.onNodeWithTag("onboarding.continue").assertIsEnabled().performClick()
    compose.waitForIdle()
    compose.onNodeWithText(Words.SignIn.didntWork).assertExists()
    compose.onNodeWithTag("onboarding.continue").assertIsEnabled()
  }

  /**
   * The K5 pass of 21 Nov: KIFF's page ended on "This sign-in has expired" and the person closed the tab; Continue stayed greyed
   * with nothing said, for the tab's 15 minutes. Back from the tab with no answer, the wait ends, Continue says it didn't work,
   * and it can be tapped again. While the tab is open, Continue waits.
   */
  @Test fun backFromTheTabWithNoAnswerFreesContinueAndSaysSo() {
    var left by androidx.compose.runtime.mutableStateOf(false)
    var ended = 0
    val waiting = kotlinx.coroutines.CompletableDeferred<Unit>()
    compose.setContent {
      TafsTheme {
        OnboardingView(
          onSample = {}, termsVersion = { "v" },
          signInInApp = { _, _ -> waiting.await() },
          signInLeft = left,
          endSignIn = { ended++; waiting.completeExceptionally(bot.tafs.app.kiff.VendorSignInReplaced()) },
        )
      }
    }
    compose.onNodeWithTag("onboarding.tick").performScrollTo().performClick()
    compose.onNodeWithTag("onboarding.continue").performClick()
    compose.waitForIdle()
    // The tab is open: Continue waits, and nothing is ended.
    compose.onNodeWithTag("onboarding.continue").assertIsNotEnabled()
    assertEquals(0, ended)
    // The person is back in tafs with no answer from the tab.
    left = true
    compose.waitForIdle()
    assertEquals(1, ended)
    compose.onNodeWithText(Words.SignIn.didntWork).assertExists()
    compose.onNodeWithTag("onboarding.continue").assertIsEnabled()
  }

  /** Where KIFF isn't offered, Continue says so in KIFF's words, not "didn't work". */
  @Test fun aRegionRefusalSaysKiffsWords() {
    val words = "KIFF isn't available where you are right now. We offer it only in the countries and regions where Anthropic's Claude is available."
    compose.setContent {
      TafsTheme {
        OnboardingView(onSample = {}, termsVersion = { "v" },
          signInInApp = { _, _ -> throw bot.tafs.app.kiff.KiffError.Server(403, "region_unsupported", code = "region_unsupported", words = words) })
      }
    }
    compose.onNodeWithTag("onboarding.tick").performScrollTo().performClick()
    compose.onNodeWithTag("onboarding.continue").performClick()
    compose.waitForIdle()
    compose.onNodeWithText(words).assertExists()
    assertTrue(compose.onAllNodesWithText(Words.SignIn.didntWork).fetchSemanticsNodes().isEmpty())
  }

  /**
   * While signing in inside the app is off (KIFF's `unsupported_client`, K5 on 21 Nov), Continue says so: KIFF's `words` when it
   * sends them, else the app's line in the person's language; never "didn't work".
   */
  @Test fun signingInInsideTheAppNotOnSaysSo() {
    compose.setContent {
      TafsTheme {
        OnboardingView(onSample = {}, termsVersion = { "v" },
          signInInApp = { _, _ -> throw bot.tafs.app.kiff.KiffError.Server(400, "unsupported_client") })
      }
    }
    compose.onNodeWithTag("onboarding.tick").performScrollTo().performClick()
    compose.onNodeWithTag("onboarding.continue").performClick()
    compose.waitForIdle()
    compose.onNodeWithText(Words.SignIn.inAppNotOn).assertExists()
    assertTrue(compose.onAllNodesWithText(Words.SignIn.didntWork).fetchSemanticsNodes().isEmpty())
  }

  /** A tablet's second way, Sign in with your phone, waits on the same tick; a phone has none. */
  @Test fun aTabletsPhoneWayWaitsOnTheTickToo() {
    val sent = mutableListOf<String>()
    var changed by mutableIntStateOf(0)
    compose.setContent {
      TafsTheme {
        OnboardingView(onSample = {}, signInInApp = { _, _ -> }, termsVersion = { "2026-11-14" },
          onSignInWithPhone = { v -> sent += v }, phoneTermsChanged = changed)
      }
    }
    compose.onNodeWithTag("onboarding.with_phone").assertIsNotEnabled()
    compose.onNodeWithTag("onboarding.tick").performScrollTo().performClick()
    compose.onNodeWithTag("onboarding.with_phone").assertIsEnabled().performClick()
    compose.waitForIdle()
    assertEquals("the pairing carries the version the tick agreed to", listOf("2026-11-14"), sent)
    assertTrue("the old way never shows beside Continue", compose.onAllNodesWithText(Words.SignIn.withKiff).fetchSemanticsNodes().isEmpty())
    // KIFF says the terms changed: the box is unticked and says why.
    changed = 1
    compose.waitForIdle()
    compose.onNodeWithTag("onboarding.terms_changed").assertExists()
    compose.onNodeWithTag("onboarding.with_phone").assertIsNotEnabled()
  }

  /** A rotation recreates the welcome with the same count: an answer already handled never unticks the box again. */
  @Test fun aHandledTermsChangeIsNeverAppliedTwice() {
    val restore = androidx.compose.ui.test.junit4.StateRestorationTester(compose)
    restore.setContent {
      TafsTheme {
        OnboardingView(onSample = {}, signInInApp = { _, _ -> }, termsVersion = { "v" },
          onSignInWithPhone = {}, phoneTermsChanged = 1)
      }
    }
    compose.waitForIdle()
    compose.onNodeWithTag("onboarding.terms_changed").assertExists()
    // Ticked again after reading the new terms, then the screen is recreated: the tick stays.
    compose.onNodeWithTag("onboarding.tick").performScrollTo().performClick()
    restore.emulateSavedInstanceStateRestore()
    compose.waitForIdle()
    compose.onNodeWithTag("onboarding.with_phone").assertIsEnabled()
  }

  /** With no terms version to send, the phone way opens nothing and says it didn't work: consent is never skipped. */
  @Test fun noTermsVersionNoPhoneWay() {
    var opened = 0
    compose.setContent {
      TafsTheme {
        OnboardingView(onSample = {}, signInInApp = { _, _ -> }, termsVersion = { throw java.io.IOException("offline") },
          onSignInWithPhone = { _ -> opened += 1 })
      }
    }
    compose.onNodeWithTag("onboarding.tick").performScrollTo().performClick()
    compose.onNodeWithTag("onboarding.with_phone").performClick()
    compose.waitForIdle()
    assertEquals(0, opened)
    compose.onNodeWithText(Words.SignIn.didntWork).assertExists()
  }

  @Test fun aPhoneHasNoPhoneWay() {
    compose.setContent { TafsTheme { OnboardingView(onSample = {}, signInInApp = { _, _ -> }, termsVersion = { "v" }) } }
    assertTrue(compose.onAllNodesWithTag("onboarding.with_phone").fetchSemanticsNodes().isEmpty())
    // Nor the old Sign in with KIFF: it would sign in with the box unticked and no consent recorded (#1532).
    assertTrue(compose.onAllNodesWithText(Words.SignIn.withKiff).fetchSemanticsNodes().isEmpty())
    compose.onNodeWithTag("onboarding.continue").assertIsNotEnabled()
  }

  @Test fun eachEndingHasItsOutcome() {
    assertEquals(ContinueOutcome.Quiet, continueOutcome(VendorSignInCancelled()))
    assertEquals(ContinueOutcome.Quiet, continueOutcome(AppSignInRefused("access_denied")))
    assertEquals(ContinueOutcome.TermsChanged, continueOutcome(AppSignInRefused(AppModel.TERMS_OUTDATED)))
    assertEquals(ContinueOutcome.Problem, continueOutcome(AppSignInRefused(AppSignInRefused.STATE_MISMATCH)))
    // Signing in inside the app is off (KIFF's switch), from authorize or from KIFF's API: said plainly.
    assertEquals(ContinueOutcome.NotOn, continueOutcome(AppSignInRefused("unsupported_client")))
    assertEquals(ContinueOutcome.NotOn, continueOutcome(bot.tafs.app.kiff.KiffError.Server(400, "unsupported_client")))
    assertEquals(ContinueOutcome.Problem, continueOutcome(bot.tafs.app.kiff.KiffError.Server(400, "invalid_grant")))
    assertEquals(ContinueOutcome.Problem, continueOutcome(java.io.IOException("offline")))
    // The wait a left tab ended: said as "didn't work", never quiet.
    assertEquals(ContinueOutcome.Problem, continueOutcome(bot.tafs.app.kiff.VendorSignInReplaced()))
  }

  @Test fun theTickAgreesOnlyWhenTicked() {
    assertFalse(ConsentTick().canContinue)
    assertTrue(ConsentTick().toggled().canContinue)
    assertFalse(ConsentTick().toggled().toggled().canContinue)
  }

  /** Each link sits where the language puts it, with its own words and page; the rest of the line is as written. */
  @Test fun theLinksSitWhereTheLineSaysAndOpenTheirPages() {
    val line = linked(Words.Onboarding.consentTick(kiffTerms = "\u0001", tafsTerms = "\u0002"),
      listOf(Words.Onboarding.kiffTerms to Legal.kiffTerms("en"), Words.Onboarding.tafsTerms to Legal.terms("en")))
    assertEquals(Words.Onboarding.consentTick(kiffTerms = Words.Onboarding.kiffTerms, tafsTerms = Words.Onboarding.tafsTerms), line.text)
    val urls = line.getLinkAnnotations(0, line.length).map { (it.item as LinkAnnotation.Url).url to line.text.substring(it.start, it.end) }
    assertEquals(listOf("https://kiff.dev/terms" to Words.Onboarding.kiffTerms, "https://kiff.dev/tafs/terms" to Words.Onboarding.tafsTerms), urls)
  }

  @Test fun kiffsPagesInTheLinesLanguage() {
    assertEquals("https://kiff.dev/de/terms", Legal.kiffTerms("de"))
    assertEquals("https://kiff.dev/pl/privacy", Legal.kiffPrivacy("pl"))
    assertEquals("https://kiff.dev/privacy", Legal.kiffPrivacy("en"))
    assertEquals("https://kiff.dev/terms", Legal.kiffTerms("sw"))
  }
}
