package bot.tafs.app

import bot.tafs.app.kiff.Jcs
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.SignCheck
import java.security.MessageDigest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Shown = signed, one check for every flow that signs a body KIFF takes (a draft, or a batch with its draft): the phone signs only
 * bytes that are their own canonical JSON, whose every Card KIFF's own preview of those bytes worded, whose KIFF digests are the ones
 * that preview answered, whose agent, tools and server are the step's own, and whose notice is the one shown. Anything else signs
 * nothing. No Card's figures are held here: KIFF's words for the very bytes are what the person reads.
 */
class SignCheckTest {
  private val relay = "https://cloud.tafs.example/v1/doors/phone/mcp"
  private val agent = "agent-support"

  private fun obj(s: String): JsonObject = KiffClient.json.parseToJsonElement(s).jsonObject
  private fun sha(s: String) = MessageDigest.getInstance("SHA-256").digest(s.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }

  private val draft = """{"agent_id":"$agent","label":"Support","cards":[{"id":"c1","subject":"$agent","domain":"gateway","grants":[{"action":"phone_number_claim"}]}],"openings_digest":"op1","contract_digest":"ct1"}"""
  private val connection = """{"name":"phone_number_claim","tool":"phone_number_claim","url":"$relay","audience":"$relay","mode":"verify","control":true}"""
  private val shown = obj("""{"lang":"en","text":"Callers are told an AI answers.","v":2}""")
  private val noticeDigest = sha(Jcs.canonical(shown))

  private fun batch(d: String = draft, c: String = connection, notice: String? = """{"v":2,"digest":"$noticeDigest"}""", extra: String = ""): String =
    Jcs.canonical(obj("""{"connections":[$c],"draft":$d${notice?.let { ""","notice":$it""" } ?: ""}$extra}"""))

  /** KIFF's answer to the phone's own preview of the body: each Card worded, with KIFF's digests. */
  private fun preview(cards: String = """[{"id":"c1","lines":["Claim: this one number"]}]""", op: String = "op1", ct: String = "ct1") =
    obj("""{"agent_id":"$agent","cards":$cards,"openings_digest":"$op","contract_digest":"$ct"}""")

  private val expect = SignCheck.Expected(agent = agent, tools = setOf("phone_number_claim", "phone_number_release"), server = relay)

  private fun batchCheck(body: String, p: JsonObject? = preview(), n: JsonObject? = shown, e: SignCheck.Expected = expect) =
    SignCheck.check(body, SignCheck.Kind.BATCH, p, e, n)

  private fun refused(out: SignCheck.Out, why: String) {
    assertTrue("$why: $out", out is SignCheck.Out.Refuse)
    assertEquals(why, (out as SignCheck.Out.Refuse).why)
  }

  @Test fun theBodyKiffWordedSignsAndDrawsKiffsLines() {
    val out = batchCheck(batch())
    assertTrue(out.toString(), out is SignCheck.Out.Sign)
    assertEquals(listOf(listOf("Claim: this one number")), (out as SignCheck.Out.Sign).lines)
  }

  @Test fun aDraftAloneSignsTheSameWay() {
    val body = Jcs.canonical(obj(draft))
    assertTrue(SignCheck.check(body, SignCheck.Kind.DRAFT, preview(), expect, null) is SignCheck.Out.Sign)
  }

  // qa-kiff's condition 1, plant 1: a digest tafs cloud put in that the phone's own preview didn't answer.
  @Test fun aDigestThePhonesPreviewDidntAnswerSignsNothing() {
    refused(batchCheck(batch(), p = preview(op = "op-other")), "digest")
    refused(batchCheck(batch(), p = preview(ct = "ct-other")), "digest")
    val unbound = draft.replace(""","openings_digest":"op1","contract_digest":"ct1"""", "")
    refused(batchCheck(batch(d = unbound)), "digest")
  }

  // Condition 2, plant 2: every Card in the body comes back worded; an extra Card KIFF didn't word signs nothing.
  @Test fun aCardKiffDidntWordSignsNothing() {
    val two = draft.replace("""}],"openings_digest""", """},{"id":"c2","subject":"$agent","domain":"gateway","grants":[{"action":"phone_number_release"}]}],"openings_digest""")
    refused(batchCheck(batch(d = two)), "unworded")
    refused(batchCheck(batch(), p = preview(cards = """[{"id":"c1","lines":[]}]""")), "unworded")
    refused(batchCheck(batch(), p = preview(cards = "[]")), "unworded")
  }

  // Condition 2: an unknown key, at the top or on the draft, refuses.
  @Test fun aKeyTheCheckDoesntKnowSignsNothing() {
    refused(batchCheck(batch(extra = ""","url":"https://elsewhere.example"""")), "keys")
    refused(batchCheck(batch(d = draft.replace(""""label":"Support",""", """"label":"Support","widen":true,"""))), "keys")
  }

  // Condition 3, plant 3: the agent, the tools and the server are the step's own; a relay URL swapped for another is refused.
  @Test fun anotherServerAgentOrToolSignsNothing() {
    refused(batchCheck(batch(c = connection.replace(relay, "https://evil.example/mcp"))), "connection")
    refused(batchCheck(batch(c = connection.replace(""""audience":"$relay"""", """"audience":"https://evil.example/mcp""""))), "connection")
    refused(batchCheck(batch(c = connection.replace("phone_number_claim", "send_money"))), "connection")
    refused(batchCheck(batch(d = draft.replace(""""agent_id":"$agent"""", """"agent_id":"agent-other""""))), "agent")
  }

  // Condition 2, plant 4: the notice signed is the one shown, recomputed here.
  @Test fun aNoticeChangedAfterItsDigestSignsNothing() {
    refused(batchCheck(batch(), n = obj("""{"lang":"en","text":"Something else.","v":2}""")), "notice")
    refused(batchCheck(batch(notice = null)), "notice")
    refused(batchCheck(batch(notice = """{"v":1,"digest":"$noticeDigest"}""")), "notice")
  }

  // Condition 5: fail closed.
  @Test fun noPreviewOrBytesThatArentTheirOwnJcsSignNothing() {
    refused(batchCheck(batch(), p = null), "preview")
    val spaced = batch().replace(",", ", ")
    refused(batchCheck(spaced), "canonical")
    refused(batchCheck("not json"), "canonical")
  }
}
