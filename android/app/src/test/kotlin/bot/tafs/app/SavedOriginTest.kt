package bot.tafs.app

import bot.tafs.app.kiff.SavedOrigin
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** A saved sign-in's origin matches a release's only exactly: the same host after IDNA, and the same port. */
class SavedOriginTest {
  private val site = "https://www.decathlon.fr"

  /** Cyrillic small ie (U+0435), which looks like a Latin e, built from its code point. */
  private val cyrillicE = String(intArrayOf(0x435), 0, 1)

  @Test fun theSameOriginMatchesWrittenAnyEquivalentWay() {
    assertTrue(SavedOrigin.matches(site, site))
    assertTrue(SavedOrigin.matches(site, "HTTPS://WWW.Decathlon.FR/"))
    assertTrue(SavedOrigin.matches(site, "https://www.decathlon.fr:443"))
    assertTrue(SavedOrigin.matches(site, "https://www.decathlon.fr."))
    assertEquals(site, SavedOrigin.exact(" https://www.decathlon.fr/ "))
  }

  @Test fun anotherPortIsAnotherOrigin() {
    assertFalse(SavedOrigin.matches(site, "https://www.decathlon.fr:8443"))
    assertEquals("https://www.decathlon.fr:8443", SavedOrigin.exact("https://www.decathlon.fr:8443"))
  }

  @Test fun aSubdomainOrTheParentIsAnotherOrigin() {
    assertFalse(SavedOrigin.matches(site, "https://login.www.decathlon.fr"))
    assertFalse(SavedOrigin.matches(site, "https://decathlon.fr"))
    assertFalse(SavedOrigin.matches("https://decathlon.fr", site))
  }

  @Test fun aLookalikeInOtherLettersIsAnotherOrigin() {
    val lookalike = "https://www.d${cyrillicE}cathlon.fr"
    val exact = SavedOrigin.exact(lookalike)
    assertTrue("written in punycode: $exact", exact!!.startsWith("https://www.xn--"))
    assertFalse(SavedOrigin.matches(site, lookalike))
    // Saved under its punycode form, it's the same origin as the Unicode one, and only that.
    assertTrue(SavedOrigin.matches(exact, lookalike))
    assertTrue(SavedOrigin.matches(lookalike, exact))
    // With a port, the port is kept for a name that isn't ASCII too.
    assertEquals("$exact:8443", SavedOrigin.exact("$lookalike:8443"))
    assertFalse(SavedOrigin.matches(lookalike, "$lookalike:8443"))
  }

  @Test fun onlyABareHttpsOriginIsOne() {
    for (bad in listOf(
      "http://www.decathlon.fr", "www.decathlon.fr", "https://", "https://user@www.decathlon.fr",
      "https://www.decathlon.fr/login", "https://www.decathlon.fr?x=1", "https://www.decathlon.fr#a",
      "https://www.decathlon.fr:0", "https://www.decathlon.fr:99999", "https://[::1]", "",
      "https://www.d${cyrillicE}cathlon.fr:x", "https://a:b:c",
    )) {
      assertNull(bad, SavedOrigin.exact(bad))
      assertFalse(bad, SavedOrigin.matches(bad, bad))
    }
  }
}
