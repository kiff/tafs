package bot.tafs.wear

import androidx.test.core.app.ApplicationProvider
import bot.tafs.watchlink.AskLine
import bot.tafs.watchlink.HeldLine
import bot.tafs.watchlink.TafLine
import bot.tafs.watchlink.WatchReply
import bot.tafs.watchlink.WatchRequest
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * The sample on the watch (docs/watch-wear.md): an answer from the phone's sample is first a sign-out (everything of an account goes,
 * the mark too), then the sample is drawn and kept nowhere (no cache, Inbox, kept message, thread or tile). In the sample, only its
 * reads go to the phone; every act stays on the watch. The first answer of an account after it leaves nothing of the sample.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = WatchApplication::class)
class WatchSampleTest {
  private val context get() = ApplicationProvider.getApplicationContext<android.content.Context>()
  private val t = 1_763_244_000_000L
  private val markA = "AAAAAAAAAAAAAAAAAAAAAA"

  @Before fun words() = Res.install(context)

  private val heldA = HeldLine("hold_a", "Refunds A", "Refund order A-1", "€64.00", "Over €50 each", refusable = true)
  private val needsYouA = WatchReply.NeedsYou(1, "1 held call needs you", listOf(heldA))
  private val tafsA = WatchReply.Tafs(listOf(TafLine("taf_a", "Refunds A", "Ready", halted = false)), allHalted = false)
  private val askA = AskLine("wa_a", "w_000000aa", AskLine.DONE, tafName = "Refunds A", line = "Refunded order A-1.", words = "Done", updated = "2026-11-16T19:01:00Z")

  // The phone's sample: its own held call and taf, every id `sample:`-prefixed.
  private val sampleHeld = HeldLine("sample:h1", "Late parcels", "Reship order #5098", "€12.00", "Reships wait for your yes", refusable = true)
  private val sampleNeedsYou = WatchReply.NeedsYou(1, "1 held call needs you", listOf(sampleHeld))
  private val sampleTafs = WatchReply.Tafs(listOf(TafLine("sample:t1", "Late parcels", "Ready", halted = false)), allHalted = false)

  private class Phone(var answers: (WatchRequest) -> Asked) : PhoneLink {
    val asked = mutableListOf<WatchRequest>()
    override suspend fun ask(request: WatchRequest): Asked = answers(request).also { asked += request }
  }

  private val sample: (WatchRequest) -> Asked = { r ->
    when (r) {
      is WatchRequest.NeedsYou -> Asked.Answered(sampleNeedsYou, null, sample = true)
      is WatchRequest.Tafs -> Asked.Answered(sampleTafs, null, sample = true)
      is WatchRequest.Brief -> Asked.Answered(WatchReply.Failed("No brief"), null, sample = true)
      // An act the watch would send anyway: the phone does nothing with it.
      else -> Asked.Answered(WatchReply.SignedOut)
    }
  }

  private val asA: (WatchRequest) -> Asked = { r ->
    when (r) {
      is WatchRequest.NeedsYou -> Asked.Answered(needsYouA, markA)
      is WatchRequest.Tafs -> Asked.Answered(tafsA, markA)
      is WatchRequest.Asks -> Asked.Answered(WatchReply.AskList(emptyList()), markA)
      is WatchRequest.InboxMarks -> Asked.Answered(WatchReply.InboxMarks(), markA)
      else -> Asked.Unreachable()
    }
  }

  private inner class Thread : ThreadStore {
    var threads: Map<String, KeptThread> = emptyMap()
    override fun read() = threads
    override fun write(threads: Map<String, KeptThread>) { this.threads = threads }
    override fun clear() { threads = emptyMap() }
  }

  private class Inbox : InboxStore {
    var items: List<InboxItem> = emptyList()
    var gone: Set<String> = emptySet()
    override fun read() = items
    override fun write(items: List<InboxItem>) { this.items = items }
    override fun dismissed() = gone
    override fun writeDismissed(ids: Set<String>) { gone = ids }
    override fun clear() { items = emptyList(); gone = emptySet() }
  }

  private class Memory : CacheStore {
    var text: String? = null
    override fun read() = text
    override fun write(text: String) { this.text = text }
    override fun clear() { text = null }
  }

  private class Drafts : DraftStore {
    var draft: WatchModel.Draft? = null
    override fun read() = draft
    override fun write(draft: WatchModel.Draft) { this.draft = draft }
    override fun clear() { draft = null }
  }

  private class Marks : MarkStore {
    var mark: String? = null
    override fun read() = mark
    override fun write(mark: String) { this.mark = mark }
    override fun clear() { mark = null }
  }

  private class Tile : TileCount.Store {
    var kept: Pair<Int, Long>? = null
    override fun read() = kept
    override fun write(count: Int, at: Long) { kept = count to at }
    override fun clear() { kept = null }
  }

