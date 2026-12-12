package bot.tafs.watchlink

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Talk from the wrist's messages (docs/watch-wear.md, Talk): the watch's start is a person's act under the account mark, and the
 * phone's answer is the call's ticket alone, which never prints.
 */
class WatchTalkLinkTest {
  private val now = 1_763_244_000_000L
  private val mark = "m".repeat(22)

  @Test fun aStartGoesUnderTheAccountMarkAndComesBackTheSame() {
    val request = WatchRequest.VoiceStart(now, "taf_1")
    assertTrue(WatchLink.carriesMark(request))
    val (path, data) = WatchLink.encode(request, mark)
    assertEquals(WatchLink.VOICE_START, path)
    assertEquals(WatchLink.Accepted.Yes(request, mark), WatchLink.accept(path, data, now))
    val (bare, bareData) = WatchLink.encode(request)
    assertEquals(WatchLink.Accepted.Yes(request), WatchLink.accept(bare, bareData, now))
  }

  @Test fun aStartNamesOneTaf() {
    for (body in listOf("""{"made_at":$now}""", """{"made_at":$now,"taf_id":" "}""", """{"made_at":$now,"taf_id":"${"t".repeat(129)}"}""",
      """{"made_at":$now,"taf_id":"taf_1","session":"x"}""")) {
      assertEquals(body, WatchLink.Accepted.No(NotAccepted.MALFORMED), WatchLink.accept(WatchLink.VOICE_START, body.encodeToByteArray(), now))
    }
    assertEquals(WatchLink.Accepted.No(NotAccepted.TOO_OLD),
      WatchLink.accept(WatchLink.VOICE_START, """{"made_at":${now - 31_000},"taf_id":"taf_1"}""".encodeToByteArray(), now))
  }

  @Test fun theAnswerIsTheCallsTicketAloneAndNeverPrintsIt() {
    val call = WatchReply.VoiceCall("call_1", "wss://voice.example.test/v1/call", "tk_secret", "vs_secret", 600)
    assertEquals(call, WatchLink.decodeReply(WatchLink.encodeReply(call, mark)))
    assertTrue(call.openable)
    assertFalse(call.copy(url = "ws://voice.example.test").openable)
    assertFalse(call.copy(ticket = "").openable)
    assertFalse(call.toString().contains("secret"))
    val fields = WatchLink.encodeReply(call).decodeToString()
    for (key in listOf("\"call\"", "\"url\"", "\"ticket\"", "\"voice_session\"", "\"max_seconds\"", "\"kind\":\"voice_call\"")) assertTrue(key, key in fields)
  }

  /** Failed's place on the phone travels with it, and a reply with none carries no key: older watches read both. */
  @Test fun aFailedNamesWhereOnThePhoneOnlyWhenItHasOne() {
    val withOpen = WatchReply.Failed("Allow voice on your phone first.", open = "account/voice")
    assertEquals(withOpen, WatchLink.decodeReply(WatchLink.encodeReply(withOpen, mark)))
    val plain = WatchReply.Failed("A voice call is already open on this account.")
    assertFalse("\"open\"" in WatchLink.encodeReply(plain).decodeToString())
    assertEquals(plain, WatchLink.decodeReply(WatchLink.encodeReply(plain, mark)))
  }

  @Test fun talkIsBuiltAndOff() {
    assertFalse("the voice impact assessment doesn't name the watch yet", WatchLink.TALK)
  }
}
