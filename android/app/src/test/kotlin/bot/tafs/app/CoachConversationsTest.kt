package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.app.COACH_CHAT
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import java.time.Instant
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Coach's conversations (docs/coach.md): a new one, reopening and archiving earlier ones, improving a taf, and the news of
 * what Coach handed tafs. A fake KIFF and tafs cloud stand in: no real Coach conversation is touched.
 */
class CoachConversationsTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val t0 = Instant.parse("2026-10-28T09:00:00Z")
  private val send = "POST /v1/tafs/setup_1/messages"

  /** KIFF's access: by default this person manages Refunds, as its owner does. */
  private val manager = """{"agents":{"refunds-1":{"use":true,"oversee":true,"manage":true}}}"""

  private fun reads(conversation: String = """{"messages":[]}""", access: String = manager) {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["members.manage","cards.manage"]}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, access)
    transport.answer("GET /v1/setup", 200, """{"setup":{"id":"setup_1","name":"Coach","kiff_agent":"setup-acme"}}""")
    transport.answer("GET /v1/tafs/setup_1/conversation", 200, conversation)
  }

  private suspend fun model(opened: java.io.File = java.nio.file.Files.createTempDirectory("opened").toFile()): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return testModel(transport = transport, secrets = secrets, clock = { t0 }, start = false, openedFiles = opened).also {
      it.restore()
      it.loadCoach()
    }
  }

  private fun body(key: String, i: Int = 0) = KiffClient.json.parseToJsonElement(String(transport.requestsTo(key)[i].body!!)).jsonObject

  @Test fun aNewConversationStartsWithItsFirstMessageAndIsTheOneShownAfter() = runTest {
    reads()
    transport.answer(send, 200, """{"session":"s9","new_session":true}""")
    transport.answer("GET /v1/tafs/setup_1/conversation/s9", 200, """{"messages":[]}""")
    val m = model()
    m.newCoachChat()
    assertTrue(m.state.value.coachFresh)
    assertTrue(m.deliverChat("Make sure customers can get their refunds", COACH_CHAT))
    assertEquals("true", body(send).getValue("new_chat").jsonPrimitive.content)
    assertFalse(m.state.value.coachFresh)
    assertEquals("s9", m.state.value.coachChat)
    // From then on, that conversation is read alone.
    assertTrue(transport.requestsTo("GET /v1/tafs/setup_1/conversation/s9").isNotEmpty())
  }

  /**
   * Words typed while a new conversation's first message is on its way stay in its box when the answer names the session: it's
   * the same conversation, so its box follows it (fails when the box is left under the key it had before it was named).
   */
  @Test fun wordsTypedWhileTheFirstMessageIsOnItsWayStayInTheBox() = runTest {
    reads()
    transport.answer(send, 200, """{"session":"s9","new_session":true}""")
    transport.answer("GET /v1/tafs/setup_1/conversation/s9", 200, """{"messages":[]}""")
    val m = model()
    m.newCoachChat()
    // Send emptied the box; the person types their next line before the answer comes.
    m.setDraft(COACH_CHAT, "and only orders under 50")
    assertTrue(m.deliverChat("Make sure customers can get their refunds", COACH_CHAT))
    assertEquals("s9", m.state.value.coachChat)
    assertEquals("and only orders under 50", m.state.value.draft(COACH_CHAT))
  }

  @Test fun finishSettingUpOpensCoachOnTheChatWhereItStopped() = runTest {
    reads()
    transport.answer("GET /v1/tafs/setup_1/conversation/s7", 200, """{"messages":[{"at":"2026-10-27T09:00:00Z","from":"owner","text":"Invoicing day test","session":"s7"}]}""")
    val m = model()
    m.finishSetup(bot.tafs.app.kiff.HomeFinish(taf = "setup_1", session = "s7", words = "Finish setting up"))
    // Coach opens on that chat; reading it is what makes the taf, at tafs cloud. The app makes nothing itself.
    assertTrue(m.state.value.coachRequested)
    assertEquals("s7", m.state.value.coachChat)
    assertEquals(1, transport.requestsTo("GET /v1/tafs/setup_1/conversation/s7").size)
    assertEquals(listOf("Invoicing day test"), m.state.value.chats[COACH_CHAT].orEmpty().map { it.text })
  }

  // A card answered on another device, or a line the server wrote in Coach's chat, is "this taf changed" for Coach's own id
  // (docs/approvals.md): its open chat reads again by itself, as a taf's does, and a taf's change never reads Coach's chat.
  @Test fun aChangeForCoachReadsItsOpenChatAgainAndATafsChangeDoesNot() = runTest {
    reads()
    val thread = "GET /v1/tafs/setup_1/conversation/s4"
    transport.answer(thread, 200, """{"messages":[{"at":"2026-10-27T09:00:00Z","from":"owner","text":"A weekly summary","session":"s4"}]}""")
    val m = model()
    m.openCoachChat("s4")
    val reads = transport.requestsTo(thread).size
    m.readChange("taf", "setup_1")
    assertEquals("Coach's open chat is read again", reads + 1, transport.requestsTo(thread).size)
    m.readChange("taf", "taf_1")
    m.readChange("halted", "setup_1")
    assertEquals("nor by a taf's change, nor by another kind", reads + 1, transport.requestsTo(thread).size)
  }

  // A new job asked in a finished Coach chat went on under the last one's plan: tafs cloud starts a new chat for it, and the app
  // follows it, with the message on its way and nothing of the finished chat.
  @Test fun aNewChatTafsCloudStartsAfterAHandOverIsTheOneShown() = runTest {
    reads()
    transport.answer("GET /v1/tafs/setup_1/conversation/s4", 200, """{"messages":[{"at":"2026-10-27T09:00:00Z","from":"owner","text":"A weekly summary","session":"s4"}]}""")
    transport.answer("GET /v1/tafs/setup_1/conversation/s10", 200, """{"messages":[]}""")
    transport.answer(send, 200, """{"session":"s10","new_session":true}""")
    val m = model()
    m.openCoachChat("s4")
    assertTrue(m.deliverChat("Remind me each Monday", COACH_CHAT))
    // This app says it follows a new chat.
    assertEquals("s4", body(send).getValue("session").jsonPrimitive.content)
    assertEquals("true", body(send).getValue("new_chat_after_handover").jsonPrimitive.content)
    assertEquals("s10", m.state.value.coachChat)
    assertFalse("nothing of the finished chat", m.state.value.chats[COACH_CHAT].orEmpty().any { it.text == "A weekly summary" })
  }

  /**
   * Words typed while a message is on its way stay in the box when tafs cloud moves that message to a new chat after a hand-over:
   * the person opened nothing (fails when the box is left under the finished chat's key).
   */
  @Test fun wordsTypedWhileAMessageMovesToANewChatStayInTheBox() = runTest {
    reads()
    transport.answer("GET /v1/tafs/setup_1/conversation/s4", 200, """{"messages":[{"at":"2026-10-27T09:00:00Z","from":"owner","text":"A weekly summary","session":"s4"}]}""")
    transport.answer("GET /v1/tafs/setup_1/conversation/s10", 200, """{"messages":[]}""")
    transport.answer(send, 200, """{"session":"s10","new_session":true}""")
    val m = model()
    m.openCoachChat("s4")
    m.setDraft(COACH_CHAT, "and on Fridays too")
    assertTrue(m.deliverChat("Remind me each Monday", COACH_CHAT))
    assertEquals("s10", m.state.value.coachChat)
    assertEquals("and on Fridays too", m.state.value.draft(COACH_CHAT))
  }

  /**
   * A message tafs cloud took is sent, even when the person opened another conversation while it was on its way: it never
   * reads as not sent, so its words never come back to be sent twice (fails when leaving the conversation reads as a failure).
   */
  @Test fun aMessageTakenWhileThePersonLeftIsStillSent() = runTest {
    reads()
    transport.answer(send, 200, """{"session":"s9","new_session":true}""")
    transport.answer("GET /v1/tafs/setup_1/conversation/s9", 200, """{"messages":[]}""")
    transport.hold(send)
    val m = model()
    m.newCoachChat()
    val sending = async { m.deliverChat("Refund order 1001", COACH_CHAT) }
    testScheduler.runCurrent()
    m.improveTaf("refunds-1")
    transport.release(send)
    assertTrue("taken by tafs cloud: sent", sending.await())
  }

  /**
   * A send that fails after another account signed in gives nothing back: the first person's words never reach the second
   * one's box (fails when the words go back whatever account is in now).
   */
  @Test fun wordsNeverGoBackIntoAnotherAccountsBox() = runTest {
    reads()
    transport.answer(send, 500, """{"error":"unavailable"}""")
    transport.hold(send)
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    // The send's own scope, so the test can wait for it to end: the fake network answers on another thread.
    val sends = kotlinx.coroutines.CoroutineScope(backgroundScope.coroutineContext + kotlinx.coroutines.SupervisorJob())
    val m = testModel(transport = transport, secrets = secrets, clock = { t0 }, start = false, scope = sends).also {
      it.restore()
      it.loadCoach()
    }
    val back = mutableListOf<String>()
    m.sendChat("Refund order 1001", COACH_CHAT) { back += it }
    testScheduler.runCurrent()
    val sending = sends.coroutineContext[kotlinx.coroutines.Job]!!.children.toList()
    m.signOut(tellKiff = false)
    transport.release(send)
    sending.forEach { it.join() }
    assertTrue("nothing given back across accounts: $back", back.isEmpty())
  }

  /**
   * A new conversation left before its first message is answered keeps its own box: the next new one opens empty, and once
   * tafs cloud names the first, what was typed in it after Send is in its box (fails when two nameless conversations share one).
   */
  @Test fun twoNewConversationsBeforeTheFirstIsAnsweredKeepTheirOwnBoxes() = runTest {
    reads()
    transport.answer(send, 200, """{"session":"s9","new_session":true}""")
    transport.answer("GET /v1/tafs/setup_1/conversation/s9", 200, """{"messages":[]}""")
    transport.hold(send)
    val m = model()
    m.newCoachChat()
    val sending = async { m.deliverChat("Make sure customers can get their refunds", COACH_CHAT) }
    testScheduler.runCurrent()
    m.setDraft(COACH_CHAT, "and only under 50")
    m.newCoachChat()
    assertEquals("the second new conversation opens empty", "", m.state.value.draft(COACH_CHAT))
    transport.release(send)
    assertTrue(sending.await())
    m.openCoachChat("s9")
    assertEquals("the first, once named, has what was typed after Send", "and only under 50", m.state.value.draft(COACH_CHAT))
  }

  /** The "not sent" rows of the Coach conversation on screen. */
  private fun unsentShown(m: AppModel) = m.state.value.let { it.chatUnsent[it.chatKey(COACH_CHAT)].orEmpty() }

  /**
   * A Retry that fails after another Coach conversation was opened puts its "not sent" row back in the conversation it was
   * written in, never in the one now on screen (fails when the row is kept under Coach's one chat id, or dropped).
   */
  @Test fun aRetryThatFailsAfterTheConversationChangedGoesBackToItsOwn() = runTest {
    reads()
    transport.answer("GET /v1/tafs/setup_1/conversation/s4", 200, """{"messages":[]}""")
    transport.answer(send, 503, """{"error":"unavailable"}""")
    val m = model()
    m.openCoachChat("s4")
    assertFalse(m.deliverChat("Refund order 1001", COACH_CHAT))
    val row = unsentShown(m).single()
    transport.hold(send)
    val retry = async { m.resendUnsent(COACH_CHAT, row.message) }
    testScheduler.runCurrent()
    m.newCoachChat()
    transport.release(send)
    assertFalse(retry.await())
    assertTrue("no not-sent row in the conversation opened meanwhile", unsentShown(m).isEmpty())
    m.openCoachChat("s4")
    assertEquals("back in its own", listOf("Refund order 1001"), unsentShown(m).map { it.message.text })
  }

  /**
   * A message that couldn't be sent stays with the conversation it was written in when the person opens another and comes back:
   * not shown in the other one, and there again in its own, with its Retry (fails when opening a conversation drops Coach's
   * "not sent" rows, as 203 did).
   */
  @Test fun aMessageNotSentStaysWithItsConversationWhenAnotherIsOpened() = runTest {
    reads()
    transport.answer("GET /v1/tafs/setup_1/conversation/s4", 200, """{"messages":[]}""")
    transport.answer(send, 503, """{"error":"unavailable"}""")
    val m = model()
    m.openCoachChat("s4")
    assertFalse(m.deliverChat("Refund order 1001", COACH_CHAT))
    assertEquals(1, unsentShown(m).size)
    m.newCoachChat()
    assertTrue("not in the new conversation", unsentShown(m).isEmpty())
    m.openCoachChat("s4")
    assertEquals("still in its own", listOf("Refund order 1001"), unsentShown(m).map { it.message.text })
  }

  /**
   * A taf's chat keeps what was typed in it while the person is in Coach, or in another taf's chat, and has it when they come
   * back (fails when the box is shared, or cleared when another chat is opened).
   */
  @Test fun aTafsChatKeepsWhatWasTypedInItWhenAnotherIsOpened() = runTest {
    reads()
    val m = model()
    m.setDraft("refunds-1", "check order 1001 first")
    m.newCoachChat()
    m.setDraft(COACH_CHAT, "a new taf for invoices")
    assertEquals("check order 1001 first", m.state.value.draft("refunds-1"))
    assertEquals("a new taf for invoices", m.state.value.draft(COACH_CHAT))
  }

  @Test fun aReopenedConversationIsReadAloneAndMessagesGoOnInIt() = runTest {
    reads()
    transport.answer("GET /v1/tafs/setup_1/conversation/s4", 200, """{"messages":[{"at":"2026-10-27T09:00:00Z","from":"owner","text":"Hi","session":"s4"}]}""")
    transport.answer(send, 200, """{"session":"s4","new_session":false}""")
    val m = model()
    m.openCoachChat("s4")
    assertEquals(listOf("Hi"), m.state.value.chats[COACH_CHAT].orEmpty().map { it.text })
    m.deliverChat("And now?", COACH_CHAT)
    assertEquals("s4", body(send).getValue("session").jsonPrimitive.content)
    assertFalse(body(send).containsKey("new_chat"))
  }

  @Test fun improvingATafStartsWithTheImproveRouteAndTakesNoFiles() = runTest {
    reads()
    transport.answer("POST /v1/tafs/taf_1/improve", 200, """{"session":"s7","new_session":true}""")
    transport.answer("GET /v1/tafs/setup_1/conversation/s7", 200, """{"messages":[]}""")
    val m = model()
    m.improveTaf("refunds-1")
    assertEquals("refunds-1", m.state.value.coachImproving)
    assertFalse("the improve route takes words only", m.state.value.canAttach(COACH_CHAT))
    assertTrue(m.deliverChat("How is it going?", COACH_CHAT))
    assertEquals("How is it going?", body("POST /v1/tafs/taf_1/improve").getValue("text").jsonPrimitive.content)
    assertTrue(transport.requestsTo(send).isEmpty())
    assertEquals("s7", m.state.value.coachChat)
    assertNull(m.state.value.coachImproving)
  }

  // The owner tapped Coach on a taf's page, then the pencil, and stayed on "Improve Client email drafts".
  @Test fun thePencilOnAnEmptyChatAboutATafOpensAPlainOne() = runTest {
    reads()
    val m = model()
    m.newCoachChat()
    assertTrue("an empty plain chat stays", bot.tafs.app.model.CoachWords.newChatStays(m.state.value))
    m.improveTaf("refunds-1")
    assertFalse("an empty chat about a taf gives way", bot.tafs.app.model.CoachWords.newChatStays(m.state.value))
    m.newCoachChat()
    assertNull(m.state.value.coachImproving)
    assertNull(m.state.value.coachContext)
  }

  @Test fun coachFromATafsPageIsThatTafsConversationAndElsewhereTheOneOpen() = runTest {
    reads()
    transport.answer("POST /v1/tafs/taf_1/improve", 200, """{"session":"s7","new_session":true}""")
    transport.answer("GET /v1/tafs/setup_1/conversation/s7", 200, """{"messages":[]}""")
    transport.answer("GET /v1/tafs/setup_1/conversation/s4", 200, """{"messages":[]}""")
    val m = model()
    m.improveTaf("refunds-1")
    m.deliverChat("How is it going?", COACH_CHAT)
    // Back on Refunds' page, or from another screen: the conversation about Refunds stays open.
    m.openCoachOn("refunds-1")
    assertEquals("s7", m.state.value.coachChat)
    m.openCoachOn(null)
    assertEquals("s7", m.state.value.coachChat)
    // A conversation about something else, then Coach from Refunds' page: a new one about Refunds.
    m.openCoachChat("s4")
    m.openCoachOn("refunds-1")
    assertNull(m.state.value.coachChat)
    assertTrue(m.state.value.coachFresh)
    assertEquals("refunds-1", m.state.value.coachImproving)
  }

  @Test fun coachFromAPageOfATafThePersonDoesNotManageIsCoachAsItIs() = runTest {
    // Uses Refunds, doesn't manage it: Coach opens as it was, never on Improve Refunds, which tafs cloud would refuse.
    reads(access = """{"agents":{"refunds-1":{"use":true}}}""")
    val m = model()
    m.openCoachOn("refunds-1")
    assertNull(m.state.value.coachImproving)
    assertFalse(m.state.value.mayAskCoachAbout("refunds-1"))
  }

  @Test fun aReadOfTheConversationLeftDoesNotReplaceTheNewTafsOne() = runTest {
    reads()
    transport.answer("GET /v1/tafs/setup_1/conversation/s4", 200,
      """{"messages":[{"at":"2026-10-27T09:00:00Z","from":"owner","text":"About something else","session":"s4"}]}""")
    val m = model()
    transport.hold("GET /v1/tafs/setup_1/conversation/s4")
    val read = launch { m.openCoachChat("s4") }
    testScheduler.runCurrent()
    // Coach from Refunds' page before that read came back: a new conversation about Refunds, which the late read leaves alone.
    m.openCoachOn("refunds-1")
    transport.release("GET /v1/tafs/setup_1/conversation/s4")
    read.join()
    assertTrue(m.state.value.chats[COACH_CHAT].orEmpty().isEmpty())
    assertTrue(m.state.value.coachFresh)
    assertEquals("refunds-1", m.state.value.coachImproving)
  }

  @Test fun aSendToTheConversationLeftDoesNotBindTheNewOne() = runTest {
    reads()
    transport.answer("POST /v1/tafs/taf_1/improve", 200, """{"session":"s7","new_session":true}""")
    transport.answer("GET /v1/tafs/setup_1/conversation/s7", 200, """{"messages":[]}""")
    val m = model()
    m.improveTaf("refunds-1")
    transport.hold("POST /v1/tafs/taf_1/improve")
    val send = launch { m.deliverChat("How is it going?", COACH_CHAT) }
    testScheduler.runCurrent()
    // Another conversation before tafs cloud answered: the late answer goes on at tafs cloud, and leaves this one alone.
    m.newCoachChat()
    transport.release("POST /v1/tafs/taf_1/improve")
    send.join()
    assertNull(m.state.value.coachChat)
    assertTrue(m.state.value.coachFresh)
    assertTrue(m.state.value.chats[COACH_CHAT].orEmpty().isEmpty())
    assertFalse("the new conversation can be written in", COACH_CHAT in m.state.value.chatSending)
  }

  @Test fun changingTheLimitInCoachModeOpensCoachOnTheTaf() = runTest {
    reads()
    val m = model()
    m.improveInCoach("refunds-1")
    assertTrue(m.state.value.coachRequested)
    assertEquals("refunds-1", m.state.value.coachImproving)
    m.coachOpened()
    assertFalse(m.state.value.coachRequested)
  }

  @Test fun atLaunchCoachOpensOnItsNewestConversationAlone() = runTest {
    reads()
    // Two conversations, listed in any order: the one updated last is opened, alone.
    transport.answer("GET /v1/tafs/setup_1/chats", 200, """{"chats":[{"session":"s3","started":"2026-10-26T09:00:00Z","updated":"2026-10-26T10:00:00Z","title":"Refunds"},{"session":"s4","started":"2026-10-27T09:00:00Z","updated":"2026-10-27T10:00:00Z","title":"Chargebacks"}]}""")
    transport.answer("GET /v1/tafs/setup_1/conversation/s4", 200, """{"messages":[{"at":"2026-10-27T09:00:00Z","from":"owner","text":"Set up Chargebacks","session":"s4"}]}""")
    val m = model()
    m.loadChat(COACH_CHAT)
    assertEquals("s4", m.state.value.coachChat)
    assertEquals(listOf("Set up Chargebacks"), m.state.value.chats[COACH_CHAT]!!.map { it.text })
    // Never the latest conversations together; the earlier one is under Previous conversations.
    assertTrue(transport.requestsTo("GET /v1/tafs/setup_1/conversation").isEmpty())
    assertEquals(listOf("s3", "s4"), m.state.value.coachChats.map { it.session })
  }

  // An audit, 14 Nov: a chat set aside on another install came back as the open conversation.
  @Test fun aChatSetAsideIsNeverOpenedAsTheNewest() = runTest {
    reads()
    transport.answer("GET /v1/tafs/setup_1/chats", 200, """{"chats":[{"session":"s3","started":"2026-10-26T09:00:00Z","updated":"2026-10-26T10:00:00Z","title":"Refunds"},{"session":"s4","started":"2026-10-27T09:00:00Z","updated":"2026-10-27T10:00:00Z","title":"Chargebacks","set_aside":true}]}""")
    transport.answer("GET /v1/tafs/setup_1/conversation/s3", 200, """{"messages":[{"at":"2026-10-26T09:00:00Z","from":"owner","text":"Set up Refunds","session":"s3"}]}""")
    val m = model()
    m.loadChat(COACH_CHAT)
    assertEquals("s3", m.state.value.coachChat)
  }

  @Test fun withEveryChatSetAsideCoachOpensANewConversation() = runTest {
    reads()
    transport.answer("GET /v1/tafs/setup_1/chats", 200, """{"chats":[{"session":"s4","started":"2026-10-27T09:00:00Z","updated":"2026-10-27T10:00:00Z","title":"Chargebacks","set_aside":true}]}""")
    val m = model()
    m.loadChat(COACH_CHAT)
    assertNull(m.state.value.coachChat)
    assertTrue(m.state.value.coachFresh)
    assertTrue(transport.requestsTo("GET /v1/tafs/setup_1/conversation/s4").isEmpty())
  }

  @Test fun withNoConversationYetCoachsThreadReadsAsBefore() = runTest {
    reads()
    transport.answer("GET /v1/tafs/setup_1/chats", 200, """{"chats":[]}""")
    val m = model()
    m.loadChat(COACH_CHAT)
    assertEquals(null, m.state.value.coachChat)
    assertEquals(1, transport.requestsTo("GET /v1/tafs/setup_1/conversation").size)
  }

  @Test fun aNewConversationIsntReplacedByTheNewestAtItsFirstRead() = runTest {
    reads()
    transport.answer("GET /v1/tafs/setup_1/chats", 200, """{"chats":[{"session":"s4","started":"2026-10-27T09:00:00Z","updated":"2026-10-27T10:00:00Z","title":"Chargebacks"}]}""")
    val m = model()
    m.newCoachChat()
    m.loadChat(COACH_CHAT)
    assertEquals(null, m.state.value.coachChat)
    assertTrue(m.state.value.coachFresh)
  }

  @Test fun earlierConversationsAreListedAndOneArchivedLeavesTheListAndTheScreen() = runTest {
    reads()
    transport.answer("GET /v1/tafs/setup_1/chats", 200, """{"chats":[{"session":"s4","started":"2026-10-27T09:00:00Z","updated":"2026-10-27T10:00:00Z","title":"Refunds for Acme"},{"session":"s3","started":"2026-10-26T09:00:00Z","updated":"2026-10-26T10:00:00Z","title":"Connect Stripe"}]}""")
    transport.answer("GET /v1/tafs/setup_1/conversation/s4", 200, """{"messages":[]}""")
    transport.answer("POST /v1/tafs/setup_1/chats/s4/archive", 200, """{"archived":true}""")
    val m = model()
    m.loadCoachChats()
    assertEquals(listOf("Refunds for Acme", "Connect Stripe"), m.state.value.coachChats.map { it.title })
    m.openCoachChat("s4")
    assertTrue(m.archiveCoachChat("s4"))
    assertEquals(listOf("s3"), m.state.value.coachChats.map { it.session })
    // The one shown was archived: a new conversation takes its place.
    assertTrue(m.state.value.coachFresh)
  }

  @Test fun anArchiveTafsCloudRefusedSaysSo() = runTest {
    reads()
    transport.answer("POST /v1/tafs/setup_1/chats/s4/archive", 503, """{"error":"unavailable"}""")
    val m = model()
    assertFalse(m.archiveCoachChat("s4"))
    assertEquals("Not archived. It isn't working on our side right now. Try again later.", m.state.value.lastError)
  }

  private val twoChats = """{"chats":[{"session":"s4","started":"2026-10-27T09:00:00Z","updated":"2026-10-27T10:00:00Z","title":"Refunds for Acme"},{"session":"s3","started":"2026-10-26T09:00:00Z","updated":"2026-10-26T10:00:00Z","title":"Connect Stripe"}]}"""

  @Test fun aDeletedConversationLeavesBothListsAndTheScreen() = runTest {
    reads()
    transport.answer("GET /v1/tafs/setup_1/chats", 200, twoChats)
    transport.answer("GET /v1/tafs/setup_1/chats/archived", 200, """{"chats":[{"session":"s2","started":"2026-10-25T09:00:00Z","updated":"2026-10-25T10:00:00Z","title":"Old"}]}""")
    transport.answer("GET /v1/tafs/setup_1/conversation/s4", 200, """{"messages":[]}""")
    transport.answer("DELETE /v1/tafs/setup_1/chats/s4", 200, """{"session":"s4","deleted":true}""")
    transport.answer("DELETE /v1/tafs/setup_1/chats/s2", 200, """{"session":"s2","deleted":true}""")
    val m = model()
    m.loadCoachChats()
    m.loadArchivedCoachChats()
    m.openCoachChat("s4")
    assertTrue(m.deleteCoachChat("s4"))
    assertEquals(listOf("s3"), m.state.value.coachChats.map { it.session })
    // The one shown was deleted: a new conversation takes its place, and nothing of the old one is left on screen.
    assertTrue(m.state.value.coachFresh)
    assertEquals(null, m.state.value.chats[bot.tafs.app.app.COACH_CHAT])
    // An archived one goes from Archived too.
    assertTrue(m.deleteCoachChat("s2"))
    assertTrue(m.state.value.coachArchived.isEmpty())
    assertEquals(1, transport.requestsTo("DELETE /v1/tafs/setup_1/chats/s4").size)
  }

  @Test fun oneTafsCloudDoesntHaveLeavesTheListQuietly() = runTest {
    reads()
    transport.answer("GET /v1/tafs/setup_1/chats", 200, twoChats)
    transport.answer("DELETE /v1/tafs/setup_1/chats/s3", 404, """{"error":"no such chat"}""")
    val m = model()
    m.loadCoachChats()
    assertTrue(m.deleteCoachChat("s3"))
    assertEquals(listOf("s4"), m.state.value.coachChats.map { it.session })
    assertEquals(null, m.state.value.lastError)
  }

  @Test fun oneStillWorkingStaysAndSaysToStopOrAnswerItFirst() = runTest {
    reads()
    transport.answer("GET /v1/tafs/setup_1/chats", 200, twoChats)
    transport.answer("DELETE /v1/tafs/setup_1/chats/s4", 409, """{"error":"Arrête-la ou réponds-y d'abord."}""")
    val m = model()
    m.loadCoachChats()
    assertFalse(m.deleteCoachChat("s4"))
    assertEquals(listOf("s4", "s3"), m.state.value.coachChats.map { it.session })
    // tafs cloud's own words for it, from the refusal.
    assertEquals("Arrête-la ou réponds-y d'abord.", m.state.value.lastError)
  }

  @Test fun aRefusalWithNoWordsOfItsOwnTakesTheStandIn() = runTest {
    reads()
    transport.answer("DELETE /v1/tafs/setup_1/chats/s4", 409, "{}")
    val m = model()
    assertFalse(m.deleteCoachChat("s4"))
    assertEquals(bot.tafs.app.model.DeleteChatWords.BUSY, m.state.value.lastError)
  }

  @Test fun theListsWordsForDeletingAreKeptAndAMissingOneTakesItsStandIn() = runTest {
    reads()
    transport.answer("GET /v1/tafs/setup_1/chats", 200, twoChats.dropLast(1) +
      ""","delete":{"item":"Supprimer la conversation","confirm_title":"Supprimer cette conversation ?","failed":"Elle n'a pas été supprimée."}}""")
    val m = model()
    m.loadCoachChats()
    val words = bot.tafs.app.model.DeleteChatWords.of(m.state.value.coachDeleteWords)
    assertEquals("Supprimer la conversation", words.menu)
    assertEquals("Supprimer cette conversation ?", words.title)
    // Not sent: the stand-ins.
    assertEquals(bot.tafs.app.model.DeleteChatWords.BODY, words.body)
    assertEquals(bot.tafs.app.model.DeleteChatWords.BUTTON, words.button)
    // An archived read without words keeps those the list brought.
    transport.answer("GET /v1/tafs/setup_1/chats/archived", 200, """{"chats":[]}""")
    m.loadArchivedCoachChats()
    assertEquals("Supprimer la conversation", bot.tafs.app.model.DeleteChatWords.of(m.state.value.coachDeleteWords).menu)
  }

  @Test fun aListWithNoWordsGivesTheStandIns() = runTest {
    reads()
    transport.answer("GET /v1/tafs/setup_1/chats", 200, twoChats)
    val m = model()
    m.loadCoachChats()
    assertEquals(null, m.state.value.coachDeleteWords)
    assertEquals(bot.tafs.app.model.DeleteChatWords.MENU, bot.tafs.app.model.DeleteChatWords.of(m.state.value.coachDeleteWords).menu)
  }

  @Test fun aDeleteThatDidntGoThroughKeepsItAndSaysSo() = runTest {
    reads()
    transport.answer("GET /v1/tafs/setup_1/chats", 200, twoChats.dropLast(1) + ""","delete":{"failed":"Elle n'a pas été supprimée."}}""")
    transport.drop("DELETE /v1/tafs/setup_1/chats/s4")
    val m = model()
    m.loadCoachChats()
    assertFalse(m.deleteCoachChat("s4"))
    assertEquals(listOf("s4", "s3"), m.state.value.coachChats.map { it.session })
    // With no network, the words the last list read brought.
    assertEquals("Elle n'a pas été supprimée.", m.state.value.lastError)
  }

  /** A file opened from a deleted conversation keeps a copy in the phone's cache: a delete that went through clears it, one that didn't leaves it. */
  @Test fun aDeletedConversationsOpenedFilesLeaveThePhonesCache() = runTest {
    reads()
    transport.answer("GET /v1/tafs/setup_1/chats", 200, twoChats)
    transport.answer("DELETE /v1/tafs/setup_1/chats/s4", 409, """{"error":"busy"}""")
    transport.drop("DELETE /v1/tafs/setup_1/chats/s3")
    val opened = java.nio.file.Files.createTempDirectory("opened").toFile()
    val copy = java.io.File(opened, "att_1/report.pdf").apply { parentFile!!.mkdirs(); writeText("kept copy") }
    val m = model(opened)
    m.loadCoachChats()
    // Refused (409) and not sent (no network): the copy stays.
    assertFalse(m.deleteCoachChat("s4"))
    assertTrue(copy.exists())
    assertFalse(m.deleteCoachChat("s3"))
    assertTrue(copy.exists())
    // Deleted: nothing opened from it is left on the phone.
    transport.answer("DELETE /v1/tafs/setup_1/chats/s3", 200, """{"session":"s3","deleted":true}""")
    assertTrue(m.deleteCoachChat("s3"))
    assertFalse(copy.exists())
    assertTrue(opened.listFiles().isNullOrEmpty())
  }

  @Test fun aDeleteThatFailedBeforeAnyWordsCameTakesTheStandIn() = runTest {
    reads()
    transport.drop("DELETE /v1/tafs/setup_1/chats/s4")
    val m = model()
    assertFalse(m.deleteCoachChat("s4"))
    assertEquals(bot.tafs.app.model.DeleteChatWords.FAILED, m.state.value.lastError)
  }

  @Test fun anArchivedConversationIsPutBack() = runTest {
    reads()
    transport.answer("GET /v1/tafs/setup_1/chats/archived", 200, """{"chats":[{"session":"s2","started":"2026-10-25T09:00:00Z","updated":"2026-10-25T10:00:00Z","title":"Old"}]}""")
    transport.answer("POST /v1/tafs/setup_1/chats/s2/unarchive", 200, """{"archived":false}""")
    transport.answer("GET /v1/tafs/setup_1/chats", 200, """{"chats":[{"session":"s2","started":"2026-10-25T09:00:00Z","updated":"2026-10-25T10:00:00Z","title":"Old"}]}""")
    val m = model()
    m.loadArchivedCoachChats()
    assertTrue(m.unarchiveCoachChat("s2"))
    assertTrue(m.state.value.coachArchived.isEmpty())
    assertEquals(listOf("s2"), m.state.value.coachChats.map { it.session })
  }

  @Test fun theNewsOfWhatCoachHandedTafsIsReadAndOneTheAppCantReadIsLeftOut() = runTest {
    reads(
      conversation = """{"messages":[],"coach_lines":[{"at":"2026-10-28T08:00:00Z","taf":"Refunds","said":"Refunded 2 payments","away":true},{"at":"2026-10-28T08:30:00Z","taf":"Chargebacks","said":"Saved a draft"},{"taf":7}]}""",
    )
    val m = model()
    m.loadChat(COACH_CHAT)
    val lines = m.state.value.coachLines
    assertEquals(listOf("Refunds", "Chargebacks"), lines.map { it.taf })
    assertEquals(listOf(true, null), lines.map { it.away })
  }
}
