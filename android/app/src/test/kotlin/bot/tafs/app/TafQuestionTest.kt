@file:OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)

package bot.tafs.app

import bot.tafs.app.app.ASK_OWNER
import bot.tafs.app.app.AppModel
import bot.tafs.app.app.isTafCard
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.SetupComponent
import bot.tafs.app.signing.ApprovalSigning
import java.time.Instant
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A taf's question (docs/chat.md "A taf's question", docs/android-app.md › A taf's question): Home lists each run of the person's own
 * that waits on its taf's `ask_owner` card as `replies_waiting`, every word tafs cloud's, and a taf's chat draws the card. One row
 * this build can't open is left out, a run is listed once, and another account's are never shown. The app decides nothing about
 * them. A fake KIFF and tafs cloud stand in.
 */
class TafQuestionTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val t0 = Instant.parse("2026-12-09T10:00:00Z")
  private val signer: ApprovalSigning = softwareSigner(auth) { t0 }

  /** One row, as tafs cloud's replies.ts serves it. */
  private fun row(run: String = "run_1", session: String = "sess_1", line: String = "Refunds asks: \"Which shop?\" (9 Dec)", open: String = "Open") =
    """{"taf":{"id":"taf-aaaa0000000000000000","name":"Refunds"},"run":"$run","session":"$session","card":"q1","question":"Which shop?",""" +
      """"choices":["Decathlon","Fnac"],"since":"2026-12-09T09:00:00Z","until":"2026-12-10T09:00:00Z","words":{"line":${KiffClient.json.encodeToString(kotlinx.serialization.serializer<String>(), line)},"open":"$open"}}"""

  private fun reads(rows: String) {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","tenant_display_name":"Acme"}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[],"replies_waiting":$rows}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{}}""")
  }

  private suspend fun model(): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    return testModel(auth = auth, transport = transport, secrets = secrets, signer = signer, clock = { t0 }, start = false).also {
      it.restore()
      it.refresh()
    }
  }

  @Test fun homeListsATafsQuestionInTafsCloudsWords() = runTest {
    reads("[" + row() + "]")
    val item = model().repliesWaiting.value.single()
    assertEquals("run_1", item.run)
    assertEquals("sess_1", item.session)
    assertEquals("taf-aaaa0000000000000000", item.taf.id)
    assertEquals("Which shop?", item.question)
    assertEquals(listOf("Decathlon", "Fnac"), item.choices)
    assertEquals("Refunds asks: \"Which shop?\" (9 Dec)", item.words.line)
    assertEquals("Open", item.words.open)
  }

  @Test fun aRowItCantOpenIsLeftOutAndARunIsListedOnce() = runTest {
    // No chat to open, no line, no button's words, no run, no taf, and the same run twice: only the first good one stays.
    val noTaf = row(run = "run_5").replace("\"id\":\"taf-aaaa0000000000000000\"", "\"id\":\"\"")
    val bad = listOf(row(run = "run_2", session = ""), row(run = "run_3", line = ""), row(run = "run_4", open = ""), row(run = ""), noTaf, "{}")
    reads("[" + (listOf(row()) + bad + row(line = "a second row for run_1")).joinToString(",") + "]")
    assertEquals(listOf("run_1"), model().repliesWaiting.value.map { it.run })
  }

  @Test fun aHomeWithNoneListsNone() = runTest {
    reads("[]")
    assertTrue(model().repliesWaiting.value.isEmpty())
  }

  @Test fun anotherAccountNeverSeesTheLastOnesQuestions() = runTest {
    reads("[" + row() + "]")
    val m = model()
    assertEquals(1, m.repliesWaiting.value.size)
    m.signOut(tellKiff = false)
    assertTrue("a sign-out empties them", m.repliesWaiting.value.isEmpty())

    val n = model()
    assertEquals(1, n.repliesWaiting.value.size)
    // The new account's Home has none: while its read is on its way, the last account's question is already gone.
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.hold("GET /v1/home")
    val switching = launch { n.useSession("at_2", "t_02") }
    testScheduler.runCurrent()
    // Read while the new Home is held, then let it go before any assert: a failed assert never leaves the switch waiting.
    val emptyWhileSwitching = n.repliesWaiting.value.isEmpty()
    transport.release("GET /v1/home")
    switching.join()
    assertTrue("a new session never shows the last one's", emptyWhileSwitching)
    assertTrue("and its own Home has none", n.repliesWaiting.value.isEmpty())
  }

  @Test fun aTafsChatDrawsItsOwnQuestionAndNoOtherAccountsCard() {
    assertTrue("the taf's own question is a card its chat draws", isTafCard(SetupComponent(type = ASK_OWNER, id = "q1", text = "Which shop?")))
    assertTrue(isTafCard(SetupComponent(type = bot.tafs.app.app.ASK_COACH, id = "c1")))
    // Coach's own cards stay Coach's: a taf's chat never draws an approval or a plain questions card as its own.
    assertFalse(isTafCard(SetupComponent(type = "approval", id = "a1")))
    assertFalse(isTafCard(SetupComponent(type = "questions", id = "q2")))
  }
}
