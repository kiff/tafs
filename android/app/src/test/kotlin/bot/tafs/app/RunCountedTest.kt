package bot.tafs.app

import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.RunResult
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * A run's record count on its result item (docs/api.md, "A run's result": `counted`), as tafs cloud serves it beside the taf's own
 * result. The phone takes tafs cloud's words as they are and derives nothing from them; with none, the card is as before.
 * Fails when the line is dropped or mixed into the taf's words (plant: `counted` read from `result.spoken`).
 */
class RunCountedTest {
  private fun item(extra: String) = RunResult.read(
    KiffClient.json.parseToJsonElement(
      """{"id":"result.run_1","at":"2026-12-10T06:00:00Z","session":"s1","run":"run_1","from":"By Stripe","state":"waiting",
        "result":{"kind":"summary","title":"Refunds","spoken":{"short":"Three refunds went, 45 euros in all."},"body":{"text":"Three refunds."}}
        $extra}""",
    ),
  )!!

  @Test fun theRecordsCountIsReadAsTafsCloudWroteIt() {
    val read = item(""","counted":"  From the Record — done: 1 · waiting for you: 2  """")
    assertEquals("From the Record — done: 1 · waiting for you: 2", read.counted)
    // The taf's own words stay its own: the count is never written into them.
    assertEquals("Three refunds went, 45 euros in all.", read.result!!.short)
  }

  @Test fun noCountMeansNoLine() {
    assertNull(item("").counted)
    assertNull(item(""","counted":"   """").counted)
    // A count that isn't text is no line, never a guess at one.
    assertNull(item(""","counted":3""").counted)
    assertNull(item(""","counted":{"done":1}""").counted)
  }
}