  private val thread = Thread()
  private val inbox = Inbox()
  private val cacheStore = Memory()
  private val cache = WatchCache(cacheStore) { t }
  private val drafts = Drafts()
  private val marks = Marks()
  private val tile = Tile()
  private var wipes = 0

  private fun model(phone: PhoneLink) = WatchModel(
    phone, now = { t }, unlocked = { true }, secure = { true }, tile = TileCount(tile), newClientId = { "w_000000bb" }, reviewFirst = true,
    drafts = drafts, inboxStore = inbox, cache = cache, thread = thread, marks = marks, wiped = { wipes++ },
  )

  private fun keptFromA() {
    cache.save(WatchModel.NeedsYouRead(1, "", emptyList()), WatchModel.TafsRead(tafsA.tafs, allHalted = false))
    thread.threads = mapOf(COACH_THREAD to KeptThread(t, turns = listOf(KeptTurn(WatchModel.Said("Refund order A-1", t), askA))))
    inbox.items = listOf(InboxItem(InboxItem.heldId("hold_a"), InboxItem.Kind.HELD, "Refunds A", "Refund order A-1", t))
    drafts.draft = WatchModel.Draft("Keep this for A", "w_000000cc", null, markA)
    tile.kept = 1 to t
    marks.mark = markA
  }

  /** Nothing at all on the watch's disk: no account's, and none of the sample. */
  private fun nothingKept() {
    assertNull("cache", cacheStore.text)
    assertTrue("thread", thread.threads.isEmpty())
    assertTrue("Inbox", inbox.items.isEmpty())
    assertNull("kept message", drafts.draft)
    assertNull("tile", tile.kept)
    assertNull("mark", marks.mark)
  }

  @Test fun aSampleAnswerWithAMarkHeldWipesLikeASignOutThenDrawsTheSampleAndKeepsNothing() = runTest {
    keptFromA()
    val m = model(Phone(sample))
    m.refresh()
    assertTrue("the sample", m.sample.value)
    assertTrue("wiped first", wipes > 0)
    nothingKept()
    val shown = m.shown.value as WatchModel.Shown.Read
    assertEquals(listOf("sample:h1"), shown.needsYou.calls.map { it.holdId })
    assertEquals(listOf("sample:t1"), shown.tafs?.tafs?.map { it.tafId })
  }

  @Test fun theSampleThenASignInLeavesNothingOfTheSampleTileIncluded() = runTest {
    val phone = Phone(sample)
    val m = model(phone)
    m.refresh()
    assertTrue(m.sample.value)
    // The phone signs in: its first answer carries a mark.
    phone.answers = asA
    m.refresh()
    assertFalse("the sample ended", m.sample.value)
    val shown = m.shown.value as WatchModel.Shown.Read
    assertTrue(shown.needsYou.calls.none { it.holdId.startsWith("sample:") })
    assertTrue(shown.tafs?.tafs.orEmpty().none { it.tafId.startsWith("sample:") })
    assertTrue("the cache holds the account's read only", cacheStore.text?.contains("sample:") != true)
    assertEquals("the tile counts the account's", 1 to t, tile.kept)
    assertEquals(markA, marks.mark)
  }

  @Test fun inTheSampleEveryActStaysOnTheWatchAndAsksForTafsOnThePhone() = runTest {
    val phone = Phone(sample)
    val m = model(phone)
    m.refresh()
    phone.asked.clear()
    m.refuse("sample:h1")
    assertEquals(WatchModel.Outcome.NotDone(Words.Watch.signInOnPhone), m.outcome.value)
    m.halt("sample:t1")
    assertEquals(WatchModel.Outcome.NotDone(Words.Watch.signInOnPhone), m.outcome.value)
    // Nothing but the sample's own reads reached the phone.
    assertTrue(phone.asked.toString(), phone.asked.all { it is WatchRequest.NeedsYou || it is WatchRequest.Tafs || it is WatchRequest.Brief || it is WatchRequest.Taf || it is WatchRequest.Account })
    assertTrue("still the sample", m.sample.value)
    nothingKept()
  }

  @Test fun aTafListPushedWhileTheSampleIsShownIsntKept() = runTest {
    val m = model(Phone(sample))
    m.refresh()
    m.tafsChanged(listOf(TafLine("sample:t2", "Support replies", "Ready", halted = false)), allHalted = false)
    nothingKept()
  }

  @Test fun aRestartInTheSampleDrawsNothingFromStorage() = runTest {
    keptFromA()
    model(Phone(sample)).refresh()
    nothingKept()
    // Opened again with the phone out of reach: nothing is drawn, of the sample or of anyone.
    val again = model(Phone { Asked.Unreachable() })
    again.refresh()
    assertEquals(WatchModel.Shown.PhoneUnreachable(LinkFailure.NotReachable), again.shown.value)
    assertFalse(again.sample.value)
    assertTrue(again.thread().isEmpty() && again.inbox.value.isEmpty() && again.kept.value == null)
  }
}
