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
  private val agent = "agent-support"

  private fun obj(s: String): JsonObject = KiffClient.json.parseToJsonElement(s).jsonObject
  private fun jcs(s: String) = Jcs.canonical(obj(s))

  private val draft = """{"agent_id":"$agent","label":"Support","cards":[{"id":"c1","subject":"$agent","domain":"gateway","grants":[{"action":"phone_number_claim"}]}],"openings_digest":"op1","contract_digest":"ct1"}"""

  /** KIFF's answer to the phone's own preview of the bytes: each Card worded, with KIFF's digests. */
  private fun preview(cards: String = """[{"id":"c1","lines":["Claim: this one number"]}]""", op: String = "op1", ct: String = "ct1") =
    obj("""{"agent_id":"$agent","cards":$cards,"openings_digest":"$op","contract_digest":"$ct"}""")

  private val expect = SignCheck.Expected(agent = agent)

  private fun draftCheck(d: String = draft, p: JsonObject? = preview()) = SignCheck.draft(jcs(d), p, expect)

  private fun refused(out: SignCheck.Out, why: String) {
    assertTrue("$why: $out", out is SignCheck.Out.Refuse)
    assertEquals(why, (out as SignCheck.Out.Refuse).why)
  }

  @Test fun theDraftKiffWordedSignsAndDrawsKiffsLines() {
    val out = draftCheck()
    assertTrue(out.toString(), out is SignCheck.Out.Sign)
    assertEquals(listOf(listOf("Claim: this one number")), (out as SignCheck.Out.Sign).lines)
  }

  // Condition 1: a digest tafs cloud put in that the phone's own preview didn't answer.
  @Test fun aDigestThePhonesPreviewDidntAnswerSignsNothing() {
    refused(draftCheck(p = preview(op = "op-other")), "digest")
    refused(draftCheck(p = preview(ct = "ct-other")), "digest")
    refused(draftCheck(d = draft.replace(""","openings_digest":"op1","contract_digest":"ct1"""", "")), "digest")
  }

  // A built set that replaces Coach's draft names exactly the draft and version the card showed the owner; anything else signs
  // nothing. KIFF decides whether the replacement counts.
  @Test fun aReplacesSignsOnlyNamingTheCardsDraftAtTheShownVersion() {
    val shown = SignCheck.Expected(agent = agent, replaces = SignCheck.Replaces(draft = "drf_coach", version = "v3"))
    fun with(r: String) = draft.replace("""{"agent_id"""", """{"replaces":$r,"agent_id"""")
    fun check(r: String, e: SignCheck.Expected = shown) = SignCheck.draft(jcs(with(r)), preview(), e)
    assertTrue(check("""{"draft":"drf_coach","version":"v3"}""") is SignCheck.Out.Sign)
    // Another draft, another version, an extra key, a missing one, a value that isn't a string, or not an object at all.
    refused(check("""{"draft":"drf_other","version":"v3"}"""), "replaces")
    refused(check("""{"draft":"drf_coach","version":"v2"}"""), "replaces")
    refused(check("""{"draft":"drf_coach","version":"v3","agent":"$agent"}"""), "replaces")
    refused(check("""{"draft":"drf_coach"}"""), "replaces")
    refused(check("""{"draft":"drf_coach","version":3}"""), "replaces")
    refused(check("""{"draft":"","version":"v3"}"""), "replaces")
    refused(check("\"drf_coach\""), "replaces")
    refused(check("null"), "replaces")
    // A step that expects no replacement (Coach's own draft, a start), or a card whose version wasn't read: never signed.
    refused(check("""{"draft":"drf_coach","version":"v3"}""", expect), "replaces")
    refused(check("""{"draft":"drf_coach","version":"v3"}""", SignCheck.Expected(agent, SignCheck.Replaces("drf_coach", null))), "replaces")
    // With no replaces, the built set signs as before.
    assertTrue(SignCheck.draft(jcs(draft), preview(), shown) is SignCheck.Out.Sign)
  }

  // Condition 2, plant 2: every Card in the draft comes back worded; a Card KIFF didn't word signs nothing.
  @Test fun aCardKiffDidntWordSignsNothing() {
    val two = draft.replace("""}],"openings_digest""", """},{"id":"c2","subject":"$agent","domain":"gateway","grants":[{"action":"phone_number_release"}]}],"openings_digest""")
    refused(draftCheck(d = two), "unworded")
    refused(draftCheck(p = preview(cards = """[{"id":"c1","lines":[]}]""")), "unworded")
    // Lines of only characters that draw nothing are no words (table B, B2g/B2h): the Card signs nothing, never drawn blank.
    refused(draftCheck(p = preview(cards = """[{"id":"c1","lines":["\u200B","\u2060\uFEFF \u00AD\u200E"]}]""")), "unworded")
    refused(draftCheck(p = preview(cards = "[]")), "unworded")
  }

  // Condition 2: an unknown key on the draft refuses.
  @Test fun aKeyTheCheckDoesntKnowSignsNothing() {
    refused(draftCheck(d = draft.replace(""""label":"Support",""", """"label":"Support","widen":true,""")), "keys")
  }

  // Condition 3, plant 3: the draft is for the step's own agent, at the top and on each Card.
  @Test fun aDraftForAnotherAgentSignsNothing() {
    refused(draftCheck(d = draft.replace(""""agent_id":"$agent"""", """"agent_id":"agent-other"""")), "agent")
    refused(draftCheck(d = draft.replace(""""subject":"$agent"""", """"subject":"agent-other"""")), "agent")
    // A Card with no subject is no one's: it signs nothing.
    refused(draftCheck(d = draft.replace(""""subject":"$agent",""", "")), "agent")
  }

  // Condition 5: fail closed.
  @Test fun noPreviewOrBytesThatArentTheirOwnJcsSignNothing() {
    refused(draftCheck(p = null), "preview")
    refused(SignCheck.draft(jcs(draft).replace(",", ", "), preview(), expect), "canonical")
    refused(SignCheck.draft("not json", preview(), expect), "canonical")
  }
}
