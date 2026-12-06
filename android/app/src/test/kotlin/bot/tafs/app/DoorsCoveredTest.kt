package bot.tafs.app

import bot.tafs.app.app.TafDoors
import bot.tafs.app.kiff.CaseProposal
import bot.tafs.app.kiff.DoorsRead
import bot.tafs.app.kiff.KiffClient
import java.io.File
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A door's items on a drawn thread show only on it (contracts/doors-covered.json), and a held draft's concerns come with it
 * (contracts/door-case-concerns.json), against tafs cloud's own answers (docs/doors.md#cases).
 */
class DoorsCoveredTest {
  private fun contract(name: String) = KiffClient.json.parseToJsonElement(File("../../contracts/$name").readText()).jsonObject["answer"]!!.jsonObject

  private val covered = contract("doors-covered.json")

  /** Each item as the contract sends it, with the fields it leaves out (they aren't what it's about) filled in. */
  private fun full(item: JsonElement, i: Int, fill: Map<String, String>) =
    JsonObject(fill.mapValues { JsonPrimitive(it.value.replace("#", "$i")) } + item.jsonObject)

  private val read = KiffClient.json.decodeFromString(
    DoorsRead.serializer(),
    JsonObject(
      mapOf(
        "knocks" to kotlinx.serialization.json.JsonArray(covered["knocks"]!!.jsonArray.mapIndexed { i, k -> full(k, i, mapOf("id" to "k#", "door" to "d-1", "app" to "email", "at" to "2026-12-06T00:00:00Z")) }),
        "replies" to kotlinx.serialization.json.JsonArray(covered["replies"]!!.jsonArray.mapIndexed { i, r -> full(r, i, mapOf("door" to "d-1", "text" to "Hi", "text_sha256" to "x", "at" to "2026-12-06T00:00:00Z")) }),
        "unanswered" to kotlinx.serialization.json.JsonArray(covered["unanswered"]!!.jsonArray.mapIndexed { i, u -> full(u, i, mapOf("door" to "d-1", "at" to "2026-12-06T00:00:00Z")) }),
      ),
    ).toString(),
  )
  private val drawn = covered["cases"]!!.jsonArray.map { it.jsonPrimitive.content }.toSet()

  private fun doors(coveredCases: Set<String>) =
    TafDoors(knocks = read.knocks, replies = read.replies, unanswered = read.unanswered, coveredCases = coveredCases)

  @Test fun eachItemIsReadWithItsCase() {
    assertEquals(1, read.knocks.size)
    assertEquals(1, read.replies.size)
    assertEquals(1, read.unanswered.size)
    assertTrue(read.knocks.single().case in drawn && read.replies.single().case in drawn && read.unanswered.single().case in drawn)
  }

  @Test fun anItemOnADrawnThreadShowsOnlyThere() {
    val d = doors(drawn)
    assertTrue(d.openKnocks.isEmpty())
    assertTrue(d.shownReplies.isEmpty())
    assertTrue(d.shownUnanswered.isEmpty())
  }

  @Test fun aFailedOr404ReadOfTheThreadsHidesNothing() {
    val d = doors(emptySet())
    assertEquals(1, d.openKnocks.size)
    assertEquals(1, d.shownReplies.size)
    assertEquals(1, d.shownUnanswered.size)
  }

  @Test fun anItemOnAnotherThreadOrOnNoneStillShows() {
    val d = doors(setOf("c-another"))
    assertEquals(1, d.openKnocks.size)
    assertEquals(1, d.shownReplies.size)
    assertFalse(d.covers(null))
    assertFalse(doors(drawn).covers(null))
  }

  @Test fun aHeldDraftsConcernsComeInThePersonsLanguage() {
    val answer = contract("door-case-concerns.json")
    for (lang in listOf("fr", "en")) {
      val proposal = answer[lang]!!.jsonObject["proposal"]!!.jsonObject
      val read = KiffClient.json.decodeFromString(CaseProposal.serializer(), proposal.toString())
      assertEquals(proposal["concerns"]!!.jsonArray.map { it.jsonPrimitive.content }, read.heldConcerns.lines)
      assertFalse(read.heldConcerns.unread)
    }
    // A reason this build can't read is said, never dropped silently.
    val odd = KiffClient.json.decodeFromString(CaseProposal.serializer(), """{"kind":"draft","concerns":[{"later":1},"it names a site"]}""")
    assertEquals(listOf("it names a site"), odd.heldConcerns.lines)
    assertTrue(odd.heldConcerns.unread)
  }
}
