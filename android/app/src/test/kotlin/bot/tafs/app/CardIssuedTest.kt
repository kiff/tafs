package bot.tafs.app

import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.tafsUsing
import bot.tafs.app.kiff.Home
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.KiffMapping
import bot.tafs.app.model.Res
import bot.tafs.app.model.Taf
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * A taf that never had a Card (a taf with no app) and one whose Cards were all revoked both come with no live Card and
 * `active: false`; only tafs cloud's `card.issued` tells them apart (docs/api.md, `GET /v1/home`). The first draws no Card and
 * is never read as revoked; the second keeps "Revoked". An older tafs cloud sends no `issued`, and the app reads it as before.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class CardIssuedTest {
  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  private fun taf(card: String, state: String = "idle"): Taf {
    val home = """{"tafs":[{"id":"taf_1","name":"Coffee filter reminder","kiff_agent":"agt-1","color":1,"state":"$state",
      "card":$card}],"others":[],"removing":[]}"""
    return KiffMapping.taf(KiffClient.json.decodeFromString<Home>(home).tafs.single(), "You")
  }

  @Test fun aTafThatNeverHadACardIsNotRevokedAndDrawsNoCard() {
    val t = taf("""{"ids":[],"active":false,"issued":false}""")
    assertFalse(t.card.revoked)
    assertFalse(t.card.issued)
    assertTrue(t.shownCards.isEmpty())
  }

  @Test fun aTafWhoseCardsWereAllRevokedStillReadsRevoked() {
    val t = taf("""{"ids":[],"active":false,"issued":true}""", state = "stopped")
    assertTrue(t.card.revoked)
    assertEquals(1, t.shownCards.size)
    assertFalse(t.shownCards.single().active)
  }

  @Test fun anOlderTafsCloudWithNoIssuedReadsAsBefore() {
    val t = taf("""{"ids":[],"active":false}""")
    assertTrue(t.card.revoked)
    assertEquals(1, t.shownCards.size)
  }

  /** A taf that never had a Card isn't named as using a connection when the owner disconnects it, as it wasn't before `issued`. */
  @Test fun aTafThatNeverHadACardUsesNoConnection() {
    val grant = bot.tafs.app.kiff.Grant(id = "g1", tools = listOf("gmail_send"))
    fun using(card: String) = bot.tafs.app.app.AppState(tafs = listOf(taf(card).copy(tools = listOf("gmail_send")))).tafsUsing(grant).map { it.id }
    assertTrue(using("""{"ids":[],"active":false,"issued":false}""").isEmpty())
    assertEquals(listOf("agt-1"), using("""{"ids":["c1"],"active":true,"issued":true}"""))
  }

  @Test fun aCardInForceIsNeitherRevokedNorHidden() {
    val t = taf("""{"ids":["c1"],"active":true,"issued":true}""")
    assertFalse(t.card.revoked)
    assertEquals(1, t.shownCards.size)
    assertTrue(t.shownCards.single().active)
  }
}
