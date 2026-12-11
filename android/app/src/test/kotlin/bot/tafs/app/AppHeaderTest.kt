package bot.tafs.app

import bot.tafs.app.kiff.TafsCloud
import bot.tafs.app.model.ChatMessage
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * The app as tafs cloud reads it: `X-Tafs-App: android/<versionCode>` on every signed-in request, which tafs cloud uses for
 * Talk's minimum build and for the voice's own turns (docs/voice.md). And a sender the app doesn't draw is left out of a chat,
 * never a failed read.
 */
class AppHeaderTest {
  private val transport = FakeTransport()

  @Test fun everySignedInRequestNamesThisAppAndItsBuild() = runTest {
    transport.answer("GET /v1/tafs/taf_1/conversation", 200, """{"messages":[]}""")
    transport.answer("POST /v1/brief/decisions/d1/later", 200, "{}")
    val cloud = TafsCloud(transport, token = "at_1")
    cloud.conversation("taf_1")
    cloud.briefLater("d1")
    val expected = "android/${BuildConfig.VERSION_CODE}"
    assertEquals(expected, cloud.app)
    assertEquals(2, transport.requests.size)
    transport.requests.forEach { assertEquals("${it.method} ${it.url}", expected, it.headers[TafsCloud.APP_HEADER]) }
  }

  @Test fun theVoicesOwnTurnIsLeftOutAndTheChatStillReads() = runTest {
    transport.answer(
      "GET /v1/tafs/taf_1/conversation",
      200,
      """{"messages":[
        {"at":"2026-12-06T09:00:00.000Z","from":"owner","kind":"message","text":"Hello!","session":"s1","spoken":true},
        {"at":"2026-12-06T09:00:01.000Z","from":"voice","kind":"message","text":"Hi, I'm Rae.","session":"s1","spoken":true},
        {"at":"2026-12-06T09:00:02.000Z","from":"taf","kind":"message","text":"Done.","session":"s1"}
      ]}""",
    )
    val thread = TafsCloud(transport, token = "at_1").conversation("taf_1")
    assertEquals(listOf("Hello!", "Done."), thread.messages.map { it.text })
    assertEquals(listOf(ChatMessage.From.owner, ChatMessage.From.taf), thread.messages.map { it.from })
  }
}
