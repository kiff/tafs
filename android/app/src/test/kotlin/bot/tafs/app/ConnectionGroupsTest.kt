package bot.tafs.app

import bot.tafs.app.kiff.ConnectionGroups
import bot.tafs.app.kiff.ConnectionGroups.Group
import bot.tafs.app.kiff.ConnectionGroups.Removal
import bot.tafs.app.kiff.ConnectionGroups.RemoveAnswer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Connections v2 (kiff/work design/connections-v2.md), read from the design's fixture, the same one the Mac's draft reads
 * (`connections/connections-v2.json`, until tafs cloud's `connect-apps` contract carries `groups`). The phone draws the list
 * as sent: strictly decoded, in the server's order, with the server's words, and Remove access never assumes its outcome.
 */
class ConnectionGroupsTest {
  private val fixture = javaClass.getResource("/connections/connections-v2.json")!!.readText()

  @Test fun theListIsReadAsSentInTheServersOrder() {
    val groups = ConnectionGroups.decode(fixture)
    assertEquals(listOf("browser|chrome|pair_example1|", "browser|cloud||", "apps"), groups.map { it.id })
    val chrome = groups[0] as Group.Browser
    assertEquals("Your Chrome test25", chrome.titleWords)
    assertEquals(listOf("mediamarkt.de", "otto.de"), chrome.blocks.single().sites)
    val cloud = groups[1] as Group.Browser
    // Each site once, in the order to draw: the server put the one that needs the person first.
    assertEquals("sncf-connect.com", cloud.blocks[0].sites.first())
    assertEquals("Also used by Rail planner", cloud.blocks[0].usedByWords)
    assertEquals("sncf-connect.com needs you by 3 Dec", cloud.blocks[0].healthWords)
    assertEquals("Sign in again", cloud.blocks[0].statusWords)
    // A taf with its own grant on the same browser is its own block, told apart by its identity line.
    assertEquals(listOf("Shopping scout", "Rail planner"), cloud.blocks.map { it.tafName })
    assertTrue(cloud.blocks[0].identityWords != cloud.blocks[1].identityWords)
    val apps = groups[2] as Group.Apps
    assertEquals("Gmail · connected 12 Nov · last used today 08:00", apps.rows.single().identityWords)
    assertEquals(listOf("grt_ab12cd|taf_scout", "grt_ef34gh|taf_scout", "grt_ij56kl|taf_rail", "grt_mn78op"), ConnectionGroups.ids(groups))
  }

  @Test fun aListThatCantBeDrawnWholeIsUnreadableNeverDrawnInPart() {
    val bad = mapOf(
      "no groups" to """{"about":"x"}""",
      "an unknown kind" to """{"groups":[{"kind":"wallet","rows":[]}]}""",
      "a way that isn't chrome or cloud" to fixture.replace("\"way\": \"cloud\"", "\"way\": \"edge\""),
      "an empty title" to fixture.replace("\"title_words\": \"Cloud browser\"", "\"title_words\": \"\""),
      "a block with no identity line" to fixture.replace("\"identity_words\": \"Your Chrome test25 · connected 28 Nov · last used today 23:52\",", ""),
      "an empty status line" to fixture.replace("\"status_words\": \"Connected\"", "\"status_words\": \"\""),
      "a site that isn't text" to fixture.replace("\"otto.de\"", "7"),
      "an optional line that isn't text" to fixture.replace("\"used_by_words\": \"Used by Rae\"", "\"used_by_words\": 3"),
      "a row with no grant" to fixture.replace("\"grant_id\": \"grt_mn78op\",", ""),
      "not JSON" to "groups:",
    )
    for ((what, text) in bad) assertThrows(what, ConnectionGroups.Unreadable::class.java) { ConnectionGroups.decode(text) }
  }

  @Test fun anOptionalLineMissingOrNullIsJustAbsent() {
    val groups = ConnectionGroups.decode(fixture.replace("\"used_by_words\": \"Used by Rae\",", "\"used_by_words\": null,"))
    assertNull((groups[2] as Group.Apps).rows.single().usedByWords)
    assertNull((groups[0] as Group.Browser).blocks.single().healthWords)
  }

  @Test fun sixSitesThenTheCountOfTheRestInTheServersOrder() {
    val sites = (ConnectionGroups.decode(fixture)[1] as Group.Browser).blocks[0].sites
    val (shown, more) = ConnectionGroups.cut(sites, open = false)
    assertEquals(sites.take(6), shown)
    assertEquals(4, more)
    assertEquals(sites to 0, ConnectionGroups.cut(sites, open = true))
    assertEquals(listOf("a.example") to 0, ConnectionGroups.cut(listOf("a.example"), open = false))
  }

  @Test fun removeAccessNeverAssumesItsOutcome() {
    assertEquals(Removal.Removed(null), ConnectionGroups.next(RemoveAnswer.Removed(null)))
    assertEquals(Removal.Removed("Gmail's sign-in couldn't be revoked at Google"), ConnectionGroups.next(RemoveAnswer.Removed("Gmail's sign-in couldn't be revoked at Google")))
    assertEquals(Removal.Refused("planque refused"), ConnectionGroups.next(RemoveAnswer.Refused("planque refused")))
    // No answer by the deadline, or one it can't read: check once, never a second remove.
    assertEquals(Removal.Checking, ConnectionGroups.next(null))
    assertEquals(Removal.Checking, ConnectionGroups.next(RemoveAnswer.Unknown))
    // After that one read: disconnected is removed; still connected is "not confirmed yet", never "wasn't removed".
    assertEquals(Removal.Removed(null), ConnectionGroups.afterCheck(stillConnected = false, words = "Not confirmed yet"))
    assertEquals(Removal.NotConfirmed("Not confirmed yet"), ConnectionGroups.afterCheck(stillConnected = true, words = "Not confirmed yet"))
    assertFalse(ConnectionGroups.afterCheck(true, "Not confirmed yet") is Removal.Refused)
    assertEquals(20_000L, ConnectionGroups.REMOVE_DEADLINE_MS)
  }

  @Test fun itStaysOffUntilTafsCloudSendsGroups() {
    assertFalse(ConnectionGroups.enabled)
  }
}
