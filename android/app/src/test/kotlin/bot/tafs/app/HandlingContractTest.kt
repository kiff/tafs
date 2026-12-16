package bot.tafs.app

import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.HandlingPage
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * The running list's full page as tafs cloud's own test writes it (`contracts/taf-handling*.json`): Android reads each file's
 * answer to the groups, titles, rows and targets it draws, in the served language.
 */
class HandlingContractTest {
  private fun answer(name: String) =
    KiffClient.json.parseToJsonElement(java.io.File("../../contracts/$name").readText()).jsonObject.getValue("answer")

  @Test fun theFirstPageNamesTheCaseThatNeedsThePersonAndWhatOpensIt() {
    val page = HandlingPage.read(answer("taf-handling.json"))!!
    val group = page.groups.single()
    assertEquals("need_you", group.group)
    assertEquals("Needs you", group.title)
    val item = group.items.single()
    assertEquals("Needs you", item.row.line)
    assertEquals("email", item.row.door)
    assertEquals(HandlingPage.Open.Case("taf-aaaa0000000000000000", "c-0000000000000000000000"), item.open)
  }

  @Test fun aClosedCaseIsDrawnInItsServedLanguageUnderItsDay() {
    val page = HandlingPage.read(answer("taf-handling-closed.json"))!!
    val group = page.groups.single()
    assertEquals("today", group.group)
    assertEquals("Heute", group.title)
    assertEquals("Geschlossen", group.items.single().row.line)
    assertEquals("E-Mail", group.items.single().row.door)
  }
}
