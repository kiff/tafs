package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.AgentDraft
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.TafsCloud
import bot.tafs.app.model.ToolKind
import bot.tafs.app.model.ToolKinds
import java.net.URI
import java.time.Instant
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The person's kinds in the setup confirm (design/coach-tool-kinds.md §4): the preview read with the picks, whose "You said…" lines
 * and kinds_said the confirm carries; with picks but no preview read for exactly them, nothing is signed.
 */
class KindConfirmTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  private val draftPath = "/v1/me/agent-drafts/d1"
  private val cards = Json { ignoreUnknownKeys = true }.decodeFromString<List<bot.tafs.app.kiff.DraftCard>>(
    """[{"id":"rae-refund","grants":[{"action":"details","tool_class":"irreversible","kind_floor":"read","kind_unknown":true,"kind_choices":["read","irreversible","delete"]}]}]""",
  )
  private val rows = ToolKinds.rows(cards)
  private val picked = """{"id":"d1","version":"3","cards":[{"id":"rae-refund","kinds_said":"sha256:ab","lines":["You said details only reads."],""" +
    """"grants":[{"action":"details","tool_class":"irreversible","kind":"read","kind_from":"person","kind_choices":["irreversible","delete"]}]}]}"""

  private suspend fun model(): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":[]}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return AppModel(null, signer, KiffClient(transport), TafsCloud(transport), secrets, clock = { Instant.parse("2026-12-13T17:00:00Z") }, sampleReplyDelayMs = 0)
      .also { it.restore(); it.refresh() }
  }

  @Test fun thePreviewAsksWithEachPickAndTheConfirmCarriesThemAndTheDigests() = runTest {
    val kiff = KiffClient(transport, token = "tok").also { it.tenant = "t_01" }
    transport.answer("GET $draftPath", 200, picked)
    val preview = kiff.draftPicked("d1", mapOf("details" to "read", "a b" to "delete"))
    val url = transport.requestsTo("GET $draftPath").single().url
    assertEquals("kind=a+b%3Adelete&kind=details%3Aread", URI.create(url).rawQuery)
    assertEquals("sha256:ab", preview.cards!!.single().kindsSaid)
    transport.answer("POST $draftPath/confirm", 200, """{"id":"d1","status":"confirmed"}""")
    kiff.confirmDraft("d1", "3", mapOf("details" to "read"), mapOf("rae-refund" to "sha256:ab"))
    val body = Json.parseToJsonElement(String(transport.requestsTo("POST $draftPath/confirm").single().body!!)).jsonObject
    assertEquals("3", body["version"]!!.jsonPrimitive.content)
    assertEquals("read", body["kinds"]!!.jsonObject["details"]!!.jsonPrimitive.content)
    assertEquals("sha256:ab", body["kinds_said"]!!.jsonObject["rae-refund"]!!.jsonPrimitive.content)
  }

  @Test fun aConfirmCarriesOnlyPicksItReadThePreviewFor() = runTest {
    val m = model()
    val draft = AgentDraft(id = "d1", version = "3", cards = cards)
    val key = ToolKinds.pickKey(draft)
    assertNull("no picks: the confirm as before", m.kindsToConfirm(draft))
    transport.answer("GET $draftPath", 200, picked)
    m.pickKind(key, rows, "details", ToolKind.read)
    m.readKindPreview(key)
    assertEquals(AppModel.KindsToConfirm.Picked(mapOf("details" to "read"), mapOf("rae-refund" to "sha256:ab")), m.kindsToConfirm(draft))
    // A Card at another version has no preview: refused, never confirmed with old lines.
    m.pickKind(ToolKinds.pickKey(draft.copy(version = "4")), rows, "details", ToolKind.read)
    assertEquals(AppModel.KindsToConfirm.Refused, m.kindsToConfirm(draft.copy(version = "4")))
    // A preview without the digests KIFF holds the confirm to: refused, never sent without them.
    transport.answer("GET $draftPath", 200, picked.replace(""""kinds_said":"sha256:ab",""", ""))
    m.readKindPreview(key)
    assertEquals(AppModel.KindsToConfirm.Refused, m.kindsToConfirm(draft))
    transport.answer("GET $draftPath", 200, picked)
    m.readKindPreview(key)
    assertTrue(m.kindsToConfirm(draft) is AppModel.KindsToConfirm.Picked)
    // The preview fails: none is kept, and the confirm refuses.
    transport.answer("GET $draftPath", 503, "{}")
    m.readKindPreview(key)
    assertEquals(AppModel.KindsToConfirm.Refused, m.kindsToConfirm(draft))
  }

  /**
   * A pick KIFF no longer serves is never confirmed: the same draft and version, read again without `read` in its grant's
   * `kind_choices`, refuses the confirm even with the pick's preview kept, and drops that pick and its preview so the card draws
   * what's offered now. A pick still served is kept. Fails without the check (plant: drop `served != picks` from `kindsToConfirm`).
   */
  @Test fun aPickKiffNoLongerServesIsNeverConfirmed() = runTest {
    val m = model()
    val draft = AgentDraft(id = "d1", version = "3", cards = cards)
    val key = ToolKinds.pickKey(draft)
    transport.answer("GET $draftPath", 200, picked)
    m.pickKind(key, rows, "details", ToolKind.read)
    m.readKindPreview(key)
    assertTrue(m.kindsToConfirm(draft) is AppModel.KindsToConfirm.Picked)
    val unserved = Json { ignoreUnknownKeys = true }.decodeFromString<List<bot.tafs.app.kiff.DraftCard>>(
      """[{"id":"rae-refund","grants":[{"action":"details","tool_class":"irreversible","kind_floor":"read","kind_unknown":true,"kind_choices":["irreversible","delete"]}]}]""",
    )
    assertEquals(AppModel.KindsToConfirm.Refused, m.kindsToConfirm(draft.copy(cards = unserved)))
    assertNull("the unserved pick is dropped", m.kindPicks.value[key])
    assertNull("and its preview with it", m.kindPreviews.value[key])
    assertNull("no pick left: the confirm as before", m.kindsToConfirm(draft.copy(cards = unserved)))
    // A pick still served is kept through a read of the same draft.
    m.pickKind(key, rows, "details", ToolKind.read)
    m.readKindPreview(key)
    assertTrue(m.kindsToConfirm(draft) is AppModel.KindsToConfirm.Picked)
    assertEquals(ToolKind.read, m.kindPicks.value[key]?.get("details"))
  }

  @Test fun theSetupConfirmRefusesPicksWithNoPreviewBeforeTheFingerprint() {
    val model = java.io.File("src/main/kotlin/bot/tafs/app/app/AppModel.kt").readText()
    val at = model.indexOf("val kinds = kindsToConfirm(d)")
    assertTrue(at > 0 && at < model.indexOf("confirmGrant(\"tafs.cards.v1|\$tenant|\${d.id}|\${d.version}\", Words.Connect.Prompt.giveCard", at))
    assertTrue(model.contains("if (kinds is KindsToConfirm.Picked) kiff.confirmDraft(d.id, d.version, kinds.kinds, kinds.said) else kiff.confirmDraft(d.id, d.version)"))
  }
}
