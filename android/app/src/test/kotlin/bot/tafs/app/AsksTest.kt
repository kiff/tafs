package bot.tafs.app

import bot.tafs.app.kiff.Ask
import bot.tafs.app.kiff.AskAct
import bot.tafs.app.kiff.Asks
import bot.tafs.app.kiff.KiffClient
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A computer's ask (design/add-this-mac.md): the phone draws and signs only the acts it has an approval screen for, by the rules
 * every phone shares (vectors/asks-act.json).
 */
class AsksTest {
  private val kiff = "https://api.kiff.dev"
  private val tafs = "https://cloud.tafs.kiff.dev"


  private val vector = KiffClient.json.parseToJsonElement(java.io.File("../../vectors/asks-act.json").readText()).jsonObject
  private fun ask(c: JsonObject) = Ask(
    id = "ask_1", status = "open", computerName = "Mac", method = c.s("method"), url = c.s("url"), body = c.s("body"), bodySha256 = c.s("body_sha256"),
  )
  private fun JsonObject.s(key: String) = this[key]!!.jsonPrimitive.content

  /** The act the shared file names, as this app's [AskAct]. */
  private fun act(a: JsonObject): AskAct = when (a.s("kind")) {
    "confirm_draft" -> AskAct.ConfirmDraft(a.s("draft"))
    "new_card" -> AskAct.NewCard
    "extra_room" -> AskAct.ExtraRoom(a.s("card"))
    "switch" -> AskAct.Switch(a.s("taf"), a.s("version").toInt())
    "go_back" -> AskAct.GoBack(a.s("taf"), a.s("version").toInt())
    "live" -> AskAct.Live(a.s("taf"), a.s("version").toInt())
    "trial_install" -> AskAct.TrialInstall(a.s("taf"))
    else -> error("an act kind this app doesn't know: ${a.s("kind")}")
  }

  /** Each askable act on its own service's host, as the shared file has it (vectors/asks-act.json, which the iPhone reads too). */
  @Test fun eachDrawnCaseIsTheFilesAct() {
    val drawn = vector["drawn"]!!.jsonArray.map { it.jsonObject }
    assertTrue(drawn.isNotEmpty())
    for (c in drawn) assertEquals("${c.s("method")} ${c.s("url")}", act(c["act"]!!.jsonObject), Asks.act(ask(c), vector.s("kiff"), vector.s("tafs")))
    // Every kind the file lists is one this app draws.
    assertEquals(vector["act_kinds"]!!.jsonArray.map { it.jsonPrimitive.content }.toSet(), drawn.map { it["act"]!!.jsonObject.s("kind") }.toSet())
  }

  /** Never drawn, so never signed: each with the file's reason. */
  @Test fun eachNeverDrawnCaseIsNull() {
    val no = vector["never_drawn"]!!.jsonArray.map { it.jsonObject }
    assertTrue(no.isNotEmpty())
    for (c in no) assertNull("${c.s("why")}: ${c.s("method")} ${c.s("url")}", Asks.act(ask(c), vector.s("kiff"), vector.s("tafs")))
  }

  /** Declining is the phone's answer: signed, and by the approval key, as KIFF takes it. */
  @Test fun aDeclineIsSignedByTheApprovalKey() {
    val path = Asks.declinePath("ask_1")
    assertEquals("/v1/me/asks/ask_1/decline", path)
    assertTrue(KiffClient.signsSetup(path))
    assertTrue(KiffClient.grantsAuthority("POST", path))
    assertFalse(Asks.isDecline("/v1/me/asks"))
    assertFalse(Asks.isDecline("/v1/me/asks//decline"))
  }
}
