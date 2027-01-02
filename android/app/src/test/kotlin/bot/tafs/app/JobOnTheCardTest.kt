package bot.tafs.app

import bot.tafs.app.kiff.AgentDraft
import bot.tafs.app.kiff.KiffClient
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * What a taf is for, as its person signs it with a version (KIFF's `job`, quoted in its `card_title`): drawn over the lines of
 * every card with Approve, and no Approve where it's signed and can't be put before them (docs/approvals.md).
 */
class JobOnTheCardTest {
  private val nothing = Char(0x200B).toString()

  private fun draft(title: String?, job: String?): AgentDraft {
    val fields = buildList {
      add("\"id\":\"drf_1\"")
      add("\"version\":\"v2\"")
      add("\"status\":\"draft\"")
      title?.let { add("\"card_title\":" + KiffClient.json.encodeToString(kotlinx.serialization.serializer<String>(), it)) }
      job?.let { add("\"job\":" + KiffClient.json.encodeToString(kotlinx.serialization.serializer<String>(), it)) }
    }
    return KiffClient.json.decodeFromString(AgentDraft.serializer(), "{" + fields.joinToString(",") + "}")
  }

  @Test fun kiffsTitleWithTheJobHeadsTheLines() {
    val d = draft("Invoices: “Bill each finished job”", "Bill each finished job")
    assertEquals("Invoices: “Bill each finished job”", d.headline)
    assertFalse(d.jobUnshown)
  }

  @Test fun whereTheTitleDoesNotReadTheJobAloneIsQuoted() {
    val d = draft(nothing, "Bill each finished job")
    assertEquals("“Bill each finished job”", d.headline)
    assertFalse("the job is drawn, so Approve stands", d.jobUnshown)
  }

  @Test fun aJobThatCanBePutBeforeNobodyHoldsApprove() {
    val d = draft(null, nothing)
    assertNull(d.headline)
    assertTrue("a job is signed that nothing draws", d.jobUnshown)
    assertFalse("and Coach's card gives no yes over it", d.signable)
    assertTrue(draft(nothing, nothing).jobUnshown)
  }

  @Test fun aDraftThatSaysNoJobIsAsBefore() {
    assertFalse(draft(null, null).jobUnshown)
    assertFalse(draft(null, "").jobUnshown)
    assertNull(draft(null, null).headline)
    assertEquals("Invoices", draft("Invoices", null).headline)
  }

  /** Each card with Approve waits on it, and the one view of a draft's lines draws the headline, once. */
  @Test fun everyCardWithApproveWaitsForTheJobToShow() {
    val coach = File("src/main/kotlin/bot/tafs/app/views/CoachViews.kt").readText()
    // Coach's card waits on `signable`, which holds the job's check and the connections' (AgentDraft.signable).
    assertTrue(coach.contains("draftRead = draft != null && draft.signable"))
    assertTrue(coach.contains("enabled = !busy && draft?.signable != false"))
    val model = File("src/main/kotlin/bot/tafs/app/kiff/Versions.kt").readText()
    assertTrue(model.contains("val signable: Boolean get() = !jobUnshown && !connectsUnworded"))
    assertEquals(2, Regex("""jobUnshown\) DraftNotRead|jobUnshown -> DraftNotRead""").findAll(coach).count())
    val versions = File("src/main/kotlin/bot/tafs/app/views/VersionViews.kt").readText()
    assertTrue(versions.contains("if (titled) draft.headline?.let"))
    val needsYou = File("src/main/kotlin/bot/tafs/app/views/NeedsYouView.kt").readText()
    // A computer's ask draws what the taf is for, from the job KIFF keeps with its draft, wherever its own title doesn't hold it
    // word for word (KIFF's title names the taf), and never approves one whose job can't be shown.
    assertEquals("each ask frame draws its job above its draft", 4, Regex("""AskJob\((frame\.draft|it), title\)""").findAll(needsYou).count())
    assertTrue(needsYou.contains("return if (title?.contains(job) == true) null else"))
    assertTrue(needsYou.contains("else if (askFrameDraft(frame)?.jobUnshown == true) null"))
  }
}
