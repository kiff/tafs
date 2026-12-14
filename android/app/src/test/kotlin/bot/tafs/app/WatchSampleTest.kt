@file:OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)

package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.watch.WatchRelay
import bot.tafs.watchlink.WatchLink
import bot.tafs.watchlink.WatchReply
import bot.tafs.watchlink.WatchRequest
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The sample on the watch (docs/watch-wear.md): while the phone shows the sample, the watch's reads are answered from it, marked as
 * the sample with no account mark and every id `sample:`-prefixed; every act is answered signed out and nothing is sent. A phone
 * signed in does nothing with any request naming a sample id, with or without a mark.
 */
class WatchSampleTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val now = 1_763_244_000_000L
  private val s = WatchLink.SAMPLE_PREFIX

  private fun TestScope.sample(): AppModel =
    testModel(transport = transport, secrets = secrets, start = false, scope = backgroundScope).also { it.startSample() }

  private suspend fun TestScope.signedIn(): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","tenant_display_name":"Acme Pay"}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return testModel(transport = transport, secrets = secrets, start = false, scope = backgroundScope).also { it.restore() }
  }

  private suspend fun WatchRelay.sent(r: WatchRequest, mark: String? = null) =
    (if (mark == null) WatchLink.encode(r) else WatchLink.encode(r, mark)).let { (path, data) -> answerForWatch(path, data) }

  private fun posts() = transport.requests.count { it.method != "GET" }

  /**
   * Nothing is done: signed out, or refused by the link itself, before the phone reads anything (an Ask's taf id takes no `:`).
   * Neither reaches tafs cloud or KIFF.
   */
  private fun nothingDone(reply: WatchReply): Boolean = reply == WatchReply.SignedOut || reply is WatchReply.Refused

  @Test fun theSamplesReadsComeMarkedAsTheSampleWithEveryIdPrefixed() = runTest {
    val m = sample()
    val relay = WatchRelay(model = { m }, now = { now })
    val tafs = relay.sent(WatchRequest.Tafs(now))
    assertTrue(tafs.sample)
    assertNull("no account mark on the sample", tafs.mark)
    val list = (tafs.reply as WatchReply.Tafs).tafs
    assertTrue("the sample has tafs", list.isNotEmpty())
    assertTrue(list.all { it.tafId.startsWith(s) })
    val needsYou = relay.sent(WatchRequest.NeedsYou(now))
    assertTrue(needsYou.sample)
    assertTrue((needsYou.reply as WatchReply.NeedsYou).calls.all { it.holdId.startsWith(s) })
    val brief = relay.sent(WatchRequest.Brief(now))
    assertTrue(brief.sample)
    (brief.reply as? WatchReply.Brief)?.decisions?.forEach { d ->
      assertTrue(d.id.startsWith(s))
      d.holdId?.let { assertTrue(it.startsWith(s)) }
    }
    assertTrue(relay.sent(WatchRequest.Account(now)).sample)
    // A sample taf's page, by the id the watch was given.
    val page = relay.sent(WatchRequest.Taf(now, list.first().tafId))
    assertTrue(page.sample)
    assertEquals(list.first().tafId, (page.reply as WatchReply.TafPage).tafId)
    // An id that isn't the sample's names nothing here.
    assertEquals(WatchReply.Failed(bot.tafs.app.model.Words.Watch.openOnPhone), relay.sent(WatchRequest.Taf(now, list.first().tafId.removePrefix(s))).reply)
    assertEquals("read only: nothing is sent", 0, posts())
  }

  @Test fun inTheSampleEveryActIsSignedOutAndNothingIsSent() = runTest {
    val m = sample()
    val relay = WatchRelay(model = { m }, now = { now })
    val hold = (relay.sent(WatchRequest.NeedsYou(now)).reply as WatchReply.NeedsYou).calls.firstOrNull()?.holdId ?: (s + "h1")
    val taf = (relay.sent(WatchRequest.Tafs(now)).reply as WatchReply.Tafs).tafs.first().tafId
    val acts = listOf(
      WatchRequest.Refuse(now, hold), WatchRequest.Halt(now, taf), WatchRequest.Halt(now, null), WatchRequest.Coach(now, "Pause it"),
      WatchRequest.Ask(now, "w_1", "Refund it", tafId = taf), WatchRequest.Ask(now, "w_2", "Refund it"),
      WatchRequest.VoiceStart(now, taf), WatchRequest.InboxMark(now, read = listOf("i_1")),
    )
    for (act in acts) {
      val answer = relay.sent(act)
      assertTrue("$act: ${answer.reply}", nothingDone(answer.reply))
      assertFalse(act.toString(), answer.sample)
    }
    assertEquals(0, posts())
  }

  @Test fun aSignedInPhoneDoesNothingWithARequestNamingASampleId() = runTest {
    val m = signedIn()
    // Signing in registers this phone's approval key: counted from after it.
    val before = posts()
    val relay = WatchRelay(model = { m }, now = { now })
    val acts = listOf(
      WatchRequest.Refuse(now, s + "h1"), WatchRequest.Halt(now, s + "t1"), WatchRequest.Ask(now, "w_1", "Refund it", tafId = s + "t1"),
      WatchRequest.Ask(now, "w_2", "Make it six", replyTo = s + "a1"), WatchRequest.VoiceStart(now, s + "t1"),
      WatchRequest.InboxMark(now, read = listOf(s + "i1")),
    )
    // With no mark (a watch still drawing the sample holds none), and under this sign-in's own mark.
    for (act in acts) for (mark in listOf(null, m.watchMark())) {
      val answer = relay.sent(act, mark)
      assertTrue("$act $mark: ${answer.reply}", nothingDone(answer.reply))
      assertNull(answer.mark)
    }
    // A read naming one too: no account has it.
    assertEquals(WatchReply.SignedOut, relay.sent(WatchRequest.Taf(now, s + "t1")).reply)
    assertEquals(before, posts())
    // Its own reads are as before: marked, not the sample.
    val read = relay.sent(WatchRequest.NeedsYou(now))
    assertFalse(read.sample)
    assertEquals(m.watchMark(), read.mark)
  }
}
