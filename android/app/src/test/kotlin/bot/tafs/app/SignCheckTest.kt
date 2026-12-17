package bot.tafs.app

import bot.tafs.app.kiff.Jcs
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.SignCheck
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Shown = signed, one check for the bodies KIFF takes as they are sent: a draft (`POST /v1/me/agent-drafts`), signed only when every
 * Card in its exact bytes came back worded by this phone's own KIFF preview and its digests are the preview's; and a batch of
 * connections (`POST /v1/connections/batch`, connections alone), signed only when each is the step's own name at the step's own
 * server. No Card's figures are held here.
 */
class SignCheckTest {
  private val relay = "https://cloud.tafs.example/v1/doors/phone/mcp"
  private val agent = "agent-support"

  private fun obj(s: String): JsonObject = KiffClient.json.parseToJsonElement(s).jsonObject
  private fun jcs(s: String) = Jcs.canonical(obj(s))

  private val draft = """{"agent_id":"$agent","label":"Support","cards":[{"id":"c1","subject":"$agent","domain":"gateway","grants":[{"action":"phone_number_claim"}]}],"openings_digest":"op1","contract_digest":"ct1"}"""
  private val connection = """{"name":"phone_number_claim","tool":"phone_number_claim","url":"$relay","audience":"$relay","mode":"verify","control":true}"""

  /** KIFF's answer to the phone's own preview of the bytes: each Card worded, with KIFF's digests. */
  private fun preview(cards: String = """[{"id":"c1","lines":["Claim: this one number"]}]""", op: String = "op1", ct: String = "ct1") =
    obj("""{"agent_id":"$agent","cards":$cards,"openings_digest":"$op","contract_digest":"$ct"}""")

  private val expect = SignCheck.Expected(agent = agent, names = setOf("phone_number_claim", "phone_number_release"), server = relay)

  private fun draftCheck(d: String = draft, p: JsonObject? = preview()) = SignCheck.draft(jcs(d), p, expect)
  private fun connectCheck(c: String = connection, extra: String = "") = SignCheck.connections(jcs("""{"connections":[$c]$extra}"""), expect)

  private fun refused(out: SignCheck.Out, why: String) {
    assertTrue("$why: $out", out is SignCheck.Out.Refuse)
    assertEquals(why, (out as SignCheck.Out.Refuse).why)
  }

  @Test fun theDraftKiffWordedSignsAndDrawsKiffsLines() {
    val out = draftCheck()
    assertTrue(out.toString(), out is SignCheck.Out.Sign)
    assertEquals(listOf(listOf("Claim: this one number")), (out as SignCheck.Out.Sign).lines)
  }

  @Test fun theStepsOwnConnectionsSign() {
    assertTrue(connectCheck() is SignCheck.Out.Sign)
  }

  // qa-kiff's condition 1, plant 1: a digest tafs cloud put in that the phone's own preview didn't answer.
  @Test fun aDigestThePhonesPreviewDidntAnswerSignsNothing() {
    refused(draftCheck(p = preview(op = "op-other")), "digest")
    refused(draftCheck(p = preview(ct = "ct-other")), "digest")
    refused(draftCheck(d = draft.replace(""","openings_digest":"op1","contract_digest":"ct1"""", "")), "digest")
  }

  // Condition 2, plant 2: every Card in the draft comes back worded; a Card KIFF didn't word signs nothing.
  @Test fun aCardKiffDidntWordSignsNothing() {
    val two = draft.replace("""}],"openings_digest""", """},{"id":"c2","subject":"$agent","domain":"gateway","grants":[{"action":"phone_number_release"}]}],"openings_digest""")
    refused(draftCheck(d = two), "unworded")
    refused(draftCheck(p = preview(cards = """[{"id":"c1","lines":[]}]""")), "unworded")
    refused(draftCheck(p = preview(cards = "[]")), "unworded")
  }

  // Condition 2: an unknown key, on the draft, on the batch or on a connection, refuses.
  @Test fun aKeyTheCheckDoesntKnowSignsNothing() {
    refused(draftCheck(d = draft.replace(""""label":"Support",""", """"label":"Support","widen":true,""")), "keys")
    refused(connectCheck(extra = ""","draft":$draft"""), "keys")
    refused(connectCheck(c = connection.replace(""""control":true""", """"control":true,"scope":"all"""")), "keys")
  }

  // Condition 3, plant 3: the agent, the names and the server are the step's own; a relay URL swapped for another is refused.
  @Test fun anotherServerAgentOrNameSignsNothing() {
    refused(connectCheck(c = connection.replace(""""url":"$relay"""", """"url":"https://evil.example/mcp"""")), "connection")
    refused(connectCheck(c = connection.replace(""""audience":"$relay"""", """"audience":"https://evil.example/mcp"""")), "connection")
    refused(connectCheck(c = connection.replace(""""name":"phone_number_claim"""", """"name":"send_money"""")), "connection")
    refused(connectCheck(c = connection.replace(""""control":true""", """"control":false""")), "connection")
    refused(connectCheck(c = "$connection,$connection"), "connection")
  }

  // Condition 3: the draft is for the step's own agent, at the top and on each Card.
  @Test fun aDraftForAnotherAgentSignsNothing() {
    refused(draftCheck(d = draft.replace(""""agent_id":"$agent"""", """"agent_id":"agent-other"""")), "agent")
    refused(draftCheck(d = draft.replace(""""subject":"$agent"""", """"subject":"agent-other"""")), "agent")
  }

  // Condition 5: fail closed.
  @Test fun noPreviewOrBytesThatArentTheirOwnJcsSignNothing() {
    refused(draftCheck(p = null), "preview")
    refused(SignCheck.draft(jcs(draft).replace(",", ", "), preview(), expect), "canonical")
    refused(SignCheck.draft("not json", preview(), expect), "canonical")
    refused(SignCheck.connections(jcs("""{"connections":[$connection]}""").replace(",", ", "), expect), "canonical")
  }
}
