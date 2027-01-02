package bot.tafs.app.app

import bot.tafs.app.kiff.onPlanque
import bot.tafs.app.kiff.PasskeyRegistration
import bot.tafs.app.kiff.activityPage
import bot.tafs.app.kiff.runsPage
import bot.tafs.app.kiff.setupView
import bot.tafs.app.kiff.disconnectCheck
import bot.tafs.app.kiff.phoneAlerts
import bot.tafs.app.kiff.timeZones

import bot.tafs.app.model.DeleteChatWords
import bot.tafs.app.model.ErrorWords
import bot.tafs.app.model.Words
import bot.tafs.app.model.Unsent
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import bot.tafs.app.model.ConnectWords
import bot.tafs.app.model.DoorWords
import bot.tafs.app.model.Answer
import bot.tafs.app.model.AttachmentRef
import bot.tafs.app.model.FilePrep
import bot.tafs.app.model.PendingFile
import bot.tafs.app.model.PreparedFile
import bot.tafs.app.model.RunReport
import bot.tafs.app.model.ReportResult
import bot.tafs.app.model.ExportResult
import bot.tafs.app.model.Chat
import bot.tafs.app.model.ChatItem
import bot.tafs.app.model.ChatMessage
import bot.tafs.app.model.ChatEnd
import bot.tafs.app.model.LiveAnswer
import bot.tafs.app.model.LiveStep
import bot.tafs.app.kiff.StreamEvent
import bot.tafs.app.kiff.displayName
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.isActive
import bot.tafs.app.model.CardCheck
import bot.tafs.app.model.Card
import bot.tafs.app.model.Decision
import bot.tafs.app.model.HeldCall
import bot.tafs.app.model.ProposedAction
import bot.tafs.app.model.RecordEntry
import bot.tafs.app.model.Taf
import bot.tafs.app.model.TafState
import bot.tafs.app.model.AppRoute
import bot.tafs.app.model.MemoryNote
import bot.tafs.app.model.TafDraft
import bot.tafs.app.model.TafTemplates
import bot.tafs.app.model.newId
import bot.tafs.app.model.threeMonthsOn
import bot.tafs.app.kiff.Account
import bot.tafs.app.kiff.AlertTarget
import bot.tafs.app.kiff.Grant
import bot.tafs.app.kiff.PairOffer
import bot.tafs.app.kiff.PairQr
import bot.tafs.app.kiff.Pairing
import bot.tafs.app.kiff.CloudSetup
import bot.tafs.app.kiff.PlanqueCall
import bot.tafs.app.kiff.PlanqueClient
import bot.tafs.app.kiff.PlanqueError
import bot.tafs.app.kiff.SetupComponent
import bot.tafs.app.kiff.AppSignInRefused
import bot.tafs.app.kiff.VendorSignIn
import bot.tafs.app.kiff.VendorSignInCancelled
import bot.tafs.app.kiff.NoVendorSignIn
import bot.tafs.app.kiff.PushStatus
import bot.tafs.app.push.NoPush
import bot.tafs.app.push.PushPlatform
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.put
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import bot.tafs.app.kiff.ShownComponent
import bot.tafs.app.model.CoachWords
import bot.tafs.app.kiff.Door
import bot.tafs.app.kiff.DoorDraft
import bot.tafs.app.kiff.AddedApiDoor
import bot.tafs.app.kiff.DoorApp
import bot.tafs.app.kiff.DoorKey
import bot.tafs.app.kiff.Knock
import bot.tafs.app.kiff.Access
import bot.tafs.app.kiff.AgentDraft
import bot.tafs.app.kiff.OpenTrial
import bot.tafs.app.model.shownDate
import bot.tafs.app.kiff.Switching
import bot.tafs.app.kiff.Version
import bot.tafs.app.model.VersionWords
import bot.tafs.app.model.VersionInstall
import bot.tafs.app.kiff.Halt
import bot.tafs.app.kiff.Usage
import bot.tafs.app.model.SentMessages
import kotlinx.coroutines.CoroutineScope
import bot.tafs.app.kiff.ActivityCall
import bot.tafs.app.kiff.AnswerRefusals
import bot.tafs.app.model.Decisions
import bot.tafs.app.model.kiffName
import bot.tafs.app.model.localDate
import bot.tafs.app.model.shortTime
import bot.tafs.app.model.zone
import bot.tafs.app.model.AccountTime
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import bot.tafs.app.kiff.CardException
import bot.tafs.app.kiff.CloudError
import bot.tafs.app.billing.NoPlayStore
import bot.tafs.app.billing.PurchaseOutcome
import bot.tafs.app.billing.offersRestore
import bot.tafs.app.billing.Purchases
import bot.tafs.app.billing.StoreProduct
import bot.tafs.app.kiff.Device
import bot.tafs.app.kiff.DeviceStart
import bot.tafs.app.kiff.Group
import bot.tafs.app.kiff.Person
import bot.tafs.app.kiff.Share
import bot.tafs.app.kiff.Home
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.KiffError
import bot.tafs.app.kiff.KiffMapping
import bot.tafs.app.kiff.SecretStore
import bot.tafs.app.kiff.TafsCloud
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.supervisorScope
import bot.tafs.app.signing.ApprovalSigning
import bot.tafs.app.signing.ApprovalKeyRenewed
import bot.tafs.app.signing.DeviceSigner
import bot.tafs.app.signing.Messages
import bot.tafs.app.signing.SignerException
import java.io.IOException
import java.time.Duration
import kotlinx.coroutines.CancellationException
import java.time.Instant
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.firstOrNull
import kotlinx.coroutines.flow.getAndUpdate
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeoutOrNull

/** How the app is fed: nothing yet, the sample, or the owner's KIFF account. */
enum class Mode { signedOut, sample, kiff }

/**
 * The held call a computer's Approve once names ([exception], KIFF's id), as this phone holds it in Needs you from its own read
 * of KIFF, and only one it may approve once from an ask: still held, approvable once, read whole, not expired at [now] and
 * answerable here. A purchase, a sealed fill and Coach's install are approved only from their own card, so their ask offers
 * Decline only, as one the phone doesn't hold does.
 */
fun AppState.heldAskable(exception: String, now: java.time.Instant): HeldCall? {
  val call = held.firstOrNull { it.kiffId == exception } ?: return null
  if (!call.approvableOnce || call.unreadable || call.isPurchase || call.needsRelease || call.install != null) return null
  if (!canAnswer(call) || approvalKeyLost || now > call.expiresAt) return null
  return call
}

/** A change of a connection's picked files: the connection being changed, and why a change didn't go through, by connection. */
data class PickedFilesState(val changing: String? = null, val errors: Map<String, String> = emptyMap())

/** A change of picked files that stopped with nothing to sign: [message] is the app's words for it. */
class PickedNotChanged(message: String) : Exception(message)

private const val TRIAL_SUFFIX = "#trial"

/** Coach's chat id: the account's Setup, drawn as a taf in the chat screen. */
const val COACH_CHAT = "#coach"
/** A taf's card that hands a setting to Coach: its words, and a button that opens Coach on the taf with them written in. */
const val ASK_COACH = "ask_coach"

/**
 * Coach's card that names the taf that does a job (`ask_taf {taf_id, text}`): the person's words, ready in that taf's own chat
 * to send there. Coach starts no run of a taf's; the person sends it, and the taf works under its own Card.
 */
const val ASK_TAF = "ask_taf"

/** Where the first Card's page goes on to the approval it came from (the flow's `approve`). */
const val APPROVE_PAGE = "approve"
/**
 * A taf's own question for the person its run acts for (kiff/agents' `ask_owner`, docs/chat.md "A taf's question"): its words and
 * choices are the taf's, and the run waits on it in its chat. A choice answers it, and so does a message typed in that chat.
 */
const val ASK_OWNER = "ask_owner"

/** tafs cloud's code for a run refused because the account has no plan yet. */
const val NO_PLAN = "no_plan"

/** The id of a failed run's line in a chat ([AppState.chatItems]): this, then the run's id. */
const val FAILED_LINE = "failed|"

/** The codes tafs cloud's `failed` carries (contracts/conversation-failed.json): Try again only ever shows for one of these. */
val FAILED_RETRY_CODES = setOf("ai_unavailable", "no_credits", "ai_consent_required", "timeout", "failed", "ai_limit_account", "ai_limit_service")

/** Try again under a failed run's line: the person's own words for [run], sent again; [label], tafs cloud's words for the button. */
data class FailedRetry(val run: String, val text: String, val label: String?)

/**
 * A card a taf's own chat draws: an `ask_coach` card, the taf's own question ([ASK_OWNER]), or the loop card (a `confirm` that carries `loop`), which a run that read one
 * list page after page waits on. Any other card belongs to Coach's chat.
 */
fun isTafCard(c: bot.tafs.app.kiff.SetupComponent): Boolean = c.type == ASK_COACH || c.type == ASK_OWNER || (c.type == "confirm" && c.loop != null)

/** The KIFF agent Coach acts as. */
const val COACH_AGENT = "setup"

/** The id of a taf's open trial's chat: the taf's own, and the trial's thread under it. */
fun trialChatId(tafId: String): String = tafId + TRIAL_SUFFIX

fun isTrialChat(chatId: String): Boolean = chatId.endsWith(TRIAL_SUFFIX)

/** The taf a trial's chat belongs to. */
fun tafOfTrialChat(chatId: String): String = chatId.removeSuffix(TRIAL_SUFFIX)

/** One taf's doors, for its Doors tab and the knocks in its chat, read from tafs cloud with the owner's session. */
data class TafDoors(
  val doors: List<Door> = emptyList(),
  val apps: List<DoorApp> = emptyList(),
  val knocks: List<Knock> = emptyList(),
  /** Replies waiting for the owner to send them, with the exact text (docs/doors.md). */
  val replies: List<bot.tafs.app.kiff.HeldReply> = emptyList(),
  /** Writers the taf couldn't answer, held for the owner with nothing drafted (docs/doors.md). */
  val unanswered: List<bot.tafs.app.kiff.Unanswered> = emptyList(),
  /** The door's mail threads, one case each, as tafs cloud lists them (docs/doors.md#cases); none while it keeps no cases. */
  val cases: List<bot.tafs.app.kiff.CaseRow> = emptyList(),
  /** The case open on Activity, read whole: its messages, the taf's proposal and the actions allowed now. */
  val openCase: bot.tafs.app.kiff.CaseView? = null,
  /** Why the mail threads couldn't be read: the last list stays, and this says it may be out of date. Null once a read goes. */
  val casesError: String? = null,
  /**
   * The cases the last read of the threads drew (`contracts/doors-covered.json`): a knock, held reply or writer on one of them is
   * shown only on its thread. Empty after a failed or 404 read, so then nothing is left out.
   */
  val coveredCases: Set<String> = emptySet(),
  /** The door tools and their Cards still to give (`send_connect`), as tafs cloud last read them; null when nothing's to give. */
  val sendConnect: bot.tafs.app.kiff.DoorSendConnect? = null,
  /** Why giving them didn't go, in the app's or tafs cloud's words. */
  val sendError: String? = null,
  /** A phone line Coach proposed and the one step it still needs (`phone_connect`), as tafs cloud last read it; null when none. */
  val phoneConnect: bot.tafs.app.kiff.PhoneConnect? = null,
  /** Why the phone step didn't go, in the app's or tafs cloud's words. */
  val phoneError: String? = null,
  val loaded: Boolean = false,
  val busy: Boolean = false,
  val error: String? = null,
  /** An `api` door's new key, shown once on its screen and forgotten when that screen closes ([AppModel.apiKeyShown]). */
  val issued: bot.tafs.app.kiff.IssuedKey? = null,
) {
  val openKnocks: List<Knock> get() = knocks.filter { it.state == "open" && !covers(it.case) }

  /** Held replies not on a thread drawn here (a covered one is drawn on its thread, with its concerns above Send). */
  val shownReplies: List<bot.tafs.app.kiff.HeldReply> get() = replies.filterNot { covers(it.case) }

  /** Writers the taf couldn't answer, not on a thread drawn here. */
  val shownUnanswered: List<bot.tafs.app.kiff.Unanswered> get() = unanswered.filterNot { covers(it.case) }

  /** Whether [case] is one of the threads drawn here: an item with no case, or on another, still shows. */
  fun covers(case: String?): Boolean = case != null && case in coveredCases

  /** The apps that can still be turned on: one door of each per taf. */
  val addable: List<DoorApp> get() = apps.filter { app -> doors.none { it.kind == app.kind } }
}

/** The run at work in a taf's chat: its session, and the run itself when tafs cloud names it. */
data class ChatRun(val session: String, val run: String? = null)

/**
 * How a purchase or a restore went, said under what was tapped: [at] is the Play product, or [RESTORE]. [offersRestore]: KIFF
 * hasn't recorded it yet, so Restore purchases is offered right there.
 */
data class PurchaseNote(val at: String, val words: String, val offersRestore: Boolean = false) {
  companion object {
    const val RESTORE = "restore"
    /** Solo's confirmation, at the top of the panel: Solo's own row is gone once it runs. */
    const val SOLO_ON = "solo_on"
  }
}

/** What a person may do, as KIFF says it: a KIFF that doesn't say leaves it to KIFF to decide. */
internal fun allows(capabilities: List<String>?, capability: String): Boolean = capabilities?.contains(capability) ?: true

/** An Approve again waiting for the browser: the code the phone shows, which KIFF's page shows too, and the page's link. */
data class Relink(val userCode: String, val link: String)

/**
 * A screen asked for by its route, with its values (a taf by its id here). [n] tells one request from the next, so asking for
 * the same screen again is a new request the screens see.
 */
data class RouteRequest(val route: AppRoute, val values: Map<String, String>, val n: Long)

/** What the screens draw. */
/** A search of the Record: what was asked, the pages read so far, and whether one is on its way or failed. */
data class RecordSearch(
  val q: String,
  val pages: List<bot.tafs.app.kiff.RecordSearchPage> = emptyList(),
  val loading: Boolean = false,
  val error: String? = null,
) {
  val nextCursor: String? get() = pages.lastOrNull()?.nextCursor
}

/**
 * A version a plain tap installs (tafs cloud's `change`: `confirm: tap`, of a kind that widens nothing), on screen with Install and
 * Cancel before anything goes live: what it changes ([line]) and the version's own [note].
 */
data class TapInstallAsk(val n: Int, val line: String, val note: String?) {
  /** The dialog's text: what it changes, then the version's note. */
  val message: String get() = listOfNotNull(line, note?.let { Words.Version.numberNote(version = n.toString(), note = it) }).joinToString("\n\n")
}

data class AppState(
  val mode: Mode = Mode.signedOut,
  /**
   * The store's screenshots are being taken (a debug build opened with the `screenshots` extra): the sample shows the Coach button,
   * as a signed-in account has it. A real sample session never offers a Coach it can't run.
   */
  val screenshots: Boolean = false,
  /** Where the owner left off has been looked up: until then no screen draws, so none flashes up wrongly. */
  val ready: Boolean = false,
  /** The KIFF account this sign-in is in; null outside KIFF, and until KIFF has said. */
  val kiffAccount: Account? = null,
  /** This account's list has been read, or tried: until then the list says it is loading, never "0 tafs". */
  val listLoaded: Boolean = false,
  /** The list couldn't be read and none is kept: it says so, never "No tafs yet". */
  val listUnread: Boolean = false,
  /** Agents made through KIFF's API, not run by tafs: their Cards, apart from the tafs. */
  val otherAgents: List<Taf> = emptyList(),
  /** The tafs whose setup stopped partway, drawn among the tafs with tafs cloud's "Finish setting up" (docs/tafs.md). */
  val settingUp: List<Taf> = emptyList(),
  /** This session holds this phone's signing key: KIFF knows it, so it checks this phone's signature on an answer. */
  val sessionHasKey: Boolean = false,
  /**
   * This phone can't approve until a new sign-in: KIFF holds an approval key for the session that isn't this phone's, or the
   * phone turned its key off when a fingerprint was added. Refusing still works.
   */
  val approvalKeyLost: Boolean = false,
  /**
   * The Chromes paired to the account (docs/chrome.md), or null while planque doesn't offer them (its route answers 404): then
   * Account shows no Chrome row. planque's own switch decides, never the app.
   */
  val chromes: List<bot.tafs.app.kiff.Chrome>? = null,
  /** Why the Chromes couldn't be read, or a pairing or an unpair didn't go through, in the person's words. */
  val chromesError: String? = null,
  /**
   * The person's code sign-in setting (Account › Sign-in, kiff/cloud `GET /v1/me/sign-in`), or null until read, and while KIFF
   * has no such route (404): then Account shows no Sign-in section. KIFF decides, never the app.
   */
  val codeSignIn: bot.tafs.app.kiff.CodeSignIn? = null,
  /** Why the setting couldn't be read, or didn't change, in the person's words. */
  val codeSignInError: String? = null,
  val codeSignInBusy: Boolean = false,
  /**
   * Account › Brand (docs/api.md): the account's brand kit as tafs cloud reads it, read when Account opens. Null until read, or
   * where it couldn't be: then Account shows no Brand row, as the iPhone's row waits for the read's title.
   */
  val brand: bot.tafs.app.kiff.Brand? = null,
  /**
   * KIFF keeps this session view-only (`view_only`): the phone signed in with no approval key while the person has another
   * device that approves, so it gains none here. Approving takes a new sign-in on this phone, or the other phone.
   */
  val approvalViewOnly: Boolean = false,
  /** Approve again, waiting for the browser: the code to compare, and where to approve it. */
  val relink: Relink? = null,
  /** Why the last Approve again didn't go through. */
  val relinkProblem: String? = null,
  /** KIFF can't re-link a phone yet: where this phone can't approve, Sign in again is offered, as before. */
  val relinkUnavailable: Boolean = false,
  /** Why Sign out of KIFF, or Sign in again, didn't go through: KIFF didn't end the session. */
  val signOutError: String? = null,
  /** The held calls KIFF said this person may not answer, by call, with its reason: they show words, not buttons. */
  val unanswerable: Map<String, String> = emptyMap(),
  /**
   * The holds this person gave extra room, by KIFF's id. KIFF keeps a hold's id when the taf tries the call again: one back
   * as held, over a limit for one call, needs one more answer (Approve once), and the card says so, with KIFF's reason.
   */
  val roomGiven: Set<String> = emptySet(),
  val tafs: List<Taf> = emptyList(),
  val held: List<HeldCall> = emptyList(),
  /** Needs you, counted by tafs cloud on its home read; null when it couldn't count all of it. */
  val needsYou: bot.tafs.app.kiff.NeedsYouCount? = null,
  /** Home's first line, in tafs cloud's words; null from a tafs cloud that sends none, where the app's own count stands in. */
  val headline: String? = null,
  /** The account's labels and the filter row's words, from Home: the list filters by them, and nothing else does. */
  val labels: List<bot.tafs.app.kiff.HomeLabel> = emptyList(),
  val labelsAll: String? = null,
  /**
   * "Your brief" (Missions design v2.1 §7), in Needs you's place once there is one: tafs cloud's (`GET /v1/brief`), or the
   * sample's for the store's screenshots. Null: Needs you, as today.
   */
  val brief: bot.tafs.app.kiff.Brief? = null,
  /** The label the brief is filtered to; null is All. */
  val briefLabel: String? = null,
  /** Decisions put off here (Later, once tafs cloud took it) or answered in the sample, until the next read drops them. */
  val briefSetAside: Set<String> = emptySet(),
  /** The next move dismissed here: it isn't shown again until the next read. */
  val nextMoveDismissed: Boolean = false,
  /**
   * Where a decision's answer opened, over the brief ([BriefRoutes]): Needs you's own list, a held call on its own card, or a
   * step. The answer is given there, never from the brief.
   */
  val briefOpen: String? = null,
  /** Coach is on screen (its chat `coachChat`): set by the screen, for the badge. */
  val coachShown: Boolean = false,
  /** After a set-aside, where the chats went, in tafs cloud's words (`words.done`); gone once Coach opens. */
  val setAsideNote: String? = null,
  /** Cards asked to take another currency, as tafs cloud draws them from KIFF; counted with the held calls in Needs you. */
  val cardUnitExceptions: List<bot.tafs.app.kiff.CardUnitException> = emptyList(),
  /** Steps handed to the owner in the hosted browser ("Your turn"), as Home lists them, with tafs cloud's words. */
  val yourTurns: List<bot.tafs.app.kiff.YourTurn> = emptyList(),
  /** Cloud browser sign-ins that need the owner, or hold a run, as tafs cloud lists them on Home (docs/api.md). */
  val signIns: List<bot.tafs.app.kiff.SignInItem> = emptyList(),
  /** The sign-in item being answered (Later or Skip this run), so its buttons hold while it goes. */
  val answeringSignIn: String? = null,
  /** The hand being opened or put off now: its row waits, so a second tap sends nothing. */
  val answeringTurn: String? = null,
  /** The ones whose Dismiss is on its way to KIFF. */
  val dismissingCardUnits: Set<String> = emptySet(),
  /** The ones KIFF took a Dismiss for: kept out of every page and Setup read since, even one that was on its way already. */
  val dismissedCardUnits: Set<String> = emptySet(),
  /** Steps a taf handed its owner, as tafs cloud lists them on Home (docs/api.md › Your step); Needs you draws them. */
  val yourSteps: List<bot.tafs.app.kiff.YourStep> = emptyList(),
  /** Coach's chats waiting on this person, as tafs cloud lists them on Home (docs/api.md › Coach waiting); Needs you draws them. */
  val coachWaiting: List<bot.tafs.app.kiff.CoachWaiting> = emptyList(),
  /** tafs cloud's "Set all aside", when two or more Coach chats wait. */
  val coachWaitingClear: bot.tafs.app.kiff.CoachWaitingClear? = null,
  /** The Coach chats being set aside now, by session. */
  val settingAside: Set<String> = emptySet(),
  /** The hand-offs whose answer is on its way to KIFF. */
  val answeringSteps: Set<String> = emptySet(),
  /** The hand-offs KIFF took an answer for: kept out of a Home read already on its way. */
  val answeredSteps: Set<String> = emptySet(),
  val record: List<RecordEntry> = emptyList(),
  val scriptPosition: Map<String, Int> = emptyMap(),
  val templateOf: Map<String, String> = emptyMap(),
  /** What each taf remembers, once loaded; not kept between launches. */
  val memories: Map<String, List<MemoryNote>> = emptyMap(),
  /** Why a taf's notes couldn't be read, or a note wasn't forgotten. */
  val memoryErrors: Map<String, String> = emptyMap(),
  /** Each taf's latest run and its report, by the taf's id. */
  val reports: Map<String, RunReport> = emptyMap(),
  /** Where each taf's work stands, as tafs cloud says, once read; and why it couldn't be read, or a Send again didn't go. */
  val works: Map<String, bot.tafs.app.kiff.TafWork> = emptyMap(),
  val workErrors: Map<String, String> = emptyMap(),
  /** The requests whose reply is being sent again, by run. */
  val sendingAgain: Set<String> = emptySet(),
  /** The tafs whose Run now is on its way, so a second tap starts nothing. */
  val runsInFlight: Set<String> = emptySet(),
  /** A Run now that found nothing new, by taf: tafs cloud's words for it, shown under the button until the next one. */
  val runNowQuiet: Map<String, String> = emptyMap(),
  /** Each taf's thread, oldest first; the sample's lives here, not between launches. */
  val chats: Map<String, List<ChatMessage>> = emptyMap(),
  /** The tafs a message is on its way to, so one is sent at a time. */
  val chatSending: Set<String> = emptySet(),
  val chatErrors: Map<String, String> = emptyMap(),
  /**
   * A chat refused because the account has no plan (`no_plan`): tafs cloud's words for it. While they're still the chat's line,
   * the line is a prompt with Choose a plan and Not now that stays until the person taps either or sends again (kiff/tafs#2190).
   */
  val chatPlanNeeded: Map<String, String> = emptyMap(),
  /**
   * A chat whose latest run ended without an answer, in tafs cloud's words (the thread's `failed`): its last line, until a read
   * carries none. The owner reads that the turn didn't happen, never a chat that seems to be working or waiting on them.
   */
  val chatFailed: Map<String, bot.tafs.app.kiff.TafsCloud.RunFailed> = emptyMap(),
  /** The failed run each chat's Try again was pressed for: pressed once, it sends once, and the button goes for that run. */
  val chatFailedRetried: Map<String, String> = emptyMap(),
  /** The files picked for each chat's next message, as they go up (docs/attachments.md): by the chat's id. Sent with the message, then cleared. */
  val chatFiles: Map<String, List<PendingFile>> = emptyMap(),
  /** Why a file wasn't added, or couldn't be opened, by chat. */
  val fileNotices: Map<String, String> = emptyMap(),
  /** The run at work in each taf's chat, as tafs cloud says it. */
  val chatWorking: Map<String, ChatRun> = emptyMap(),
  /** Since when the owner has written to a taf that hasn't yet answered or been seen at work. */
  val chatAwaiting: Map<String, Instant> = emptyMap(),
  /** The answer each taf is writing now, as its run streams; and how its chat's latest run ended, when the chat says so. */
  val chatLive: Map<String, LiveAnswer> = emptyMap(),
  val chatEnded: Map<String, ChatEnd> = emptyMap(),
  /**
   * What tafs cloud holds of the owner's in each chat (docs/chat.md, the thread's `steering`): what waits for the taf to be done, and
   * what a stopped run never read. tafs cloud's to keep and send; the app only shows it.
   */
  val chatSteering: Map<String, bot.tafs.app.kiff.WireSteering> = emptyMap(),
  /** What the owner sent that tafs cloud's thread doesn't have yet, by taf: kept on screen until it does. */
  val chatSent: Map<String, List<ChatMessage>> = emptyMap(),
  /** The owner's messages that weren't sent, in each chat, kept as written until Retry or Edit (kiff/tafs#476). */
  val chatUnsent: Map<String, List<Unsent>> = emptyMap(),
  /** Each halt as last read, by the taf's id, "" for the whole account. */
  val halts: Map<String, Halt> = emptyMap(),
  /** Why the last Halt or Resume didn't go through, shown on the Halt screen itself, where it was asked. */
  val haltError: String? = null,
  /** KIFF's usage read, for what it still says beside the balance: the store, who bills the plan, and requests. And why it couldn't be read. */
  val usage: Usage? = null,
  val usageError: String? = null,
  /**
   * The balance now (docs/accounts.md#the-balance-read), in tafs cloud's words: Plan & usage, Settings' Plan card and Home's line.
   * Null until read, and from a tafs cloud from before the balance. And why it couldn't be read, in tafs cloud's words where it sends some.
   */
  val balance: bot.tafs.app.kiff.Balance? = null,
  val balanceError: String? = null,
  /** Raise the limit is on its way: one fingerprint, then KIFF. */
  val raising: Boolean = false,
  /** Why Raise the limit didn't go through, under its button. */
  val raiseError: String? = null,
  /**
   * A raise went through but the balance couldn't be read since: what's shown is from before it, so no raise is offered (a
   * second would raise the limit again), only Read it again, which signs nothing.
   */
  val balanceStale: Boolean = false,
  /** Read it again is on its way. */
  val readingBalance: Boolean = false,
  /**
   * The credits the runs used (docs/accounts.md#credits), read with Plan & usage: null until read, and from a tafs cloud from
   * before credits. [creditsPrevious] shows the period before. And why they couldn't be read, in tafs cloud's words where it sends some.
   */
  val credits: bot.tafs.app.kiff.Credits? = null,
  val creditsPrevious: Boolean = false,
  val creditsError: String? = null,
  /** One taf's runs, open from its Credits row, the pages read so far; why they couldn't be read; and More on its way. */
  val tafCredits: bot.tafs.app.kiff.TafCredits? = null,
  val tafCreditsError: String? = null,
  val readingCredits: Boolean = false,
  /** What this person may do with each KIFF agent, as KIFF says; empty until read, and then nothing is shown that needs it. */
  val access: Map<String, Access> = emptyMap(),
  /** Each taf's versions, oldest first, as tafs cloud keeps them; and why one couldn't be loaded or installed. */
  val versions: Map<String, List<Version>> = emptyMap(),
  val versionErrors: Map<String, String> = emptyMap(),
  /** The version being made live on a taf, while this phone works on it. */
  val switchingVersion: Map<String, Int> = emptyMap(),
  /** A switch under way on each taf, as tafs cloud keeps it: one that didn't finish shows here, to finish or cancel. */
  val switches: Map<String, Switching> = emptyMap(),
  /**
   * Where each taf's version check moves as it goes live (tafs cloud's `check_moved` at the switch), with the version it's for:
   * shown in the confirmation and carried back with the install. Kept from the first answer, since asking again for a switch
   * under way answers the switch alone.
   */
  val movedChecks: Map<String, Pair<Int, bot.tafs.app.kiff.CheckMoved>> = emptyMap(),
  /** By taf: the live version whose check couldn't be moved after its switch, and tafs cloud's words and Move the check for it. */
  val checksNotMoved: Map<String, Pair<Int, bot.tafs.app.kiff.CheckNotMoved>> = emptyMap(),
  /** Versions whose Card KIFF refused at confirm because a Card moved on since it was drafted: drafted again and read before any confirmation. */
  val staleVersionCards: Map<String, Int> = emptyMap(),
  /** The version whose install a run is in the way of, by taf: the screen offers "Stop it and install". */
  val blockedInstalls: Map<String, Int> = emptyMap(),
  /** A version's Card that changed between the screen and the tap: put on screen to read again; nothing was signed. */
  val changedVersionCards: Map<String, AgentDraft> = emptyMap(),
  /** Each taf's open trial: the owner chats with one version under a trial Card of its own, while the live version keeps working. */
  val openTrials: Map<String, OpenTrial> = emptyMap(),
  val trialErrors: Map<String, String> = emptyMap(),
  /** The tafs whose trial is starting, installing or ending, so one tap does one thing. */
  val trialBusy: Set<String> = emptySet(),
  /** The account's Setup (Coach) on tafs cloud, once started; and whether it has been looked for yet. */
  val coachCloudId: String? = null,
  val coachChecked: Boolean = false,
  /** The KIFF agent Coach acts as, once it is started. */
  val coachAgent: String? = null,
  /** Coach is being started on this account, and why it wasn't, when it wasn't. */
  val startingCoach: Boolean = false,
  val coachStartError: String? = null,
  /** Coach's cards whose answer is on its way to tafs cloud, and why one wasn't taken. A card's answer is the thread's, not the phone's. */
  /** Where an approval in progress is, once past opening the vendor's page: "Checking the sign-in…". */
  val connectStep: String? = null,
  /** The vendor's sign-in page is open for an approval in progress. Only then does the card say to finish it there: a reuse opens none. */
  val vendorPageOpen: Boolean = false,
  /** The owner came back to tafs with no link from that page: the card offers it again, and Cancel. */
  val vendorPageLeft: Boolean = false,
  val cardsAnswering: Set<String> = emptySet(),
  /**
   * What the owner wrote in each chat and hasn't sent, Coach's included, by chat: kept while they go elsewhere in the app, and
   * dropped with the account's state at sign-out or a switch of account (as iOS's setupDraft).
   */
  val drafts: Map<String, String> = emptyMap(),
  /** Cards whose answer tafs cloud took, before the thread has it: shown answered, never as open again. */
  val cardsTaken: Set<String> = emptySet(),
  /**
   * The Coach card answered last on this phone (its `ref`), as iOS's `setupAnsweredCard`: its answer starts Coach's next answer,
   * so Coach's chat pins the card to the top, with the work and the answer under it, as a sent message is (docs/chat.md).
   */
  val coachAnsweredCard: String? = null,
  val cardErrors: Map<String, String> = emptyMap(),
  /** Coach's cards in its thread, folded. */
  val coachComponents: List<ShownComponent> = emptyList(),
  /** Each drive's end in Coach's chat, at its time, as tafs cloud keeps it (kiff/tafs#568). */
  val coachDrives: List<bot.tafs.app.drive.DriveRecap> = emptyList(),
  /**
   * A taf's own cards in its chat, by taf: its `ask_coach` cards, the settings it hands to Coach (kiff/tafs#476, gap 15), and the loop
   * card a run that kept reading one list waits on ([isTafCard]).
   */
  val tafCards: Map<String, List<ShownComponent>> = emptyMap(),
  /** The Coach conversation shown (kiff/tafs#73): one the owner reopened or started here, or null for the latest ones together. */
  val coachChat: String? = null,
  /** The owner asked for a new conversation: the next message starts one. */
  val coachFresh: Boolean = false,
  /** The taf a new Coach conversation improves (kiff/tafs#107), by its id here: its first message goes to the improve route. */
  val coachImproving: String? = null,
  /** The taf the Coach conversation on screen is about, when it was opened on one; null for one about the account. */
  val coachContext: String? = null,
  /** Coach's past conversations, newest first, and the archived ones (kiff/tafs#97). */
  val coachChats: List<TafsCloud.Chat> = emptyList(),
  val coachArchived: List<TafsCloud.Chat> = emptyList(),
  /** tafs cloud's words for deleting a conversation, from the last chats-list read that sent them; null until one has. */
  val coachDeleteWords: TafsCloud.DeleteWords? = null,
  /** News of the tasks Coach handed tafs, until Coach reads it (kiff/tafs#206). */
  val coachLines: List<TafsCloud.CoachLine> = emptyList(),
  /** Coach was asked to open, from a screen without it: the tab screen opens it, then says so. */
  val coachRequested: Boolean = false,
  /** Coach's tools as KIFF has them, from tafs cloud; null until read. And why giving them didn't go. */
  val coachTools: bot.tafs.app.kiff.CoachTools? = null,
  /**
   * Coach's first start under one fingerprint, as tafs cloud builds it before Coach exists (docs/coach.md); null once Coach is
   * there, or from a tafs cloud that sends none. Startable, its step is Coach's tools step, and its one button starts Coach.
   */
  val coachStart: bot.tafs.app.kiff.CoachStart? = null,
  /** The recipes a new Coach conversation opens to, from tafs cloud; null until read, or when they couldn't be. */
  val recipes: bot.tafs.app.kiff.Recipes? = null,
  /** Every job a taf can take, for + New and the strip under the tafs list; null before it's read, or from an older tafs cloud. */
  val gallery: bot.tafs.app.kiff.RecipesGallery? = null,
  val coachToolsError: String? = null,
  /** The account's planque grants: connections, and connections waiting for the owner; and whether planque answered this phone yet. */
  val grants: List<Grant> = emptyList(),
  /** The request open from the rim or Activity: its taf, and the request step by step. */
  val openRequest: Pair<String, bot.tafs.app.kiff.RequestDetail>? = null,
  /** Why a request couldn't be opened. */
  val requestError: String? = null,
  /** The channels each Slack bot connection can see, by grant id, for a Slack door. */
  val slackChannels: Map<String, List<bot.tafs.app.kiff.SlackChannel>> = emptyMap(),
  /** Each taf's dial as tafs cloud last sent it, by taf id. */
  val knobs: Map<String, bot.tafs.app.kiff.KnobWire> = emptyMap(),
  /** The tafs whose app event is being approved on the dial. */
  val approvingEvent: Set<String> = emptySet(),
  /** Why a dial change didn't go through, in tafs cloud's words when it sends them, by taf id. */
  val knobErrors: Map<String, String> = emptyMap(),
  /**
   * The version tafs cloud said a dial change made (or waits on) that couldn't be read back yet, by taf id. Until the dial
   * shows it, − and + stay off: they'd build on the choices from before.
   */
  val knobBehind: Map<String, Int> = emptyMap(),
  /** Money calls whose outcome KIFF can't prove, waiting on "Did this happen?" in Needs you. */
  val unsure: List<bot.tafs.app.kiff.UnsureCall> = emptyList(),
  /** The proposal whose answer is on its way. */
  val answeringUnsure: String? = null,
  /** Why an answer to "Did this happen?" didn't go through, by proposal. */
  val unsureErrors: Map<String, String> = emptyMap(),
  /** Connect apps: the catalog as tafs cloud lists it, for the last search; null before it's read. */
  val connectApps: bot.tafs.app.kiff.ConnectApps? = null,
  /** Why Connect apps couldn't be read, or a connection couldn't start. */
  val connectAppsError: String? = null,
  /** The app whose connection is starting, by its entry. */
  val startingApp: String? = null,
  /** The grant whose approval is open over Connect apps. */
  val listApproval: String? = null,
  /** Whether that connection takes an API key, given on the sheet instead of a vendor's sign-in. */
  val listApprovalNeedsKey: Boolean = false,
  /** The sheet is a Sign in again on a connection already made ([AppModel.startReconnect]): its Approve signs in again in place. */
  val listApprovalAgain: Boolean = false,
  /**
   * The sheet's connection still isn't in planque's list a minute after it opened ([AppModel.followListApproval]): the sheet says
   * it couldn't be read, with Try again, never "Reading what it asks for…" for ever.
   */
  val listApprovalNotRead: Boolean = false,
  /** The secure connection sheet's words, by grant, from tafs cloud (docs/secure-connection.md); and why one couldn't be read. */
  val secureSheets: Map<String, bot.tafs.app.kiff.SecureSheet> = emptyMap(),
  val secureSheetErrors: Map<String, String> = emptyMap(),
  /** The key went: the receipt on the secure sheet, with the pasted key's last 4, kept only while the sheet is open. */
  val keyReceipt: KeyReceipt? = null,
  /** The key sheet opened from Coach's card: that card, and its draft version, answered once the key went. */
  val keyForCard: KeyForCard? = null,
  /** "Allow this from now on", open on a held call (docs/allow-from-now-on.md). */
  val allow: AllowSheetState? = null,
  /** A connection from Connect apps that just came back signed in or connected: said at once, over the list. */
  val connectedNow: bot.tafs.app.kiff.Grant? = null,
  /**
   * KIFF's words for a grant's profile, by grant id, checked against their digests ([ProfileWords]). A grant's profile can change
   * under the same id (tools added to a connection): read them through [profileWordsFor], which holds only the current profile's.
   */
  val profileWords: Map<String, bot.tafs.app.kiff.ProfileWords> = emptyMap(),
  /** Why a grant's words couldn't be read or didn't check out, by grant id. */
  val profileWordsErrors: Map<String, String> = emptyMap(),
  /** Why KIFF's draft for an approval card couldn't be read, by draft id: said on the card, with Try again ([AppModel.loadDraft]). */
  val draftErrors: Map<String, String> = emptyMap(),
  /**
   * The open approval and sign-in cards, by component id, that still couldn't be drawn a minute after the phone began reading
   * them again ([AppModel.cardsWaiting]): each says it couldn't be read, with Try again, never "Reading what it asks for…" for ever.
   */
  val cardsNotRead: Set<String> = emptySet(),
  val planqueReady: Boolean = false,
  /** Why the last read of planque's connections failed, in words; null once a read went through. */
  val connectionsError: String? = null,
  /** The grant being connected now, so a second tap starts nothing. */
  val connecting: String? = null,
  /** The drafts Coach's approvals name, read from KIFF so the owner sees the Cards. */
  val setupDrafts: Map<String, AgentDraft> = emptyMap(),
  /** Why a card's step wasn't done, by card. */
  val coachNotes: Map<String, String> = emptyMap(),
  /** Clearing removed tafs' connections is on its way, and how it went, under them in Connect apps. */
  val clearingRemoved: Boolean = false,
  /**
   * The connection whose removal is on its way, by its grant: from Disconnect's fingerprint until planque answered and the list
   * was read again. Its app and its row say "Removing access…", never "Connected", meanwhile (as iOS's button does).
   */
  val disconnecting: String? = null,
  val clearNote: String? = null,
  /** A drive card being approved, by its key: Approve waits for the fingerprint and tafs cloud. */
  val driveStarting: String? = null,
  /** The drive that just ended, for the "What I did" card in Coach's chat, until the person closes it. */
  /**
   * The calendar (kiff/tafs#534): what it shows, kept here so a rotation or a new layout keeps it; the last read, for the selected
   * month's grid; and why it couldn't be read. A new account starts a new state, so another account's events never show.
   */
  val calendarState: bot.tafs.app.model.CalendarState? = null,
  val calendar: bot.tafs.app.kiff.CalendarRead? = null,
  val calendarError: String? = null,
  /** The account's "Show suggestions" setting as tafs cloud last said it, while it's being changed, and why a change didn't go. */
  val suggestions: bot.tafs.app.kiff.Suggestions? = null,
  val suggestionsBusy: Boolean = false,
  /**
   * The person's AI-data consent as tafs cloud last said it, with the screen's words (docs/accounts.md, "Your data and the AI").
   * [aiConsentAsked] shows the screen: after sign-in until they answer, and again when tafs cloud refuses a model turn for it.
   */
  val aiConsent: bot.tafs.app.kiff.AIConsent? = null,
  val aiConsentAsked: Boolean = false,
  val aiConsentBusy: Boolean = false,
  val aiConsentError: String? = null,
  val suggestionsError: String? = null,
  /** KIFF's words for the next approval while this phone holds an approval window ("No fingerprint for the next 4 minutes"). */
  val windowWords: String? = null,
  /** The setup (Coach's session) whose step opened the window this phone holds: its Approve is a tap only for that setup's cards. */
  val windowSetup: String? = null,
  /** planque's live sign-in view for a browser connection, open over everything until the owner closes it. */
  val siteSignIn: bot.tafs.app.kiff.SiteSignInView? = null,
  /** The connection whose sign-in view is being asked for. */
  val openingSiteSignIn: String? = null,
  /** Alerts can work in this build (Firebase is set up), whether this phone gets them, and whether this person may answer holds, as tafs cloud last said. */
  val alertsAvailable: Boolean = false,
  val alertsReady: Boolean = false,
  /** Alerts were on for this account when this phone signed out, and didn't come back on with the sign-in: it says so once. */
  val alertsOffSinceSignOut: Boolean = false,
  /**
   * Alerts were asked for, but Android no longer asks for the notification permission (declined before): the guided dialog with
   * Open notification settings, and a re-check when the person comes back ([recheckAlerts]).
   */
  val alertsBlocked: Boolean = false,
  /** The one-time "Your watch is using tafs" prompt, shown the first time the watch uses tafs on a phone whose alerts are off. */
  val watchAlertsOffer: Boolean = false,
  /** The watch has used tafs in this sign-in: the phone keeps the taf list for it (`kept/tafs`) and takes its background pushes. */
  val watchServed: Boolean = false,
  /**
   * A watch signed out on itself asks to be signed in again (watch row 18), by its ask id: "Sign this watch in as you?" waits for
   * this phone's person, Allow or Deny, behind the phone's own lock. Nothing goes to the watch without Allow. Null: none waits.
   */
  val watchSignInAsk: String? = null,
  /** The re-check's outcome, said once under the dialog's place: alerts on now, or still off. */
  val alertsRecheckLine: String? = null,
  /**
   * Alerts were offered on this phone for this account already (answered, or turned on): the offer on a new taf's card shows once.
   * True until the session says otherwise, so it never shows for a session not read yet.
   */
  val alertsOffered: Boolean = true,
  val canAnswerHolds: Boolean? = null,
  val turningOnAlerts: Boolean = false,
  /** Sound for alerts on this phone: off, tafs cloud sends this phone's alerts quietly. */
  val alertSound: Boolean = true,
  val phoneAlerts: bot.tafs.app.kiff.PhoneAlerts? = null,
  val phoneAlertsBusy: Boolean = false,
  val phoneAlertsError: String? = null,
  val timeZones: List<bot.tafs.app.kiff.TimeZoneChoice> = emptyList(),
  val timeZoneQuery: String = "",
  val tafSetups: Map<String, bot.tafs.app.kiff.TafSetup> = emptyMap(),
  /** tafs cloud's words for a taf whose Connect again went through ("Gmail is connected again. Rae can use it."), by taf. */
  val connectedAgain: Map<String, String> = emptyMap(),
  val tafSetupErrors: Map<String, String> = emptyMap(),
  val activityPages: Map<String, SourcePages<bot.tafs.app.kiff.TafActivityPage>> = emptyMap(),
  val runPages: Map<String, SourcePages<bot.tafs.app.kiff.TafRunsPage>> = emptyMap(),
  /** The Record's search box words, as tafs cloud says them ("Search by order, invoice, amount or action"); null until read. */
  val recordHint: String? = null,
  /** The Record searched across the person's tafs; null while nothing is searched. */
  val recordSearch: RecordSearch? = null,
  /** The case open from a search: every call about the same thing, oldest first. */
  val recordCase: bot.tafs.app.kiff.RecordCase? = null,
  /** Why the case couldn't be read, in words. */
  val recordCaseError: String? = null,
  /** Where a tapped alert asked to go ("needs-you", "usage"), until the screen has gone there. */
  val requestedOpen: String? = null,
  /**
   * A screen asked for by its route (app/routes.json) and its values, a taf by its id here, until the screens have gone there:
   * the root view takes what it opens itself, a taf's page what's on it, and a sheet on that page its own.
   */
  val requestedRoute: RouteRequest? = null,
  /** The doors tafs cloud offers this account: none, and no taf shows Doors. */
  val doorsOffered: List<String> = emptyList(),
  /** Each taf's doors, once read. */
  val doors: Map<String, TafDoors> = emptyMap(),
  /** Buying through Google Play is in this build (res/values/flags.xml). */
  val playBilling: Boolean = false,
  /** Play's names and prices for what KIFF sells; the product being bought; and what happened to the last purchase, request or answer. */
  val storeProducts: Map<String, StoreProduct> = emptyMap(),
  /** Whether Play has been asked for them yet, and why its last answer failed (Purchases.buyNote says it). */
  val storeLoaded: Boolean = false,
  val storeFailed: String? = null,
  val buying: String? = null,
  val tasksMessage: String? = null,
  /** How the latest purchase or restore went, said under what was tapped (Start Solo, a pack, Restore purchases). */
  val purchaseNote: PurchaseNote? = null,
  /**
   * Restore purchases is offered: while Play knows a purchase not finished yet, or couldn't say, or after one KIFF didn't record.
   * Launch and sign-in already send what's unfinished, so with nothing there it has nothing to do.
   */
  val restoreShown: Boolean = false,
  /** A first Start just made Coach, with tools still to give: the tools step is asked, until given or put off. */
  val coachToolsAsked: Boolean = false,
  /**
   * What a refresh the app made by itself couldn't do, said quietly under the account's name ("Can't reach KIFF"), never as
   * "Not done"; null once one goes through. And whether the app is still trying again by itself.
   */
  val unreachable: String? = null,
  val retryingRefresh: Boolean = false,
  /** This device's time zone, offered once when the account's differs; and why the account's didn't change, when it didn't. */
  val timeZoneOffer: String? = null,
  /**
   * This phone holds no approval key (no strong biometric enrolled), so KIFF made its session view-only: signing in again
   * changes nothing until a fingerprint is added. The lines that would say "Sign in again" say that instead (K5, 21 Nov).
   */
  val noApprovalKeyHere: Boolean = false,
  val timeZoneError: String? = null,
  /** The account's groups (Everyone first) and its active people, as KIFF lists them; and why they couldn't be read or changed. */
  val groups: List<Group> = emptyList(),
  val people: List<Person> = emptyList(),
  val peopleError: String? = null,
  /** The devices signed in as this person on the account (Settings, Devices), and why they couldn't be read or one signed out. */
  val devices: List<Device> = emptyList(),
  /**
   * Adding a device (docs/android-app.md, Pairing a computer): the QR read, while the person compares its code; the line that says
   * what came of it; and whether a scan or a pairing is under way. Kept here, not in the sheet, so the sheet coming back from
   * Google's scanner, or from the fingerprint, loses none of it.
   */
  val pairAsking: PairQr? = null,
  val pairLine: String? = null,
  val pairBusy: Boolean = false,
  val devicesError: String? = null,
  /**
   * The account's passkeys, as KIFF lists them (Settings, Devices), a computer's own among them; the line that says what came of
   * adding or removing one, why they couldn't be read, and whether a passkey is being made or registered.
   */
  val passkeys: List<bot.tafs.app.kiff.Passkey> = emptyList(),
  val passkeyLine: String? = null,
  val passkeysError: String? = null,
  val passkeyBusy: Boolean = false,
  /** Whether KIFF takes a passkey from this person (owners and admins), as its members say; null until read. */
  val passkeyMayAdd: Boolean? = null,
  /** The account is being deleted, and why deleting it stopped, for its sheet; null when nothing went wrong. */
  val deletingAccount: Boolean = false,
  val deleteAccountError: String? = null,
  /** Why something wasn't done, for the "Not done" alert; null when nothing is. */
  val lastError: String? = null,
) {
  val signedIn: Boolean get() = mode != Mode.signedOut

  /**
   * Whether this person manages the taf, as KIFF says for it: its Card, versions, halting it. Without KIFF's answer for
   * it (not read yet, or failed), nothing is shown: an Editor manages only the tafs they made, which the role alone can't say.
   */
  fun manages(tafId: String): Boolean = access[tafId]?.manage ?: false

  /** Whether [route] is the screen asked for, of the taf [tafId] when it names one. */
  fun requested(route: AppRoute, tafId: String? = null): Boolean =
    requestedRoute?.let { (r, values) -> r == route && (tafId == null || values["taf"] == tafId) } ?: false

  /**
   * Whether the taf was shared with this person to use, not theirs to manage (as iPhone's `sharedWithMe`): KIFF's answer for
   * it says use without manage. No answer yet isn't "shared", so a taf never jumps to Shared with you before KIFF has said.
   */
  fun sharedWithMe(tafId: String): Boolean = mode == Mode.kiff && access[tafId]?.let { !it.manage } ?: false

  /**
   * [tafs], in Home's order and filter, split as Home lists them (as iPhone's `tafSections`): the person's own, then those shared
   * with them to use. Home draws from this, so the rule is in one place.
   */
  fun sections(tafs: List<Taf>): Pair<List<Taf>, List<Taf>> = tafs.partition { !sharedWithMe(it.id) }

  /** The taf's connected Slack bot connections, which a Slack door listens through. */
  fun slackBots(tafId: String): List<bot.tafs.app.kiff.Grant> = grants.filter { it.connected && it.isSlackBot && it.request.agent == tafId }

  /** The taf's connected bot connections from [provider] (tafs cloud names it on the door's app), which a bot door listens through. */
  fun bots(tafId: String, provider: String): List<bot.tafs.app.kiff.Grant> = grants.filter { it.connected && it.isFrom(provider) && it.request.agent == tafId }

  /** The tafs an app can be connected for: on tafs cloud, and managed by this person. */
  val connectableTafs: List<Taf> get() = tafs.filter { it.cloudId != null && manages(it.id) }

  /**
   * Who a taf's Card reads as issued by: "You" on a taf this person manages, else the account, by its name, never a person
   * (a taf shared with them was issued by whoever manages it), as iOS's `issuer(of:)`.
   */
  fun issuer(taf: Taf): String = if (mode != Mode.kiff || manages(taf.id)) taf.card.issuedBy else accountLabel ?: Words.Card.issuedByAccount

  /**
   * A taf's connections: the grants made for its KIFF agent that are connected, or whose sign-in planque holds while Coach chooses
   * the tools, so the owner can see and end them.
   */
  fun connections(tafId: String): List<Grant> =
    grants.filter { it.request.agent == tafId && (it.connected || it.holdsSignIn || it.needsReconnect || it.waitingSignIn) }

  /**
   * The taf's connection its vendor signed out, if one is: the taf can't use those tools until the owner signs in again, so it
   * waits on the owner in the list, in planque's words.
   */
  fun signedOut(tafId: String): Grant? = grants.firstOrNull { it.request.agent == tafId && it.needsReconnect }

  /** The Card draft a switch to [version] waits for: the one tafs cloud prepared when it began, else the version's own. */
  /** Where version [n]'s check moves as it goes live, as tafs cloud said at its switch; null when it said nothing for it. */
  fun movedCheck(tafId: String, n: Int): bot.tafs.app.kiff.CheckMoved? = movedChecks[tafId]?.takeIf { it.first == n }?.second

  /** The live version whose check didn't move after its switch, with tafs cloud's words and Move the check; none otherwise. */
  fun checkNotMoved(tafId: String): Pair<Int, bot.tafs.app.kiff.CheckNotMoved>? = checksNotMoved[tafId]

  fun switchDraft(version: Version, tafId: String): String? {
    val switch = switches[tafId]
    return if (switch != null && switch.n == version.n) switch.draft else version.draft
  }

  /** The halt of a taf, or with none of the whole account, as last read: running until read. */
  fun haltOf(tafId: String?): Halt = halts[tafId.orEmpty()] ?: Halt.Running

  /**
   * What Needs you holds, as Home's headline and the bar's badge count it: tafs cloud's count, else (when it couldn't count all
   * of it) the app's own of what it has, held calls, currency requests and "Did this happen?".
   */
  /** Coach's waiting rows as Needs you draws them: one being set aside isn't drawn while tafs cloud is asked. */
  val coachWaitingShown: List<bot.tafs.app.kiff.CoachWaiting> get() = coachWaiting.filterNot { it.session in settingAside }

  val needsYouCount: Int get() = needsYou?.count ?: (held.size + cardUnitExceptions.size + unsure.size + yourSteps.size + coachWaiting.size + yourTurns.size + signIns.size)

  /**
   * The tab's badge: Needs you's count, less a Coach chat waiting on its person while that very chat is on screen, where the
   * card is answered (the owner's badge read 1 for the chat they were in). Only the app knows what's on screen, so this can't
   * be tafs cloud's; the count itself is.
   */
  val needsYouBadge: Int get() = (needsYouCount - if (coachShown) coachWaiting.count { it.session == coachChat } else 0).coerceAtLeast(0)

  /** Home's line for it: tafs cloud's words, else the app's for its own count. */
  val needsYouWords: String get() = needsYou?.words ?: needsYouCount.let { if (it == 0) Words.NeedsYou.nothing else Words.NeedsYou.count(count = it) }

  /** The Needs you tab's name: tafs cloud's (`words.title`, "Your brief") once there's a brief, else Needs you. */
  val needsYouTabTitle: String get() = brief?.words?.let { w -> w.title.ifBlank { w.tab } }?.takeIf { it.isNotBlank() } ?: Words.NeedsYou.title

  /** The brief's decisions still to answer here. */
  val briefDecisions: List<bot.tafs.app.kiff.Brief.Decision> get() = brief?.decisions.orEmpty().filterNot { it.id in briefSetAside }

  /**
   * The line under the brief for what Needs you holds beyond its decisions, matched by item (BriefRoutes.needsYouBeyondBrief): a held
   * call the brief doesn't show is never out of reach. Null when the brief shows it all.
   */
  val briefNeedsYouLine: String? get() = BriefRoutes.needsYouBeyondBrief(
    count = needsYouCount,
    held = held.map { it.kiffId ?: it.id },
    steps = yourSteps.map { it.handoff },
    others = cardUnitExceptions.size + unsure.size + coachWaiting.size,
    decisions = briefDecisions,
  )

  /** Halting is tafs cloud's: the account's, or a taf it runs. */
  fun canHalt(tafId: String?): Boolean = mode == Mode.kiff && (tafId == null || taf(tafId)?.cloudId != null)

  /**
   * Home's row for halting every taf: with tafs to halt, or whenever the account isn't running, tafs or not, so an account
   * halted with none left can still be resumed.
   */
  val showsAccountHalt: Boolean get() = canHalt(null) && (tafs.isNotEmpty() || !haltOf(null).running)

  /** "Allow this from now on" on [call]: for someone who manages Cards, where KIFF says a Card change can lift it (`allowable`). */
  fun offersAllow(call: HeldCall): Boolean =
    mode == Mode.kiff && canManageCards && allowLive && call.kiffId != null && holder(call.tafId)?.cloudId != null && call.allowable

  /**
   * A message refused because the account or its taf is halted: while that halt holds, its Not sent row offers Resume, behind the
   * owner's confirmation, in place of a Retry that can't work. Resumed, Retry is back.
   */
  fun unsentWaitsOnHalt(tafId: String, unsent: Unsent): Boolean = when (unsent.halted) {
    Unsent.HALTED_ACCOUNT -> canHalt(null) && !haltOf(null).running
    Unsent.HALTED_TAF -> canHalt(tafId) && !haltOf(tafId).running
    else -> false
  }

  /** A taf by the KIFF agent it acts as; the agent's id when the app doesn't know it. */
  fun tafName(agent: String): String = taf(agent)?.name ?: agent

  /** The Record entry of a counted task, by KIFF's call key (the usage read's `record`). */
  fun recordEntry(forCall: String): RecordEntry? = record.firstOrNull { it.entityId == forCall }

  /**
   * Whether this person may answer held calls (KIFF's holds.answer): a viewer may not, so their card says who
   * answers instead of offering buttons KIFF refuses. An account from before roles lists no capabilities, and may.
   */
  val mayAnswerHolds: Boolean get() = allows(kiffAccount?.capabilities, "holds.answer")

  /** Whether this person may give a Card extra room (KIFF's cards.manage): offered only to them. */
  val canManageCards: Boolean get() = allows(kiffAccount?.capabilities, "cards.manage")

  /**
   * "Allow this from now on" is live: KIFF's `GET /v1/me` lists `holds.allow` once its draft for it (`allow-draft`) answers. Never assumed: with no
   * list, or none, the button isn't drawn, so no one taps into a route that isn't there yet.
   */
  val allowLive: Boolean get() = kiffAccount?.capabilities?.contains("holds.allow") == true

  /**
   * Whether buying is offered here: Play Billing in this build, the balance offering Solo, packs or the First month pack to this person (`buy`), and KIFF
   * naming Play's products and the account's token. Until KIFF records Play purchases it names none, so nothing is offered.
   */
  val offersPurchases: Boolean
    get() = playBilling && mode == Mode.kiff && balance?.balance?.let { it.offers("solo") || it.offers("packs") || it.offers("tiers") || it.firstMonth != null } == true &&
      usage?.store?.appAccountToken != null && usage.store.googleProducts.isNotEmpty()

  /** Whether this person manages billing (KIFF's billing.manage): raises the limit, buys, and answers requests; others ask. */
  val managesBilling: Boolean get() = allows(kiffAccount?.capabilities, "billing.manage")

  /** Whether this person may make and change groups (KIFF's members.manage). */
  val canManagePeople: Boolean get() = kiffAccount?.capabilities?.contains("members.manage") ?: false

  /** This person, as KIFF lists the account's people. */
  val me: Person? get() = people.firstOrNull { it.you == true }

  fun person(subject: String): Person? = people.firstOrNull { it.subject == subject }

  /** Whether this person may change a group's people: members.manage, or its manager. */
  fun managesGroup(group: Group): Boolean = canManagePeople || group.members.any { it.subject == me?.subject && it.isManager }

  /** Whether this person may delete the account (KIFF's account.delete): Delete account shows only to them. */
  val canDeleteAccount: Boolean get() = mode == Mode.kiff && allows(kiffAccount?.capabilities, "account.delete")

  /**
   * Whether the owner can answer [call] from this phone. A held call from KIFF is answered here only when KIFF
   * checks this phone's signature on it: the session holds the phone's key, and the hold says which version of
   * it the owner saw.
   */
  fun canAnswer(call: HeldCall): Boolean = call.kiffId == null || (sessionHasKey && call.accountingVersion != null)

  /** The account this person is in, by its name, where they can always see it. Null outside KIFF. */
  val accountLabel: String? get() = if (mode == Mode.kiff) kiffAccount?.name else null

  val workingCount: Int get() = tafs.count { it.state == TafState.working }

  /** Home's first line: tafs cloud's, else, from a tafs cloud from before it, the app's own count. */
  val headlineWords: String get() = headline ?: Words.Home.working(count = workingCount)

  fun taf(id: String): Taf? = tafs.firstOrNull { it.id == id } ?: otherAgents.firstOrNull { it.id == id } ?: trialTaf(id) ?: coachTaf(id)


  /**
   * Whether this person may use Coach: KIFF's answer for the account's Setup agent, else by default an account admin
   * (the one who manages members).
   */
  /**
   * Alerts are offered on a new taf's card (docs/android-app.md): the first run's one offer, so a held call never reaches nobody.
   * Only where alerts can be on and aren't, once per account on this phone.
   */
  val offersAlerts: Boolean get() = mode == Mode.kiff && alertsAvailable && !alertsReady && !alertsOffered

  val mayUseCoach: Boolean
    get() = (mode == Mode.kiff && (access[COACH_AGENT]?.use ?: (kiffAccount?.capabilities?.contains("members.manage") ?: false))) ||
      (mode == Mode.sample && screenshots)

  /**
   * Whether Coach may be asked about [tafId] from its page (a health line's fix, a delivery still not made): whoever may use Coach
   * and manages the taf, as on the iPad. Anyone else gets no button, rather than one tafs cloud refuses.
   */
  fun mayAskCoachAbout(tafId: String): Boolean = mayUseCoach && manages(tafId)

  /** Whether this person sees every taf's Record (oversees or manages each), which the receipts export needs; tafs cloud still decides. */
  val seesEveryTaf: Boolean
    get() = mode == Mode.kiff && tafs.any { it.cloudId != null } &&
      tafs.filter { it.cloudId != null }.all { access[it.id]?.let { a -> a.oversee || a.manage } == true }

  /** The app's taf for tafs cloud's id, when the person has it on Home. */
  fun tafByCloudId(cloudId: String): Taf? = tafs.firstOrNull { it.cloudId == cloudId }

  /** Coach's chat drawn as a taf, so the one chat screen serves both. */
  private fun coachTaf(chatId: String): Taf? {
    if (chatId != COACH_CHAT) return null
    val cloudId = coachCloudId ?: return null
    return coach(cloudId)
  }

  private fun coach(cloudId: String?) =
    Taf(id = COACH_CHAT, name = Words.Coach.title, job = "", tools = emptyList(), colorIndex = 2, card = Card(rules = emptyList(), issuedBy = ""), now = "", cloudId = cloudId)

  /**
   * Who holds a call, as the owner reads it: its taf, or Coach for a call from Coach's own KIFF agent, which no taf in the list
   * is, drawn with Coach's mark; null when neither.
   */
  fun holder(agentId: String): Taf? =
    taf(agentId) ?: coachAgent?.takeIf { it.isNotEmpty() && it == agentId }?.let { coach(coachCloudId) }

  /**
   * A trial's chat drawn as its taf, named as the lists name it: "Refunds · v2". The chat is the taf's chat view on the
   * trial's own id, so one chat screen serves both.
   */
  private fun trialTaf(chatId: String): Taf? {
    if (!isTrialChat(chatId)) return null
    val tafId = tafOfTrialChat(chatId)
    val trial = openTrials[tafId] ?: return null
    val taf = tafs.firstOrNull { it.id == tafId } ?: return null
    return taf.copy(
      id = chatId,
      name = Words.Version.Trial.chatName(taf = taf.name, n = trial.n.toString()),
      badge = trial.label ?: Words.Version.Trial.badge,
      now = listOfNotNull(trial.title ?: Words.Version.Trial.trying(n = trial.n.toString()), trial.ends?.let { Words.Version.Trial.endsIfUnused(date = shownDate(it)) }).joinToString(" · "),
    )
  }

  /**
   * The tafs as listed: one waiting on the owner first, then the one used or at work most recently (its
   * latest call, or the latest message in its chat), so the taf the owner just worked with is at the top.
   * Tafs with nothing yet keep tafs cloud's order, after the rest.
   */
  /** The tafs waiting on the owner: a call held for an answer, or a connection to sign in to again. */
  val waitingOnOwner: Set<String>
    get() = held.map { it.tafId }.toSet() + tafs.filter { signedOut(it.id) != null }.map { it.id }

  val listedTafs: List<Taf>
    get() {
      val latest = mutableMapOf<String, Instant>()
      for (e in record) latest[e.tafId] = maxOf(latest[e.tafId] ?: Instant.MIN, e.at)
      for ((id, messages) in chats) messages.lastOrNull()?.at?.let { latest[id] = maxOf(latest[id] ?: Instant.MIN, it) }
      val waiting = waitingOnOwner
      return tafs.withIndex().sortedWith(
        compareByDescending<IndexedValue<Taf>> { it.value.id in waiting }
          .thenByDescending { latest[it.value.id] ?: Instant.MIN }
          .thenBy { it.index },
      ).map { it.value }
    }

  /**
   * Whether KIFF still holds this Record entry's call for an answer: a held call with its proposal is in
   * Needs you. Before KIFF's list is read, a held entry counts as waiting.
   */
  fun isWaiting(entry: RecordEntry): Boolean {
    if (mode != Mode.kiff || !listLoaded) return true
    return held.any { call -> (call.proposalId ?: call.kiffId)?.let(KiffMapping::recordId) == entry.id }
  }

  fun entries(tafId: String): List<RecordEntry> = record.filter { it.tafId == tafId }
  fun heldCalls(tafId: String): List<HeldCall> = held.filter { it.tafId == tafId }

  /** A taf can chat in the sample, and on KIFF once tafs cloud runs it. */
  fun canChat(tafId: String): Boolean = mode == Mode.sample || (mode == Mode.kiff && taf(tafId)?.cloudId != null)

  /**
   * True while the taf is at work on its chat, or hasn't answered the owner's last message yet: it shows thinking,
   * and the field says the next message is written to it while it works.
   */
  fun thinking(tafId: String): Boolean = tafId in chatSending || (mode == Mode.kiff && (tafId in chatWorking || tafId in chatAwaiting || tafId in chatLive))

  /** A chat's Choose a plan prompt: tafs cloud's `no_plan` words, while they're still its line; null otherwise. */
  fun planPrompt(chat: String): String? = chatPlanNeeded[chat]?.takeIf { it == chatErrors[chat] }

  /** Whether the chat takes photos and files: a taf (or Coach) on tafs cloud, signed in; not the sample, nor a trial's chat. */
  fun canAttach(tafId: String): Boolean =
    mode == Mode.kiff && !isTrialChat(tafId) && taf(tafId)?.cloudId != null &&
      // A new Coach conversation on a taf starts with the improve route, which takes words only.
      !(tafId == COACH_CHAT && coachFresh && coachImproving != null)

  /**
   * Where a chat's unsent words and files are kept. A taf's chat is one conversation, kept by its id. Coach's chat is many, one at
   * a time: what's typed belongs to the conversation it was typed in, so another conversation opens with its own box. The one
   * reopened or started here is kept by its session; a new one not started yet by the taf it's about (or the account); the latest
   * ones shown together by themselves. A key already taken passes through unchanged, so a write that captured it lands where it
   * began, whatever is on screen by then.
   */
  fun chatKey(tafId: String): String =
    if (tafId != COACH_CHAT) tafId
    else COACH_CHAT + "@" + (coachChat?.let { "chat:$it" } ?: if (coachFresh) "new:" + coachContext.orEmpty() else "latest")

  /** What the owner wrote in the chat's box and hasn't sent, for the conversation on screen. */
  fun draft(tafId: String): String = drafts[chatKey(tafId)].orEmpty()

  /** The files picked for the chat's next message, as they go up. */
  fun files(tafId: String): List<PendingFile> = chatFiles[chatKey(tafId)].orEmpty()

  /**
   * Whether Send waits: while any file is still going up or didn't go up, words or not, so a message never goes without a
   * file the person sees in its tray (the owner, on an iPad: a photo left out, and nothing said); and while files are ready
   * but the taf (or Coach) is at work, since files go with a message of their own, never into a run. A file that didn't go
   * up is tried again from its tray, or taken out.
   */
  fun holdsSend(tafId: String): Boolean =
    files(tafId).any { it.state == PendingFile.State.Uploading || it.state is PendingFile.State.Failed } ||
      (thinking(tafId) && files(tafId).any { it.ref != null })

  /**
   * Whether Retry on a message that wasn't sent waits: while another message is on its way, and, for one with files, while the
   * taf (or Coach) is at work, as Send waits for files. It stays Not sent meanwhile, words and files.
   */
  fun holdsRetry(tafId: String, unsent: Unsent): Boolean =
    tafId in chatSending || (unsent.files.isNotEmpty() && thinking(tafId))

  /**
   * A taf's chat as one timeline: its messages, the calls held for the owner where they were
   * held, and what became of earlier held calls (approved, refused) since the thread's first
   * message, each as one line.
   */
  /**
   * The taf's own question ([ASK_OWNER]) its person reads above the box, as a line typed now names it (`answers`): walking back
   * from the box past the person's own lines (sent, pending or not sent), the first thing from the taf's side (its message, a
   * card, a held call, what became of a call) must be that question, with no answer yet. Anything else names none, and so does
   * Coach's chat. The person's own lines are skipped so a second try of an answer still names it; the taf's words after the
   * question end it, since a line is then most likely about those. The app says which card it showed, and decides nothing:
   * tafs cloud takes the line as its answer only where that question still waits.
   */
  fun openQuestion(tafId: String): bot.tafs.app.kiff.TafsCloud.OpenQuestion? {
    if (tafId == COACH_CHAT) return null
    val last = chatItemsAsRead(tafId).lastOrNull { !(it is ChatItem.Message && it.message.from == ChatMessage.From.owner) }
    val shown = (last as? ChatItem.Card)?.shown ?: return null
    if (shown.component.type != ASK_OWNER || shown.answer != null || shown.run.isBlank() || shown.component.id.isBlank()) return null
    return bot.tafs.app.kiff.TafsCloud.OpenQuestion(shown.run, shown.component.id)
  }

  /**
   * A chat's items, each once: the list keys its rows by id, and a repeated key crashes it, so an exact repeat (the same
   * message twice in a thread) shows once.
   */
  fun chatItems(tafId: String): List<ChatItem> = chatItemsAsRead(tafId).distinctBy { it.id }.let { items ->
    // A run that ended without an answer: tafs cloud's words, as the taf's (or Coach's) last line, after everything else.
    val failed = chatFailed[tafId] ?: return@let items
    // One refused line per run: a run followed live already ends with its own (the stream's `end`, with Retry). When the stream
    // named no run, that line is taken to be this run's.
    val live = chatEnded[tafId] as? ChatEnd.Failed
    if (live != null && (live.run == null || live.run == failed.run)) return@let items
    // A chat with nothing in it (a new chat) had no run here to fail: the line belongs to the chat it came from.
    val after = items.maxOfOrNull { it.at }?.plusMillis(1) ?: return@let items
    items + ChatItem.Message(ChatMessage(after, ChatMessage.From.taf, failed.words, "", serverId = FAILED_LINE + failed.run))
  }

  /**
   * Try again under a failed run's line ([chatItems]), or null for none. Only when tafs cloud says so (`failed.retry`), for a
   * code it's known to send, and when the run's own message (`<run>.in`, the person's) is in the chat as plain words: it is sent
   * again as a new message. Not once it was pressed for this run, nor while the chat is sending or at work. The app decides
   * nothing about whether it's safe; tafs cloud does.
   */
  fun failedRetry(tafId: String): FailedRetry? {
    val failed = chatFailed[tafId]?.takeIf { it.retry && it.code in FAILED_RETRY_CODES } ?: return null
    if (chatFailedRetried[tafId] == failed.run || thinking(tafId)) return null
    // Its line isn't drawn while a run followed live ends with its own (and its own Retry).
    val live = chatEnded[tafId] as? ChatEnd.Failed
    if (live != null && (live.run == null || live.run == failed.run)) return null
    val own = chats[tafId].orEmpty().lastOrNull { it.from == ChatMessage.From.owner && it.serverId == failed.run + ".in" } ?: return null
    // Words only: a message with files, or a card's answer, isn't the same message sent again as words.
    if (own.attachments.isNotEmpty() || own.answers != null || own.text.isBlank()) return null
    return FailedRetry(failed.run, own.text, failed.retryLabel)
  }

  /** The digest of [grant]'s profile as planque sends it now, or null for a grant with none. */
  fun profileDigest(grant: bot.tafs.app.kiff.Grant): String? = grant.request.profile?.let(bot.tafs.app.kiff.ProfileWords::digest)

  /** KIFF's words for [grant]'s profile as it is now: none while the words read are an earlier profile's. */
  fun profileWordsFor(grant: bot.tafs.app.kiff.Grant): bot.tafs.app.kiff.ProfileWords? =
    profileDigest(grant)?.let { digest -> profileWords[grant.id]?.takeIf { it.profileSha256 == digest } }

  private fun chatItemsAsRead(tafId: String): List<ChatItem> {
    // A message that wasn't sent stays where it was written, until Retry or Edit.
    val messages = (chats[tafId] ?: emptyList()) + chatUnsent[chatKey(tafId)].orEmpty().map { it.message }
    // Coach's thread has its cards in it, and the owner's answers to them read as what they chose.
    if (tafId == COACH_CHAT) {
      // An older thread's answers, sent as text before cards were answered as data, read as what the owner chose.
      // A card answered again shows its last answer only: a retry replaces its own failed line.
      return CoachWords.items(CoachWords.latestAnswers(messages).map { if (it.from == ChatMessage.From.owner && !it.spoken) it.copy(text = CoachWords.ownerWords(it.text, coachComponents)) else it }, coachComponents, coachDrives)
    }
    val items = mutableListOf<ChatItem>()
    items += messages.map { ChatItem.Message(it) }
    items += heldCalls(tafId).map { ChatItem.Held(it) }
    // The settings it handed to Coach (kiff/tafs#476, gap 15), each under the first reply written once it appeared, so "I've
    // shown a card" leads to the card below it, never to one above, off screen; with no such reply, at its own time.
    items += tafCards[tafId].orEmpty().map { ChatItem.Card(it, CoachWords.afterItsWords(it, messages, first = true)) }
    messages.firstOrNull()?.at?.let { first ->
      // What became of a call the owner approved shows too, done or not (kiff/tafs#115).
      items += entries(tafId).filter {
        (it.kind == RecordEntry.Kind.approved || it.kind == RecordEntry.Kind.refused ||
          (it.ownerApproved == true && it.kind in setOf(RecordEntry.Kind.notDone, RecordEntry.Kind.sending, RecordEntry.Kind.unknown))) &&
          it.at >= first
      }.map { ChatItem.Outcome(it) }
    }
    // By time; what happened at the same moment keeps the order it was added in.
    return items.sortedBy { it.at }
  }
}

/** Where Files' Share puts the copy it hands the app the person picks (in the app's cache): cleared on sign-out. */
const val KEPT_FILES = "kept-files"

/**
 * The app's state and what changes it, as iOS's AppModel has it. The phone never decides: in
 * production KIFF decides every action; [CardCheck] only drives the sample.
 */
/** How Coach's first draft is claimed by tafs cloud: KIFF's claim secret, or the claim sealed to tafs cloud, which the phone never opens. */
sealed interface CoachClaim {
  val value: String
  data class Secret(override val value: String) : CoachClaim
  data class Sealed(override val value: String) : CoachClaim
}

class AppModel(
  private val store: SampleStore?,
  private val signer: ApprovalSigning,
  private val kiff: KiffClient,
  /** tafs cloud, which lists the account's tafs and their Cards from KIFF's. */
  private val cloud: TafsCloud,
  /** Where the KIFF session is kept: this phone only. */
  private val secrets: SecretStore,
  private val ownerName: String = Words.Common.you,
  private val clock: () -> Instant = Instant::now,
  /** How long a sample taf takes to answer; tests set it to zero. */
  private val sampleReplyDelayMs: Long = 700,
  /** What KIFF's device list calls this phone: "tafs on Android phone". */
  private val deviceName: String = "tafs on Android",
  /** Where a chat is followed while a run is at work; the view model's own, unless a test gives one. */
  private val followScope: CoroutineScope? = null,
  /** Firebase and the notification permission, as this phone has them; none in a build without Firebase's settings. */
  private val push: PushPlatform = NoPush,
  /** planque, which keeps the vendor sign-ins: Coach's connections are approved through it. */
  private val planque: PlanqueClient = PlanqueClient(bot.tafs.app.kiff.UrlConnectionTransport()),
  /** The vendor's own sign-in page, opened in a browser. */
  private val vendorSignIn: VendorSignIn = NoVendorSignIn,
  /** KIFF's sign-in page in a Custom Tab, coming back to `dev.kiff.tafs:/oauth` (docs/onboarding.md, off). */
  private val appSignInTab: VendorSignIn = NoVendorSignIn,
  /** Buying through Google Play; none in a build with Play Billing off (res/values/flags.xml). */
  private val purchases: Purchases = Purchases(NoPlayStore),
  private val playBilling: Boolean = false,
  /** Where files the person opens full size are copied (docs/attachments.md): removed on sign-out. */
  private val openedFiles: java.io.File = java.io.File(System.getProperty("java.io.tmpdir"), "attachments"),
  /** Each paired Chrome's signing key, pinned at the pairing (sealed fill v2): this phone's own, out of backups. */
  private val chromePins: bot.tafs.app.kiff.ChromePins = bot.tafs.app.kiff.ChromePins.InMemory(),
) : ViewModel() {
  /**
   * How many held calls KIFF listed that this build couldn't read (each is read on its own, `KiffClient.heldCalls`): they still wait
   * for the person, though not drawn here. Its own flow, beside the state, which is at the JVM's limit of constructor parameters.
   */
  private val _heldUnread = MutableStateFlow(0)
  val heldUnread: StateFlow<Int> = _heldUnread

  /**
   * How the mascot moves, as Home's `look` last said: `simple` until the first read, kept when a read leaves it out. Its own flow,
   * not an [AppState] field: AppState's generated constructor is at the JVM's limit of 255 parameter slots.
   */
  private val _mascotMotion = MutableStateFlow(bot.tafs.app.design.MascotMotion.simple)
  val mascotMotion: StateFlow<bot.tafs.app.design.MascotMotion> = _mascotMotion

  /**
   * Needs you's refusal cards, as tafs cloud's Home lists them (docs/android-app.md › Needs you). Kept apart from [AppState], which
   * is at the JVM's class-size limit; set with each Home read, and emptied when the account changes.
   */
  private val _refusals = MutableStateFlow<List<bot.tafs.app.kiff.RefusalItem>>(emptyList())
  val refusals: StateFlow<List<bot.tafs.app.kiff.RefusalItem>> = _refusals

  /**
   * Coach's first start as this phone checked it ([bot.tafs.app.kiff.SignCheck]): the draft's exact bytes (their own canonical
   * JSON), KIFF's own preview of them asked with this phone's session, and what the check made of the two. The step draws only
   * [CoachDraftCheck.out]'s lines, and Give signs only [CoachDraftCheck.bytes]. Apart from [AppState], at its size limit.
   */
  data class CoachDraftCheck(val bytes: String, val connections: String?, val out: bot.tafs.app.kiff.SignCheck.Out)

  private val _coachDraftCheck = MutableStateFlow<CoachDraftCheck?>(null)
  val coachDraftCheck: StateFlow<CoachDraftCheck?> = _coachDraftCheck

  /**
   * Checks [start]'s draft against KIFF's own preview of its exact bytes: with its batch, `POST /v1/connections/batch/preview`
   * over both; alone, `POST /v1/me/agent-drafts/preview`. A preview that fails is a refusal ("preview"), and nothing is signed.
   */
  internal suspend fun checkCoachDraft(start: bot.tafs.app.kiff.CoachStart): CoachDraftCheck? {
    val d = start.draft ?: return null
    val refused = { CoachDraftCheck("", null, bot.tafs.app.kiff.SignCheck.Out.Refuse("canonical")) }
    val bytes = bot.tafs.app.kiff.SignCheck.keyOf(d.body) ?: return refused()
    val connections = start.connect?.body?.let { bot.tafs.app.kiff.SignCheck.keyOf(it) ?: return refused() }
    val preview = try {
      if (start.together && connections != null) kiff.previewBatch(connections.toByteArray(), bytes.toByteArray())
      else kiff.previewDraft(bytes.toByteArray())
    } catch (e: CancellationException) {
      throw e
    } catch (_: Exception) {
      null
    }
    val out = bot.tafs.app.kiff.SignCheck.draft(bytes, preview, bot.tafs.app.kiff.SignCheck.Expected(agent = start.agentId))
    return CoachDraftCheck(bytes, connections, out)
  }

  /**
   * A door's or a phone line's Card step as this phone checked it ([bot.tafs.app.kiff.SignCheck]), by the draft's exact bytes (their
   * own canonical JSON): what KIFF's own preview of those bytes made of them. The step draws only a passed check's lines, and its
   * send signs only those bytes. Apart from [AppState], at its size limit.
   */
  private val _draftChecks = MutableStateFlow<Map<String, bot.tafs.app.kiff.SignCheck.Out>>(emptyMap())
  val draftChecks: StateFlow<Map<String, bot.tafs.app.kiff.SignCheck.Out>> = _draftChecks

  /**
   * The drafts whose Cards changed on a card already drawn ([loadDraft] read a newer version with other lines): for
   * [CARD_CHANGED_HOLD_MS] the card's Approve is held and it says that it changed, so nobody signs lines they saw for less than a
   * moment. Each change is stamped, and only its own end lifts the hold. Apart from [AppState], at its size limit.
   */
  private val _draftsChanged = MutableStateFlow<Map<String, Long>>(emptyMap())
  val draftsChanged: StateFlow<Map<String, Long>> = _draftsChanged
  private var draftChangeStamp = 0L

  /**
   * Checks [body], a draft a step offers to sign for [agent], against KIFF's own preview of its exact bytes
   * (`POST /v1/me/agent-drafts/preview`, over the connections KIFF has stored), and keeps the result by those bytes.
   */
  internal suspend fun checkStepDraft(body: kotlinx.serialization.json.JsonObject, agent: String): bot.tafs.app.kiff.SignCheck.Out {
    val bytes = bot.tafs.app.kiff.SignCheck.keyOf(body) ?: return bot.tafs.app.kiff.SignCheck.Out.Refuse("canonical")
    val preview = try {
      kiff.previewDraft(bytes.toByteArray())
    } catch (e: CancellationException) {
      throw e
    } catch (_: Exception) {
      null
    }
    val out = bot.tafs.app.kiff.SignCheck.draft(bytes, preview, bot.tafs.app.kiff.SignCheck.Expected(agent = agent))
    _draftChecks.update { it + (bytes to out) }
    return out
  }

  /** The check kept for [body]'s exact bytes, if any ([checkStepDraft]). */
  internal fun stepDraftCheck(body: kotlinx.serialization.json.JsonObject): bot.tafs.app.kiff.SignCheck.Out? =
    bot.tafs.app.kiff.SignCheck.keyOf(body)?.let { _draftChecks.value[it] }

  /** Needs you's proposed phone lines, as Home lists them while each waits; apart from [AppState], at its size limit, as [refusals]. */
  private val _phoneLines = MutableStateFlow<List<bot.tafs.app.kiff.HomePhoneLine>>(emptyList())
  val phoneLines: StateFlow<List<bot.tafs.app.kiff.HomePhoneLine>> = _phoneLines

  /**
   * Whether tafs cloud's brief was read for this account, or tried: until then the bell tab can't know which page it opens on,
   * so it says it's reading, never draws Needs you's list for the brief to cover a moment later ([bot.tafs.app.views.bellPage]).
   * Apart from [AppState], at its size limit.
   */
  private val _briefRead = MutableStateFlow(false)
  val briefRead: StateFlow<Boolean> = _briefRead

  /** Needs you's one order as Home last sent it (`needs_you_order`, [bot.tafs.app.kiff.NeedsYouRef]); apart from [AppState]. */
  private val _needsYouOrder = MutableStateFlow<List<bot.tafs.app.kiff.NeedsYouRef>>(emptyList())
  val needsYouOrder: StateFlow<List<bot.tafs.app.kiff.NeedsYouRef>> = _needsYouOrder

  /** Questions that ran out (Home's `ran_out`, `can=ran_out`), drawn in each taf's chat and counted nowhere; apart from [AppState]. */
  private val _ranOut = MutableStateFlow<List<bot.tafs.app.kiff.RanOut>>(emptyList())
  val ranOut: StateFlow<List<bot.tafs.app.kiff.RanOut>> = _ranOut

  /** Why Do it now or Leave it didn't go, by the hold's id: said on its card. */
  private val _ranOutErrors = MutableStateFlow<Map<String, String>>(emptyMap())
  val ranOutErrors: StateFlow<Map<String, String>> = _ranOutErrors

  /**
   * Do it now ([now]) or Leave it, on a question that ran out (docs/api.md › A question that ran out). Neither answers the old
   * question and neither is signed: Do it now has the taf start again and ask anew. Either ends it for the whole account, so it
   * leaves the chat; one tafs cloud says is over already (`ran_out_over`) leaves it too. Anything else is said on its card.
   */
  suspend fun pressRanOut(item: bot.tafs.app.kiff.RanOut, now: Boolean): Boolean {
    if (_state.value.mode != Mode.kiff) return false
    val generation = accountGeneration
    _ranOutErrors.update { it - item.id }
    val ok = try {
      cloud.ranOutPress(item, now)
      true
    } catch (e: CancellationException) {
      throw e
    } catch (e: bot.tafs.app.kiff.CloudError) {
      if (generation != accountGeneration) return false
      if (e.code == "ran_out_over") { _ranOut.update { list -> list.filterNot { it.id == item.id } }; return false }
      _ranOutErrors.update { it + (item.id to (e.words ?: ErrorWords.of(e))) }
      false
    } catch (e: Exception) {
      if (generation == accountGeneration) _ranOutErrors.update { it + (item.id to ErrorWords.of(e)) }
      false
    }
    if (!ok || generation != accountGeneration) return false
    _ranOut.update { list -> list.filterNot { it.id == item.id } }
    if (now) _state.value.tafs.firstOrNull { it.cloudId == item.taf?.id }?.let { attempt { loadChat(it.id) } }
    return true
  }

  /** Needs you's connections to sign in again (`reconnects`, Home with `can=reconnect`), apart from [AppState] as [phoneLines]. */
  private val _reconnects = MutableStateFlow<List<bot.tafs.app.kiff.HomeReconnect>>(emptyList())
  val reconnects: StateFlow<List<bot.tafs.app.kiff.HomeReconnect>> = _reconnects

  /**
   * The app whose connections Connect apps opens on, by its entry ([signInAgainOnConnectApps]): set when a Sign in again names
   * an app but not which of its connections, and cleared once the sheet opened ([connectionsOpened]). Apart from AppState, at its
   * size limit.
   */
  private val _connectionsToOpen = MutableStateFlow<String?>(null)
  val connectionsToOpen: StateFlow<String?> = _connectionsToOpen

  /** Connect apps opened [connectionsToOpen]'s connections, or closed: it isn't opened again. */
  fun connectionsOpened() { _connectionsToOpen.value = null }

  /**
   * After an approval went back to the chat that asked (design/approve-back-to-chat-mockup): how many more need you, for "{n} more
   * need you" at that chat's top, once; null when none or once it's tapped or the chat closes. Apart from AppState, at its size limit.
   */
  /** A held reply's Set aside that didn't go, by taf: the person's words for why, drawn under its row in Needs you. */
  private val _setAsideErrors = MutableStateFlow<Map<String, String>>(emptyMap())
  val setAsideErrors: StateFlow<Map<String, String>> = _setAsideErrors

  private val _moreNeedYou = MutableStateFlow<Int?>(null)
  val moreNeedYou: StateFlow<Int?> = _moreNeedYou

  /** The pill was tapped, or its chat closed: it goes. */
  fun moreNeedYouSeen() { _moreNeedYou.value = null }

  /**
   * Halt all's words from tafs cloud's last read of the account's halt ([bot.tafs.app.kiff.HaltAllWords]): its ⓘ sheet and Resume's
   * line on what runs first. Apart from AppState, at its size limit; none until read, and none for a taf's own halt.
   */
  private val _haltWords = MutableStateFlow(bot.tafs.app.kiff.HaltAllWords())
  val haltWords: StateFlow<bot.tafs.app.kiff.HaltAllWords> = _haltWords

  /**
   * The person's picks on the change sheet (design/coach-tool-kinds.md §3), by draft and tool: only a kind the row offers
   * ([bot.tafs.app.model.ToolKinds.pick]). The setup approval's confirm carries them. Apart from AppState, at its size limit; emptied
   * when the account changes.
   */
  private val _kindPicks = MutableStateFlow<Map<String, Map<String, bot.tafs.app.model.ToolKind>>>(emptyMap())
  val kindPicks: StateFlow<Map<String, Map<String, bot.tafs.app.model.ToolKind>>> = _kindPicks

  /**
   * A change of the files a connection reaches ([changePicked]): the connection being changed, and why a change didn't go
   * through, by connection. Apart from AppState, at its size limit; emptied when the account changes.
   */
  private val _pickedFiles = MutableStateFlow(PickedFilesState())
  val pickedFiles: StateFlow<PickedFilesState> = _pickedFiles

  fun pickKind(draft: String, rows: List<bot.tafs.app.model.ToolKindRow>, action: String, kind: bot.tafs.app.model.ToolKind) {
    _kindPicks.update { all ->
      val next = bot.tafs.app.model.ToolKinds.pick(rows, all[draft].orEmpty(), action, kind) ?: return@update all
      if (next.isEmpty()) all - draft else all + (draft to next)
    }
    val generation = accountGeneration
    scope.launch { readKindPreview(draft, generation) }
  }

  /**
   * The draft as KIFF answers it with the person's picks written in, by the picks' key, and the picks it was read for: its Cards'
   * "You said…" lines are drawn in the approval, and its `kinds_said` go in the confirm. Apart from AppState, at its size limit.
   */
  private val _kindPreviews = MutableStateFlow<Map<String, Pair<Map<String, bot.tafs.app.model.ToolKind>, AgentDraft>>>(emptyMap())
  val kindPreviews: StateFlow<Map<String, Pair<Map<String, bot.tafs.app.model.ToolKind>, AgentDraft>>> = _kindPreviews

  /**
   * Reads the preview for the picks under [key] (`<draft id>@<version>`), kept only if the picks are still those and the account
   * the same. With no picks, or a read that fails, there's none: the confirm then refuses until it's read again.
   */
  internal suspend fun readKindPreview(key: String, generation: Int = accountGeneration) {
    val picks = _kindPicks.value[key]
    if (picks.isNullOrEmpty()) {
      _kindPreviews.update { it - key }
      return
    }
    val read = try {
      val reask = reaskAsks[key]
      if (reask != null) kiff.setupReadsPreview(reask.first, reask.second, picks.mapValues { it.value.wire })
      else kiff.draftPicked(key.substringBeforeLast('@'), picks.mapValues { it.value.wire })
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      null
    }
    if (generation != accountGeneration) return
    _kindPreviews.update { all ->
      when {
        _kindPicks.value[key] != picks -> all
        read == null || bot.tafs.app.model.ToolKinds.pickKey(read) != key -> all - key
        else -> all + (key to (picks to read))
      }
    }
  }

  /**
   * What a setup confirm carries for [draft]'s picks: the kinds by tool and each Card's `kinds_said`, from a preview read for exactly
   * these picks at this version; null when there are none (the confirm as before). [Refused] when the picks have no such preview, or
   * when a pick is one [draft] as read now doesn't serve (its grant's `kind_choices`, as the computers' `servedPicks`): those picks
   * and their preview are dropped, so the card draws what's offered now and nothing is signed unshown.
   */
  internal fun kindsToConfirm(draft: AgentDraft): KindsToConfirm? {
    val key = bot.tafs.app.model.ToolKinds.pickKey(draft)
    val picks = _kindPicks.value[key]?.takeIf { it.isNotEmpty() } ?: return null
    val rows = bot.tafs.app.model.ToolKinds.rows(draft.cards.orEmpty())
    val served = picks.filter { (action, kind) -> rows.any { it.action == action && kind in it.choices } }
    if (served != picks) {
      _kindPicks.update { all -> if (all[key] != picks) all else if (served.isEmpty()) all - key else all + (key to served) }
      _kindPreviews.update { it - key }
      return KindsToConfirm.Refused
    }
    val (readFor, preview) = _kindPreviews.value[key] ?: return KindsToConfirm.Refused
    if (readFor != picks) return KindsToConfirm.Refused
    val said = preview.cards.orEmpty().mapNotNull { c -> c.id?.let { id -> c.kindsSaid?.let { id to it } } }.toMap()
    if (said.isEmpty()) return KindsToConfirm.Refused
    return KindsToConfirm.Picked(picks.mapValues { it.value.wire }, said)
  }

  /** Each re-ask's preview key (`reask:<grant>@<digest>`) to its grant and re-ask: what a pick's preview is read for. */
  private val reaskAsks = java.util.concurrent.ConcurrentHashMap<String, Pair<String, bot.tafs.app.kiff.SetupReadsAsk>>()

  /**
   * Each taf's running list beside its chat (docs/chat.md, "What I'm handling"), by taf, as its latest thread read served it: absent
   * while tafs cloud serves none, so nothing is drawn. Apart from AppState.
   */
  private val _handling = MutableStateFlow<Map<String, bot.tafs.app.model.Handling>>(emptyMap())

  /** Each taf's running-list line, by taf, as its latest thread read served it; absent when nothing is open. */
  private val _handlingCounts = MutableStateFlow<Map<String, bot.tafs.app.model.HandlingPage.Count>>(emptyMap())
  val handlingCounts: StateFlow<Map<String, bot.tafs.app.model.HandlingPage.Count>> = _handlingCounts

  /** The running list's full page, by taf, while it's open: the pages read so far, joined, and why the last read failed. */
  data class HandlingPages(
    val pages: List<bot.tafs.app.model.HandlingPage> = emptyList(),
    val loading: Boolean = false,
    val error: String? = null,
    /** Which opening of the page this is: a read started by an earlier one is dropped when it answers. */
    val opening: Long = 0,
  ) {
    val page: bot.tafs.app.model.HandlingPage get() = bot.tafs.app.model.HandlingPage.join(pages)
  }
  private val _handlingPages = MutableStateFlow<Map<String, HandlingPages>>(emptyMap())
  val handlingPages: StateFlow<Map<String, HandlingPages>> = _handlingPages

  /** Opens [tafId]'s running list: its head, read now (tafs cloud's groups and words), and nothing kept from before. */
  suspend fun openHandlingPage(tafId: String) {
    val opening = ++handlingOpenings
    _handlingPages.update { it + (tafId to HandlingPages(loading = true, opening = opening)) }
    readHandling(tafId, null, opening)
  }
  private var handlingOpenings = 0L

  /** The next page of [tafId]'s running list, when there's one and no read is under way. */
  suspend fun moreHandling(tafId: String) {
    val now = _handlingPages.value[tafId] ?: return
    val next = now.pages.lastOrNull()?.next ?: return
    if (now.loading) return
    _handlingPages.update { it + (tafId to now.copy(loading = true, error = null)) }
    readHandling(tafId, next, now.opening)
  }

  /** The running list's page closed: nothing of it is kept. */
  fun closeHandlingPage(tafId: String) = _handlingPages.update { it - tafId }

  private suspend fun readHandling(tafId: String, cursor: String?, opening: Long) {
    val cloudId = _state.value.taf(tafId)?.cloudId
    val generation = accountGeneration
    val read = try {
      if (cloudId == null) null else cloud.handlingPage(cloudId, cursor)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _handlingPages.update { all -> all[tafId]?.takeIf { it.opening == opening }?.let { all + (tafId to it.copy(loading = false, error = ErrorWords.of(e))) } ?: all }
      return
    }
    if (generation != accountGeneration) return
    _handlingPages.update { all ->
      // Closed meanwhile, or opened again: this read was the old opening's.
      val now = all[tafId]?.takeIf { it.opening == opening } ?: return@update all
      all + (tafId to now.copy(pages = if (read == null) now.pages else now.pages + read, loading = false, error = null))
    }
  }
  val handling: StateFlow<Map<String, bot.tafs.app.model.Handling>> = _handling

  /**
   * How each chat's latest run ended when it said nothing while a call wasn't sent or its outcome isn't known, by chat, as its
   * latest thread read served it (`ended`): absent when none is served. Apart from AppState.
   */
  private val _runEnded = MutableStateFlow<Map<String, bot.tafs.app.kiff.TafsCloud.RunEnded>>(emptyMap())
  val runEnded: StateFlow<Map<String, bot.tafs.app.kiff.TafsCloud.RunEnded>> = _runEnded

  /** Setup's read Card for each connection's re-ask of its reads, by grant, as KIFF previews it with no pick. Apart from AppState. */
  private val _reaskCards = MutableStateFlow<Map<String, AgentDraft>>(emptyMap())
  val reaskCards: StateFlow<Map<String, AgentDraft>> = _reaskCards

  /**
   * Reads Setup's read Card for [grantId]'s re-ask (planque's `setup_reads_ask`) from KIFF's preview: the approval draws it, and offers
   * "It only reads" only where KIFF's answer does. Kept only for the same account; a read that fails leaves the card reading.
   */
  fun loadReask(grantId: String) {
    val grant = _state.value.grants.firstOrNull { it.id == grantId } ?: return
    scope.launch { readReask(grant) }
  }

  internal suspend fun readReask(grant: Grant) {
    val ask = grant.setupReadsAsk ?: return
    val generation = accountGeneration
    val read = try {
      kiff.setupReadsPreview(grant.id, ask)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      null
    } ?: return
    if (generation != accountGeneration) return
    reaskAsks[bot.tafs.app.model.ToolKinds.pickKey(read)] = grant.id to ask
    _reaskCards.update { it + (grant.id to read) }
  }

  /**
   * The owner's approve of planque's re-ask of [grant]'s Setup reads: its digest and, where the person said a tool only reads, the
   * kinds and `kinds_said` from KIFF's preview for exactly those picks. Signed after the fingerprint by the approval key, never a
   * window. Nothing is signed when the re-ask changed since it was shown, or the picks have no preview.
   */
  private suspend fun approveReask(
    cardId: String, grant: Grant, ask: bot.tafs.app.kiff.SetupReadsAsk, shown: String?, generation: Int,
  ): Connected {
    val base = _reaskCards.value[grant.id]?.takeIf { it.version == ask.digest }
    if (ask.digest != shown || base == null) {
      note(cardId, VersionWords.OUT_OF_DATE_CARD)
      return Connected.Stopped
    }
    try {
      val kinds = kindsToConfirm(base)
      if (kinds == KindsToConfirm.Refused) {
        note(cardId, VersionWords.OUT_OF_DATE_CARD)
        return Connected.Stopped
      }
      val prompt = bot.tafs.app.model.ConnectionWords.connectPrompt(grant, _state.value.connectApps) { _state.value.taf(it)?.name }
      if (generation != accountGeneration) return Connected.Stopped
      val picked = kinds as? KindsToConfirm.Picked
      // The approval key behind its own fingerprint signs it, with or without picks: a re-ask grants Setup's reads again.
      // signCritical, never signApproval: a debug phone with no lock and no approval key gets no demo signature here.
      planque.approveReask(grant, picked?.kinds, picked?.said) { built -> signer.signCritical(prompt, built) }
    } catch (e: SignerException) {
      note(cardId, notSigned(e, Words.Common.notDoneUnconfirmed))
      return Connected.Stopped
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      // Setup's read Card, not the taf's Cards, and the connection itself is fine: said so, whoever refused (planque or KIFF).
      val app = bot.tafs.app.model.ConnectionWords.appName(grant, _state.value.connectApps)
      return Connected.Failed(Words.Connect.reaskNotApproved(app = app, why = ErrorWords.of(e)), "planque didn't take the approval of Setup's reads: ${e.message}")
    }
    return Connected.Done(grant)
  }

  internal sealed class KindsToConfirm {
    data class Picked(val kinds: Map<String, String>, val said: Map<String, String>) : KindsToConfirm()
    data object Refused : KindsToConfirm()
  }

  /** A computer's open asks this phone answers (design/add-this-mac.md): KIFF's list, read on a refresh and on a `computer_ask` push. */
  private val _asks = MutableStateFlow<List<bot.tafs.app.kiff.Ask>>(emptyList())
  val asks: StateFlow<List<bot.tafs.app.kiff.Ask>> = _asks

  private val _askFrames = MutableStateFlow<Map<String, bot.tafs.app.kiff.AskFrame>>(emptyMap())

  /** What each open ask shows before it's signed, by its id ([loadAsks]); one with none is drawn with Decline only. */
  val askFrames: StateFlow<Map<String, bot.tafs.app.kiff.AskFrame>> = _askFrames

  /**
   * The open asks whose yes a server refused: each is drawn with Decline alone from then on, and only a new request, drawn whole,
   * has a yes again. A yes that never reached a server (no network, the fingerprint cancelled) keeps its Approve.
   */
  private val askRefused = MutableStateFlow<Set<String>>(emptySet())

  /**
   * A computer's requests answered here that a server took, by id: off Needs you at once, and kept off while a read still lists them
   * (KIFF closes a request a moment after its answer, and a read can fail meanwhile), so an answered card never stands again with
   * its Approve under it.
   */
  private val askAnswered = MutableStateFlow<Set<String>>(emptySet())

  /** [ask] was answered, and a server took it: it leaves the list and its frame now, before anything is drawn again. */
  private fun answeredAsk(ask: String) {
    askAnswered.update { it + ask }
    _asks.update { list -> list.filterNot { it.id == ask } }
    _askFrames.update { it - ask }
  }

  /**
   * Held calls answered here, by KIFF's id, whose decision tafs cloud's brief may still list for a moment: kept off the brief until
   * a read of it no longer lists them, so an answered card never stands there again with its answers.
   */
  private val briefAnswered = MutableStateFlow<Set<String>>(emptySet())

  /** [brief] without the decisions on held calls answered here ([briefAnswered]). */
  private fun withoutAnswered(brief: bot.tafs.app.kiff.Brief?): bot.tafs.app.kiff.Brief? =
    brief?.copy(decisions = brief.decisions.filterNot { it.ref.kind == "hold" && it.ref.id in briefAnswered.value })

  /** A held call KIFF took an answer for: its card leaves the brief at once, before anything is drawn again. */
  private fun answeredOnBrief(kiffId: String) {
    briefAnswered.update { it + kiffId }
    _state.update { s -> withoutAnswered(s.brief)?.takeIf { it.drawable }.let { b -> s.copy(brief = b, briefOpen = if (b == null) null else s.briefOpen) } }
  }

  /** Why the last answer to an ask didn't go through, in the app's words; null when it did. */
  private val _askError = MutableStateFlow<String?>(null)
  val askError: StateFlow<String?> = _askError

  /**
   * What "This wasn't me" did, in KIFF's word ([AskOutcome]): apart from [askError], since the decline went through. Null once
   * another answer to an ask begins.
   */
  private val _askOutcome = MutableStateFlow<AskOutcome?>(null)
  val askOutcome: StateFlow<AskOutcome?> = _askOutcome

  /**
   * The last read of this phone's asks failed, so Needs you can't say nothing was asked: it says the read failed, with Try again.
   * An empty list is drawn as empty only once it was read.
   */
  private val _asksUnread = MutableStateFlow(false)
  val asksUnread: StateFlow<Boolean> = _asksUnread

  /**
   * The asks for a connection whose digest this phone couldn't work out over planque's own words for it, read by that digest
   * (planque refused it, or it didn't check here): no frame, and the card says so (`approval.digest_unchecked`) in place of
   * "can't be approved here". As the iPhone's `askUnchecked`.
   */
  private val _askUnchecked = MutableStateFlow<Set<String>>(emptySet())
  val askUnchecked: StateFlow<Set<String>> = _askUnchecked

  /**
   * Why a computer's ask for the yes over a landed account has no frame, by ask, in the shared words: the sign-in couldn't be read
   * here, what the computer drew isn't what this phone reads, or it waited too long. Its card says so above Decline; never drawn as
   * nothing to approve.
   */
  private val _askWhy = MutableStateFlow<Map<String, String>>(emptyMap())
  val askWhy: StateFlow<Map<String, String>> = _askWhy

  /**
   * A taf's question its run waits on this person with (Home's `replies_waiting`), as tafs cloud lists them: in a StateFlow of its
   * own, beside [refusals], since AppState is at the JVM's class-size limit. Set with each Home read, emptied when the account changes.
   */
  private val _repliesWaiting = MutableStateFlow<List<bot.tafs.app.kiff.ReplyWaiting>>(emptyList())
  val repliesWaiting: StateFlow<List<bot.tafs.app.kiff.ReplyWaiting>> = _repliesWaiting

  /**
   * tafs cloud served Coach's talks-first start ([bot.tafs.app.kiff.CoachStart.talksFirstAlone]) and Coach isn't there yet: Coach's
   * chat shows its box with no fingerprint asked, and the first Send starts Coach with the device key alone (docs/coach.md,
   * "Coach talks first"). Its own flow, not an [AppState] field: AppState's constructor is at the JVM's limit.
   */
  private val _coachTalksFirst = MutableStateFlow(false)
  val coachTalksFirst: StateFlow<Boolean> = _coachTalksFirst

  /** tafs cloud's last read served the talks-first start with no Coach yet: shown only to a session that may send it. */
  private var talksFirstServed = false

  /**
   * Coach talks first on a session KIFF takes its first draft from (docs/coach.md, "A device that approves nothing starts Coach
   * too"): one that holds this phone's approval key, or a phone that holds none at all (no fingerprint: KIFF's view-only), whose
   * draft KIFF answers with the claim sealed to tafs cloud (kiff/cloud#527). Not a session whose approval key KIFF holds for
   * another device: that one signs in again, and its start stops as any start does.
   */
  private fun showTalksFirst() {
    _coachTalksFirst.value = talksFirstServed && talksFirstSession()
  }

  /** Whether this session may send Coach's talks-first draft: its approval key is KIFF's, or this phone has none to lose. */
  private fun talksFirstSession(): Boolean =
    sessionHasApprovalKey && !_state.value.approvalViewOnly || _state.value.noApprovalKeyHere && !sessionHasApprovalKey

  /** The phone's microphone and speaker for a voice call; the application gives them (none in tests). */
  var voiceAudio: () -> bot.tafs.app.kiff.VoiceAudio? = { null }

  /**
   * Voice calls with a taf (docs/voice.md): tafs cloud's voice read, consent A and a call, in their own flow beside [AppState], which
   * is at the JVM's limit. The call's socket is OkHttp's: one client for the app, made at the first call.
   */
  private val voiceDialer by lazy { bot.tafs.app.kiff.OkHttpVoiceDialer() }
  val voice = VoiceCalls(
    cloud,
    viewModelScope,
    audio = { voiceAudio() },
    dialer = bot.tafs.app.kiff.VoiceDialer { url, listener -> voiceDialer.dial(url, listener) },
    // The language the app's screens are drawn in (Res.language, as KiffClient.screenLanguage starts from), not the phone's:
    // on Android 11 and 12 a language picked in Settings changes the resources only.
    language = { bot.tafs.app.model.Res.language },
    // The call goes to tafs cloud's id for the taf, as the chat's reads do, never the KIFF agent the app keys it by.
    cloudId = { _state.value.taf(it)?.cloudId },
    // When a call is over, the chat is read again so its exchanges show at once not only after a tab switch.
    ended = { loadChat(it) },
  )

  private val _state = MutableStateFlow(AppState())
  val state: StateFlow<AppState> = _state

  /**
   * Each taf chat's run result cards, as its thread was last read (docs/chat.md, "A run's result"), by the taf's id. Its own flow:
   * AppState is at the JVM's limit for one class.
   */
  private val _chatResults = MutableStateFlow<Map<String, List<bot.tafs.app.kiff.RunResult>>>(emptyMap())
  val chatResults: StateFlow<Map<String, List<bot.tafs.app.kiff.RunResult>>> = _chatResults

  /**
   * What each taf made and keeps up to date (contracts/taf-item.json), once read, by the taf's id: every page read so far, newest
   * change first, and the cursor of the next while tafs cloud has one. A taf whose items aren't kept (a 404) has none, and nothing
   * is drawn. Its own flow, as the chat's results.
   */
  data class TafItems(val items: List<bot.tafs.app.kiff.TafItem> = emptyList(), val next: String? = null, val loading: Boolean = false)
  private val _tafItems = MutableStateFlow<Map<String, TafItems>>(emptyMap())
  val tafItems: StateFlow<Map<String, TafItems>> = _tafItems

  /**
   * Each taf's Card tab as KIFF said it last ([loadCardInForce]); null once it was asked and there's nothing of it to draw. Not an
   * [AppState] field, for the same reason as a taf's items.
   */
  private val _cardsInForce = MutableStateFlow<Map<String, bot.tafs.app.kiff.CardInForce?>>(emptyMap())
  val cardsInForce: StateFlow<Map<String, bot.tafs.app.kiff.CardInForce?>> = _cardsInForce

  /**
   * The way back from a version Coach installed itself (install line B), by the taf's id in tafs cloud: kept when its alert's Go
   * back was tapped, until it's used, refused or ends, and dropped with the session. Kept beside [state], not in it: AppState's
   * constructor is at the JVM's limit on arguments.
   */

  /** The way back kept for [tafId], while it hasn't ended at [now]. */

  /**
   * App 1.2's reads: KIFF's offering and tafs cloud's "Get tafs ready". A flow of their own, beside [state]: AppState is at the
   * JVM's 255 constructor slots, so a field more there no longer loads.
   */
  private val _planAndReady = MutableStateFlow(PlanAndReady())
  val planAndReady: StateFlow<PlanAndReady> = _planAndReady

  /**
   * A fresh sign-in waiting for its person, before the fingerprint: the connections its yes brings back, as planque served them
   * on the grant read alone (`fresh_moves`). [answerFreshAsk] answers it; the yes signs the hash of exactly this list. A
   * StateFlow of its own, beside AppState.
   */
  data class FreshAsk(val grantId: String, val moves: List<bot.tafs.app.kiff.FreshMove>, internal val answer: CompletableDeferred<Boolean>)

  private val _freshAsk = MutableStateFlow<FreshAsk?>(null)
  val freshAsk: StateFlow<FreshAsk?> = _freshAsk

  /** The person's answer on a fresh sign-in's sheet: Sign in again goes on to the fingerprint, Not now ends it, nothing sent. */
  fun answerFreshAsk(yes: Boolean) {
    val ask = _freshAsk.value ?: return
    _freshAsk.value = null
    ask.answer.complete(yes)
  }

  /** The sheet after a plan bought in Choose a plan (design/purchase-confirm-mockup, frames 2 and 3), kept apart from [AppState] (its size limit). */
  private val _purchaseConfirm = MutableStateFlow<PurchaseConfirm?>(null)
  val purchaseConfirm: StateFlow<PurchaseConfirm?> = _purchaseConfirm

  /** The account KIFF signed this session in to, for signed requests. */
  private var kiffTenant: String? = null

  /** KIFF holds this phone's approval key for the session (kiff/tafs#233): approving counts only then. */
  private var sessionHasApprovalKey = false

  /**
   * A connector key minted for this account's enrolment that planque hasn't taken yet (the account, then the key): a Start that
   * stopped after the mint (its window's fingerprint dismissed, planque not reached) hands this one over next time instead of
   * minting another, since a phone can't revoke one and each would stay live in KIFF. Dropped once planque takes it, when
   * planque refuses the key itself (a 400), and with the session.
   */
  private var unheldConnectorKey: Pair<String, String>? = null

  /**
   * KIFF refused this phone's approval key for good: the session holds another key (a 409 with its fingerprint), or it's
   * view-only and may not add one (`view_only`). Registering again can't change that, only a new sign-in, pairing or Approve
   * again does, so the phone stops asking. Forgotten with the session.
   */
  private var approvalKeyRefusedForGood = false

  /** Bumped when an account is left, so an answer for the account that was is dropped. */
  private var accountGeneration = 0

  /** Which account this is, in turn: it moves on at every sign-out and switch, so a download begun under one is never handed out under the next. */
  val accountTurn: Int get() = accountGeneration

  /**
   * Coach's tools are read once more on the next read of Coach's thread: set by a start whose own read of them failed or
   * still said `to_give` (KIFF not caught up yet, 7 Dec), cleared by that one read. One read per start, never per thread read.
   * Internal so the tests can see an account change drops it: left set, it would read the new account's tools once for nothing.
   */
  internal var coachToolsReadAgain = false
    private set
  /**
   * Moves on when what tafs cloud writes in the account's clock changes (a new time zone): a page, Setup, dial or work read
   * begun before then is in the old zone, and is dropped when it lands rather than shown.
   */
  private var presentationGeneration = 0
  /** Moves on when Coach leaves its conversation for another: reads and streams of the earlier one stop showing. */
  private var coachGeneration = 0
  private fun shownGeneration() = accountGeneration * 1_000_000 + presentationGeneration

  /** The session ([accountGeneration]) Coach's setup was last read in for a hold no taf is. */
  private var setupReadIn = -1

  /**
   * The owner's answers to KIFF's held calls, by their record id, until KIFF records the outcome
   * (kiff/tafs#138): a refresh just after an answer still reads the call as held.
   */
  private val decided = mutableMapOf<String, RecordEntry>()

  init {
    // KIFF wants the approval key this phone doesn't hold (kiff/tafs#233).
    kiff.approvalKeyRequired = { lostApprovalKey() }
    // tafs cloud refused a model turn until the person allows AI use: its screen shows there and then, in its words.
    cloud.aiConsentNeeded = { consent -> if (consent.drawable) _state.update { it.copy(aiConsent = consent, aiConsentAsked = true, aiConsentError = null) } }
  }

  // MARK: Where the owner left off

  /**
   * Restores where the owner left off: signed in to KIFF, or the saved sample. [onScreen] false is the Wear OS watch's relay
   * with no screen up: what needs the person (the approval key's registration, behind the fingerprint) and Play are left for
   * [finishRestoreOnScreen] (RestoreOnce).
   */
  suspend fun restore(onScreen: Boolean = true) {
    // The device-code sign-in is gone (every sign-in carries the ticked terms version): a code an older version kept goes too.
    secrets.delete(PENDING_SIGN_IN)
    val token = secrets.load(TOKEN)
    if (token != null) {
      resumeSession(token, secrets.load(TENANT), keyed = secrets.load(KEYED) == "1", onScreen = onScreen)
      endDriveLeftOn()
    } else {
      store?.load()?.let { startSample() }
    }
    _state.update { it.copy(ready = true) }
  }

  /** Goes on with a KIFF session kept from an earlier launch. */
  private suspend fun resumeSession(token: String, tenant: String?, keyed: Boolean, onScreen: Boolean = true) {
    kiff.token = token
    cloud.token = token
    kiffTenant = tenant
    kiff.tenant = tenant
    forgetApprovalKey()
    // Checked at launch, with no prompt: a fingerprint added since turned the key off, and the owner learns it here, not
    // after a tap that fails.
    val keyGone = keyed && !signer.approvalKeyUsable()
    // The approval key counts only while it's the one KIFF registered: a key made anew since (the
    // lock screen turned off and on) registers again, and KIFF's answer says whether it may.
    val key = signer.approvalPublicKeyDER
    if (keyed && key.isNotEmpty() && KiffClient.sameKey(secrets.load(APPROVAL_KEYED), key)) useApprovalKey()
    // Drawn at once, saying it is loading, not after the network: the owner never waits on a blank screen.
    _state.update { it.copy(mode = Mode.kiff, ready = true, sessionHasKey = keyed, alertsAvailable = push.available, alertSound = secrets.load(ALERT_SOUND) != "0", alertsOffered = alertsOfferedOn(tenant), watchServed = servesWatch()) }
    _planAndReady.value = PlanAndReady(readyHidden = readyHiddenOn(tenant))
    _purchaseConfirm.value = null
    if (keyGone) lostApprovalKey()
    refresh()
    loadAIConsent(ask = true)
    // This phone's alerts, where its owner turned them on.
    syncPush()
    if (onScreen) finishRestoreOnScreen()
  }

  /**
   * What a restore leaves for a screen, where the person can answer: a session from before the approval key registers it once
   * (kiff/tafs#233), signed behind the fingerprint; and Play's purchases. Run by the restore itself on screen, or by the screen's
   * first ask after a restore for the watch (RestoreOnce).
   */
  suspend fun finishRestoreOnScreen() {
    registerApprovalKey()
    startPurchases()
  }

  // MARK: Sign in

  /** How long a sign-in poll waits before asking KIFF again, at least; and how often it looks whether the app came back. */
  var signInSliceMs = 500L

  /** The least time between two polls, in seconds, whatever KIFF advertises. */
  var signInMinimumIntervalSeconds = 2

  private var signInNudged = false

  /**
   * The app came back to the foreground: a sign-in, or an Approve again, asks KIFF again at once, so an approval made in the
   * browser counts without a wait.
   */
  fun nudgeSignIn() {
    signInNudged = true
  }

  /**
   * Signing in once, inside tafs (docs/onboarding.md): KIFF's page in a Custom Tab
   * with a fresh PKCE attempt, then its code traded with the device's keys for today's session.
   * [termsVersion] is the version the welcome showed when the person ticked. A link back that isn't this attempt's is never
   * used ([AppSignInRefused] `state_mismatch`), and a tick taken back before the code is traded ([stillAgreed]) ends it
   * (`unticked`); KIFF's refusal on the way back is its own (`access_denied` when the person closed
   * or declined). KIFF's refusals of the code come as it sends them (`invalid_grant`, `terms_outdated`).
   */
  suspend fun signInInApp(termsVersion: String, stillAgreed: () -> Boolean, email: String? = null) {
    // Ticked again after `terms_outdated`, within the code's minute: KIFF refused the terms before spending the code, so it's
    // sent again with the new version and the tab isn't opened twice (as iOS, docs/onboarding.md).
    // Read before KIFF's page opens too: taken back while the terms were read, no tab opens, and a code kept for the new
    // tick stays kept for it.
    if (!stillAgreed()) throw AppSignInRefused(AppSignInRefused.UNTICKED)
    val kept = keptAppCode?.takeIf { java.time.Duration.between(it.at, clock()) < APP_CODE_KEPT }
    keptAppCode = null
    val (code, verifier) = kept?.let { it.code to it.verifier } ?: run {
      val attempt = bot.tafs.app.kiff.AppSignIn.attempt()
      val link = appSignInTab.signIn(bot.tafs.app.kiff.AppSignIn.authorizeUrl(kiff.baseUrl, attempt, bot.tafs.app.model.Res.language, email))
      when (val back = bot.tafs.app.kiff.AppSignIn.answer(link, attempt)) {
        is bot.tafs.app.kiff.AppSignIn.Answer.Code -> back.code to attempt.verifier
        is bot.tafs.app.kiff.AppSignIn.Answer.Refused -> throw AppSignInRefused(back.error)
        else -> throw AppSignInRefused(AppSignInRefused.STATE_MISMATCH)
      }
    }
    // The tick is read again after the last wait, the tab's, and before anything is traded: a tick taken back ends the sign-in,
    // with the code dropped, so no session carries a consent the person withdrew (every app reads it there).
    if (!stillAgreed()) throw AppSignInRefused(AppSignInRefused.UNTICKED)
    val key = signer.publicKeyDER
    val approvalKey = signer.approvalPublicKeyDER
    // The exchange runs to its answer whatever happens to the screen meanwhile (a rotation, an untick): a request already sent
    // makes a session at KIFF, so its answer is always read, and takeSession then keeps it or ends it at KIFF.
    val token = try {
      withContext(NonCancellable) { kiff.appToken(
        code, verifier, termsVersion,
        publicKey = key.takeIf { it.isNotEmpty() },
        approvalPublicKey = approvalKey.takeIf { key.isNotEmpty() && it.isNotEmpty() },
        deviceName = deviceName,
        platform = if (key.isEmpty()) null else PLATFORM,
        kind = bot.tafs.app.model.ThisDevice.kiffKind,
      ) }
    } catch (e: bot.tafs.app.kiff.KiffError.Server) {
      if (e.status == 409 && e.message == TERMS_OUTDATED) {
        // Kept in memory only, for the new tick.
        keptAppCode = KeptAppCode(code, verifier, clock())
        throw AppSignInRefused(TERMS_OUTDATED)
      }
      throw e
    }
    // Read once more as the session lands: a tick taken back while the code was traded ends that session at KIFF, never kept.
    takeSession(token, stopped = !stillAgreed() || !currentCoroutineContext().isActive)
  }

  /**
   * True once the person is back in tafs from KIFF's sign-in tab with no answer from it (the tab closed, or tafs brought back in
   * front): the welcome then ends the wait ([endAppSignIn]) rather than keep Continue busy for the tab's 15 minutes.
   */
  val appSignInLeft: kotlinx.coroutines.flow.StateFlow<Boolean> get() = appSignInTab.left

  /**
   * Ends a sign-in inside the app that's waiting on a tab the person left: [signInInApp] ends with [VendorSignInReplaced], which
   * the welcome says as "Signing in didn't work." (the K5 pass of 21 Nov: KIFF's page ended on "This sign-in has expired", the tab
   * was closed, and Continue stayed greyed with no line until the app was stopped).
   */
  fun endAppSignIn() = appSignInTab.replace()

  /** The terms version in force at KIFF, read when the welcome shows its tick, so the version sent is the one the person saw. */
  suspend fun appTermsVersion(): String = kiff.appTerms()

  /** An in-app sign-in's code KIFF kept after `terms_outdated`, with its verifier: in memory only, for at most the code's minute. */
  private data class KeptAppCode(val code: String, val verifier: String, val at: Instant)

  private var keptAppCode: KeptAppCode? = null

  /**
   * Asks KIFF with [poll] until the person approves [start]'s code in their browser. It keeps asking through a dropped
   * connection or a KIFF error until the code expires.
   */
  private suspend fun <T> untilApproved(
    start: DeviceStart,
    deadline: Instant = clock().plusSeconds(start.expiresIn.toLong()),
    minimumSeconds: Int = signInMinimumIntervalSeconds,
    poll: suspend () -> T,
  ): T {
    var intervalMs = maxOf(start.interval, minimumSeconds) * 1000L
    // KIFF's own interval: a poll sooner than this after the last one is refused (slow_down), and each refusal adds 5 s to every
    // wait after it. So coming back from the browser polls as soon as this allows since the last poll, never sooner.
    val soonestMs = intervalMs
    var polled = false
    while (clock() < deadline) {
      var waited = 0L
      while (waited < intervalMs && !(signInNudged && (!polled || waited >= soonestMs))) {
        val slice = minOf(signInSliceMs, intervalMs - waited)
        delay(slice)
        waited += signInSliceMs
      }
      signInNudged = false
      polled = true
      try {
        return poll()
      } catch (_: KiffError.AuthorizationPending) {
        continue
      } catch (_: KiffError.SlowDown) {
        intervalMs += 5_000
      } catch (e: Exception) {
        if (e is CancellationException || !transient(e)) throw e
      }
    }
    throw KiffError.Expired
  }

  // MARK: Signing in with your other phone

  /**
   * Starts being added from the person's other phone (KIFF's pairing contract for phones): this phone's two keys in a
   * `kiff.pair.v1` QR the other phone scans, with the code both screens show. The approval key is required, so a phone with no
   * strong biometric can't be paired: it says so, and signs in with KIFF instead. Nothing is sent until [finishPairSignIn].
   */
  fun startPairSignIn(): PairOffer {
    val key = signer.publicKeyDER
    val approvalKey = signer.approvalPublicKeyDER
    if (key.isEmpty() || approvalKey.isEmpty()) throw bot.tafs.app.model.OwnWords(Words.SignIn.pairNoKey(device = bot.tafs.app.model.ThisDevice.word))
    return PairOffer.make(key, approvalKey, deviceName, bot.tafs.app.model.ThisDevice.kiffKind, PairOffer.freshNonce(), clock())
  }

  /** The least time between two claims, in seconds: KIFF asks for 3 or more. */
  var pairClaimIntervalSeconds = 3

  /**
   * Claims, until the other phone approves [offer], the session KIFF minted for this phone, proving with its device key that it
   * holds the key, with the terms version the person ticked on the welcome ([termsVersion], which KIFF records for this
   * device): there is no claim without one. Then it uses the session as any sign-in does. Throws [KiffError.Expired] once the offer's time is up: the screen shows a
   * new one. KIFF decides everything else: whether the claim's proof holds, and what the session may do.
   */
  suspend fun finishPairSignIn(offer: PairOffer, termsVersion: String) {
    // One signature, by the device key and without a prompt: it names only the nonce and the key, so every poll sends it.
    val proof = signer.signConfirmed(offer.claimMessage)
    val start = DeviceStart(
      deviceCode = offer.nonce, userCode = offer.checkCode, verificationUri = "", verificationUriComplete = "",
      expiresIn = maxOf(0L, java.time.Duration.between(clock(), offer.expires).seconds).toInt(), interval = pairClaimIntervalSeconds,
    )
    val token = try {
      // Each claim runs to its answer, as the exchange does: one KIFF grants as the screen goes still reaches takeSession.
      untilApproved(start, offer.expires, minimumSeconds = pairClaimIntervalSeconds) { withContext(NonCancellable) { kiff.claimPairing(offer.nonce, offer.pub, proof, termsVersion) } }
    } catch (e: KiffError.Server) {
      // The terms changed since the welcome's tick: KIFF says so before anything is claimed, so the tick is asked again.
      if (e.status == 409 && e.message == TERMS_OUTDATED) throw AppSignInRefused(TERMS_OUTDATED)
      throw e
    }
    takeSession(token, stopped = !currentCoroutineContext().isActive)
  }

  /**
   * Uses the session a sign-in answered with, unless the screen had already [stopped] that way: on a tablet, the person switched
   * from the QR to KIFF's code, or back, or left, just as the token landed. A token for a way they stopped is never kept; it's
   * ended at KIFF with its own bearer, and the stop goes on (16 Nov; iOS's tafs#1246). Kept, the account loads to the
   * end whatever the screen does: the sign-in screen leaves as soon as the app is signed in, and its coroutine with it, which
   * used to cancel the first refresh and leave Home on "Loading your tafs…" until a pull.
   */
  internal suspend fun takeSession(token: bot.tafs.app.kiff.DeviceToken, stopped: Boolean) {
    if (stopped) {
      withContext(NonCancellable) { runCatching { kiff.signOut(bearer = token.accessToken) } }
      throw CancellationException()
    }
    withContext(NonCancellable) { useSession(token.accessToken, token.tenant) }
  }

  /** A failure worth trying again: the network, or KIFF briefly not answering. */
  private fun transient(e: Throwable): Boolean = e is IOException || (e is KiffError.Server && (e.status >= 500 || e.status == 429))

  /**
   * Starts using a KIFF session: keeps it on this phone, clears what belonged to any earlier one, and
   * loads this one's account. A session from the device-flow sign-in names its account ([tenant]) and
   * holds this phone's signing key.
   */
  suspend fun useSession(token: String, tenant: String? = null) {
    secrets.save(token, TOKEN)
    // A new sign-in, a new mark for the watch: a watch that sees it change forgets what it kept of the earlier one.
    secrets.save(newWatchMark(), WATCH_MARK)
    if (tenant != null) {
      secrets.save(tenant, TENANT)
      secrets.save("1", KEYED)
    } else {
      secrets.delete(TENANT)
      secrets.delete(KEYED)
    }
    secrets.delete(APPROVAL_KEYED)
    forgetApprovalKey()
    kiffTenant = tenant
    kiff.token = token
    cloud.token = token
    kiff.tenant = tenant
    accountGeneration += 1
    coachToolsReadAgain = false
    // Another session's refusal cards are never shown to this one.
    _refusals.value = emptyList()
    _phoneLines.value = emptyList()
    // What waited for the internet was the account's that wrote it: it goes with it, never sent for another.
    _waiting.value = emptyList()
    _briefRead.value = false
    _askOutcome.value = null
    _needsYouOrder.value = emptyList()
    // What this phone looked for, and a new sign-in's list left open, are the account's that's gone.
    forgetLookedFor()
    _reconnects.value = emptyList()
    _ranOut.value = emptyList()
    _ranOutErrors.value = emptyMap()
    _asks.value = emptyList()
    _asksUnread.value = false
    _askUnchecked.value = emptySet()
    _askWhy.value = emptyMap()
    _repliesWaiting.value = emptyList()
    // The welcome is asked again for the new session: tafs cloud keeps it per person.
    _welcome.value = Welcome.Unread
    forgetFirstYes()
    talksFirstServed = false; _coachTalksFirst.value = false
    // Another session's run results and items are never shown to this one.
    _chatResults.value = emptyMap()
    _tafItems.value = emptyMap()
    _cardsInForce.value = emptyMap()
    _dataExport.value = null
    _dataExportWhy.value = null
    _kindPicks.value = emptyMap()
    _haltWords.value = bot.tafs.app.kiff.HaltAllWords()
    _pickedFiles.value = PickedFilesState()
    _kindPreviews.value = emptyMap()
    _handling.value = emptyMap()
    _handlingCounts.value = emptyMap()
    _handlingPages.value = emptyMap()
    _runEnded.value = emptyMap()
    _reaskCards.value = emptyMap()
    reaskAsks.clear()
    // The last account's download (and its export of chats) never stays on the phone for the next one.
    openedFiles.parentFile?.let { java.io.File(it, "exports").deleteRecursively() }
    welcomeDecision?.cancel()
    welcomeDecision = null
    // A tap install asked for the last account is answered Cancel: its dialog never stays over the next one.
    answerTapInstall(false)
    // An approval window is the last session's: a new sign-in opens its own.
    kiff.window = null
    windowClosing?.cancel()
    _state.update { it.copy(windowWords = null, windowSetup = null) }
    eventReceipts.clear()
    forgetPlanqueDevice()
    relinkJob?.cancel()
    // A card or sheet followed for the last account is never read for the next: its follower ends now, not at its next tick.
    cardsFollow?.cancel()
    cardsFollow = null
    listFollow?.cancel()
    listFollow = null
    decided.clear()
    followers.values.forEach { it.cancel() }
    followers.clear()
    // Nothing of an earlier session or of the sample shows in this one.
    _heldUnread.value = 0
    _state.value = AppState(mode = Mode.kiff, ready = true, sessionHasKey = tenant != null, alertsAvailable = push.available, alertSound = secrets.load(ALERT_SOUND) != "0", alertsOffered = alertsOfferedOn(tenant), watchServed = servesWatch())
    _planAndReady.value = PlanAndReady(readyHidden = readyHiddenOn(tenant))
    _purchaseConfirm.value = null
    // The welcome's answer first, apart from the reads below, so the celebration never waits on the account's load.
    startWelcomeRead()
    // This sign-in, so a later one that overtook it while it read gets nothing of it: no alert registration, no notice.
    val generation = accountGeneration
    refresh()
    loadAIConsent(ask = true)
    registerApprovalKey()
    if (generation != accountGeneration) return
    // Alerts were on for this account when this phone signed out of it: they come back on with no new confirmation while the
    // account's alerts still reach tafs cloud. Otherwise the phone says they're off, and offers to turn them on.
    val restoring = tenant != null && push.available && !alertsWanted() && secrets.load(ALERTS_WERE_ON) == tenant
    if (restoring) secrets.save("1", ALERTS_ON)
    syncPush()
    if (generation != accountGeneration) return
    if (restoring && !_state.value.alertsReady) {
      secrets.delete(ALERTS_ON)
      _state.update { it.copy(alertsOffSinceSignOut = true) }
    }
    startPurchases()
  }

  /** The "alerts are off" note was read, or acted on. */
  fun dismissAlertsOff() = _state.update { it.copy(alertsOffSinceSignOut = false) }

  /** Whether alerts were offered on this phone for [tenant]'s account already; an account not known yet has had no offer. */
  private fun alertsOfferedOn(tenant: String?): Boolean = tenant != null && secrets.load(ALERTS_OFFERED_PREFIX + tenant) != null

  /** Whether this phone hid "Get tafs ready" for [tenant]'s account; an account not known yet shows nothing. */
  private fun readyHiddenOn(tenant: String?): Boolean = tenant == null || secrets.load(READY_HIDDEN_PREFIX + tenant) != null

  /** Whether Android shows this app's notifications now, asking nothing: the alerts screen comes first only while it doesn't. */
  fun alertsEnabledNow(): Boolean = push.enabledNow()

  /** Hide on "Get tafs ready": it leaves Home on this phone for this account. Other devices keep theirs. */
  fun hideReady() {
    kiffTenant?.let { secrets.save("1", READY_HIDDEN_PREFIX + it) }
    _planAndReady.update { it.copy(readyHidden = true) }
  }

  /** tafs cloud's "Get tafs ready" steps, read quietly: a tafs cloud without them, or a failed read, leaves Home as it is. */
  private suspend fun loadReady(generation: Int) {
    val read = attempt { cloud.ready() } ?: return
    if (generation == accountGeneration) _planAndReady.update { it.copy(readySteps = read) }
  }

  /**
   * tafs cloud's "Get tafs ready" steps, read again now: Home is back after a step's own screen (the plan, an app, Coach, Needs you),
   * so a step done there is ticked at once, as tafs cloud says, not at the next refresh. Never ticked here: the tick stays tafs cloud's.
   */
  suspend fun reloadReady() {
    if (_state.value.mode != Mode.kiff) return
    loadReady(accountGeneration)
  }

  /**
   * "Turn on" beside "Turn on alerts" on Home, with notifications already allowed, so no screen comes first: alerts are turned on
   * (which reads the steps again), and the phone says so ("Alerts are on."), as when it's back from Settings.
   */
  suspend fun turnOnAlertsFromReady(): Boolean {
    val on = turnOnAlerts()
    if (on) _state.update { it.copy(alertsRecheckLine = Words.Alert.nowOn) }
    return on
  }

  /** The offer on a new taf's card was answered: it doesn't show again for this account on this phone. Settings keeps the switch. */
  fun notNowAlertsOffer() {
    kiffTenant?.let { secrets.save("1", ALERTS_OFFERED_PREFIX + it) }
    _state.update { it.copy(alertsOffered = true) }
  }

  /** Turn on alerts, from the offer on a new taf's card: as from Settings, and the offer is answered either way. */
  suspend fun turnOnAlertsFromOffer(): Boolean {
    val on = turnOnAlerts()
    notNowAlertsOffer()
    return on
  }

  /** What the four reads of a refresh found. */
  private class Fetched(val home: Home, val held: bot.tafs.app.kiff.HeldRead, val activity: List<ActivityCall>?, val access: Map<String, Access>?)

  /** Runs [block], and answers null if it fails: for what a screen can do without. A cancellation still cancels. */
  /**
   * One of the reads that fail a refresh whole, its failure written to the device's log: which read, its error's class and how
   * long it took, numbers only, never what it carried. So a "Can't reach KIFF" is told from a slow answer or a refused one.
   */
  private suspend fun <T> timedRead(what: String, block: suspend () -> T): T {
    val began = System.nanoTime()
    try {
      return block()
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      runCatching { android.util.Log.i(REFRESH_LOG, "$what read failed: ${e::class.java.simpleName} after ${(System.nanoTime() - began) / 1_000_000} ms") }
      throw e
    }
  }

  private suspend fun <T> attempt(block: suspend () -> T): T? = try {
    block()
  } catch (e: CancellationException) {
    throw e
  } catch (_: Exception) {
    null
  }

  /**
   * Reads the account again: one list per refresh (#91), made by tafs cloud from its tafs and KIFF's
   * Cards and held calls. The held calls themselves are read from KIFF here: the owner answers what KIFF
   * holds, as KIFF sent it. What the tafs did comes from KIFF's activity; a KIFF that doesn't let the
   * phone read it leaves the Record as it is.
   */
  /**
   * Reads the account again: the list, its holds, its access, then planque, the plan and the rest. It runs to the end whoever
   * asked, so a screen that goes away meanwhile (the sign-in screen once signed in, a screen left as the app comes back) never
   * cancels it: a cancelled refresh used to leave Home on "Loading your tafs…" until a pull. A sign-out or another sign-in on
   * the way is told by the account's generation, as before.
   */
  suspend fun refresh(retry: Boolean = false) = withContext(NonCancellable) { refreshNow(retry) }

  /** The language tafs cloud's lines on screen were read in; null before the first screen. */
  private var linesLanguage: String? = null

  /**
   * The screen's language, each time a screen is made: tafs cloud words its lines (Home's headline, Needs you) in the language a
   * request names, so after a change of language they're read again in the new one, never left in the old one (signed in to
   * KIFF; the sample's lines are the app's own). True when the language changed.
   */
  fun screenLanguage(language: String): Boolean {
    val was = linesLanguage
    linesLanguage = language
    if (was == null || was == language) return false
    if (_state.value.mode == Mode.kiff) viewModelScope.launch { refresh() }
    return true
  }

  private suspend fun refreshNow(retry: Boolean) {
    if (_state.value.mode != Mode.kiff) return
    // Any refresh but the app's own try again (back in the app, a pull) starts the tries over.
    if (!retry) retries = 0
    val generation = accountGeneration
    var cancelled = false
    try {
      // Which account this is, once a sign-in: it doesn't change under it. Read on its own, so its name
      // shows even when the list can't be read.
      if (_state.value.kiffAccount == null) {
        attempt { kiff.me() }?.let { me ->
          var account = me
          // A new account still on UTC: tafs cloud takes this phone's zone, with no question, when it can (docs/accounts.md).
          // Asked only then, before the account shows, so the time-zone question never comes up for it (as on iPhone and iPad).
          if ((account.timeZone ?: "UTC") == "UTC" && java.time.ZoneId.systemDefault().id != "UTC") {
            runCatching { cloud.setupRead().timeZone }.getOrNull()?.let { zone -> account = account.copy(timeZone = zone) }
          }
          if (generation == accountGeneration && _state.value.kiffAccount == null) showAccount(account)
        }
      }
      // None cancels another, so the order they are awaited in decides which failure is reported: KIFF's
      // first. An ended session then always reads as signed out, never as a list that wouldn't load.
      val read = supervisorScope {
        val home = async { timedRead("home") { cloud.home() } }
        // Needs you's count is tafs cloud's, so it shows as soon as Home answers, never held for KIFF's reads: a row set aside
        // or answered went at once and the bell's count a couple of seconds later (5 Dec, on the OPPO). Nothing is worked out
        // here; the rest of Home is shown with KIFF's lists below.
        launch {
          val read = runCatching { home.await() }.getOrNull() ?: return@launch
          if (generation == accountGeneration) _state.update { it.copy(needsYou = read.needsYou) }
        }
        // A computer's asks, apart: a list that won't load never holds back or fails the rest. Read with their frames
        // (loadAsks), so an ask first seen on a refresh is drawn with what it signs, never Decline only for want of a push.
        launch { runCatching { loadAsks() } }
        val calls = async { timedRead("held") { kiff.heldCalls() } }
        val activity = async { attempt { kiff.activity() } }
        val access = async { attempt { kiff.myAccess() } }
        val held = calls.await()
        Fetched(home.await(), held, activity.await(), access.await())
      }
      // The account read began under this generation: a sign-out or another sign-in meanwhile moves it
      // on, and the old account's data is dropped here.
      if (generation != accountGeneration) return
      // A held install is Coach's only from Coach's own agent, and a hold from an agent no taf is may be Coach's: read which
      // agent is Coach's when either is held. For a hold no taf is, once a session: an account with no Coach has none to find.
      val unnamed = setupReadIn != accountGeneration && read.held.exceptions.any { _state.value.holder(it.subject) == null }
      if (_state.value.coachAgent == null && (unnamed || read.held.exceptions.any { it.action == "version_install" })) {
        setupReadIn = accountGeneration
        attempt { cloud.setup() }?.let { setup ->
          if (generation == accountGeneration) _state.update { it.copy(coachAgent = setup.kiffAgent, coachCloudId = it.coachCloudId ?: setup.id) }
        }
      }
      // KIFF and tafs cloud answered: nothing to say, and no try again waiting.
      retries = 0
      retrying?.cancel()
      retrying = null
      _state.update { it.copy(unreachable = null, retryingRefresh = false) }
      show(read)
      // planque's grants too, after the list: a taf whose connection its vendor signed out waits on the owner there.
      refreshConnections()
      // The plan, for Settings' Plan card and Home's line: tafs cloud's balance, quietly.
      refreshPlan(generation)
      // Your brief, in Needs you's place once tafs cloud serves one; none, and Needs you is as today.
      loadBrief()
      // "Get tafs ready" on Home: tafs cloud's steps, each ticked only where tafs cloud says done.
      loadReady(generation)
      // Did this happen?: the money calls KIFF can't prove, for whoever answers held calls, read quietly.
      if (_state.value.mayAnswerHolds) attempt { kiff.didThisHappen() }?.let { calls ->
        if (generation == accountGeneration) _state.update { it.copy(unsure = calls) }
      }
      // Removals tafs cloud began and didn't finish: archived tafs aren't listed, so the app finishes them.
      if (read.home.removing.isNotEmpty()) finishRemovals(read.home.removing, generation)
      nameRecordLines(generation)
      // An account with no taf: Home lists the recipes, when tafs cloud says so (docs/android-app.md). The list carries no
      // account halt then, so it's read on its own: a halt that outlived every taf still shows on Home, to resume.
      if (_state.value.tafs.isEmpty()) {
        loadRecipes()
        refreshHalt(null)
      }
      // The jobs a taf can take, for + New and the strip under the list, read with each refresh.
      loadGallery()
    } catch (e: CancellationException) {
      cancelled = true
      throw e
    } catch (_: KiffError.Unauthorized) {
      // KIFF ended this session: signed out, with the words to sign in again.
      if (generation == accountGeneration) {
        signOut(tellKiff = false)
        fail(KiffError.Unauthorized.message ?: Words.Error.signedOut)
      }
      return
    } catch (_: CloudError) {
      if (generation != accountGeneration) return
      // A refresh is the app's own doing, so it never shows as "Not done" (kiff/tafs#318).
      refreshFailed(Words.Home.couldntLoadTafs, generation)
      _state.update { if (it.listLoaded) it else it.copy(listUnread = true) }
    } catch (e: Exception) {
      if (generation != accountGeneration) return
      refreshFailed(refreshWords(e), generation)
      _state.update { if (it.listLoaded) it else it.copy(listUnread = true) }
    } finally {
      // Read or not, this account's list is no longer loading (KIFF's error shows).
      if (!cancelled && generation == accountGeneration && _state.value.mode == Mode.kiff) {
        _state.update { it.copy(listLoaded = true) }
        // A refresh that failed before the brief was read has tried it all the same: the bell tab opens on Needs you's list,
        // which says it couldn't be read, never on a page that waits forever.
        _briefRead.value = true
      }
      // What Coach waits on after a pull to refresh, while it drives (docs/drive.md).
      if (!cancelled) bot.tafs.app.drive.DriveSignals.emit("refreshed")
    }
  }

  private var retrying: Job? = null
  private var retries = 0

  /** Words true to what failed: the network, or KIFF answering with an error. */
  private fun refreshWords(e: Exception): String = if (e is java.io.IOException) Words.Home.cantReachKiff else Words.Home.couldntLoadFromKiff

  /**
   * A refresh the app made by itself failed (kiff/tafs#318): said quietly under the account's name, never as an alert, and
   * tried again a moment later, then less often, then not until the person comes back or pulls.
   */
  private fun refreshFailed(words: String, generation: Int) {
    if (generation != accountGeneration) return
    retrying?.cancel()
    val wait = REFRESH_RETRY_SECONDS.getOrNull(retries)
    _state.update { it.copy(unreachable = words, retryingRefresh = wait != null) }
    if (wait == null) return
    retries += 1
    retrying = scope.launch {
      delay(wait * 1_000)
      if (accountGeneration == generation && _state.value.unreachable != null) refresh(retry = true)
    }
  }

  /** Shows tafs cloud's list as it is, and KIFF's held calls and activity. */
  private fun show(read: Fetched) {
    val tafs = read.home.tafs.map { KiffMapping.taf(it, ownerName) }
    // A tafs cloud that lists `setting_up` lists tafs only: `others` then only repeats it for apps from before, so it isn't drawn.
    val settingUp = read.home.settingUp?.let { KiffMapping.settingUp(it, ownerName) }
    val others = if (settingUp != null) emptyList() else read.home.others.map { KiffMapping.taf(it, ownerName) }
    val holders = (tafs + others).map { it.id }.toSet()
    // A held install is Coach's only from Coach's own agent, which KIFF holds only under Coach's install Card.
    val coach = _state.value.coachAgent?.takeIf { it.isNotEmpty() }
    // A Card asked to take another currency isn't a held call: tafs cloud draws it once, with its own actions (card_unit_exceptions).
    val held = read.held.exceptions.filter { it.kind != "card_unit" }.map { KiffMapping.held(it, coach) }
    _heldUnread.value = read.held.unread
    read.home.look?.let { _mascotMotion.value = bot.tafs.app.design.MascotMotion.of(it.mascotMotion) }
    _refusals.value = read.home.refusals.orEmpty()
    _phoneLines.value = read.home.phoneLines.orEmpty().filter { it.drawable }.distinctBy { it.key }
    _reconnects.value = read.home.reconnects.orEmpty().filter { it.drawable }.distinctBy { it.id }
    // KIFF unread: what was shown stays, never "nothing ran out".
    if (!read.home.ranOutUnread) _ranOut.value = read.home.ranOut.orEmpty()
    _repliesWaiting.value = read.home.repliesWaiting.orEmpty()
    // Needs you's one order, tafs cloud's: the rows are drawn in it, and none where it sent none.
    _needsYouOrder.value = read.home.needsYouOrder
    _state.update { s ->
      s.copy(
        tafs = tafs,
        otherAgents = others,
        settingUp = settingUp.orEmpty(),
        held = held,
        cardUnitExceptions = read.home.cardUnitExceptions.orEmpty().filterNot { it.id in s.dismissedCardUnits },
        yourTurns = read.home.yourTurns.orEmpty().filter { t ->
          t.grant.isNotBlank() && t.hand.isNotBlank() && t.words.title.isNotBlank() && t.words.open.isNotBlank() && t.words.notNow.isNotBlank()
        } + read.home.heldSends.orEmpty().filter(::drawableHeldSend),
        signIns = read.home.signIns.orEmpty(),
        yourSteps = read.home.yourSteps.orEmpty().filterNot { it.handoff in s.answeredSteps },
        coachWaiting = read.home.coachWaiting.orEmpty().filter { it.session.isNotBlank() && it.words.line.isNotBlank() && it.session !in s.settingAside },
        coachWaitingClear = read.home.coachWaitingClear?.takeIf { it.words.button.isNotBlank() },
        needsYou = read.home.needsYou,
        headline = read.home.headline?.words?.takeIf { it.isNotBlank() },
        labels = bot.tafs.app.views.usableLabels(read.home.labels),
        labelsAll = read.home.labelsWords?.all?.takeIf { it.isNotBlank() },
        // What the tafs did, as KIFF records it (kiff/tafs#102), not only the answers given on this device.
        record = read.activity?.let { withDecisions(KiffMapping.record(it, holders)) } ?: s.record,
        // What this person may do with each agent, as KIFF says: a read that failed leaves what was known.
        access = read.access ?: s.access,
        doorsOffered = read.home.doorsOffered.orEmpty(),
        // A refusal for a call that is no longer held is no longer news.
        unanswerable = s.unanswerable.filterKeys { id -> held.any { it.id == id } },
        listLoaded = true,
        listUnread = false,
      )
    }
  }

  /** KIFF's record with the owner's answers KIFF hasn't recorded an outcome for yet, and those it now has settled. */
  private fun withDecisions(kiff: List<RecordEntry>): List<RecordEntry> {
    val (record, settled) = Decisions.merge(kiff, decided)
    settled.forEach { decided.remove(it) }
    return record
  }

  /**
   * Makes sure KIFF holds this phone's approval key for the session (kiff/tafs#233): sent at sign-in,
   * or, for a session from before, registered once, signed by the current key. It counts only once KIFF
   * says so: registered now, or the session has one already (409). A KIFF without the route yet (404),
   * or a failure, leaves the current key signing everything, and the next launch tries again.
   */
  suspend fun registerApprovalKey() {
    val tenant = kiffTenant ?: return
    // Only for a session KIFF knows this phone's signing key for: the request is signed by that key.
    // A session that couldn't approve yet still registers once the phone holds a key: one that signed in before a fingerprint
    // was added, say, or a view-only one KIFF lets add its first key. It stops only where KIFF said no for good.
    if (_state.value.mode != Mode.kiff || !_state.value.sessionHasKey || sessionHasApprovalKey || approvalKeyRefusedForGood) return
    val key = signer.approvalPublicKeyDER
    if (key.isEmpty()) return
    val generation = accountGeneration
    kiff.tenant = tenant
    val held = try {
      kiff.registerApprovalKey(key) { signer.signConfirmed(it) }
    } catch (e: KiffError.ApprovalKeyExists) {
      e.fingerprint // the key sent at sign-in, or another
    } catch (e: Exception) {
      if (e is CancellationException) throw e
      // KIFF keeps this session view-only: say so, once, and ask nothing more of it until a new sign-in.
      if (e is KiffError.Server && e.refused("view_only") && generation == accountGeneration) {
        approvalKeyRefusedForGood = true
        _state.update { it.copy(approvalKeyLost = true, approvalViewOnly = true) }
        showTalksFirst()
      }
      return
    }
    if (generation != accountGeneration) return
    // KIFF's fingerprint says which key it holds: only ours lets this phone approve.
    if (!KiffClient.sameKey(held, key)) {
      approvalKeyRefusedForGood = true
      secrets.delete(APPROVAL_KEYED)
      _state.update { it.copy(approvalKeyLost = true) }
      return
    }
    secrets.save(KiffClient.fingerprint(key), APPROVAL_KEYED)
    useApprovalKey()
  }

  /** From now on, what grants authority is signed by the approval key, each request behind its own fingerprint. */
  private fun useApprovalKey() {
    approvalKeyRefusals = 0
    sessionHasApprovalKey = true
    _state.update { it.copy(approvalKeyLost = false, approvalViewOnly = false) }
    val signer = signer
    kiff.approvalSigner = { built -> signer.signApproval(approvalReason, built) }
    // A fingerprint added since, now registered: a talks-first start already served is offered.
    showTalksFirst()
  }

  /** What the fingerprint prompt says for a request that grants authority: the step's own words. */
  private var approvalReason = Words.Approval.Prompt.approveOnKiff

  /**
   * Before a step that grants authority, in [reason]'s words. With the approval key in KIFF, each of the step's requests
   * asks for its own fingerprint, so nothing is asked here. A session KIFF holds no approval key for asks once here,
   * with the approval key all the same: what it signs is the owner's presence, never a record (kiff/tafs#233).
   */
  private suspend fun confirmGrant(presence: String, reason: String) {
    approvalReason = reason
    if (!sessionHasApprovalKey) signer.signApproval(presence.toByteArray(), reason)
  }

  /**
   * What a signature that didn't happen says: the phone's own reason where the owner can act on it (no fingerprint,
   * the key turned off), else [otherwise]. A key the phone turned off ends approving until a new sign-in. A prompt the person
   * closed says [closed]: "Cancelled. Nothing changed." where nothing is waiting, or that the request is kept where it is.
   */
  private fun notSigned(e: SignerException, otherwise: String, closed: String = Words.Approval.cancelled): String = when {
    e is bot.tafs.app.signing.PromptClosed -> closed
    e is ApprovalKeyRenewed -> {
      lostApprovalKey()
      e.message!!
    }
    e is bot.tafs.app.signing.ConfirmationTimedOut -> e.message!!
    e.message == DeviceSigner.NO_FINGERPRINT -> e.message!!
    e.message == DeviceSigner.NOT_RECOGNIZED -> e.message!!
    else -> otherwise
  }

  /**
   * What Start says when KIFF holds no approval key for this phone after it tried (the line both apps use): KIFF didn't accept
   * it, try again; from the second refusal in a row, where to write too. A key KIFF holds another of keeps the lost key's words,
   * and a phone with no approval key at all (no fingerprint) that approvals are needed.
   */
  private fun approvalKeyRefused(): String {
    if (_state.value.approvalKeyLost) return KiffClient.APPROVAL_KEY_LOST
    if (signer.approvalPublicKeyDER.isEmpty()) return bot.tafs.app.model.ApprovalWords.FIRST_TAF
    approvalKeyRefusals += 1
    return if (approvalKeyRefusals >= 2) Words.Approval.keyNotAccepted + "\n" + Words.Approval.keyNotAcceptedSupport else Words.Approval.keyNotAccepted
  }

  /** How many Starts in a row KIFF didn't take this phone's approval key on: a key KIFF takes, or a new session, starts again. */
  private var approvalKeyRefusals = 0

  private fun forgetApprovalKey() {
    approvalKeyRefusals = 0
    approvalKeyRefusedForGood = false
    sessionHasApprovalKey = false
    // A phone with no approval key (no fingerprint enrolled) grants nothing with its screen lock: what grants authority
    // stops at the signer, which says to add a fingerprint. One with a key KIFF doesn't hold yet signs as before.
    val signer = signer
    kiff.approvalSigner = if (signer.approvalPublicKeyDER.isEmpty()) { built -> signer.signApproval(approvalReason, built) } else null
    showTalksFirst()
  }

  /**
   * This phone's approvals were checked again: Check again, or the app back from the phone's settings. A fingerprint added since
   * sign-in gives the phone its approval key now, and a session KIFF holds none for registers it, with no new sign-in (KIFF takes
   * a session's first approval key signed by its device key). Nothing is asked: that request is the device key's.
   */
  fun approvalsRechecked() {
    if (_state.value.mode != Mode.kiff || sessionHasApprovalKey) return
    val noKey = runCatching { signer.approvalPublicKeyDER.isEmpty() }.getOrDefault(true)
    _state.update { it.copy(noApprovalKeyHere = noKey) }
    if (!noKey) scope.launch { registerApprovalKey() }
  }

  /** KIFF answered that an act needs the approval key this phone doesn't hold: approving waits for a new sign-in, and says so. */
  private fun lostApprovalKey() {
    sessionHasApprovalKey = false
    _state.update { it.copy(approvalKeyLost = true) }
    kiff.approvalSigner = null
    secrets.delete(APPROVAL_KEYED)
    showTalksFirst()
  }

  /**
   * The session changed: this phone's id in KIFF is another account's now, or none. planque reads it again before its next
   * signature; kept, it would name the last account's device, and KIFF would answer planque that the device is unknown.
   */
  private fun forgetPlanqueDevice() {
    planque.deviceId = null
    planque.tenant = null
    planque.signer = null
  }

  // MARK: Approve again

  private var relinkJob: Job? = null

  /**
   * Approve again in your browser, where this phone can't approve: its approval key (made anew when the old one was turned off)
   * takes the place of the one KIFF holds once the person approves it in their browser. No sign-out: the session, its alerts and
   * its list stay. Run by the model, as [startApproval]; a tap while one is under way does nothing.
   */
  fun startRelink() {
    if (relinkJob?.isActive == true) return
    relinkJob = scope.launch { relink() }
  }

  /** Stops waiting for the browser. KIFF lets the code expire, and a new Approve again cancels it. */
  fun cancelRelink() {
    relinkJob?.cancel()
    relinkJob = null
    _state.update { it.copy(relink = null, relinkProblem = null) }
  }

  suspend fun relink() {
    if (_state.value.mode != Mode.kiff || !_state.value.approvalKeyLost) return
    val generation = accountGeneration
    _state.update { it.copy(relink = null, relinkProblem = null) }
    try {
      val key = signer.approvalPublicKeyDER
      // Never the screen lock alone: without a fingerprint there's no key to approve with, and no browser opens.
      if (key.isEmpty()) throw SignerException(DeviceSigner.NO_FINGERPRINT)
      val start = try {
        kiff.startRelink(key, signer.publicKeyDER, { built -> signer.signApproval(RELINK_REASON, built) }) { signer.signConfirmed(it) }
      } catch (e: KiffError.Server) {
        // A KIFF without re-linking: Sign in again, as before.
        if (e.status != 404) throw e
        if (generation == accountGeneration) _state.update { it.copy(relinkUnavailable = true) }
        return
      }
      if (generation != accountGeneration) return
      _state.update { it.copy(relink = Relink(start.userCode, start.verificationUriComplete)) }
      val held = untilApproved(start) { kiff.pollRelink(start.deviceCode) }
      if (generation != accountGeneration) return
      // KIFF's fingerprint says which key it holds now; a fingerprint added while the browser waited turned this one off.
      if (!KiffClient.sameKey(held, key) || !signer.approvalKeyUsable()) {
        _state.update { it.copy(relink = null, relinkProblem = RELINK_DIDNT_TAKE) }
        return
      }
      secrets.save(KiffClient.fingerprint(key), APPROVAL_KEYED)
      useApprovalKey()
      _state.update { it.copy(relink = null, relinkProblem = null) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(relink = null, relinkProblem = relinkFailure(e)) }
    }
  }

  /** Why Approve again didn't go through, in words the owner can act on. */
  private fun relinkFailure(e: Exception): String = when {
    e is KiffError.Expired -> Words.SignIn.Relink.codeExpired
    e is KiffError.Server && e.message == "access_denied" -> Words.SignIn.Relink.notApprovedInBrowser
    e is KiffError.Server && e.message == "relink_in_progress" -> Words.SignIn.Relink.finishingLast
    e is ApprovalKeyRenewed -> Words.SignIn.Relink.fingerprintsChanged
    e is SignerException -> e.message ?: RELINK_FAILED
    e is IOException -> Words.SignIn.Relink.noConnection
    else -> RELINK_FAILED
  }

  /**
   * Sign out of KIFF, and Sign in again after this phone lost its approval key: the session ends at KIFF first, and its
   * keys with it, so a sign-in that should be over never stays listed in Devices, able to approve. Only then is the phone
   * signed out; a new sign-in, approved in the browser, registers the phone's keys as a new device.
   *
   * False when KIFF didn't end the session: the phone stays signed in, never showing signed out while KIFF still accepts
   * the session, says so, and keeps trying ([SIGN_OUT_RETRY_SECONDS]) until KIFF ends it.
   *
   * This phone's alerts are taken back first, while the session still holds (contracts/flows/sign-out.json). When they can't
   * be, KIFF isn't asked: sign-out stops and [alertsStillOn] says why, for Try again or Sign out anyway ([anyway], which asks KIFF
   * whatever the alerts), so a phone is never signed out still getting the account's alerts without the person knowing.
   */
  suspend fun signOutAtKiff(anyway: Boolean = false): Boolean {
    if (_state.value.mode != Mode.kiff) {
      // The sample has nothing at KIFF: it's cleared.
      signOut()
      return true
    }
    // One sign-out at a time: a second tap while one takes the alerts back or asks KIFF does nothing.
    if (signingOut) return false
    signingOut = true
    try {
      return signOutOnce(anyway)
    } finally {
      signingOut = false
    }
  }

  /** A sign-out in progress ([signOutAtKiff]), from its first take-back to KIFF's answer. */
  private var signingOut = false

  private suspend fun signOutOnce(anyway: Boolean): Boolean {
    signOutRetry?.cancel()
    signOutRetry = null
    _alertsStillOn.value = null
    _state.update { it.copy(signOutError = null) }
    val generation = accountGeneration
    val tookBack = !anyway && registeredToken() != null
    if (!anyway) takeBackAlerts()?.let { why ->
      if (generation == accountGeneration) _alertsStillOn.value = why
      return false
    }
    if (generation != accountGeneration) return false
    if (endSessionAtKiff(reRegister = tookBack)) {
      signOut(tellKiff = false)
      return true
    }
    _state.update { it.copy(signOutError = NOT_SIGNED_OUT) }
    signOutRetry = (followScope ?: viewModelScope).launch {
      var attempt = 0
      while (generation == accountGeneration) {
        delay(SIGN_OUT_RETRY_SECONDS[minOf(attempt++, SIGN_OUT_RETRY_SECONDS.lastIndex)] * 1000)
        if (generation != accountGeneration) return@launch
        // Each try takes the alerts back first (they came back when KIFF didn't answer), unless the person chose anyway. When
        // they can't be, the trying stops and the person is asked, as on the first try; another account by then, it just stops.
        if (!anyway) {
          val why = takeBackAlerts()
          if (generation != accountGeneration) return@launch
          if (why != null) {
            signOutRetry = null
            _state.update { it.copy(signOutError = null) }
            _alertsStillOn.value = why
            return@launch
          }
        }
        if (endSessionAtKiff(reRegister = tookBack)) {
          if (generation != accountGeneration) return@launch
          signOutRetry = null
          signOut(tellKiff = false)
          return@launch
        }
      }
    }
    return false
  }

  /** The sign-out still trying to reach KIFF, if one is. */
  private var signOutRetry: Job? = null

  /**
   * Why sign-out stopped before KIFF: this phone's alerts couldn't be taken back. Set, the screen asks Try again, Sign out
   * anyway or Cancel ([signOutAtKiff]); null otherwise. Kept apart from [AppState] (its size limit).
   */
  private val _alertsStillOn = MutableStateFlow<String?>(null)
  val alertsStillOn: StateFlow<String?> = _alertsStillOn

  /** Cancel on the alerts-still-on question: the phone stays signed in, as it is. */
  fun keepSignedIn() { _alertsStillOn.value = null }

  /**
   * Takes this phone's alerts back from tafs cloud, tried again twice (after 1 s, then 2 s) as iOS does: null once they're
   * taken back, or when this phone has none registered; otherwise why they couldn't be.
   */
  private suspend fun takeBackAlerts(): String? {
    val token = registeredToken() ?: return null
    var why = ""
    for (attempt in 0 until 3) {
      if (attempt > 0) delay(attempt * 1000L)
      try {
        cloud.unregisterPush(token)
        return null
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        why = ErrorWords.of(e)
      }
    }
    return why
  }

  /**
   * Asks KIFF to end this session. True once it has, or had already; false when it couldn't be told. This phone's alerts
   * were taken back just before ([takeBackAlerts]), while the session could still say so; if KIFF didn't end it, alerts
   * taken back ([reRegister]) are registered again at once, so a phone still signed in never goes without its alerts.
   */
  private suspend fun endSessionAtKiff(reRegister: Boolean): Boolean {
    val ended = try {
      kiff.signOut()
      true
    } catch (e: CancellationException) {
      throw e
    } catch (_: KiffError.Unauthorized) {
      // KIFF ended it already.
      true
    } catch (_: Exception) {
      false
    }
    // KIFF didn't end it: the phone is still signed in, so alerts taken back for it come back at once.
    if (!ended && reRegister) syncPush()
    return ended
  }

  /** Signs out of KIFF, or clears the sample: nothing of either stays on the phone. */
  suspend fun signOut(tellKiff: Boolean = true) {
    // A question about this session's alerts goes with it.
    _alertsStillOn.value = null
    // Signing out ends a drive at once (docs/drive.md, "When a drive ends").
    drive.stop("signed_out")
    // And a voice call (docs/voice.md, "The end").
    voice.signedOut()
    // This phone stops getting the account's alerts, while the session can still say so.
    if (tellKiff && _state.value.mode == Mode.kiff) registeredToken()?.let { token -> runCatching { cloud.unregisterPush(token) } }
    if (tellKiff && _state.value.mode == Mode.kiff) runCatching { kiff.signOut() }
    // Remembered for this account only: signing in to it again turns this phone's alerts back on, as they were.
    kiffTenant?.let { tenant ->
      if (alertsWanted()) secrets.save(tenant, ALERTS_WERE_ON) else if (secrets.load(ALERTS_WERE_ON) == tenant) secrets.delete(ALERTS_WERE_ON)
    }
    secrets.delete(ALERTS_ON)
    secrets.delete(HANDOFF)
    secrets.delete(BACKGROUND_PUSH)
    secrets.delete(WATCH_SERVED)
    secrets.delete(TOKEN)
    secrets.delete(TENANT)
    secrets.delete(KEYED)
    secrets.delete(APPROVAL_KEYED)
    // The watch forgets this account too, now or when it's next in reach.
    val mark = secrets.load(WATCH_MARK)
    secrets.delete(WATCH_MARK)
    runCatching { watchSignedOut?.invoke(mark) }
    // Nothing of the account stays in the shade either: a held call's alert names its taf and what it asks.
    runCatching { push.clearShown() }
    forgetApprovalKey()
    kiff.token = null
    // KIFF ends this session's approval window at sign-out.
    kiff.window = null
    windowClosing?.cancel()
    cloud.token = null
    kiff.tenant = null
    kiffTenant = null
    unheldConnectorKey = null
    accountGeneration += 1
    coachToolsReadAgain = false
    _welcome.value = Welcome.Unread
    forgetFirstYes()
    _refusals.value = emptyList()
    _phoneLines.value = emptyList()
    // What waited for the internet was the account's that wrote it: it goes with it, never sent for another.
    _waiting.value = emptyList()
    _briefRead.value = false
    _askOutcome.value = null
    _needsYouOrder.value = emptyList()
    // What this phone looked for, and a new sign-in's list left open, are the account's that's gone.
    forgetLookedFor()
    _reconnects.value = emptyList()
    _ranOut.value = emptyList()
    _ranOutErrors.value = emptyMap()
    _asks.value = emptyList()
    _asksUnread.value = false
    _askUnchecked.value = emptySet()
    _askWhy.value = emptyMap()
    _repliesWaiting.value = emptyList()
    talksFirstServed = false; _coachTalksFirst.value = false
    _chatResults.value = emptyMap()
    _tafItems.value = emptyMap()
    _cardsInForce.value = emptyMap()
    _dataExport.value = null
    _dataExportWhy.value = null
    _kindPicks.value = emptyMap()
    _haltWords.value = bot.tafs.app.kiff.HaltAllWords()
    _pickedFiles.value = PickedFilesState()
    _kindPreviews.value = emptyMap()
    _handling.value = emptyMap()
    _handlingCounts.value = emptyMap()
    _handlingPages.value = emptyMap()
    _runEnded.value = emptyMap()
    _reaskCards.value = emptyMap()
    reaskAsks.clear()
    welcomeDecision?.cancel()
    welcomeDecision = null
    // A tap install still on screen is answered Cancel: nothing of it stays after sign-out.
    answerTapInstall(false)
    eventReceipts.clear()
    forgetPlanqueDevice()
    relinkJob?.cancel()
    // A card or sheet followed for the last account is never read for the next: its follower ends now, not at its next tick.
    cardsFollow?.cancel()
    cardsFollow = null
    listFollow?.cancel()
    listFollow = null
    decided.clear()
    followers.values.forEach { it.cancel() }
    followers.clear()
    resumedRuns.clear()
    retrying?.cancel()
    retrying = null
    retries = 0
    // A purchase Play reports from now on waits for the next sign-in, and goes to that account.
    purchasesListening?.cancel()
    purchasesListening = null
    purchases.record = null
    purchases.recorded = null
    store?.clear()
    AccountTime.use(null)
    _state.value = AppState(mode = Mode.signedOut, ready = true)
    _heldUnread.value = 0
    _planAndReady.value = PlanAndReady()
    _purchaseConfirm.value = null
    // Nothing the person attached and opened stays on the phone after them, nor their export of their chats, nor a copy of a
    // delivered file they shared from Files (beside it, `kept-files`: Files' "no copy kept" holds for the phone too).
    openedFiles.deleteRecursively()
    // Nor the bytes of a file that didn't go up, kept for its Try again.
    fileBytes.clear()
    openedFiles.parentFile?.let { cache ->
      java.io.File(cache, "exports").deleteRecursively()
      java.io.File(cache, KEPT_FILES).deleteRecursively()
    }
  }

  // MARK: Sample mode

  /**
   * The sample's "Sign in with KIFF": the sample ends and the welcome shows, where the person ticks the terms and Continue signs
   * in inside tafs ([signInInApp]). The welcome is the one way to sign in, so no sign-in starts without a ticked terms version.
   */
  suspend fun signInFromSample() {
    if (_state.value.mode == Mode.sample) signOut(tellKiff = false)
  }


  /** The saved sample, else five tafs and a morning of work. Pulling to refresh plays the next round. */
  fun startSample() {
    // The sample never reads KIFF: no count of an account's unread held calls carries into it.
    _heldUnread.value = 0
    val saved = store?.load()
    if (saved != null) {
      _planAndReady.value = PlanAndReady()
      _purchaseConfirm.value = null
      _state.value = AppState(mode = Mode.sample, ready = true, tafs = saved.tafs, held = saved.held, record = saved.record,
        scriptPosition = saved.scriptPosition, templateOf = saved.templateOf, briefLabel = _state.value.briefLabel)
      showSampleBrief()
      return
    }
    _state.update { it.copy(mode = Mode.sample, ready = true) }
    loadSample()
    save()
    showSampleBrief()
  }

  private fun loadSample() {
    if (_state.value.tafs.isNotEmpty()) return
    for (key in listOf("leads", "deploys", "access", "parcels", "support")) {
      TafTemplates.template(key)?.let { t ->
        val taf = create(TafDraft(t.name, t.job, t.tools, t.rules, t.key))
        if (t.countedEarlier.isNotEmpty()) update(taf.copy(counted = taf.counted + t.countedEarlier))
      }
    }
    // Two rounds: a few actions within the Cards, and two held for the owner.
    playNextDemoActions()
    playNextDemoActions()
    _state.value.let { s -> s.tafs.firstOrNull { s.templateOf[it.id] == "support" } }?.let { support ->
      val question = Words.Sample.Chat.question
      say(support.id, ChatMessage.From.taf, Chat.hello(support))
      say(support.id, ChatMessage.From.owner, question)
      say(support.id, ChatMessage.From.taf, sampleReply(question, support.id))
    }
  }

  /** The owner's name on a Card they issue. A new taf starts in Coach, signed in; the sample's tafs are its own. */
  val issuer: String get() = ownerName

  private fun create(draft: TafDraft): Taf {
    val s = _state.value
    val taf = Taf(
      name = draft.name, job = draft.job, tools = draft.tools, colorIndex = s.tafs.size,
      card = Card(rules = draft.rules, issuedBy = ownerName, expires = threeMonthsOn(clock())),
      state = TafState.working, now = Words.Taf.Now.starting,
    )
    _state.update {
      it.copy(
        tafs = listOf(taf) + it.tafs,
        templateOf = if (draft.templateKey != null) it.templateOf + (taf.id to draft.templateKey) else it.templateOf,
        record = listOf(entry(taf.id, RecordEntry.Kind.started, Words.Record.started(taf = taf.name), Words.Record.cardIssuedBy(owner = ownerName))) + it.record,
      )
    }
    save()
    return taf
  }

  // MARK: Pausing and stopping

  /** Pauses a working sample taf, or sets a paused one back to work. */
  fun togglePause(tafId: String) {
    val taf = _state.value.taf(tafId) ?: return
    if (taf.state == TafState.revoked) return
    val paused = taf.state != TafState.paused
    update(taf.copy(state = if (paused) TafState.paused else TafState.working, now = if (paused) Words.Taf.Now.pausedByYou else Words.Taf.Now.backToWork))
    save()
  }

  /**
   * Revokes a taf's Card: no new action goes through, and what waited on the owner is refused. Signed in, KIFF revokes
   * each of its Cards first; the taf shows stopped only once KIFF has.
   */
  fun revoke(tafId: String) {
    if (_state.value.mode == Mode.kiff) viewModelScope.launch { revokeCards(tafId) } else revoked(tafId)
  }

  /** Revokes the taf's Cards in KIFF. False when KIFF didn't, and it says so; nothing is shown stopped then. */
  suspend fun revokeCards(tafId: String): Boolean {
    val taf = _state.value.taf(tafId) ?: return false
    val generation = accountGeneration
    try {
      taf.kiffCardIds.forEach { kiff.revoke(it) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) fail(Words.Card.revokeFailed(why = ErrorWords.of(e)))
      return false
    }
    if (generation != accountGeneration) return false
    revoked(tafId)
    return true
  }

  private fun revoked(tafId: String) {
    val taf = _state.value.taf(tafId) ?: return
    val dropped = _state.value.heldCalls(tafId)
    update(taf.copy(card = taf.card.copy(revoked = true), state = TafState.revoked, now = Words.Taf.Now.cardRevoked))
    _state.update { s -> s.copy(held = s.held.filterNot { it.tafId == tafId }) }
    val detail = if (dropped.isEmpty()) Words.Record.Revoked.noNewAction else Words.Record.Revoked.refusedWaiting(count = dropped.size)
    log(tafId, RecordEntry.Kind.revoked, Words.Record.Revoked.title(taf = taf.name), detail)
    save()
  }

  // MARK: Coach's conversations (kiff/tafs#73, #82, #97, #107)

  /** A new Coach conversation: an empty chat, and the next message starts it. */
  fun newCoachChat() {
    leaveCoachChat()
    _state.update { s ->
      s.copy(
        coachChat = null, coachFresh = true, coachImproving = null, coachContext = null, coachComponents = emptyList(), coachDrives = emptyList(), coachLines = emptyList(),
        chats = s.chats - COACH_CHAT, chatSent = s.chatSent - COACH_CHAT, chatAwaiting = s.chatAwaiting - COACH_CHAT,
        chatEnded = s.chatEnded - COACH_CHAT, chatLive = s.chatLive - COACH_CHAT, chatWorking = s.chatWorking - COACH_CHAT, chatSteering = s.chatSteering - COACH_CHAT,
        chatErrors = s.chatErrors - COACH_CHAT, coachAnsweredCard = null,
      )
    }
  }

  /**
   * A recipe handed to Coach from Home: a new conversation with the recipe's words in the message box, for the person to edit
   * and send, as a recipe tap in Coach does. Nothing is sent.
   */
  fun handRecipeToCoach(recipe: bot.tafs.app.kiff.Recipe) {
    if (_state.value.mode != Mode.kiff || !_state.value.mayUseCoach) return
    newCoachChat()
    setDraft(COACH_CHAT, recipe.say)
    _state.update { it.copy(coachRequested = true) }
  }

  /**
   * The first taf to try's Set it up with Coach (first run v2): a new conversation with tafs cloud's words for it in the message
   * box, for the person to edit and send, as a recipe handed to Coach. Nothing is sent.
   */
  fun handFirstTafToCoach(say: String) = openCoachWith(say)

  /**
   * Connected apps' Ask Coach: a new Coach conversation, with "Help me connect {app} for a taf." written in the box for the
   * person to edit and send when it's asked about one app, nothing sent; with none, empty, as before.
   */
  fun askCoachToConnect(app: String?) {
    val name = app?.trim().orEmpty()
    if (name.isEmpty()) newCoachChat() else openCoachWith(Words.Connect.Apps.askCoachFirstMessage(name))
  }

  /** "Say it in your own words": a new Coach conversation, empty, to build a taf with the person. */
  fun openCoachEmpty() {
    if (_state.value.mode != Mode.kiff || !_state.value.mayUseCoach) return
    newCoachChat()
    _state.update { it.copy(coachRequested = true) }
  }

  /** The conversation on screen is left: this phone stops following it, and work it accepted goes on at tafs cloud. */
  private fun leaveCoachChat() {
    // A new conversation left with its first message on its way keeps its box apart, under the send's own key, until tafs cloud
    // names it (boxNamed): the next new conversation, nameless too, opens empty, and nothing typed in the first is lost.
    val leaving = _state.value
    if (leaving.coachFresh && COACH_CHAT in leaving.chatSending) {
      _state.update { it.moveBox(it.chatKey(COACH_CHAT), sendingKey(coachGeneration)) }
    }
    coachGeneration++
    followers.remove(COACH_CHAT)?.cancel()
    // A send to the conversation left may still be on its way: the new one can be written in at once.
    _state.update { it.copy(chatSending = it.chatSending - COACH_CHAT) }
  }

  /** The box a new conversation left with its first message on its way waits under (leaveCoachChat). */
  private fun sendingKey(token: Int) = "$COACH_CHAT@sending:$token"

  /** tafs cloud named a new conversation the person left before its answer: its box goes to that session's key. */
  private fun boxNamed(token: Int, session: String) {
    _state.update { it.moveBox(sendingKey(token), "$COACH_CHAT@chat:$session") }
  }

  /** A stream left unread names its session first: read that much, in the same account, and name the box. */
  private fun namedByStream(events: kotlinx.coroutines.flow.Flow<StreamEvent>?, token: Int, account: Int) {
    if (events == null || _state.value.drafts[sendingKey(token)] == null && _state.value.chatFiles[sendingKey(token)] == null) return
    scope.launch {
      val named = runCatching { events.firstOrNull { it is StreamEvent.Session } as? StreamEvent.Session }.getOrNull() ?: return@launch
      if (account == accountGeneration) boxNamed(token, named.session)
    }
  }

  /** A new Coach conversation on one taf, to improve it: its first message goes to the improve route. */
  fun improveTaf(tafId: String) {
    newCoachChat()
    _state.update { it.copy(coachContext = tafId) }
    if (_state.value.taf(tafId)?.cloudId != null) _state.update { it.copy(coachImproving = tafId) }
  }

  /**
   * Opens Coach from the bar. On a taf's page, for whoever may ask Coach about it, it's that taf's conversation: the one already
   * open about it, else a new one.
   * Elsewhere, the conversation open as it was.
   */
  fun openCoachOn(tafId: String?) {
    // Coach on the taf only for whoever may ask about it (it manages it): anyone else gets Coach as it is, never Improve <taf>.
    if (tafId != null && _state.value.mayAskCoachAbout(tafId) && _state.value.coachContext != tafId) improveTaf(tafId)
  }

  /** Improves a taf from wherever its hold is ("Change the limit in Coach mode"): Coach opens on a new conversation about it. */
  fun improveInCoach(tafId: String) {
    improveTaf(tafId)
    _state.update { it.copy(coachRequested = true) }
  }

  /**
   * A delivery still not made, asked about in Coach: a new conversation about the taf, with tafs cloud's words for it in the
   * message box, for the owner to edit and send. Nothing is sent.
   */
  fun askCoachAbout(tafId: String, words: String) {
    improveInCoach(tafId)
    setDraft(COACH_CHAT, words)
  }

  /** The tab screen opened Coach. */
  fun coachOpened() = _state.update { it.copy(coachRequested = false) }

  /** Coach shown or hidden, for the badge (`needsYouBadge`). */
  fun coachShown(shown: Boolean) = _state.update {
    if (it.coachShown == shown) it else it.copy(coachShown = shown, setAsideNote = if (shown) null else it.setAsideNote)
  }

  /**
   * "Finish setting up" on another agent whose setup stopped partway (docs/tafs.md): Coach opens on the chat where it stopped.
   * Reading that chat is what makes the taf, at tafs cloud; the next Home read lists it as a taf.
   */
  suspend fun finishSetup(finish: bot.tafs.app.kiff.HomeFinish) {
    if (_state.value.mode != Mode.kiff || !_state.value.mayUseCoach || finish.session.isBlank()) return
    _state.update { it.copy(coachRequested = true) }
    openCoachChat(finish.session)
  }

  /**
   * Sets a waiting Coach chat aside, or all of them with null (docs/api.md, Coach waiting): tafs cloud answers "not now", never an
   * approval. The row goes once tafs cloud says so, and Home is read again for its count. A failure says why and keeps the row.
   */
  suspend fun setAsideCoach(session: String?): Boolean {
    if (_state.value.mode != Mode.kiff) return false
    val sessions = session?.let { setOf(it) } ?: _state.value.coachWaiting.map { it.session }.toSet()
    if (sessions.isEmpty()) return false
    val gen = accountGeneration
    // One call at a time per chat: a swipe asks more than once in one gesture (Android 86 sent 11 in 3 s).
    var started = false
    _state.update { s -> if (sessions.any { it in s.settingAside }) { started = false; s } else { started = true; s.copy(settingAside = s.settingAside + sessions) } }
    if (!started) return false
    return try {
      val done = cloud.setAsideCoach(session, coachReadProof())
      if (gen == accountGeneration) {
        _state.update { s -> s.copy(coachWaiting = s.coachWaiting.filterNot { it.session in done.setAside }, setAsideNote = done.words?.done?.takeIf { it.isNotBlank() }) }
        // Coach no longer shows a chat that was set aside: its next message would go on in the ended session (an audit wrote a
        // new job there, and Needs you named it after the old one). A new conversation instead.
        if (_state.value.coachChat in done.setAside) newCoachChat()
        bot.tafs.app.design.Haptics.success()
      }
      refresh()
      true
    } catch (e: CancellationException) { throw e
    } catch (e: Exception) {
      if (gen == accountGeneration) { bot.tafs.app.design.Haptics.warning(); fail(ErrorWords.of(e)) }
      false
    } finally {
      _state.update { it.copy(settingAside = it.settingAside - sessions) }
    }
  }

  fun startSetAsideCoach(session: String?) { scope.launch { setAsideCoach(session) } }

  /** A Coach chat waiting on its person, from Needs you (docs/api.md › Coach waiting): Coach opens on that chat. */
  suspend fun openWaitingCoach(waiting: bot.tafs.app.kiff.CoachWaiting) {
    if (_state.value.mode != Mode.kiff || !_state.value.mayUseCoach || waiting.session.isBlank()) return
    _state.update { it.copy(coachRequested = true) }
    openCoachChat(waiting.session)
    // The row may be stale (its chat answered or ended since): Home is read again, so it goes once tafs cloud says so.
    scope.launch { refresh() }
  }

  /**
   * Drops a taf being set up, for the person who started it (docs/api.md): the fingerprint first, then its Cards revoked in KIFF,
   * as before a removal, then tafs cloud asked, signed, and Home read again. A Card KIFF didn't revoke is said, and tafs cloud is
   * still asked: the agent has no taf key, so it can't act once the chat that drafted it ends. Nothing is decided here: whether
   * it's theirs to drop is tafs cloud's to prove. True once tafs cloud dropped it.
   */
  suspend fun discardSetup(agent: String): Boolean {
    val s = _state.value
    val taf = s.settingUp.firstOrNull { it.id == agent } ?: return false
    if (s.mode != Mode.kiff || taf.discard == null) return false
    val tenant = kiffTenant ?: return false
    val generation = accountGeneration
    val signature = try {
      cloud.discardSignature(agent, tenant) { built -> signer.signCritical(taf.discard.words.title) { built() } }
    } catch (e: SignerException) {
      // A closed prompt drops nothing, and says so; a finger not recognized, or no fingerprint set up, says why.
      fail(if (e is bot.tafs.app.signing.PromptClosed) Words.Setup.discardNotConfirmed else e.message ?: Words.Setup.discardNotConfirmed)
      return false
    }
    if (generation != accountGeneration) return false
    var cardsLeft = 0
    // Home's list, and any Card tafs cloud named when it last refused, so a Card confirmed since Home was read can't make every
    // retry fail the same way.
    for (cardId in (taf.kiffCardIds + discardNamed[agent].orEmpty()).distinct()) {
      if (generation != accountGeneration) return false
      try {
        kiff.revoke(cardId)
      } catch (e: CancellationException) {
        throw e
      } catch (_: Exception) {
        cardsLeft += 1
      }
    }
    if (generation != accountGeneration) return false
    try {
      cloud.discardSettingUp(agent, signature)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation != accountGeneration) return false
      // Cards tafs cloud found still in force: kept for the next tap, which revokes them too. The signature is taken once, so
      // there's no second ask here: the person's next Discard asks again, with its own fingerprint.
      if (e is CloudError && e.code == "cards_in_force" && e.cards.isNotEmpty()) discardNamed[agent] = e.cards
      fail(listOfNotNull(if (cardsLeft > 0) Words.Taf.Remove.cardsLeft(count = cardsLeft) else null, ErrorWords.of(e)).joinToString(" "))
      // Home read again after any refusal, so the next tap starts from what tafs cloud says now.
      refresh()
      return false
    }
    if (generation != accountGeneration) return false
    discardNamed.remove(agent)
    // Dropped: tafs cloud refuses while any Card is in force, so none is left, whatever a revoke said (one already revoked).
    refresh()
    return true
  }

  /** The Cards a refused Discard named, by agent, revoked on the next try (`discardSetup`). */
  private val discardNamed = mutableMapOf<String, List<String>>()

  /** Reopens one of Coach's conversations: it's shown alone, and messages go on in it. */
  suspend fun openCoachChat(session: String) {
    leaveCoachChat()
    _state.update { s ->
      s.copy(
        coachChat = session, coachFresh = false, coachImproving = null, coachContext = null,
        chatSent = s.chatSent - COACH_CHAT, chatEnded = s.chatEnded - COACH_CHAT, chatErrors = s.chatErrors - COACH_CHAT,
      )
    }
    readThread(COACH_CHAT)
  }

  /**
   * The chat a Coach message went into, as tafs cloud answered: a new one it started for a message to a chat that already handed a
   * taf over (docs/api.md) is the one shown from then on, with the message on its way and nothing of the finished chat; otherwise
   * as `settleCoachChat`.
   */
  private fun coachSession(session: String, new: Boolean) {
    val shown = _state.value.coachChat
    if (!new || shown == null || shown == session) { settleCoachChat(session); return }
    _state.update { s ->
      val sending = s.chatSent[COACH_CHAT].orEmpty()
      s.copy(
        coachChat = session, coachFresh = false, coachImproving = null, coachContext = null,
        coachComponents = emptyList(), coachDrives = emptyList(), coachLines = emptyList(),
        chats = s.chats + (COACH_CHAT to s.chats[COACH_CHAT].orEmpty().filter { it in sending }),
        chatEnded = s.chatEnded - COACH_CHAT,
      // The person opened nothing: tafs cloud moved their message to a new chat, and what they typed meanwhile goes with it.
      ).boxFollows(s)
    }
  }

  /** The conversation a message went into is the one shown from then on, once a new one is started. */
  private fun settleCoachChat(session: String) {
    // The same conversation, now named: what's in its box follows it to the session's key.
    _state.update { if (it.coachFresh) it.copy(coachChat = session, coachFresh = false, coachImproving = null).boxFollows(it) else it }
  }

  /** Reads Coach's past conversations, for the list to reopen. */
  suspend fun loadCoachChats() {
    val cloudId = _state.value.coachCloudId ?: return
    val generation = accountGeneration
    val read = attempt { cloud.chatsRead(cloudId) } ?: return
    if (generation == accountGeneration) _state.update { it.copy(coachChats = read.chats, coachDeleteWords = read.delete ?: it.coachDeleteWords) }
  }

  /** Reads the conversations the owner archived, under Archived. */
  suspend fun loadArchivedCoachChats() {
    val cloudId = _state.value.coachCloudId ?: return
    val generation = accountGeneration
    val read = attempt { cloud.archivedChatsRead(cloudId) } ?: return
    if (generation == accountGeneration) _state.update { it.copy(coachArchived = read.chats, coachDeleteWords = read.delete ?: it.coachDeleteWords) }
  }

  /**
   * Archives one of Coach's conversations: it leaves the list and the thread, on every device. The one shown gives way to a
   * new conversation. False, saying why, when tafs cloud didn't take it.
   */
  suspend fun archiveCoachChat(session: String): Boolean {
    val cloudId = _state.value.coachCloudId ?: return false
    val generation = accountGeneration
    try {
      cloud.archiveChat(cloudId, session)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) fail(Words.Taf.notArchived(why = ErrorWords.of(e)))
      return false
    }
    if (generation != accountGeneration) return false
    val shown = _state.value.coachChat == session
    _state.update { s -> s.copy(coachChats = s.coachChats.filterNot { it.session == session }) }
    if (shown) newCoachChat()
    return true
  }

  /** Puts an archived conversation back in the list. False, saying why, when tafs cloud didn't take it. */
  suspend fun unarchiveCoachChat(session: String): Boolean {
    val cloudId = _state.value.coachCloudId ?: return false
    val generation = accountGeneration
    try {
      cloud.unarchiveChat(cloudId, session)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) fail(Words.Taf.notPutBack(why = ErrorWords.of(e)))
      return false
    }
    if (generation != accountGeneration) return false
    _state.update { s -> s.copy(coachArchived = s.coachArchived.filterNot { it.session == session }) }
    loadCoachChats()
    return true
  }

  /**
   * Deletes one of Coach's conversations for good, after the person confirmed it: it leaves both lists, and the one shown gives way
   * to a new conversation, so the watch's copy of it is emptied too. tafs cloud decides whose it is: one it doesn't have (404:
   * already gone, or never this person's) leaves the lists quietly. One still working or waiting on a card (409) stays, with the
   * refusal's own words (its `error`). Any other failure keeps it, with the words the last chats-list read brought, so
   * they're on hand with no network. The app's English stand-ins ([DeleteChatWords]) only where tafs cloud sent none.
   */
  suspend fun deleteCoachChat(session: String): Boolean {
    val cloudId = _state.value.coachCloudId ?: return false
    val generation = accountGeneration
    try {
      cloud.deleteChat(cloudId, session)
    } catch (e: CancellationException) {
      throw e
    } catch (e: CloudError) {
      if (generation != accountGeneration) return false
      when (e.status) {
        404 -> {}
        409 -> { fail(e.field("error") ?: DeleteChatWords.BUSY); return false }
        else -> { fail(DeleteChatWords.of(_state.value.coachDeleteWords).failed); return false }
      }
    } catch (e: Exception) {
      if (generation == accountGeneration) fail(DeleteChatWords.of(_state.value.coachDeleteWords).failed)
      return false
    }
    if (generation != accountGeneration) return false
    val shown = _state.value.coachChat == session
    _state.update { s -> s.copy(coachChats = s.coachChats.filterNot { it.session == session }, coachArchived = s.coachArchived.filterNot { it.session == session }) }
    // A file opened from it keeps a copy here, which would outlive "deleted for good": it's only a cache, so all of it goes.
    openedFiles.deleteRecursively()
    if (shown) newCoachChat()
    return true
  }

  // MARK: Runs, pausing and removing a taf on tafs cloud

  /**
   * Runs a taf now, outside its schedule. The run's session; null when it didn't start, when a Run now for it is on its way,
   * or when its check found nothing new, which is no failure: no run, nothing said wrong.
   */
  suspend fun runNow(tafId: String): String? {
    val cloudId = _state.value.taf(tafId)?.cloudId ?: return null
    if (tafId in _state.value.runsInFlight) return null
    _state.update { it.copy(runsInFlight = it.runsInFlight + tafId, runNowQuiet = it.runNowQuiet - tafId) }
    val generation = accountGeneration
    try {
      val run = cloud.runNow(cloudId)
      if (generation != accountGeneration) return run.session
      run.words?.let { words -> _state.update { it.copy(runNowQuiet = it.runNowQuiet + (tafId to words)) } }
      loadReport(tafId)
      return run.session
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) fail(creditsRefusal(e) ?: Words.Taf.runNotStarted(why = ErrorWords.of(e)))
      return null
    } finally {
      _state.update { it.copy(runsInFlight = it.runsInFlight - tafId) }
    }
  }

  // MARK: A Card asked to take another currency (KIFF's card_unit exception)

  /**
   * Talks it over in Coach: a new conversation on the taf, with tafs cloud's proposal written in, not sent. It grants nothing;
   * only a changed Card, made and signed as any other, lets those calls through.
   */
  fun discussCardUnit(ask: bot.tafs.app.kiff.CardUnitException) {
    val taf = _state.value.tafs.firstOrNull { it.cloudId == ask.taf } ?: return
    if (_state.value.mode != Mode.kiff || !_state.value.mayUseCoach || !_state.value.manages(taf.id)) return
    improveTaf(taf.id)
    setDraft(COACH_CHAT, ask.coachText)
    _state.update { it.copy(coachRequested = true) }
  }

  /**
   * Dismisses it: KIFF's exception is read again, and only while it's still this taf's open currency request is its ordinary
   * refusal signed, against the version it has now.
   */
  suspend fun dismissCardUnit(ask: bot.tafs.app.kiff.CardUnitException) {
    val tenant = kiffTenant
    val taf = _state.value.tafs.firstOrNull { it.cloudId == ask.taf }
    if (_state.value.mode != Mode.kiff || tenant == null || taf == null || ask.id in _state.value.dismissingCardUnits) return
    val generation = accountGeneration
    _state.update { it.copy(dismissingCardUnits = it.dismissingCardUnits + ask.id) }
    try {
      val current = kiff.cardException(ask.id)
      if (generation != accountGeneration) return
      val version = current.accountingVersion
      if (current.kind != "card_unit" || current.status != "held" || _state.value.holder(current.subject)?.id != taf.id || version == null) {
        fail(Words.NeedsYou.CardUnit.changed)
        return
      }
      var signedAt = ""
      val signature = signer.sign(Words.NeedsYou.CardUnit.dismissPrompt(title = ask.title)) {
        signedAt = DateTimeFormatter.ISO_INSTANT.format(clock().truncatedTo(ChronoUnit.SECONDS))
        KiffClient.answerMessage(tenant, current.id, Answer.Refuse.kiffName, null, null, version, signedAt)
      }
      if (generation != accountGeneration) return
      kiff.reject(current.id, null, KiffClient.AnswerSignature(signedAt, signature))
      if (generation != accountGeneration) return
      // Gone at once wherever it shows, Activity's cached pages included, and kept out of any read already on its way.
      _state.update { st ->
        st.copy(
          dismissedCardUnits = st.dismissedCardUnits + current.id,
          cardUnitExceptions = st.cardUnitExceptions.filterNot { it.id == current.id },
          activityPages = st.activityPages.mapValues { (_, c) -> c.copy(pages = c.pages.map { p -> p.copy(cardUnitExceptions = p.cardUnitExceptions.filterNot { it.id == current.id }) }) },
          tafSetups = st.tafSetups.mapValues { (_, v) -> v.copy(cardUnitExceptions = v.cardUnitExceptions.filterNot { it.id == current.id }) },
        )
      }
      refresh()
      loadTafSetup(taf.id)
    } catch (e: SignerException) {
      // The request stays in Needs you, so a closed prompt says it's kept, as Refuse does.
      if (generation == accountGeneration) {
        fail(notSigned(e, Words.NeedsYou.CardUnit.notDismissedUnconfirmed, closed = Words.Approval.cancelledNothingApprovedRequestKept))
      }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) fail(Words.NeedsYou.CardUnit.notDismissed(why = AnswerRefusals.answerRefusedWords(e)))
    } finally {
      if (generation == accountGeneration) _state.update { it.copy(dismissingCardUnits = it.dismissingCardUnits - ask.id) }
    }
  }

  /**
   * Answers a step a taf handed its owner: [done] says the owner did it, else they skip it. The phone reads the hand-off from KIFF
   * for its version, signs KIFF's `kiff.handoff.v1` with its signing key behind the screen lock, and sends it to KIFF, which tells
   * the taf's run. Answering grants nothing: the step stays one the taf may never take. The app decides nothing about the step.
   */
  suspend fun answerYourStep(step: bot.tafs.app.kiff.YourStep, done: Boolean) {
    val tenant = kiffTenant
    if (_state.value.mode != Mode.kiff || tenant == null || step.handoff in _state.value.answeringSteps) return
    val generation = accountGeneration
    val answer = if (done) "done" else "skipped"
    _state.update { it.copy(answeringSteps = it.answeringSteps + step.handoff) }
    try {
      val current = kiff.handoff(step.handoff)
      if (generation != accountGeneration) return
      if (current.status.isNotEmpty() && current.status != "waiting") {
        fail(Words.NeedsYou.YourStep.ended)
        drop(step.handoff)
        return
      }
      var signedAt = ""
      // The prompt is tafs cloud's words for the answer and the step: "Done · Approve the transfer to Acme in Qonto".
      val prompt = listOf(if (done) step.words.done else step.words.skip, step.what).filter { it.isNotBlank() }.joinToString(" · ")
      val signature = signer.sign(prompt) {
        signedAt = DateTimeFormatter.ISO_INSTANT.format(clock().truncatedTo(ChronoUnit.SECONDS))
        KiffClient.handoffMessage(tenant, current.id, answer, current.version, signedAt)
      }
      if (generation != accountGeneration) return
      kiff.answerHandoff(current.id, answer, KiffClient.AnswerSignature(signedAt, signature))
      if (generation != accountGeneration) return
      drop(current.id)
      refresh()
      // Done on Needs you: back to the chat that asked, when tafs cloud named it. Skip stays.
      val taf = step.taf?.id.orEmpty()
      if (done && taf.isNotEmpty() && step.session.isNotEmpty() && generation == accountGeneration) {
        goBack(bot.tafs.app.kiff.AskingChat(taf, step.session))
      }
    } catch (e: SignerException) {
      // The step is still waiting, so a closed prompt says the request is kept, as Refuse does.
      if (generation == accountGeneration) {
        fail(notSigned(e, Words.NeedsYou.YourStep.notAnsweredUnconfirmed, closed = Words.Approval.cancelledNothingApprovedRequestKept))
      }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) fail(Words.NeedsYou.YourStep.notAnswered(why = AnswerRefusals.answerRefusedWords(e)))
    } finally {
      if (generation == accountGeneration) _state.update { it.copy(answeringSteps = it.answeringSteps - step.handoff) }
    }
  }

  /** Takes an answered or ended step off Needs you at once, and out of a Home read already on its way. */
  private fun drop(handoff: String) {
    _state.update { it.copy(answeredSteps = it.answeredSteps + handoff, yourSteps = it.yourSteps.filterNot { s -> s.handoff == handoff }) }
  }

  /** Reads the taf's latest run and, once it has stopped, its report. */
  /** Keeps what the owner wrote in a chat and hasn't sent; an empty one is dropped. */
  fun setDraft(tafId: String, text: String) {
    _state.update { val key = it.chatKey(tafId); it.copy(drafts = if (text.isEmpty()) it.drafts - key else it.drafts + (key to text)) }
  }

  /** Reads where the taf's work stands, from tafs cloud (docs/reliability.md): its requests and skipped firings, in its words. */
  suspend fun loadWork(tafId: String) {
    val cloudId = _state.value.taf(tafId)?.cloudId ?: return
    if (_state.value.mode != Mode.kiff) return
    val generation = shownGeneration()
    val work = try {
      cloud.work(cloudId)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == shownGeneration()) _state.update { it.copy(workErrors = it.workErrors + (tafId to Words.Work.notRead(why = ErrorWords.of(e)))) }
      return
    }
    if (generation == shownGeneration()) _state.update { it.copy(works = it.works + (tafId to work), workErrors = it.workErrors - tafId) }
  }

  /**
   * Reads what a taf may do by its Cards in force, for its Card tab. One that can't be read now leaves the lines drawn before and
   * takes what was left of each limit away, since that's no longer known; with none before, the tab is as it was without them.
   */
  suspend fun loadCardInForce(tafId: String) {
    val taf = _state.value.taf(tafId)?.takeIf { it.cloudId != null } ?: return
    if (_state.value.mode != Mode.kiff) return
    val generation = shownGeneration()
    val read = try {
      kiff.cardInForce(taf.id)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      // What was read before stays, its use unknown; with nothing read before, the tab says it couldn't read it, never the
      // Cards drawn as if KIFF had nothing to say.
      if (tafId in _cardsInForce.value) _cardsInForce.value[tafId]?.copy(left = emptyList()) else bot.tafs.app.kiff.CardInForce(failed = true)
    }
    if (generation == shownGeneration()) _cardsInForce.update { it + (tafId to read) }
  }

  /**
   * Reads a taf's items: the first page again, or with [more] the next. One read at a time: a first page asked while More is on its
   * way is dropped, not queued; the More's answer still lands, and the next opening reads the first page again. A failure keeps
   * what's drawn, as on the other apps; More stays while tafs cloud names a next page.
   */
  suspend fun loadItems(tafId: String, more: Boolean = false) {
    val cloudId = _state.value.taf(tafId)?.cloudId ?: return
    if (_state.value.mode != Mode.kiff) return
    val kept = _tafItems.value[tafId] ?: TafItems()
    if (kept.loading) return
    val cursor = if (more) kept.next ?: return else null
    _tafItems.update { it + (tafId to kept.copy(loading = true)) }
    val generation = shownGeneration()
    val page = try {
      cloud.items(cloudId, cursor)
    } catch (e: CancellationException) {
      if (generation == shownGeneration()) _tafItems.update { all -> all[tafId]?.let { all + (tafId to it.copy(loading = false)) } ?: all }
      throw e
    } catch (e: Exception) {
      null
    }
    if (generation != shownGeneration()) return
    _tafItems.update { all ->
      val now = (all[tafId] ?: TafItems()).copy(loading = false)
      all + (tafId to if (page == null) now else now.copy(items = if (more) page.after(now.items) else page.items, next = page.next))
    }
  }

  /** An item's picture for its card ([TafsCloud.itemPicture]); none outside tafs cloud, where the item's words stand for it. */
  suspend fun itemPicture(src: String): ByteArray? = if (_state.value.mode == Mode.kiff) cloud.itemPicture(src) else null

  /**
   * Send again: a delivery given up on goes once more, by its place (`POST …/deliveries/{place}/send`): the door reply, or a place
   * of the taf's own by its key, which tafs cloud retries as the taf's task. It signs nothing. The work is read again after.
   */
  suspend fun sendAgain(tafId: String, run: String, place: String = "door_reply") {
    val cloudId = _state.value.taf(tafId)?.cloudId ?: return
    if (run in _state.value.sendingAgain) return
    _state.update { it.copy(sendingAgain = it.sendingAgain + run, workErrors = it.workErrors - tafId) }
    val generation = accountGeneration
    val failed = try {
      cloud.sendAgain(cloudId, run, place)
      null
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      Words.Work.notSentAgain(why = ErrorWords.of(e))
    } finally {
      if (generation == accountGeneration) _state.update { it.copy(sendingAgain = it.sendingAgain - run) }
    }
    if (generation != accountGeneration) return
    loadWork(tafId)
    // Said after the work is read again, so the read doesn't clear it.
    failed?.let { why -> _state.update { it.copy(workErrors = it.workErrors + (tafId to why)) } }
  }

  suspend fun loadReport(tafId: String) {
    val cloudId = _state.value.taf(tafId)?.cloudId ?: return
    val generation = accountGeneration
    val report = try {
      val runs = cloud.runs(cloudId)
      val latest = runs.firstOrNull { it.session != null }
      val session = latest?.session
      if (session == null) {
        RunReport(at = runs.firstOrNull()?.at, error = runs.firstOrNull()?.error)
      } else {
        val r = cloud.report(cloudId, session)
        // A run that started and stopped on an error keeps why: its report has no words, and Last result says the error.
        RunReport(session = session, at = latest.at, status = r.status, text = r.text, error = latest.error)
      }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      (_state.value.reports[tafId] ?: RunReport()).copy(error = Words.Report.runsNotLoaded(why = ErrorWords.of(e)))
    }
    if (generation == accountGeneration) _state.update { it.copy(reports = it.reports + (tafId to report)) }
  }

  /** Pauses or resumes its schedule on tafs cloud: no run starts while it's paused. Its Cards aren't touched; revoke one to stop its authority. */
  suspend fun setPaused(tafId: String, paused: Boolean) {
    val cloudId = _state.value.taf(tafId)?.cloudId ?: return
    val generation = accountGeneration
    val schedule = try {
      cloud.setPaused(cloudId, paused)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      // A refusal tafs cloud words itself (a taf that works from its chat has no schedule to pause) is said as it is; a 502 is a
      // pause that reached some of its starts, not all.
      val cloud = e as? bot.tafs.app.kiff.CloudError
      val said = cloud?.takeIf { it.status == 409 && it.words == null }?.message
        ?: cloud?.takeIf { it.status == 502 && paused }?.let { bot.tafs.app.model.SetupWords.NOT_EVERY_PAUSED }
      if (generation == accountGeneration) fail(said ?: if (paused) Words.Taf.Schedule.notPaused(why = ErrorWords.of(e)) else Words.Taf.Schedule.notResumed(why = ErrorWords.of(e)))
      return
    }
    if (generation != accountGeneration) return
    val taf = _state.value.taf(tafId) ?: return
    // The schedule's answer carries no words for the new time: the app's own format stands in until Home is read again.
    var updated = taf.copy(paused = schedule.paused, nextRun = schedule.nextRun, nextRunWords = null)
    if (taf.state != TafState.waiting && taf.state != TafState.revoked && taf.state != TafState.halted) {
      updated = updated.copy(
        state = if (schedule.paused) TafState.paused else TafState.working,
        now = if (schedule.paused) Words.Taf.Now.pausedByYou else schedule.nextRun?.let { Words.Taf.Now.nextRun(time = shortTime(it)) } ?: Words.Taf.Now.backToWork,
      )
    }
    update(updated)
  }

  /**
   * Removes a taf for good, after one confirmation: KIFF revokes its Cards first, so it can't act whatever happens next;
   * then tafs cloud stops it, deletes its runs, chats, memory and key, and frees its name. What to tell the owner; null
   * when nothing was done.
   */
  /**
   * tafs cloud's words for what removing [tafId] takes with it ("Qonto goes with it. Stripe stays: Chargebacks uses it."), for
   * the confirmation before the fingerprint. Null when it sends none, or a tafs cloud from before the route: then the
   * confirmation says only that the taf goes.
   */
  suspend fun removalWords(tafId: String): String? {
    val cloudId = _state.value.taf(tafId)?.cloudId ?: return null
    if (_state.value.mode != Mode.kiff) return null
    return try {
      cloud.removal(cloudId).words?.takeIf { it.isNotBlank() }
    } catch (e: CancellationException) {
      throw e
    } catch (_: Exception) {
      null
    }
  }

  /**
   * Ask tafs, from the Wear OS watch (docs/watch-wear.md): sent to tafs cloud as this phone's own, signed with its device key and
   * no prompt, as the wrist's Refuse is. Never the approval key: an ask grants nothing, and the taf it goes to acts under its own
   * Cards. Null when the phone isn't signed in.
   */
  suspend fun watchAsk(clientId: String, text: String, replyTo: String?, tafCloudId: String? = null): bot.tafs.app.kiff.WatchAsk? {
    if (_state.value.mode != Mode.kiff) return null
    val tenant = kiffTenant ?: return null
    return cloud.watchAsk(clientId, text, replyTo, tenant, tafCloudId) { signer.signConfirmed(it) }
  }

  /** Read more on a taf's answer from the watch: tafs cloud's whole answer, or null; null too when the phone isn't signed in. */
  suspend fun watchAskFull(id: String): String? = if (_state.value.mode != Mode.kiff) null else cloud.watchAskFull(id)

  /**
   * A taf's chat for the watch: the person's own thread with a taf this phone lists, as the chat view reads it (tafs cloud's
   * conversation). Null for a taf it doesn't list or when the phone isn't signed in. Read for the watch only, never kept.
   */
  suspend fun watchTafChat(tafId: String): List<bot.tafs.app.model.ChatMessage>? {
    if (_state.value.mode != Mode.kiff) return null
    val cloudId = _state.value.taf(tafId)?.cloudId ?: return null
    return cloud.conversation(cloudId).messages
  }

  /** One of the watch's asks, by its id; null when the phone isn't signed in. */
  suspend fun watchAskById(id: String): bot.tafs.app.kiff.WatchAsk? =
    if (_state.value.mode != Mode.kiff) null else cloud.watchAskById(id)

  /** Row 21: the watch Inbox's lines read and dismissed, as tafs cloud keeps them; null when the phone isn't signed in. */
  suspend fun watchInbox(): bot.tafs.app.kiff.WatchInboxMarks? = if (_state.value.mode != Mode.kiff) null else cloud.watchInbox()

  /** Marks watch Inbox lines read or dismissed, by id alone, and answers the marks as they stand; null when not signed in. */
  suspend fun markWatchInbox(read: List<String>, dismissed: List<String>): bot.tafs.app.kiff.WatchInboxMarks? =
    if (_state.value.mode != Mode.kiff) null else cloud.markWatchInbox(read, dismissed)

  /** The watch's asks, as tafs cloud has them, updated after [since]; null when the phone isn't signed in. */
  suspend fun watchAsks(since: String?): List<bot.tafs.app.kiff.WatchAsk>? =
    if (_state.value.mode != Mode.kiff) null else cloud.watchAsks(since)

  /** The watch's asks and the account's switch for chatting with a taf from the watch (`taf_chat`); null when not signed in. */
  suspend fun watchAsksRead(since: String?): bot.tafs.app.kiff.WatchAskList? =
    if (_state.value.mode != Mode.kiff) null else cloud.watchAsksRead(since)

  suspend fun removeTaf(tafId: String): String? {
    val s = _state.value
    val taf = s.taf(tafId)
    val cloudId = taf?.cloudId
    if (s.mode != Mode.kiff || taf == null || cloudId == null) return null
    val tenant = kiffTenant ?: return null
    val generation = accountGeneration
    // The fingerprint first, every time, before anything is undone: the approval key signs the DELETE itself, and tafs cloud asks
    // KIFF whether this phone signed it. No fingerprint, no removal, even on a debug phone with no screen lock.
    val signature = try {
      cloud.removalSignature(cloudId, tenant) { built -> signer.signCritical(Words.Taf.Remove.prompt(taf = taf.name)) { built() } }
    } catch (e: SignerException) {
      // A closed prompt removes nothing, and says so ("Not removed. Nothing changed."), rather than the button coming back with no
      // word; anything else (a finger not recognized, no fingerprint set up) says why.
      return if (e is bot.tafs.app.signing.PromptClosed) Words.Taf.Remove.notConfirmed else e.message
    }
    if (generation != accountGeneration) return null
    var cardsLeft = 0
    if (!taf.card.revoked) {
      for (cardId in taf.kiffCardIds) {
        if (generation != accountGeneration) return null
        try {
          kiff.revoke(cardId)
        } catch (e: CancellationException) {
          throw e
        } catch (_: Exception) {
          cardsLeft += 1
        }
      }
    }
    if (generation != accountGeneration) return null
    // Its connections go with it, ended by tafs cloud as part of the removal (every status, and one another taf uses stays):
    // the phone no longer disconnects them itself, which signed one more request each and missed waiting and failed ones.
    val cards = if (cardsLeft == 0) Words.Taf.Remove.cardsRevoked else Words.Taf.Remove.cardsLeft(count = cardsLeft)
    val removal = try {
      cloud.remove(cloudId, signature)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation != accountGeneration) return null
      return "$cards ${ErrorWords.of(e)} ${Words.Taf.Remove.finishesOnRefresh}"
    }
    if (generation != accountGeneration) return null
    if (cardsLeft == 0) _state.value.taf(tafId)?.let { update(it.copy(card = it.card.copy(revoked = true), state = TafState.revoked, now = Words.Taf.Now.removed)) }
    // What tafs cloud did with its connections: ended (said once), or not (named among the steps left).
    val apps = if ("connections" in removal.removed) " " + Words.Taf.Remove.connectionsDisconnected else ""
    if (!removal.done) {
      return "$cards$apps " + Words.Taf.Remove.notFinished(steps = removal.failed.joinToString(", ") { removalStep(it) })
    }
    log(tafId, RecordEntry.Kind.revoked, Words.Record.Removed.title(taf = taf.name), Words.Record.Removed.detail)
    refresh()
    refreshConnections()
    return "$cards$apps " + Words.Taf.Remove.done(taf = taf.name)
  }

  /**
   * What each Record line acted on (kiff/tafs#167): the call references of each taf with a line KIFF hashed a resource
   * for, read from tafs cloud. Best effort: a taf whose calls can't be read keeps its lines without the payment.
   */
  private suspend fun nameRecordLines(generation: Int) {
    val tafIds = _state.value.record.filter { it.onHash != null && it.onValue == null }.map { it.tafId }.toSet()
    val cloudIds = tafIds.mapNotNull { _state.value.taf(it)?.cloudId }
    if (cloudIds.isEmpty()) return
    val refs = mutableMapOf<String, String>()
    for (id in cloudIds) {
      val list = attempt { cloud.calls(id) } ?: continue
      if (generation != accountGeneration) return
      list.forEach { refs[it.invocation] = it.value }
    }
    if (generation != accountGeneration || refs.isEmpty()) return
    _state.update { it.copy(record = KiffMapping.naming(it.record, refs)) }
  }

  /** KIFF's receipt for a Record line, as KIFF wrote it, for the phone to check. */
  suspend fun receipt(traceId: String): ByteArray = kiff.receipt(traceId)

  /**
   * KIFF's purchase receipt for [caseId], read and checked on this phone against the keys pinned in the app
   * ([bot.tafs.app.kiff.PurchaseReceipt.PINNED]), never a key fetched with it. Null when KIFF's answer isn't a purchase receipt.
   */
  suspend fun purchaseReceipt(caseId: String): Pair<bot.tafs.app.kiff.PurchaseReceipt, bot.tafs.app.kiff.PurchaseReceipt.Check>? {
    val raw = kiff.purchaseReceipt(caseId)
    val r = bot.tafs.app.kiff.PurchaseReceipt.read(KiffClient.json.parseToJsonElement(String(raw, Charsets.UTF_8))) ?: return null
    return r to r.check(caseId)
  }

  /**
   * Finishes removals tafs cloud lists as begun. They were confirmed, signed, when they began; finishing only deletes what's left of a
   * taf already stopped, which tafs cloud takes unsigned only for a taf it lists as `removing`.
   */
  private suspend fun finishRemovals(removing: List<bot.tafs.app.kiff.PendingRemoval>, generation: Int) {
    for (r in removing) {
      if (generation != accountGeneration) return
      attempt { cloud.remove(r.id, signature = null) }
    }
  }

  private fun removalStep(step: String): String = when (step) {
    "history" -> Words.Taf.Remove.stepHistory
    "connections" -> Words.Taf.Remove.stepConnections
    else -> step
  }

  // MARK: Chat

  /**
   * Opens a taf's thread: in the sample it starts with the taf's hello; signed in, it is read from tafs cloud, and
   * followed while a run is at work in it.
   */
  suspend fun loadChat(tafId: String) {
    val taf = _state.value.taf(tafId) ?: return
    if (_state.value.mode == Mode.kiff) {
      // A run at work is followed on its stream (readThread picks it up), and what changes otherwise comes as a live update:
      // only a trial's chat, which has no stream, is read again on a timer.
      readThread(tafId)
      if (isTrialChat(tafId)) followChat(tafId)
      return
    }
    if (_state.value.chats.containsKey(tafId)) return
    say(tafId, ChatMessage.From.taf, Chat.hello(taf))
  }

  /**
   * An open chat's own look ([bot.tafs.app.views.OPEN_CHAT_LOOK_MS]): a phone with no push address hears no live update, so
   * the chat on screen is read again as one would have read it. Only while the app is in front, only for a chat this phone has
   * open, and only signed in.
   */
  suspend fun lookAgain(tafId: String) {
    if (_state.value.mode != Mode.kiff || !foreground.value || tafId !in _state.value.chats) return
    readThread(tafId)
  }

  /** planque's read proof for Coach's thread, signed with the device's key and no prompt; none where planque isn't set up here. */
  private suspend fun coachReadProof(): String? {
    val tenant = kiffTenant ?: return null
    if (!_state.value.sessionHasKey) return null
    planque.tenant = tenant
    planque.deviceLoader = { kiff.thisDeviceId() }
    val signer = signer
    return runCatching { planque.grantsReadProof { signer.signConfirmed(it) } }.getOrNull()
  }

  /** The threads being followed, by taf: one at a time each. */
  private val followers = mutableMapOf<String, kotlinx.coroutines.Job>()

  private val scope: CoroutineScope get() = followScope ?: viewModelScope

  /**
   * Reads the thread again every few seconds while a run is at work in it, or the taf has been written to and
   * hasn't answered: its words and steps arrive as it works. It stops once the taf is idle.
   */
  fun followChat(tafId: String, handOver: String? = null) {
    if (followers[tafId]?.isActive == true) return
    followers[tafId] = scope.launch {
      val me = coroutineContext[kotlinx.coroutines.Job]
      var waited = 0L
      var reads = 0
      // Often at first, then less and less (`chatFollowDelay`), each wait a little shorter at random so phones don't read in step;
      // nothing while the app is in the background, and one read at once when it comes back, so a run that ended while the phone
      // was away shows as ended. A long run (a setup's hand-over, a slow turn) is followed to its end, so its last words show and
      // "…" goes, never left as when the reads ran out.
      while (waited < CHAT_FOLLOW_MS && (busy(tafId) || (handOver != null && handingOver(handOver)))) {
        if (!foreground.value) {
          foreground.first { it }
        } else {
          val wait = chatFollowDelay(waited, chatJitter())
          delay(wait)
          waited += wait
          if (!foreground.value) continue
        }
        reads += 1
        readThread(tafId)
        // A run at work that this phone hasn't followed yet (one that went on with no stream open, as Coach's does once tafs cloud
        // answers its result): its stream, from the start, as when the chat opens. The stream takes over from these reads.
        val run = _state.value.chatWorking[tafId]?.run
        val cloudId = _state.value.taf(tafId)?.cloudId
        if (run != null && cloudId != null && run !in resumedRuns && !isTrialChat(tafId)) {
          resumeChat(tafId, cloudId, run, again = true)
          if (followers[tafId] !== me) return@launch
        }
      }
      // The run stopped: done, or waiting on a call KIFF held. KIFF is read again, so a hold's card shows in the chat and in
      // Needs you, and the Card's amounts are today's. (Until the chat follows its run's stream, as iOS's does.)
      if (reads > 0) refresh()
    }
  }

  /** Whether the app is on screen: a chat's reads wait while it isn't ([wentToBackground], [cameToForeground]). */
  private val foreground = kotlinx.coroutines.flow.MutableStateFlow(true)

  /** A chat read's jitter, in [-1, 0]: each wait a little shorter at random, never longer. A test sets it. */
  var chatJitter: () -> Double = { -kotlin.random.Random.nextDouble() }

  private fun busy(tafId: String): Boolean = _state.value.let { tafId in it.chatWorking || tafId in it.chatAwaiting }

  /** Coach's run paused on a result tafs cloud hasn't answered yet: it goes on once tafs cloud has made the taf or version. */
  private fun handingOver(run: String): Boolean =
    _state.value.coachComponents.any { it.run == run && it.component.type == "result" && it.answer == null }

  /** The keys of the `not_sent` messages Retry or Edit took (their hashes, never their words), kept across launches. */
  private var notSentTaken: MutableSet<String>? = null

  private fun settledNotSent(): Set<String> =
    notSentTaken ?: (secrets.load(NOT_SENT_TAKEN)?.split('\n')?.filter { it.isNotBlank() }.orEmpty().toMutableSet()).also { notSentTaken = it }

  private fun rememberNotSent(keys: List<String>) {
    val shown = (settledNotSent() as MutableSet<String>).apply { addAll(keys) }
    // The latest ones only: an older run is no longer a chat's latest, so its `not_sent` doesn't come back.
    secrets.save(shown.toList().takeLast(NOT_SENT_KEPT).joinToString("\n"), NOT_SENT_TAKEN)
  }

  /** One `not_sent` message, by its run, time and words, hashed. */
  private fun notSentKey(run: String?, words: bot.tafs.app.kiff.SteerWords): String =
    java.security.MessageDigest.getInstance("SHA-256").digest("${run.orEmpty()}|${words.at}|${words.text}".toByteArray())
      .joinToString("") { "%02x".format(it) }

  /** Reads a taf's thread from tafs cloud and shows it; what the owner sent that it doesn't have yet stays, dimmed. */
  /**
   * [alongside] changes the state in the same update that brings the thread: the live answer leaving as its words land in the thread,
   * so the chat's end never grows by a row and shrinks again, which moved the thread about while Coach wrote.
   */
  /**
   * [ownStream]: the stream that follows this chat asked for this read itself (one of its events, or its end), so a quiet run
   * never closes it from here: the stream is still speaking. Every other read (the stream's 30 s check, a refresh, a push) may
   * close a stream that went quiet, once everything else this read does is done.
   */
  private suspend fun readThread(tafId: String, alongside: ((AppState) -> AppState)? = null, ownStream: Boolean = false) {
    val cloudId = _state.value.taf(tafId)?.cloudId ?: return
    // When this read left: a run it names never cuts one the chat took after it left ([resumeChat]).
    val readLeft = runsTaken
    // A new Coach conversation has nothing to read until its first message is sent.
    if (tafId == COACH_CHAT && _state.value.coachFresh) return
    val generation = accountGeneration
    // A Coach conversation left for another (another taf, a new one) since: what it read is no longer the one on screen.
    val coach = coachGeneration
    fun current() = generation == accountGeneration && (tafId != COACH_CHAT || coach == coachGeneration)
    // No conversation chosen yet (at launch): Coach opens on its newest alone, the earlier ones under Previous conversations,
    // never several together. Without the list, or with none yet, the thread reads as before.
    if (tafId == COACH_CHAT && _state.value.coachChat == null) {
      val chats = attempt { cloud.chats(cloudId) }
      if (!current()) return
      chats?.let { list -> _state.update { it.copy(coachChats = list) } }
      // A chat set aside (tafs cloud's `set_aside`, from any device) is never the one opened: the newest of the rest, or, with
      // every one set aside, a new conversation.
      val open = chats?.filterNot { it.setAside }
      open?.maxByOrNull { it.updated }?.let { newest -> _state.update { if (it.coachChat == null && !it.coachFresh) it.copy(coachChat = newest.session).boxFollows(it) else it } }
      if (open != null && open.isEmpty() && chats.isNotEmpty()) {
        _state.update { if (it.coachChat == null && !it.coachFresh) it.copy(coachFresh = true) else it }
        return
      }
    }
    val thread = try {
      if (isTrialChat(tafId)) cloud.trialConversation(cloudId)
      else if (tafId == COACH_CHAT) {
        // With this phone's read proof and the steps it signs, so each approval card says whether it signs the Card (`signs`).
        val proof = coachReadProof()
        cloud.conversation(cloudId, session = _state.value.coachChat, proof = proof, can = if (proof != null && sessionHasApprovalKey) listOf("tools_and_cards", "key_and_cards", "signs", "no_app_cards") else emptyList())
      } else cloud.conversation(cloudId)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (current()) _state.update { it.copy(chatErrors = it.chatErrors + (tafId to Words.Chat.threadNotLoaded(why = ErrorWords.of(e)))) }
      return
    }
    if (!current() || _state.value.mode != Mode.kiff) return
    val now = clock()
    // What a stopped run never read (docs/chat.md): each becomes its own Not sent row once, in tafs cloud's words. It's remembered when
    // Retry or Edit takes it, never before, so a restart brings it back until then, and a second Retry finds nothing, as on iOS.
    val notSent = thread.steering?.let { st -> st.notSent.map { it to notSentKey(st.run, it) } }.orEmpty().filter { (_, key) -> key !in settledNotSent() }
    var endedQuiet = false
    // A taf's run results, as this read has them: a run's card is replaced in place, and one tafs cloud no longer lists goes.
    _chatResults.update { if (thread.results.isEmpty()) it - tafId else it + (tafId to thread.results) }
    // Whether Talk can be drawn on this chat, as tafs cloud says (docs/voice.md).
    voice.offered(tafId, thread.voice)
    _state.update { read ->
      val s = alongside?.invoke(read) ?: read
      // What the owner sent stays on screen until the thread has it (kiff/tafs#138, 48).
      // What the thread's `steering` draws (not read yet, held, not sent) is had there, never shown twice.
      val steered = thread.steering?.let { st -> (st.unread + listOfNotNull(st.held) + st.notSent).map { it.text } }.orEmpty()
      val (messages, waiting) = SentMessages.merge(thread.messages, s.chatSent[tafId].orEmpty(), now, steered)
      // The wait ends once tafs cloud says the taf is at work, once it answered after the owner wrote, or after
      // two minutes with no sign.
      val since = s.chatAwaiting[tafId]
      val answered = since != null && thread.messages.any { it.from == ChatMessage.From.taf && it.kind != ChatMessage.Kind.note && it.at >= since }
      val settled = since != null && (thread.working != null || answered || java.time.Duration.between(since, now) > java.time.Duration.ofSeconds(120))
      // Coach handed the taf over and said its last words: its run is done, whatever the stream still holds open. Stop goes
      // (kiff/tafs#476); tafs cloud's `working` still says if a run is at work.
      val handedOver = tafId == COACH_CHAT && thread.working == null && waiting.isEmpty() && tafId !in s.chatSending &&
        CoachWords.handedOver(thread.messages, thread.components, s.chatLive[tafId]?.session)
      // tafs cloud says nothing is at work here, and the live answer has been up a while: its run ended and its stream went quiet
      // without saying so. Its "…" and Stop go, and the thread shows what the run wrote (the stream is closed just below).
      val live = s.chatLive[tafId]
      val quiet = live != null && thread.working == null && waiting.isEmpty() && tafId !in s.chatSending &&
        java.time.Duration.between(live.started, now) > java.time.Duration.ofMillis(STALE_LIVE_MS)
      if (quiet) endedQuiet = true
      s.copy(
        chatLive = if (handedOver || quiet) s.chatLive - tafId else s.chatLive,
        chats = s.chats + (tafId to messages),
        chatSent = if (waiting.isEmpty()) s.chatSent - tafId else s.chatSent + (tafId to waiting),
        chatErrors = s.chatErrors - tafId,
        chatFailed = thread.failed?.let { s.chatFailed + (tafId to it) } ?: (s.chatFailed - tafId),
        chatWorking = thread.working?.let { s.chatWorking + (tafId to ChatRun(it, thread.workingRun)) } ?: (s.chatWorking - tafId),
        chatAwaiting = if (settled || handedOver || quiet) s.chatAwaiting - tafId else s.chatAwaiting,
        chatSteering = thread.steering?.takeIf { it.held != null || it.unread.isNotEmpty() }?.let { s.chatSteering + (tafId to it) } ?: (s.chatSteering - tafId),
        chatUnsent = s.chatUnsent[s.chatKey(tafId)].orEmpty().let { kept ->
          // One already on screen isn't added again.
          val fresh = notSent.filter { (_, key) -> kept.none { it.notSentKey == key } }
          if (fresh.isEmpty()) s.chatUnsent else s.chatUnsent + (s.chatKey(tafId) to kept + fresh.map { (words, key) ->
            val at = runCatching { java.time.Instant.parse(words.at) }.getOrNull() ?: now
            Unsent(ChatMessage(at, ChatMessage.From.owner, words.text, Unsent.SESSION), words.why.orEmpty(), notSentKey = key)
          })
        },
        coachComponents = if (tafId == COACH_CHAT) thread.components else s.coachComponents,
        coachDrives = if (tafId == COACH_CHAT) thread.drives else s.coachDrives,
        tafCards = if (tafId == COACH_CHAT) s.tafCards else s.tafCards + (tafId to thread.components.filter { isTafCard(it.component) }),
        // A taken card is the thread's once it holds its answer, and open again once Coach sends it again under the same id with
        // other content (showing an id again replaces the card in place): it waits for its own answer, never drawn as taken.
        cardsTaken = s.cardsTaken - thread.components.filter { it.answer != null || takenAs[it.ref]?.let { was -> was != it.component } == true }
          .map { it.ref }.toSet(),
        coachLines = if (tafId == COACH_CHAT) thread.coachLines else s.coachLines,
      )
    }
    // The stream that went quiet is closed: it no longer holds the chat, so a later run is followed again.
    // Never from inside that stream's own reads: its end is about to come, with how the run ended.
    // The running list, as this read served it: none served (its switch off) leaves none drawn.
    if (tafId != COACH_CHAT) _handling.update { all -> thread.handling?.let { all + (tafId to it) } ?: (all - tafId) }
    if (tafId != COACH_CHAT) _handlingCounts.update { all -> thread.handlingCount?.let { all + (tafId to it) } ?: (all - tafId) }
    _runEnded.update { all -> thread.ended?.let { all + (tafId to it) } ?: (all - tafId) }
    if (tafId == COACH_CHAT) {
      readApprovals()
      followHandOvers()
      // Once after a start whose read of Coach's tools failed or said `to_give`: the row then draws from a read KIFF caught up on.
      if (coachToolsReadAgain) {
        coachToolsReadAgain = false
        loadCoachTools()
      }
    }
    // The stream that went quiet is closed: it no longer holds the chat, so a later run is followed again. Never from the
    // stream's own reads, told apart by their caller ([ownStream]), never by comparing jobs: on a phone the stream's lines come
    // through `flowOn(Dispatchers.IO)`, so its reads run in a child of its job, and on 18 Nov such a read cancelled the stream
    // and itself, leaving a card on "Reading what it asks for…". Done last: the stream's 30 s check runs under the stream's job,
    // so closing the stream ends that read too, and before, it ended before the card was read.
    if (endedQuiet && !ownStream) followers.remove(tafId)?.cancel()
    // A run at work that this phone isn't following: its stream is picked back up, once.
    thread.workingRun?.let { run -> resumeChat(tafId, cloudId, run, readLeft = readLeft) }
  }

  // MARK: Alerts

  /**
   * A KIFF alert target whose secret tafs cloud hasn't confirmed yet. Registering a target replaces the account's one before,
   * and KIFF shows the new secret only once: until tafs cloud has it, KIFF's alerts fail its check. So the secret is kept here,
   * on the phone, and handed over again until tafs cloud takes it.
   */
  @Serializable
  private data class AlertHandoff(val tenant: String, val target: AlertTarget)

  /** This phone's push token, once Firebase gave it. */
  private var pushToken: String? = null

  private fun pendingHandoff(): AlertHandoff? {
    val json = secrets.load(HANDOFF) ?: return null
    val handoff = runCatching { KiffClient.json.decodeFromString<AlertHandoff>(json) }.getOrNull() ?: return null
    return handoff.takeIf { it.tenant == kiffTenant }
  }

  private fun keepHandoff(handoff: AlertHandoff?) {
    if (handoff == null) secrets.delete(HANDOFF) else secrets.save(KiffClient.json.encodeToString(AlertHandoff.serializer(), handoff), HANDOFF)
  }

  /**
   * KIFF's alert target for the account (tafs#206), kept on a step the owner has just confirmed, as iOS's `keepKIFFAlerts`: a
   * paused run then hears the owner's answer whether or not a phone turned alerts on. tafs cloud is asked first
   * (`GET /v1/alerts`): one it keeps already, or an answer that can't be read, registers nothing. The registration is a setup
   * call signed by this phone's device key, with no prompt, as Turn on alerts signs it; the hand-off is kept before anything
   * else can fail, and given to tafs cloud (`POST /v1/alerts`). Best effort: what doesn't finish is done at the next signed
   * step, or when alerts are turned on, and nothing here fails the step it follows, not even a hand-off this phone couldn't
   * keep (it still goes to tafs cloud).
   */
  private suspend fun keepKiffAlerts() {
    val tenant = kiffTenant ?: return
    if (_state.value.mode != Mode.kiff || _state.value.canAnswerHolds == false) return
    val generation = accountGeneration
    val before = kiff.setupSigner
    try {
      var handoff = pendingHandoff()
      if (handoff == null) {
        val kept = try { cloud.alertsKept() } catch (e: CancellationException) { throw e } catch (_: Exception) { null }
        if (kept != false || generation != accountGeneration) return
        val signer = signer
        kiff.tenant = tenant
        kiff.setupSigner = { signer.signConfirmed(it) }
        val target = try { kiff.registerAlertTarget(cloud.alertsUrl) } catch (e: CancellationException) { throw e } catch (_: Exception) { return }
        if (generation != accountGeneration) return
        // Kept before anything else can fail: KIFF already signs with this secret.
        handoff = AlertHandoff(tenant, target)
        runCatching { keepHandoff(handoff) }
      }
      try { cloud.keepAlerts(handoff.target) } catch (e: CancellationException) { throw e } catch (_: Exception) { return }
      if (generation == accountGeneration) runCatching { keepHandoff(null) }
    } catch (e: CancellationException) {
      throw e
    } catch (_: Exception) {
      // Anything else (the kept hand-off unreadable, say): the step it follows already succeeded.
    } finally {
      kiff.setupSigner = before
    }
  }

  /** Alerts were turned on on this phone: only then is it registered at launch, so a phone that never asked is never alerted. */
  private fun alertsWanted(): Boolean = secrets.load(ALERTS_ON) == "1"

  /** The watch has used tafs in this sign-in (a request, or a chat it opened): the phone serves it, whatever its alerts. */
  private fun servesWatch(): Boolean = kiffTenant?.let { secrets.load(WATCH_SERVED) == it } == true


  /**
   * The watch used tafs (any request the relay takes): the first time in a sign-in, this phone registers for the watch's background
   * pushes if its alerts are off ([syncBackgroundPush]), and, on a phone whose notifications are off, offers alerts once
   * ("Your watch is using tafs"). Never a prompt the person has seen before on this phone.
   */
  fun watchUsed() {
    val tenant = kiffTenant ?: return
    if (_state.value.mode != Mode.kiff || secrets.load(WATCH_SERVED) == tenant) return
    secrets.save(tenant, WATCH_SERVED)
    _state.update { it.copy(watchServed = true) }
    if (push.available && !alertsWanted() && !push.enabledNow() && secrets.load(WATCH_ALERTS_OFFERED) == null) {
      secrets.save("1", WATCH_ALERTS_OFFERED)
      _state.update { it.copy(watchAlertsOffer = true) }
    }
    scope.launch { syncPush() }
  }

  /**
   * Registers this phone for background pushes only (`alerts: false`): a taf's chat, a watch request and the watch Inbox reach it
   * with tafs closed, so its watch stays in step, and no alert ever shows. Only for a phone that serves a watch, with alerts off.
   * It needs no notification permission: Firebase delivers data messages without it.
   */
  private suspend fun syncBackgroundPush() {
    if (!servesWatch()) return
    val token = pushToken ?: push.token()?.also { pushToken = it } ?: return
    val generation = accountGeneration
    attempt { cloud.registerPush(token, sound = false, alerts = false) } ?: return
    if (generation == accountGeneration) secrets.save(token, BACKGROUND_PUSH)
  }

  /** The token to take back from tafs cloud at sign-out: one registered for alerts, or for the watch's background pushes. */
  private fun registeredToken(): String? = pushToken?.takeIf { alertsWanted() } ?: secrets.load(BACKGROUND_PUSH)

  /** "Your watch is using tafs", answered either way: it never shows again on this phone. */
  fun dismissWatchAlertsOffer() = _state.update { it.copy(watchAlertsOffer = false) }

  /** The guided dialog closed without going to Settings. */
  fun dismissAlertsBlocked() = _state.update { it.copy(alertsBlocked = false) }

  /** The person went to Settings from a dialog: the next [recheckAlerts] looks again. */
  private var recheckOnReturn = false

  /** Called as the person leaves for Android's notification settings from a dialog. */
  fun leftForNotificationSettings() {
    recheckOnReturn = true
    _state.update { it.copy(alertsBlocked = false, watchAlertsOffer = false) }
  }

  /**
   * Back in the app after Settings: notifications allowed now turn alerts on with no other tap ("Alerts are on."); still blocked,
   * it says so once ("Alerts are still off."). Asks nothing.
   */
  suspend fun recheckAlerts() {
    if (!recheckOnReturn) return
    recheckOnReturn = false
    if (!push.enabledNow()) {
      _state.update { it.copy(alertsRecheckLine = Words.Alert.stillOff) }
      return
    }
    val on = turnOnAlerts()
    if (on) _state.update { it.copy(alertsRecheckLine = Words.Alert.nowOn) }
    runCatching { loadPhoneAlerts() }
  }

  fun dismissAlertsRecheckLine() = _state.update { it.copy(alertsRecheckLine = null) }

  /**
   * The watch's account mark for this sign-in (docs/watch-wear.md, "What the watch keeps"): random, made at sign-in (or here, for
   * a session from before marks) and dropped at sign-out, so it tells the watch only whether it's still the same sign-in. None
   * while signed out or in the sample.
   */
  fun watchMark(): String? {
    if (_state.value.mode != Mode.kiff || secrets.load(TOKEN) == null) return null
    return secrets.load(WATCH_MARK) ?: newWatchMark().also { secrets.save(it, WATCH_MARK) }
  }

  /**
   * Told at every sign-out, with the mark it dropped (none in the sample): the app passes it on to the watch at once
   * ([bot.tafs.app.watch.WatchSignedOut]), so a watch out of reach forgets the account too. Never fails a sign-out.
   */
  var watchSignedOut: ((String?) -> Unit)? = null

  /** A watch's sign-in ask arrived ([askWatchSignIn]): the app tells its person, with the app closed too. */
  var watchSignInAsked: (() -> Unit)? = null

  /** The person answered a watch's sign-in ask: the answer goes to the watch, for that ask alone, with the account mark. */
  var watchSignInAnswered: ((ask: String, allowed: Boolean, mark: String?) -> Unit)? = null

  /**
   * Where a watch's sign-in ask waits for its person, so a restart of this app's process keeps it (watch row 18): the relay may
   * take the ask in a process the system ends before the person opens tafs. Attached, the ask still waiting is shown again.
   */
  var watchSignInKeep: WatchSignInKeep? = null
    set(value) {
      field = value
      value?.waiting(clock().toEpochMilli())?.let { ask -> _state.update { it.copy(watchSignInAsk = ask) } }
    }

  /**
   * A watch signed out on itself asks to be signed in again (watch row 18): asked of this phone's person, never answered by the
   * phone alone. Signed out here, or in the sample, nothing is asked. The newest ask replaces one still waiting.
   */
  fun askWatchSignIn(ask: String): Boolean {
    if (_state.value.mode != Mode.kiff) return false
    _state.update { it.copy(watchSignInAsk = ask) }
    runCatching { watchSignInKeep?.keep(ask, clock().toEpochMilli()) }
    runCatching { watchSignInAsked?.invoke() }
    return true
  }

  /** Allow or Deny, the person's own tap: the watch hears it for that ask alone. Allow signs it in again, and it starts empty. */
  fun answerWatchSignIn(allowed: Boolean) {
    val ask = _state.value.watchSignInAsk ?: return
    _state.update { it.copy(watchSignInAsk = null) }
    runCatching { watchSignInKeep?.clear() }
    runCatching { watchSignInAnswered?.invoke(ask, allowed, if (allowed) watchMark() else null) }
  }

  private fun applyPush(status: PushStatus) {
    _state.update { it.copy(canAnswerHolds = status.answers, alertsReady = status.alerts && pendingHandoff() == null) }
  }

  /** Firebase gave this phone a push token, at launch or when it changes: tafs cloud is told it again. */
  fun tokenArrived(token: String) {
    pushToken = token
    scope.launch { syncPush() }
  }

  /**
   * tafs cloud said something changed on the account (docs/approvals.md, "Live updates"): what it names is read again, with this
   * phone's own session, and nothing is taken from the push itself. `taf`: the list, and that taf's thread where it's been read;
   * `halted` and `resumed`: the list; `knock`: that taf's doors and thread. [cloudId] is the taf's id in tafs cloud.
   */
  fun changed(change: String, cloudId: String?) {
    viewModelScope.launch { readChange(change, cloudId) }
  }

  /**
   * Signs in again to a connection, at once: the same approval as Coach's card, behind one fingerprint, then the vendor's own
   * page. Signed in only once planque answers connected. The screens open the approval sheet first ([startReconnect]).
   */
  suspend fun reconnect(grant: Grant) { signInAgain(grant) }

  /**
   * Signs a connection in again on itself (planque's approve), or with a new sign-in when planque can't on its old account
   * ([fresh], or the grant's own `reconnect: fresh`): what came of it, or null when nothing was asked.
   */
  private suspend fun signInAgain(grant: Grant, fresh: Boolean = false): Connected? {
    // A provider's connection is disconnected and connected again instead: planque would refuse, so nothing is asked.
    if (grant.signsInThroughProvider) { note(grant.id, bot.tafs.app.model.ConnectionWords.throughProvider(grant)); return null }
    // KIFF's words for its profile, which the approval signs: read now, as the approval card reads them, wherever this starts.
    loadProfileWords(grant.id)
    _state.value.profileWordsErrors[grant.id]?.let { note(grant.id, it); return null }
    val result = connectAfterFreshList(grant.id, grant.id, grant.digest, again = true, fresh = fresh || grant.reconnectsFresh)
    if (result is Connected.Failed) note(grant.id, result.why)
    return result
  }

  /**
   * The taf's own Connect again (docs/api.md, `connect_again`): the connection tafs cloud names is signed in again on itself, so
   * the taf keeps its tools and its Card. Once planque says it's connected, tafs cloud's `done_words` show on the taf, and its
   * setup is read again. Nothing here decides whether it's needed: tafs cloud sent it.
   */
  suspend fun connectAgain(tafId: String) {
    val ask = _state.value.tafSetups[tafId]?.connectAgain ?: return
    _state.update { it.copy(connectedAgain = it.connectedAgain - tafId, coachNotes = it.coachNotes - ask.grant) }
    if (_state.value.grants.none { it.id == ask.grant }) refreshConnections()
    val grant = _state.value.grants.firstOrNull { it.id == ask.grant }
    if (grant == null) { note(ask.grant, Words.Common.notDoneUnconfirmed); loadTafSetup(tafId); return }
    signInAgain(grant, fresh = ask.fresh) ?: return
    refreshConnections()
    val connected = _state.value.grants.firstOrNull { it.id == ask.grant }?.connected == true
    // After a fresh sign-in, the page says which account it went to and which tafs use it now, when planque names it.
    loadTafSetup(tafId, connectedAgain = if (connected && ask.fresh) ask.grant else null)
    val named = if (connected && ask.fresh) _state.value.tafSetups[tafId]?.connectedAgain?.takeIf { it.grant == ask.grant }?.words else null
    val words = named ?: ask.doneWords.takeIf { it.isNotBlank() }
    if (connected && words != null) _state.update { it.copy(connectedAgain = it.connectedAgain + (tafId to words)) }
  }

  /** Reads again what a live update names (see [changed]). */
  suspend fun readChange(change: String, cloudId: String?) {
    if (_state.value.mode != Mode.kiff) return
    val tafId = cloudId?.let { id -> _state.value.tafs.firstOrNull { it.cloudId == id }?.id }
    when (change) {
      // A held call came or went (KIFF held one, or it was answered or expired): Needs you and the chat read KIFF's list again.
      "taf", "halted", "resumed", HELD_CHANGE -> refresh()
      // A brief's alert, or an urgent one, came with the app open: the brief is read again.
      BriefRoutes.BRIEF_CHANGE -> loadBrief()
      // A computer asked this phone, or its ask was answered or ended: KIFF's list is read again.
      bot.tafs.app.push.AlertPayload.COMPUTER_ASK -> loadAsks()
      "knock" -> {
        tafId?.let { loadDoors(it) }
        // Every push reads planque's grants too (a refresh does): tafs cloud never sees them, so a connection its vendor signed
        // out shows after the next push, whatever it named.
        refreshConnections()
      }
    }
    if ((change == "taf" || change == "knock") && tafId != null && tafId in _state.value.chats) readThread(tafId)
    // Coach's own id, held beside the tafs and not among them: a card answered or ended in its chat, from any device or by written
    // words, and a line the server wrote there, are "taf" for it too, and its open chat reads again as a taf's does.
    if (change == "taf" && tafId == null && cloudId != null && cloudId == _state.value.coachCloudId && COACH_CHAT in _state.value.chats) {
      readThread(COACH_CHAT)
    }
    // Its work too, where its page has read it.
    if (change == "taf" && tafId != null && tafId in _state.value.works) loadWork(tafId)
  }

  /** Where a tapped alert goes: the screen takes it once. */
  fun requestOpen(destination: String?) {
    if (destination != null) _state.update { it.copy(requestedOpen = destination) }
  }

  fun openRequestTaken() = _state.update { it.copy(requestedOpen = null) }

  /**
   * Opens a screen by its route (app/routes.json): `taf/refunds-1/setup/versions`. False, and nothing changes, when no route
   * matches, its taf is none the app holds, or the person may not use that screen here.
   */
  fun open(route: String): Boolean = AppRoute.match(route)?.let { (r, values) -> open(r, values) } ?: false

  /** Opens [route] with its [values]; a taf by its id here or its id in tafs cloud. */
  fun open(route: AppRoute, values: Map<String, String> = emptyMap()): Boolean {
    val s = _state.value
    if (!s.signedIn) return false
    val taf = if ("taf" in route.parameters) values["taf"]?.let { v -> s.tafs.firstOrNull { it.id == v || it.cloudId == v } } ?: return false else null
    val allowed = when (route.needs) {
      null -> true
      "manages" -> taf != null && s.manages(taf.id)
      "cards.manage" -> s.canManageCards
      "billing.manage" -> s.managesBilling
      "members.manage" -> s.canManagePeople
      "account.delete" -> s.canDeleteAccount
      else -> false
    }
    if (!allowed) return false
    val signedIn = s.mode == Mode.kiff
    val tafSignedIn = signedIn && taf?.cloudId != null
    // Only a screen this person would find here: what the sample, or a taf KIFF doesn't run, lacks isn't opened. Every route
    // has its case, so a new one doesn't build until it has.
    val here = when (route) {
      AppRoute.Tafs, AppRoute.NeedsYou, AppRoute.Record, AppRoute.Account, AppRoute.AccountUsage,
      AppRoute.AccountLanguage, AppRoute.AccountTheme, AppRoute.AccountDelete -> true
      AppRoute.Calendar -> signedIn && s.tafs.isNotEmpty()
      AppRoute.Coach -> s.mayUseCoach
      AppRoute.HaltAll -> s.showsAccountHalt
      AppRoute.AccountPeople, AppRoute.AccountDevices, AppRoute.AccountApps, AppRoute.AccountAlerts, AppRoute.AccountTimeZone -> signedIn
      // Account's Voice, where consent A is given: a watch's "Open on phone" when tafs cloud answered its call's start with
      // consent_a (docs/watch-wear.md). Only signed in with KIFF, where Talk is.
      AppRoute.AccountVoice -> signedIn
      AppRoute.AccountUsageRequests -> signedIn && (s.usage?.let { bot.tafs.app.model.UsageWords.asks(it) != null } ?: true)
      AppRoute.Taf, AppRoute.TafActivity, AppRoute.TafCard, AppRoute.TafSetup, AppRoute.TafMemory -> true
      AppRoute.TafSetupStartsWhen, AppRoute.TafSetupResultsGoTo, AppRoute.TafShare -> tafSignedIn
      AppRoute.TafSetupVersions -> taf != null && s.canHalt(taf.id)
      AppRoute.TafHalt -> taf != null && s.canHalt(taf.id) && taf.state != TafState.revoked
      AppRoute.TafWorkflow -> tafSignedIn
    }
    if (!here) return false
    routeRequests += 1
    _state.update { it.copy(requestedRoute = RouteRequest(route, taf?.let { t -> mapOf("taf" to t.id) } ?: emptyMap(), routeRequests)) }
    return true
  }

  private var routeRequests = 0L

  /** The screens have gone where [open] asked. */
  fun routeTaken() = _state.update { it.copy(requestedRoute = null) }

  /** The taf's page has left: a request for it that nothing took is dropped, so it never opens a sheet later on its own. */
  fun routeLeft(tafId: String) = _state.update { s -> if (s.requestedRoute?.values?.get("taf") == tafId) s.copy(requestedRoute = null) else s }

  private fun savedAlertKinds(): Map<String, Boolean>? = secrets.load("$ALERT_KINDS|$kiffTenant")?.let { text ->
    runCatching { KiffClient.json.decodeFromString<Map<String, Boolean>>(text) }.getOrNull()
  }

  suspend fun loadPhoneAlerts() {
    if (_state.value.mode != Mode.kiff) return
    val gen = accountGeneration
    try {
      val token = pushToken ?: (if (push.available) push.token() else null).orEmpty()
      val preferences = cloud.phoneAlerts(token)
      if (gen == accountGeneration) _state.update { it.copy(phoneAlerts = preferences, alertsReady = preferences.enabled, phoneAlertsError = null) }
    } catch (e: CancellationException) { throw e
    } catch (e: Exception) { if (gen == accountGeneration) _state.update { it.copy(phoneAlertsError = ErrorWords.of(e)) } }
  }

  suspend fun turnOffAlerts() {
    if (_state.value.mode != Mode.kiff || _state.value.phoneAlertsBusy) return
    val gen = accountGeneration
    _state.update { it.copy(phoneAlertsBusy = true, phoneAlertsError = null) }
    try {
      val token = pushToken ?: push.token()
      if (token != null) cloud.unregisterPhone(token)
      if (gen != accountGeneration) return
      secrets.save("0", ALERTS_ON)
      _state.update { it.copy(alertsReady = false, phoneAlerts = it.phoneAlerts?.copy(enabled = false)) }
      // Alerts off doesn't take the watch's updates with them: a phone that serves a watch keeps its background pushes.
      syncBackgroundPush()
    } catch (e: CancellationException) { throw e
    } catch (e: Exception) { if (gen == accountGeneration) _state.update { it.copy(phoneAlertsError = ErrorWords.of(e)) }
    } finally { if (gen == accountGeneration) _state.update { it.copy(phoneAlertsBusy = false) } }
  }

  suspend fun setAlertKind(id: String, on: Boolean) {
    val choices = _state.value.phoneAlerts?.takeIf { it.enabled }?.kinds ?: return
    if (choices.none { it.id == id } || _state.value.phoneAlertsBusy) return
    val gen = accountGeneration
    _state.update { it.copy(phoneAlertsBusy = true, phoneAlertsError = null) }
    try {
      val token = pushToken ?: push.token() ?: return
      val kinds = choices.associate { it.id to (if (it.id == id) on else it.enabled) }
      cloud.registerPush(token, _state.value.alertSound, kinds = kinds)
      if (gen != accountGeneration) return
      secrets.save(KiffClient.json.encodeToString(kotlinx.serialization.serializer<Map<String, Boolean>>(), kinds), "$ALERT_KINDS|$kiffTenant")
      loadPhoneAlerts()
    } catch (e: CancellationException) { throw e
    } catch (e: Exception) { if (gen == accountGeneration) _state.update { it.copy(phoneAlertsError = ErrorWords.of(e)) }
    } finally { if (gen == accountGeneration) _state.update { it.copy(phoneAlertsBusy = false) } }
  }

  suspend fun loadTimeZones(query: String) {
    val gen = accountGeneration
    _state.update { it.copy(timeZoneQuery = query) }
    try { val zones = cloud.timeZones(query); if (gen == accountGeneration && _state.value.timeZoneQuery == query) _state.update { it.copy(timeZones = zones) }
    } catch (e: CancellationException) { throw e
    } catch (e: Exception) { if (gen == accountGeneration) _state.update { it.copy(timeZoneError = ErrorWords.of(e)) } }
  }

  suspend fun loadTafSetup(tafId: String, connectedAgain: String? = null) {
    val id = _state.value.taf(tafId)?.cloudId ?: return
    val gen = shownGeneration()
    try {
      planque.tenant = kiffTenant; planque.deviceLoader = { kiff.thisDeviceId() }
      val proof = runCatching { planque.grantsReadProof { signer.signConfirmed(it) } }.getOrNull()
      val setup = cloud.setupView(id, proof, connectedAgain).let { v -> v.copy(cardUnitExceptions = v.cardUnitExceptions.filterNot { it.id in _state.value.dismissedCardUnits }) }
      if (gen == shownGeneration()) _state.update { it.copy(tafSetups = it.tafSetups + (tafId to setup), tafSetupErrors = it.tafSetupErrors - tafId) }
    } catch (e: CancellationException) { throw e
    } catch (e: Exception) { if (gen == shownGeneration()) _state.update { it.copy(tafSetupErrors = it.tafSetupErrors + (tafId to ErrorWords.of(e))) } }
  }

  /** Activity's cached pages as written, with any request KIFF took a Dismiss for left out: a 304, a failure or a cancel included. */
  private fun SourcePages<bot.tafs.app.kiff.TafActivityPage>.without(dismissed: Set<String>) =
    if (dismissed.isEmpty()) this else copy(pages = pages.map { p -> p.copy(cardUnitExceptions = p.cardUnitExceptions.filterNot { it.id in dismissed }) })

  suspend fun loadActivityPage(tafId: String, filter: String, more: Boolean = false, selection: String = "") {
    val id = _state.value.taf(tafId)?.cloudId ?: return
    val key = "$tafId:$filter:$selection"
    val old = _state.value.activityPages[key] ?: SourcePages()
    if (old.loading || (more && old.pages.lastOrNull()?.nextCursor == null)) return
    val gen = shownGeneration()
    _state.update { it.copy(activityPages = it.activityPages + (key to old.copy(loading = true, error = null).without(it.dismissedCardUnits))) }
    try {
      val result = cloud.activityPage(id, filter, if (more) old.pages.lastOrNull()?.nextCursor else null, if (more) null else old.firstEtag, selection)
      if (gen != shownGeneration()) return
      val page = result.value?.let { p -> p.copy(cardUnitExceptions = p.cardUnitExceptions.filterNot { it.id in _state.value.dismissedCardUnits }) }
      val next = if (page == null) old else SourcePages(if (more) old.pages + page else listOf(page), if (more) old.firstEtag else result.etag)
      _state.update { it.copy(activityPages = it.activityPages + (key to next.copy(loading = false).without(it.dismissedCardUnits))) }
    } catch (e: CancellationException) {
      if (gen == shownGeneration()) _state.update { it.copy(activityPages = it.activityPages + (key to old.copy(loading = false).without(it.dismissedCardUnits))) }
      throw e
    } catch (e: Exception) {
      if (gen != shownGeneration()) return
      if (e is CloudError && e.status == 409 && more) {
        _state.update { it.copy(activityPages = it.activityPages - key) }; loadActivityPage(tafId, filter, false, selection)
      } else _state.update { it.copy(activityPages = it.activityPages + (key to old.copy(error = ErrorWords.of(e)).without(it.dismissedCardUnits))) }
    }
  }

  /**
   * One page of a taf's Activity section ([bot.tafs.app.kiff.TafsCloud.activitySection]): no section where tafs cloud serves
   * none yet, so Activity draws its case list; the error in the person's words when the read failed.
   */
  suspend fun loadActivitySection(tafId: String, kind: String, cursor: String?): bot.tafs.app.kiff.SectionRead {
    val id = _state.value.taf(tafId)?.cloudId ?: return bot.tafs.app.kiff.SectionRead()
    return try {
      bot.tafs.app.kiff.SectionRead(cloud.activitySection(id, kind, cursor))
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      bot.tafs.app.kiff.SectionRead(error = ErrorWords.of(e))
    }
  }

  suspend fun loadRunPage(tafId: String, more: Boolean = false, all: Boolean = false) {
    val id = _state.value.taf(tafId)?.cloudId ?: return
    val key = "$tafId:$all"; val old = _state.value.runPages[key] ?: SourcePages()
    if (old.loading || (more && old.pages.lastOrNull()?.nextCursor == null)) return
    val gen = shownGeneration()
    _state.update { it.copy(runPages = it.runPages + (key to old.copy(loading = true, error = null))) }
    try {
      val result = cloud.runsPage(id, if (more) old.pages.lastOrNull()?.nextCursor else null, if (more) null else old.firstEtag, if (all) 20 else 3)
      if (gen != shownGeneration()) return
      val next = if (result.value == null) old else SourcePages(if (more) old.pages + result.value else listOf(result.value), if (more) old.firstEtag else result.etag)
      _state.update { it.copy(runPages = it.runPages + (key to next.copy(loading = false))) }
    } catch (e: CancellationException) {
      // Stopped before anything was read (its view went away): nothing is kept, so the next look reads it again rather than
      // finding an empty list that isn't being read.
      if (gen == shownGeneration()) _state.update { it.copy(runPages = if (old.pages.isEmpty()) it.runPages - key else it.runPages + (key to old.copy(loading = false))) }
      throw e
    } catch (e: Exception) { if (gen == shownGeneration()) _state.update { it.copy(runPages = it.runPages + (key to old.copy(error = ErrorWords.of(e)))) } }
  }

  /** Sound for alerts on this phone. */
  fun setAlertSound(on: Boolean) {
    secrets.save(if (on) "1" else "0", ALERT_SOUND)
    _state.update { it.copy(alertSound = on) }
    scope.launch { syncPush() }
  }

  /**
   * Tells tafs cloud this phone's token again (tokens change), with a secret it hasn't confirmed yet if there is one, and learns
   * whether the account's alerts are set up. Only for a phone whose owner turned alerts on.
   */
  suspend fun syncPush() {
    if (_state.value.mode != Mode.kiff || !push.available) return
    // Alerts off: a phone that serves a watch still takes its background pushes, and only those (docs/watch-wear.md, Delivery).
    if (!(alertsWanted() || pendingHandoff() != null)) return syncBackgroundPush()
    // A hand-off tafs cloud didn't take is the owner's yes already given: it's handed over again here, with no new confirmation.
    val token = pushToken ?: push.token()?.also { pushToken = it } ?: return
    val generation = accountGeneration
    val handoff = pendingHandoff()
    if (secrets.load(ALERTS_ON) == "0" && handoff != null) {
      attempt { cloud.keepAlerts(handoff.target) } ?: return
      if (generation == accountGeneration) keepHandoff(null)
      return
    }
    val status = attempt { cloud.registerPush(token, _state.value.alertSound, handoff?.target, kinds = savedAlertKinds()) } ?: return
    if (generation != accountGeneration) return
    if (handoff != null) {
      keepHandoff(null)
      secrets.save("1", ALERTS_ON)
    }
    applyPush(status)
  }

  /**
   * Turns on alerts for the account's held calls, so they reach this phone with tafs closed: the owner allows notifications and
   * confirms; the phone points the account's KIFF alert target at tafs cloud (a signed setup call) and hands tafs cloud the
   * target's signing secret with its push token. A secret tafs cloud didn't take last time is handed over again first, without
   * registering a new one. True once done.
   */
  suspend fun turnOnAlerts(): Boolean {
    val tenant = kiffTenant
    if (_state.value.mode != Mode.kiff || !_state.value.sessionHasKey || tenant == null) {
      fail(Words.Alert.signInAgain)
      return false
    }
    if (!push.available) {
      fail(Words.Alert.notInBuild)
      return false
    }
    if (_state.value.turningOnAlerts) return false
    _state.update { it.copy(turningOnAlerts = true) }
    try {
      val generation = accountGeneration
      if (!push.allowed()) {
        // Android no longer asks once declined: the guided dialog, with the way to the switch, not a bare "Not done".
        _state.update { it.copy(alertsBlocked = true) }
        return false
      }
      val token = pushToken ?: push.token()?.also { pushToken = it }
      if (token == null) {
        fail(Words.Alert.noPushTokenDevice(bot.tafs.app.model.ThisDevice.word))
        return false
      }
      var handoff = pendingHandoff()
      if (handoff == null) {
        // No fingerprint first: it signed a message nothing sent or checked. The alert target's registration is signed with this
        // phone's device key (a setup call), as when alerts are kept, never the approval key. One prompt fewer before a first job.
        if (generation != accountGeneration) return false
        kiff.tenant = tenant
        val signer = signer
        kiff.setupSigner = { signer.signConfirmed(it) }
        try {
          val target = kiff.registerAlertTarget(cloud.alertsUrl)
          if (generation != accountGeneration) return false
          // Kept before anything else can fail: KIFF already signs with this secret.
          handoff = AlertHandoff(tenant, target)
          keepHandoff(handoff)
        } catch (e: CancellationException) {
          throw e
        } catch (e: KiffError.Server) {
          if (e.status == 403) {
            fail(
              if ((e.message ?: "").contains("phone_alert_url_forbidden") || (e.message ?: "").contains("app backend")) Words.Alert.kiffDoesntSend
              else Words.Alert.roleCant,
            )
          } else {
            fail(Words.Alert.notOn(why = ErrorWords.of(e)))
          }
          return false
        } catch (e: Exception) {
          fail(Words.Alert.notOn(why = ErrorWords.of(e)))
          return false
        } finally {
          kiff.setupSigner = null
        }
      }
      return try {
        val status = cloud.registerPush(token, _state.value.alertSound, handoff.target, kinds = savedAlertKinds())
        if (generation != accountGeneration) return false
        keepHandoff(null)
        secrets.save("1", ALERTS_ON)
        applyPush(status)
        // Home's "Turn on alerts" is tafs cloud's to tick: read its steps again now, not at the next refresh (the step stays working
        // until then, as turningOnAlerts is still set).
        if (status.alerts) loadReady(generation)
        status.alerts
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        if (generation == accountGeneration) {
          fail(Words.Alert.notOnForPhone(why = ErrorWords.of(e)))
          _state.update { it.copy(alertsReady = false) }
        }
        false
      }
    } finally {
      _state.update { it.copy(turningOnAlerts = false) }
    }
  }

  // MARK: Coach

  /** Looks for the account's Setup on tafs cloud: null until it is started (from an iPhone, for now). */
  suspend fun loadCoach() {
    if (_state.value.mode != Mode.kiff) return
    val generation = accountGeneration
    val setup = try {
      cloud.setupRead()
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(coachChecked = true, chatErrors = it.chatErrors + (COACH_CHAT to Words.Coach.notReached(why = ErrorWords.of(e)))) }
      return
    }
    if (generation == accountGeneration) {
      val coach = setup.setup
      // No Coach yet: tafs cloud's first start, when it sends one the phone may sign, is drawn as Coach's tools step, whose one
      // button starts Coach and gives it its tools under one fingerprint.
      val start = setup.start?.takeIf { coach == null && it.startable }
      // Coach talks first: its first start is its agent alone, signed by the device key, with nothing asked.
      talksFirstServed = coach == null && setup.start?.talksFirstAlone == true
      showTalksFirst()
      // tafs cloud set a new account's zone from this phone's: times show in it, and the question isn't asked.
      setup.timeZone?.let { zone ->
        AccountTime.use(zone)
        _state.update { s -> s.copy(kiffAccount = s.kiffAccount?.copy(timeZone = zone), timeZoneOffer = s.timeZoneOffer?.takeIf { it != zone }) }
      }
      // A new start is drawn with no check until its own comes back: never the last start's lines under this one.
      if (_state.value.coachStart != start) _coachDraftCheck.value = null
      _state.update {
        it.copy(
          coachCloudId = coach?.id, coachAgent = coach?.kiffAgent, coachChecked = true, coachStart = start,
          coachTools = if (coach == null) start?.tools else setup.tools, chatErrors = it.chatErrors - COACH_CHAT,
        )
      }
      // Shown = signed: KIFF's own words for the draft's exact bytes, asked by this phone, before the step is drawn.
      val checked = start?.let { checkCoachDraft(it) }
      if (generation == accountGeneration) _coachDraftCheck.value = checked
    }
    loadRecipes()
  }

  /** Reads the recipes a new Coach conversation opens to. Not read, the conversation opens without them; Coach still takes any job. */
  suspend fun loadRecipes() {
    if (_state.value.mode != Mode.kiff) return
    val generation = accountGeneration
    val recipes = try {
      cloud.recipes()
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      return
    }
    if (generation == accountGeneration) _state.update { it.copy(recipes = recipes) }
  }

  /** Reads the gallery: every job, and the strip's. A tafs cloud without it, or a read that fails, leaves what was read. */
  suspend fun loadGallery() {
    if (_state.value.mode != Mode.kiff) return
    val generation = accountGeneration
    val gallery = try {
      cloud.gallery()
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      return
    }
    if (generation == accountGeneration) _state.update { it.copy(gallery = gallery) }
  }

  /** The calendar shows another view or date: kept in the state, so a rotation keeps it. */
  fun showCalendar(calendar: bot.tafs.app.model.CalendarState) {
    _state.update { it.copy(calendarState = calendar) }
  }

  /**
   * One calendar day for the watch (docs/watch-wear.md): [day], or today in the account's zone, read from tafs cloud for that day
   * alone; the calendar screen's own read is left as it is. Null when not signed in.
   */
  suspend fun calendarDay(day: String?): Pair<String, bot.tafs.app.kiff.CalendarRead>? {
    if (_state.value.mode != Mode.kiff) return null
    val zone = _state.value.kiffAccount?.timeZone?.let { runCatching { java.time.ZoneId.of(it) }.getOrNull() } ?: java.time.ZoneId.systemDefault()
    val shown = day ?: bot.tafs.app.model.CalendarMath.today(zone, clock())
    return shown to cloud.calendar(shown, shown)
  }

  /** Files' store (docs/android-app.md, Files): tafs cloud's routes, with this session's token. */
  val filesStore: bot.tafs.app.files.FilesStore get() = bot.tafs.app.files.TafsCloudFilesStore(cloud)

  /** The watch's days (docs/android-app.md, From your watch): tafs cloud's routes, with this session's token. */
  val watchDaysStore: bot.tafs.app.watch.WatchDaysStore get() = bot.tafs.app.watch.TafsCloudWatchDaysStore(cloud)

  /** The taf behind tafs cloud's id, as the calendar names it, when this person has it listed. */
  fun tafIdForCloud(cloudId: String): String? = _state.value.tafs.firstOrNull { it.cloudId == cloudId }?.id

  /** Reads the calendar for the selected month's grid ([bot.tafs.app.model.CalendarMath.range]): one read draws its day, week and month. */
  suspend fun loadCalendar(calendar: bot.tafs.app.model.CalendarState) {
    if (_state.value.mode != Mode.kiff) return
    val (from, to) = bot.tafs.app.model.CalendarMath.range(calendar.selected)
    val generation = accountGeneration
    _state.update { it.copy(calendarError = null) }
    try {
      val read = cloud.calendar(from, to)
      if (generation == accountGeneration) _state.update { it.copy(calendar = read, calendarError = null) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(calendarError = Words.Home.calendarNotRead(why = ErrorWords.of(e))) }
    }
  }

  /**
   * Reads the person's AI-data consent. After sign-in and at launch ([ask]), its screen shows while it isn't given, before anything
   * they write is sent; read for Account, it never brings the screen back after Not now. Unread (tafs cloud not reached), or with
   * no words to draw, nothing shows: tafs cloud still refuses every model turn until it's given.
   */
  suspend fun loadAIConsent(ask: Boolean = false) {
    if (_state.value.mode != Mode.kiff) return
    val generation = accountGeneration
    val read = attempt { cloud.aiConsent() }?.takeIf { it.drawable } ?: return
    // A yes tafs cloud still counts, at an earlier version, with what's new it still serves: shown at launch, as the yes not given is.
    val due = !read.given || read.upgradeDrawable
    if (generation == accountGeneration) _state.update { it.copy(aiConsent = read, aiConsentAsked = if (ask) due else it.aiConsentAsked && due) }
  }

  /** The first-run welcome for this session, as tafs cloud says ([loadWelcome]). */
  enum class Welcome { Unread, Show, Skip }

  /**
   * Whether this session shows "You're connected." and Let's go (docs/onboarding.md): [Welcome.Unread] until tafs cloud answers,
   * then its answer. Kept per person by tafs cloud, never by the phone. Beside [state]: AppState's constructor is at the JVM's limit.
   */
  private val _welcome = MutableStateFlow(Welcome.Unread)
  val welcome: StateFlow<Welcome> = _welcome.asStateFlow()

  /** The read under way and its decision, so the sign-in's start and the sheets share one `GET`. */
  private var welcomeDecision: Job? = null

  /**
   * Asks tafs cloud whether to show the welcome, and waits for its decision. [useSession] starts the read the moment the session
   * is taken, apart from the account's other reads, so its answer is usually in before the sheet draws; the sheets ask too, and
   * share that read. Only `show: true` shows it. No answer, an error, or none within [WELCOME_WAIT_MS], and it's skipped: missing
   * the sheet once is better than showing it to someone who has seen it, or keeping them waiting on a slow network.
   */
  suspend fun loadWelcome() {
    startWelcomeRead()?.join()
  }

  /**
   * The read and its deadline. The read runs on its own, so the deadline holds even while a blocking network read hasn't
   * returned (a timeout around the read itself waits for it); an answer after the deadline changes nothing.
   */
  private fun startWelcomeRead(): Job? {
    if (_state.value.mode != Mode.kiff || _welcome.value != Welcome.Unread) return null
    welcomeDecision?.takeIf { it.isActive }?.let { return it }
    val generation = accountGeneration
    // The same answer says whether the page about the yes was read (yesRead): kept for this session's next fingerprint.
    val read = scope.async {
      attempt { cloud.welcomeRead() }?.also {
        if (generation == accountGeneration) {
          if (it.yesRead) yesRead = true
          firstCardShows = it.firstCardShows
        }
      }?.welcome?.show
    }
    return scope.launch {
      val show = kotlinx.coroutines.withTimeoutOrNull(WELCOME_WAIT_MS) { read.await() }
      if (read.isActive) read.cancel()
      if (generation == accountGeneration && _welcome.value == Welcome.Unread) _welcome.value = if (show == true) Welcome.Show else Welcome.Skip
    }.also { welcomeDecision = it }
  }

  /**
   * Let's go: the sheet goes at once, and tafs cloud keeps that this person has seen it, for every device. Not kept (a 503,
   * no connection), it shows once more at their next sign-in, which is said in the diagnostics.
   */
  fun welcomeSeen() {
    if (_welcome.value != Welcome.Show) return
    _welcome.value = Welcome.Skip
    if (_state.value.mode != Mode.kiff) return
    scope.launch {
      if (attempt { cloud.welcomeSeen() } == null) bot.tafs.app.drive.DriveDiagnostics.error("welcome: Let's go not kept by tafs cloud")
    }
  }

  /**
   * The page about the yes, asked of the person (`first_yes`): up while [firstYes] holds one. [why] when "Why?" opened it, beside a
   * fingerprint: then it only says, and nothing is approved or kept.
   */
  class FirstYesAsk internal constructor(val why: Boolean, internal val answer: CompletableDeferred<Boolean?>)

  private val _firstYes = MutableStateFlow<FirstYesAsk?>(null)

  /** The page about the yes while it's up. Beside [state]: AppState's constructor is at the JVM's limit. */
  val firstYes: StateFlow<FirstYesAsk?> = _firstYes.asStateFlow()

  /** tafs cloud said, whole, that this person read the page, or they read it here in this session: not asked again. */
  @Volatile private var yesRead = false

  /**
   * Before a fingerprint, every one the phone asks (`FirstYesAuthenticator`): true at once when this person has read the page
   * about the yes; else the page, and true once they go on from it, which tafs cloud keeps for every device. False when they
   * leave it: nothing is approved, nothing kept, and nobody was asked for a fingerprint. A second ask while the page is up waits
   * for its answer. Sample data asks nothing: no yes there is anybody's.
   */
  suspend fun askFirstYes(): Boolean {
    if (_state.value.mode != Mode.kiff || yesRead) return true
    val generation = accountGeneration
    val up = _firstYes.value?.takeIf { !it.why }
    val ask = up ?: FirstYesAsk(why = false, CompletableDeferred()).also { _firstYes.value = it }
    // true: read, and on; null: no page this app could say, so on as before, with nothing kept; false: left.
    val go = try { ask.answer.await() } finally { if (up == null) _firstYes.update { if (it === ask) null else it } }
    if (go == false || generation != accountGeneration) return false
    if (go == true && up == null) {
      yesRead = true
      scope.launch {
        if (attempt { cloud.yesSeen() } == null) bot.tafs.app.drive.DriveDiagnostics.error("first yes: read not kept by tafs cloud")
      }
    }
    return true
  }

  /** "Why?" beside a fingerprint: the page about the yes, to read, with nothing to approve and nothing kept. */
  fun whyFirstYes() {
    if (_firstYes.value == null) _firstYes.value = FirstYesAsk(why = true, CompletableDeferred())
  }

  /** The page's answer: [go] for its button, false for Not now or Back. Opened by "Why?", it only closes. */
  fun answerFirstYes(go: Boolean) {
    val ask = _firstYes.value ?: return
    _firstYes.value = null
    ask.answer.complete(go && !ask.why)
  }

  /** No page about the yes this app can say (its flow unreadable): the fingerprint is asked as before, and nothing is kept as read. */
  fun firstYesUnsaid() {
    val ask = _firstYes.value ?: return
    _firstYes.value = null
    ask.answer.complete(if (ask.why) false else null)
  }

  /** Another session: what this one read is asked again, and a page that's up goes with nothing approved. */
  private fun forgetFirstYes() {
    yesRead = false
    _firstYes.getAndUpdate { null }?.answer?.complete(false)
    firstCardShows = false
    _firstCard.value = null
  }

  /** The first Card's page, up over Coach's approval card it came from: Approve on it goes on only by its own button. */
  class FirstCardAsk internal constructor(val card: SetupComponent, internal val digest: String?, internal val draft: String?)

  private val _firstCard = MutableStateFlow<FirstCardAsk?>(null)

  /** The first Card's page while it's up. Beside [state]: AppState's constructor is at the JVM's limit. */
  val firstCard: StateFlow<FirstCardAsk?> = _firstCard.asStateFlow()

  /** tafs cloud's `first_card.show` for this session, read with the welcome; once they go on from the page here, it isn't asked again. */
  @Volatile private var firstCardShows = false

  /**
   * Whether Approve on [c] shows the first Card's page first (contracts/flows/welcome.json, `first_card`): a taf's Card from KIFF,
   * read here to draw on it, and tafs cloud saying this person hasn't approved one yet. Not on sample data, and not for a draft
   * KIFF reads with no Card to issue (its `no_tools`, the flow's `no_card`): the page would show a Card with nothing in it.
   */
  private fun firstCardFirst(c: SetupComponent): Boolean {
    val s = _state.value
    val draft = c.draft?.let { s.setupDrafts[it] } ?: return false
    return s.mode == Mode.kiff && firstCardShows && c.type == "approval" && draft.noTools != true
  }

  /**
   * The page's answer, by the flow's buttons: `approve` (Looks right) goes on to the approval, the page about the yes first where
   * it isn't read; `coach` (Change something) and `back` (Not now, or closing it) leave it, with nothing approved.
   */
  fun answerFirstCard(to: String) {
    val ask = _firstCard.value ?: return
    _firstCard.value = null
    if (to != APPROVE_PAGE) return
    firstCardShows = false
    scope.launch { restartable({ startApproval(ask.card, ask.digest, ask.draft) }) { approveCoach(ask.card, ask.digest, ask.draft) } }
  }

  /** The person allows AI use, for the version of the words on their screen. Words changed since come back to read again. */
  suspend fun allowAI() = answerAIConsent { cloud.giveAIConsent(it.version) }

  /** The person withdraws it, from Account. */
  suspend fun withdrawAI() = answerAIConsent { cloud.withdrawAIConsent() }

  /**
   * "Not now": the screen goes; no yes is sent, and it shows again when they write to a taf or Coach. On what's new for a yes
   * still counted, the yes stays as it is, and tafs cloud keeps the Not now, so what's new isn't served again for that version.
   * Not kept (no connection, a 503), it shows once more at the next launch, which is said in the diagnostics.
   */
  fun notNowAI() {
    val upgrade = _state.value.aiConsent?.takeIf { it.upgradeDrawable && _state.value.mode == Mode.kiff }
    _state.update { it.copy(aiConsentAsked = false, aiConsentError = null) }
    upgrade?.let { shown ->
      scope.launch {
        if (attempt { cloud.aiConsentUpgradeSeen(shown.version) } == null) bot.tafs.app.drive.DriveDiagnostics.error("ai consent: Not now on what's new not kept by tafs cloud")
      }
    }
  }

  private suspend fun answerAIConsent(call: suspend (bot.tafs.app.kiff.AIConsent) -> bot.tafs.app.kiff.AIConsent) {
    val shown = _state.value.aiConsent ?: return
    if (_state.value.mode != Mode.kiff || _state.value.aiConsentBusy) return
    val generation = accountGeneration
    _state.update { it.copy(aiConsentBusy = true, aiConsentError = null) }
    try {
      val now = call(shown)
      if (generation == accountGeneration) _state.update { it.copy(aiConsent = now, aiConsentAsked = false) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      // Words changed since they read them (409): the new ones are shown, to read and allow again.
      val cloudError = e as? bot.tafs.app.kiff.CloudError
      if (generation == accountGeneration) _state.update { it.copy(aiConsentError = cloudError?.message ?: ErrorWords.of(e)) }
      if (cloudError?.status == 409) loadAIConsent()
    } finally {
      if (generation == accountGeneration) _state.update { it.copy(aiConsentBusy = false) }
    }
  }

  /** Reads the account's "Show suggestions" setting, for Account. */
  suspend fun loadSuggestions() {
    if (_state.value.mode != Mode.kiff) return
    val generation = accountGeneration
    val read = attempt { cloud.suggestions() } ?: return
    if (generation == accountGeneration) _state.update { it.copy(suggestions = read) }
  }

  /**
   * Turns the account's suggestions off for good, or on again, in tafs cloud: it decides what a new Coach conversation shows, and
   * the recipes are read again. A refusal is said in tafs cloud's words.
   */
  suspend fun setSuggestions(show: Boolean) {
    if (_state.value.mode != Mode.kiff || _state.value.suggestionsBusy) return
    val generation = accountGeneration
    _state.update { it.copy(suggestionsBusy = true, suggestionsError = null) }
    try {
      val now = cloud.setSuggestions(show)
      if (generation == accountGeneration) _state.update { it.copy(suggestions = now) }
      loadRecipes()
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(suggestionsError = Words.Settings.suggestionsNotChanged(why = (e as? bot.tafs.app.kiff.CloudError)?.message ?: ErrorWords.of(e))) }
    } finally {
      if (generation == accountGeneration) _state.update { it.copy(suggestionsBusy = false) }
    }
  }

  /**
   * Starts Coach on this account, once, behind one confirmation: the phone gives Coach its tools, enrols with planque (planque gets
   * the phone's key and a connector key that connects tools and does nothing else), and Coach is started from a draft with no
   * tools, whose key tafs cloud claims, so it never reaches the phone. Done before the first message, so every grant Coach asks
   * for can be read and shown. Returns whether Coach is started; why not is in [AppState.coachStartError].
   */
  suspend fun startCoach(): Boolean {
    val tenant = kiffTenant
    if (_state.value.mode != Mode.kiff || !_state.value.sessionHasKey || tenant == null) {
      startFailed(Words.SignIn.againToSignDevice(bot.tafs.app.model.ThisDevice.word))
      return false
    }
    // Coach talking first is started with the device key alone, and only offered to a session holding this phone's approval key
    // (showTalksFirst): one KIFF has lost the key for stops here as any start does.
    val talksFirst = _coachTalksFirst.value && _state.value.coachCloudId == null
    // Set once the start's own read of Coach's tools failed or still said `to_give`: they're read again on the next thread read.
    var readToolsAgain = false
    // A phone with no approval key at all reads as view-only, and so as having lost one: talking first, it has nothing to lose.
    val keyless = talksFirst && _state.value.noApprovalKeyHere && !sessionHasApprovalKey
    if (_state.value.approvalKeyLost && !keyless) {
      startFailed(KiffClient.APPROVAL_KEY_LOST)
      return false
    }
    if (_state.value.planqueReady && _state.value.coachCloudId != null) return true
    if (_state.value.startingCoach) return false
    // tafs cloud's first start: Start's screen already shows what Coach is given, the Cards in KIFF's words among it, so the
    // first Send (or Start) starts Coach and gives its tools under one fingerprint, with no second screen.
    _state.value.coachStart?.takeIf { _state.value.coachCloudId == null && it.startable }?.let { return startCoachTogether(it) }
    // A phone that signed in before it could approve registers its approval key now, before anything is signed.
    if (!sessionHasApprovalKey && !keyless) registerApprovalKey()
    _state.update { it.copy(startingCoach = true, coachStartError = null) }
    val generation = accountGeneration
    val signer = signer
    val sign: (ByteArray) -> String = { signer.signConfirmed(it) }
    try {
      kiff.tenant = tenant
      kiff.setupSigner = sign
      planque.tenant = tenant
      planque.deviceLoader = { kiff.thisDeviceId() }
      planque.signer = sign
      var setup = _state.value.coachCloudId?.let { id -> CloudSetup(id, kiffAgent = _state.value.coachAgent) }
      // The draft this Start made, and its claim: set only when Coach wasn't there yet.
      var claim: Pair<String, CoachClaim>? = null
      try {
        // Whether Coach is there yet: a read, which makes nothing.
        if (setup == null) setup = cloud.setup()
        if (generation != accountGeneration) return false
        // One yes, before anything is made (Coach's connector key, its drafts). A first Start whose draft is signed by the
        // approval key in KIFF asks for that fingerprint and no other, so "once" stays true; otherwise the owner says yes here.
        // Talking first, a new Coach is asked nothing: its draft grants no Card and is signed by the device key alone.
        val asksNothing = setup == null && talksFirst
        val draftAsks = setup == null && sessionHasApprovalKey && !talksFirst
        if (!draftAsks && !asksNothing) {
          try {
            signer.sign("tafs.setup.v1|$tenant".toByteArray(), Words.Coach.Prompt.connectTools)
          } catch (e: SignerException) {
            notSigned(e, "").takeIf { it.isNotEmpty() }?.let { startFailed(it) }
            return false
          }
          if (generation != accountGeneration) return false
        }
        if (setup == null) {
          approvalReason = Words.Coach.Prompt.start
          val draft = kiff.submitNoToolsDraft(COACH_AGENT, "Coach", signedBy = if (asksNothing) sign else null)
          if (generation != accountGeneration) return false
          // KIFF answers with exactly one: the claim secret, or to a session that approves nothing, the claim sealed to tafs
          // cloud. Both, or neither, isn't KIFF's answer: nothing is claimed.
          val answered = coachClaim(draft)
          if (answered == null) {
            startFailed(Words.Coach.didntStart(why = ErrorWords.OURS))
            return false
          }
          claim = draft.id to answered
        }
        keepKiffAlerts()
        if (!enrolForCoach(::startFailed)) return false
        if (generation != accountGeneration) return false
        claim?.let { (draft, answered) ->
          setup = when (answered) {
            is CoachClaim.Secret -> cloud.startSetup(draft, answered.value)
            is CoachClaim.Sealed -> cloud.startSetupSealed(draft, answered.value)
          }
        }
      } catch (e: SignerException) {
        if (generation == accountGeneration) notSigned(e, "").takeIf { it.isNotEmpty() }?.let { startFailed(it) }
        return false
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        if (generation == accountGeneration) startFailed(Words.Coach.couldntStart(why = ErrorWords.of(e)))
        return false
      }
      val started = setup ?: return false
      if (generation != accountGeneration) return false
      _state.update { it.copy(coachCloudId = started.id, coachAgent = started.kiffAgent, coachChecked = true) }
      // Coach's tools are given in one place only, their own step, in tafs cloud's words, behind their own fingerprint: never
      // inside another confirmation. Still to give, the step is asked: at the end of a first Start, or on a phone that just
      // enrolled for a Coach already there.
      loadCoachTools()
      readToolsAgain = _state.value.coachTools?.toGive != false
      // Talking first, the tools aren't asked at the end of the start: they come when Coach's plan first needs one (docs/coach.md).
      if (talksFirst) { talksFirstServed = false; _coachTalksFirst.value = false }
      else if (generation == accountGeneration && _state.value.coachTools?.toGive == true) _state.update { it.copy(coachToolsAsked = true) }
    } finally {
      planque.signer = null
      kiff.setupSigner = null
      if (generation == accountGeneration) _state.update { it.copy(startingCoach = false) }
    }
    refreshConnections()
    readThread(COACH_CHAT)
    // Set after the thread read just above, so the tools are read again on a later one, not within the same second.
    if (generation == accountGeneration) coachToolsReadAgain = readToolsAgain
    return true
  }

  /**
   * Enrols this phone with planque for Coach, once: planque gets the phone's key and, unless the account's enrolled one still
   * stands (`kept`), a connector key minted with a signed setup call, never kept here. False, with why said through [failed],
   * when it didn't go. [kiff]'s and [planque]'s signers are the caller's, under the confirmation it took.
   */
  /**
   * planque's answer to a keyless enrolment that asks for a key: `409 needs_key`, and only that. Every planque takes a keyless
   * enrolment now (planque#248), so a 400 is a body it couldn't read, and an enrolment with a key would fail the same way.
   */
  internal fun needsConnectorKey(e: PlanqueError.Server): Boolean = e.status == 409 && e.code == "needs_key"

  /**
   * planque wants this phone's enrolment signed in an approval window (`window_required`, once the window is required): a phone
   * with no approval key can't open one, so it says how to get one (a screen lock, or signing in again where KIFF keeps the
   * session view-only). Said once: nothing is tried again until the person starts again. With an approval key, as any refusal.
   */
  private fun enrolNeedsWindow(e: PlanqueError.Server): String = when {
    _state.value.approvalViewOnly -> Words.Approval.viewOnly
    !sessionHasApprovalKey -> Words.Approval.setAScreenLock
    else -> Words.Coach.connectingNotSetUp(why = ErrorWords.of(e))
  }

  /**
   * The enrolment as before, and once more in an approval window only when planque asks for one (`window_required`, once the
   * window is required): behind the approval key's own fingerprint, as `routineInWindow` opens it, so a phone pays that second
   * fingerprint only where planque requires the window, never while it doesn't. Tried in a window once: a refusal there goes to
   * the caller as any other. A phone with no approval key can't open one, so its refusal goes on to [enrolNeedsWindow].
   */
  private suspend fun <T> enrolInWindowIfAsked(call: suspend () -> T): T = try {
    call()
  } catch (e: PlanqueError.Server) {
    if (e.status != 403 || e.code != KiffClient.WINDOW_REQUIRED || !sessionHasApprovalKey) throw e
    routineInWindow(Words.Coach.Prompt.start) { call() }
  }

  /**
   * What tafs cloud claims Coach's key with, from KIFF's answer to Coach's first draft: exactly one of the claim secret or, to a
   * session that approves nothing, the claim sealed to tafs cloud. Both or neither isn't KIFF's answer: null, and nothing is
   * claimed (as Linux's `talks_first.rs`).
   */
  internal fun coachClaim(draft: bot.tafs.app.kiff.AgentDraft): CoachClaim? {
    val secret = draft.claimSecret?.takeIf { it.isNotBlank() }
    val sealed = draft.sealedClaim?.takeIf { it.isNotBlank() }
    return when {
      secret != null && sealed == null -> CoachClaim.Secret(secret)
      sealed != null && secret == null -> CoachClaim.Sealed(sealed)
      else -> null
    }
  }

  private suspend fun enrolForCoach(failed: (String) -> Unit): Boolean {
    if (_state.value.planqueReady) return true
    try {
      // Asked first with no key: `kept: true` is set up, and nothing is minted, since a phone can't revoke a connector key and a
      // new one would be left live in KIFF. Only planque saying it needs one (`409 needs_key`) mints one and hands it over. A 2xx
      // without `kept: true` mints nothing and stops, as on every app until planque says what it means: the next Start asks again. Anything else (not reached, a 5xx, a replayed signature, a 400,
      // which planque sends only for a body it can't read, a window that ended) goes to the caller as it did,
      // with nothing minted: a key minted then, its enrolment failing too, would be left live and held by no device. The next
      // Start asks again.
      // The whole enrolment (asked with no key, then with one if planque needs it) is one sequence, so a window planque asks for
      // holds for both of its calls: one fingerprint, never one per call. The key is minted once and kept, so a sequence that
      // goes again in the window hands over the same key, never a second one.
      var minted: String? = null
      suspend fun enrolSteps(): Boolean {
        val needsKey = try {
          if (!planque.enrol(signer.publicKeyDER).kept) return false
          false
        } catch (e: PlanqueError.Server) {
          if (!needsConnectorKey(e)) throw e
          true
        }
        if (needsKey) {
          val tenant = kiffTenant
          val key = minted ?: unheldConnectorKey?.takeIf { it.first == tenant }?.second ?: kiff.mintConnectorKey()
          minted = key
          if (tenant != null) unheldConnectorKey = tenant to key
          try {
            planque.enrol(signer.publicKeyDER, key)
          } catch (e: PlanqueError.Server) {
            // Only a 400 is planque refusing the key itself (KIFF didn't take it, or it isn't this account's connector), so it's
            // no use again. Every other answer keeps it: a window, a signature refused, a 409 for an enrolment that changed
            // meanwhile, a 5xx or planque not reached are about the call, and the key never reached planque's store.
            if (e.status == 400) unheldConnectorKey = null
            throw e
          }
          unheldConnectorKey = null
        }
        return true
      }
      if (!enrolInWindowIfAsked { enrolSteps() }) {
        failed(CoachWords.CONNECTING_FAILED)
        return false
      }
    } catch (e: CancellationException) {
      throw e
    } catch (e: KiffError.Server) {
      failed(if (e.status == 403) Words.Coach.connectAdminOnly else Words.Coach.connectingNotSetUp(why = ErrorWords.of(e)))
      return false
    } catch (e: PlanqueError.Server) {
      failed(
        when (e.status) {
          // A 409 with planque's code (a replayed signature, an enrolment that changed meanwhile) says why. Only one with no code,
          // from a planque that enrolled a single phone, is another device's.
          409 -> if (e.code == null) Words.Coach.connectOtherDevice else Words.Coach.connectingNotSetUp(why = ErrorWords.of(e))
          // planque couldn't check this phone with KIFF. KIFF's session works, so it isn't a sign-out.
          401 -> CoachWords.CONNECTING_FAILED
          403 -> if (e.code == KiffClient.WINDOW_REQUIRED) enrolNeedsWindow(e) else Words.Coach.connectingNotSetUp(why = ErrorWords.of(e))
          else -> Words.Coach.connectingNotSetUp(why = ErrorWords.of(e))
        },
      )
      return false
    }
    return true
  }

  /**
   * Coach's first start under one fingerprint, from tafs cloud's [start] (docs/coach.md): the batch for KIFF's gateway and Coach's
   * draft with its Cards, each body as tafs cloud wrote it, signed once together by the approval key (`kiff.requests.v1`, one
   * `signed_at`). Right after the fingerprint this phone enrols with planque, before anything goes to KIFF, so a refused
   * enrolment leaves no tools and no confirmed draft nobody claims. Then the batch, the draft once it answered, and tafs cloud
   * claims the draft's key. With every tool connected, [start] carries the draft alone, signed on its own. A draft refused after the batch
   * went in comes back on the next read as the draft alone. True once Coach is started; why not is in `coachToolsError`.
   */
  private suspend fun startCoachTogether(start: bot.tafs.app.kiff.CoachStart, asked: bot.tafs.app.kiff.Ask? = null): Boolean {
    val tenant = kiffTenant
    val failed: (String) -> Unit = { words -> _state.update { it.copy(coachToolsError = words) } }
    if (!_state.value.sessionHasKey || tenant == null) {
      failed(Words.SignIn.againToSignDevice(bot.tafs.app.model.ThisDevice.word))
      return false
    }
    if (_state.value.approvalKeyLost) {
      failed(KiffClient.APPROVAL_KEY_LOST)
      return false
    }
    val draftRequest = start.draft ?: return false
    if (_state.value.startingCoach) return false
    // Shown = signed (docs/coach.md, "Coach's tools step"): the draft is signed only as the exact bytes KIFF's own preview, asked
    // by this phone, worded ([bot.tafs.app.kiff.SignCheck]), and the tools batch signed with it connects only the step's tools,
    // as Coach's own control server here ([bot.tafs.app.kiff.CardStepCheck.batchMatches]). Otherwise nothing is signed.
    val checked = _coachDraftCheck.value
    // A body JCS can't write (a number past what it holds exactly) is never signed: the start fails, as an out-of-date Card.
    val draftBytes = bot.tafs.app.kiff.SignCheck.keyOf(draftRequest.body) ?: run {
      failed(VersionWords.OUT_OF_DATE_CARD)
      return false
    }
    val connectBytes = start.connect?.body?.let {
      bot.tafs.app.kiff.SignCheck.keyOf(it) ?: run {
        failed(VersionWords.OUT_OF_DATE_CARD)
        return false
      }
    }
    // Until tafs cloud's step stops writing Card figures into its own lines (`does`), those stay held to the draft as well
    // ([bot.tafs.app.kiff.CardStepCheck]): no step where neither check holds.
    if (start.words?.title?.isNotBlank() == true && (!start.cardStepSigns || !start.batchSigns(cloud.mcpUrl))) {
      failed(VersionWords.OUT_OF_DATE_CARD)
      return false
    }
    if (checked == null || checked.bytes != draftBytes || checked.out !is bot.tafs.app.kiff.SignCheck.Out.Sign ||
      (start.connect != null && checked.connections != connectBytes)
    ) {
      failed(VersionWords.OUT_OF_DATE_CARD)
      return false
    }
    // Approvals are set up here, at Start: a phone that signed in before it could approve registers its approval key now, and
    // nothing is signed unless KIFF holds it (the one signature over both requests is the approval key's).
    if (!sessionHasApprovalKey) registerApprovalKey()
    if (!sessionHasApprovalKey) {
      failed(approvalKeyRefused())
      return false
    }
    _state.update { it.copy(startingCoach = true, coachToolsError = null, coachStartError = null) }
    val generation = accountGeneration
    val signer = signer
    val sign: (ByteArray) -> String = { signer.signConfirmed(it) }
    val started = try {
      kiff.tenant = tenant
      kiff.setupSigner = sign
      planque.tenant = tenant
      planque.deviceLoader = { kiff.thisDeviceId() }
      planque.signer = sign
      val draft = if (start.together) {
        val connectRequest = start.connect ?: return false
        var batch: KiffClient.Prepared? = null
        var cards: KiffClient.Prepared? = null
        // One fingerprint for both, the time taken once the person approved: inside the prompt's success.
        val signature = signer.signApproval(Words.Coach.Prompt.start) {
          val signedAt = kiff.nextSignedAt()
          // A computer's ask for this step ([asked]): its stored batch, byte for byte, which [coachToolsAsked] held to this start.
          val b = asked?.let { kiff.prepare(connectRequest.method, connectRequest.path, it.body.toByteArray(), gateway = true, signedAt = signedAt) }
            ?: kiff.prepare(connectRequest.method, connectRequest.path, connectRequest.body, gateway = true, signedAt = signedAt)
          val c = kiff.prepare(draftRequest.method, draftRequest.path, draftBytes.toByteArray(), gateway = false, signedAt = signedAt)
          batch = b
          cards = c
          KiffClient.requestsMessage(tenant, signedAt, b.hash, c.hash)
        }
        val b = batch ?: return false
        val c = cards ?: return false
        // Enrolled before anything goes to KIFF, under the same confirmation.
        if (!enrolForCoach(failed)) return false
        if (generation != accountGeneration) return false
        // The batch first: KIFF refuses a Card naming an action no tool declares yet.
        kiff.sendTogether(b, signature, with = c.hash, ask = asked?.id)
        if (generation != accountGeneration) return false
        KiffClient.json.decodeFromString(bot.tafs.app.kiff.AgentDraft.serializer(), String(kiff.sendTogether(c, signature, with = b.hash)).ifEmpty { "{}" })
      } else {
        // Every tool connected already: the draft alone, behind its own fingerprint, taken first; then the enrolment; then the draft.
        var alone: KiffClient.Prepared? = null
        val signature = signer.signApproval(Words.Coach.Prompt.start) {
          kiff.prepare(draftRequest.method, draftRequest.path, draftBytes.toByteArray(), gateway = false, signedAt = kiff.nextSignedAt()).also { alone = it }.message
        }
        val d = alone ?: return false
        if (!enrolForCoach(failed)) return false
        if (generation != accountGeneration) return false
        KiffClient.json.decodeFromString(bot.tafs.app.kiff.AgentDraft.serializer(), String(kiff.sendSigned(d, signature)).ifEmpty { "{}" })
      }
      if (generation != accountGeneration) return false
      val secret = draft.claimSecret
      if (secret == null) {
        failed(Words.Coach.didntStart(why = ErrorWords.OURS))
        return false
      }
      keepKiffAlerts()
      cloud.startSetup(draft.id, secret)
    } catch (e: SignerException) {
      if (generation == accountGeneration) notSigned(e, "").takeIf { it.isNotEmpty() }?.let(failed)
      return false
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) failed(Words.Coach.couldntStart(why = ErrorWords.of(e)))
      // A draft refused after the batch went in: the next read carries the draft alone.
      if (generation == accountGeneration) loadCoach()
      return false
    } finally {
      planque.signer = null
      kiff.setupSigner = null
      if (generation == accountGeneration) _state.update { it.copy(startingCoach = false) }
    }
    if (generation != accountGeneration) return false
    // The start's own tools no longer stand for Coach's: only the read below may draw the tools row, never what the start showed.
    _state.update { it.copy(coachCloudId = started.id, coachAgent = started.kiffAgent, coachChecked = true, coachStart = null, coachToolsAsked = false, coachTools = null) }
    loadCoachTools()
    val readToolsAgain = _state.value.coachTools?.toGive != false
    refreshConnections()
    readThread(COACH_CHAT)
    // Set after the thread read just above, so the tools are read again on a later one, not within the same second.
    if (generation == accountGeneration) coachToolsReadAgain = readToolsAgain
    return true
  }

  /** The tools step put off, or done: the row above the conversation opens it again. */
  fun notNowCoachTools() = _state.update { it.copy(coachToolsAsked = false) }

  /** A logo's image from tafs cloud, for [bot.tafs.app.design.LogoStore]: only its own `/v1/logos/` paths. */
  suspend fun logo(path: String): ByteArray? = cloud.logo(path)

  private fun startFailed(words: String) = _state.update { it.copy(coachStartError = words) }

  /** Reads Coach's tools as KIFF has them, from tafs cloud: what's still to give, if anything. */
  suspend fun loadCoachTools() {
    if (_state.value.mode != Mode.kiff || _state.value.coachCloudId == null) return
    val generation = accountGeneration
    val tools = attempt { cloud.coachTools() } ?: return
    if (generation == accountGeneration) _state.update { it.copy(coachTools = tools) }
  }

  /**
   * Gives Coach its tools, as tafs cloud says they're still to give (`GET /v1/setup`'s `tools`, docs/coach.md): the batch of
   * connections, sent as it comes and signed; then Coach's Cards' draft, sent as it comes, behind its own fingerprint. The phone
   * builds neither: tafs cloud reads KIFF each time, so every phone of the account agrees. A name a vendor's tool holds stops it
   * before anything is sent, and says which. True once nothing's left to give.
   */
  suspend fun giveCoachTools(asked: bot.tafs.app.kiff.Ask? = null): Boolean {
    // Before Coach exists, its tools are given by starting it, under one fingerprint.
    if (_state.value.mode == Mode.kiff && _state.value.coachCloudId == null) {
      return _state.value.coachStart?.takeIf { it.startable }?.let { startCoachTogether(it) } ?: false
    }
    val tenant = kiffTenant ?: return false
    if (_state.value.mode != Mode.kiff || _state.value.coachCloudId == null) return false
    val generation = accountGeneration
    // The step the person read: their yes is to that, never to a later read of it.
    val shown = _state.value.coachTools
    val tools = try {
      cloud.coachTools()
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(coachToolsError = Words.Coach.toolsNotRead(why = ErrorWords.of(e))) }
      return false
    } ?: return false
    if (generation != accountGeneration) return false
    // tafs cloud's batch or Cards changed since the step was drawn (more tools, another draft): nothing is signed. The step is
    // drawn again from this read, and the next Give signs exactly that.
    if (tools.toGive && (shown == null || !sameToolsToGive(shown, tools))) {
      _state.update { it.copy(coachTools = tools, coachToolsError = VersionWords.OUT_OF_DATE_CARD) }
      return false
    }
    // Shown = signed for a later approval of Coach's Cards: when tafs cloud marks which tools this draft carries (`in_draft`),
    // those must be exactly what the draft signs ([bot.tafs.app.kiff.CardStepCheck]). Otherwise nothing is signed.
    val draftBody = tools.card?.body
    val step = tools.step
    if (tools.toGive && draftBody != null && step != null && step.marksDraft && !bot.tafs.app.kiff.CardStepCheck.matches(step, draftBody, "")) {
      _state.update { it.copy(coachTools = tools, coachToolsError = VersionWords.OUT_OF_DATE_CARD) }
      return false
    }
    // A computer's ask ([asked]) answers only the step as read now: its batch the very JSON of this read's, both halves there.
    if (asked != null && coachToolsAskedAfter(asked, tools)?.let { it == _askFrames.value[asked.id] } != true) {
      _state.update { it.copy(coachTools = tools, coachToolsError = VersionWords.OUT_OF_DATE_CARD) }
      return false
    }
    // And its tools batch, held to the same step once it's marked: only the step's tools, as Coach's own control server here.
    if (tools.toGive && !tools.batchSigns(cloud.mcpUrl)) {
      _state.update { it.copy(coachTools = tools, coachToolsError = VersionWords.OUT_OF_DATE_CARD) }
      return false
    }
    // Coach's Cards are signed from the body as their preview draws them: a Card that opens a category or is scoped, with no
    // lines of KIFF's for it, or one the preview leaves out, would be signed unread. Nothing is signed, the batch included.
    if (tools.toGive && tools.card?.unworded == true) {
      _state.update { it.copy(coachTools = tools, coachToolsError = Words.Approval.cardWordsMissing) }
      return false
    }
    _state.update { it.copy(coachTools = tools, coachToolsError = null) }
    when (tools.state) {
      "given" -> return true
      "taken" -> {
        _state.update { it.copy(coachToolsError = CoachWords.taken(tools.taken)) }
        return false
      }
      "unknown" -> {
        _state.update { it.copy(coachToolsError = CoachWords.TOOLS_UNKNOWN) }
        return false
      }
    }
    val signer = signer
    kiff.tenant = tenant
    kiff.setupSigner = { signer.signConfirmed(it) }
    // Which request was going, for the log line of a give that failed.
    var request = CoachGiveLog.BATCH
    try {
      // A computer's ask: its stored bytes, naming it, so KIFF closes the ask. Otherwise tafs cloud's batch as it comes.
      if (asked != null) kiff.connectBatchAsked(asked.body.toByteArray(), asked.id) else tools.connect?.let { kiff.connectBatch(it.body) }
      if (generation != accountGeneration) return false
      // Only Cards the step showed are given. tafs cloud drafts a Card over tools KIFF holds, so one that comes only once the
      // batch is in was never on the step: the step is drawn again with it, in KIFF's words, and the next Give gives it.
      tools.card?.let {
        // Its own fingerprint, in its own words: it gives Coach its Cards.
        approvalReason = Words.Coach.Prompt.giveCard
        request = CoachGiveLog.DRAFT
        kiff.submitDraft(it.body)
      }
    } catch (e: CancellationException) {
      throw e
    } catch (e: SignerException) {
      if (generation == accountGeneration) notSigned(e, "").takeIf { it.isNotEmpty() }?.let { words -> _state.update { it.copy(coachToolsError = words) } }
      return false
    } catch (e: Exception) {
      // The person reads the app's words; the log keeps which request failed and KIFF's status and codes (CoachGiveLog).
      CoachGiveLog.write(CoachGiveLog.line(request, e))
      if (generation == accountGeneration) _state.update { it.copy(coachToolsError = Words.Coach.toolsNotGiven(why = ErrorWords.of(e))) }
      return false
    } finally {
      kiff.setupSigner = null
    }
    if (generation != accountGeneration) return false
    loadCoachTools()
    // The batch went and the gateway took it, yet tafs cloud still asks for the very same batch: nothing was connected (the
    // gateway counted every tool as already there). Said, in tafs cloud's words when it sends them, never a silent redraw.
    val after = _state.value.coachTools
    if (tools.connect != null && after?.toGive == true && after.connect?.body == tools.connect.body) {
      _state.update { it.copy(coachToolsError = after.step?.notConnected?.takeIf { w -> w.isNotBlank() } ?: Words.Coach.toolsNotGiven(why = "").trim()) }
      return false
    }
    // True once nothing's left to give; a Card drafted after the batch is still to give, on the step drawn again.
    return _state.value.coachTools?.toGive != true
  }

  /** Whether [read] asks for exactly what [shown] showed: the same batch and the same Cards' draft, or the same none. */
  private fun sameToolsToGive(shown: bot.tafs.app.kiff.CoachTools, read: bot.tafs.app.kiff.CoachTools): Boolean =
    shown.connect?.body == read.connect?.body && shown.card?.body == read.card?.body

  // MARK: Coach's approvals (planque and KIFF)

  /** A fresh sign-in's list, answered: go on, signing this hash (none where planque served no list), or stop with [result]. */
  private sealed interface FreshYes {
    data class Go(val withSha256: String?) : FreshYes
    data class Stop(val result: Connected) : FreshYes
  }

  /**
   * Before a new sign-in's fingerprint: read alone, planque says which connections it brings back (`fresh_moves`), and the person
   * reads that list ([freshAsk]); their yes signs its hash (`with_sha256`). A list that can't be read stops it, nothing sent; none
   * served (a planque before the list) goes on as before, with no hash.
   */
  private suspend fun freshYes(grantId: String, generation: Int): FreshYes {
    val tenant = kiffTenant
    // Not set up for a sign-in from here: [connect] says so, in its own words.
    if (_state.value.mode != Mode.kiff || !_state.value.sessionHasKey || tenant == null || !_state.value.planqueReady || _state.value.approvalKeyLost) {
      return FreshYes.Go(null)
    }
    val alone = try {
      // Set as [connect] sets it, for its reads.
      planque.tenant = tenant
      planque.deviceLoader = { kiff.thisDeviceId() }
      val signer = signer
      planque.signer = { signer.signConfirmed(it) }
      try { planque.grantAlone(grantId) } finally { planque.signer = null }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      return FreshYes.Stop(Connected.Failed(Words.Connect.approveNotRead(why = ErrorWords.of(e)), "couldn't read what to approve: ${e.message}"))
    }
    val moves = alone?.freshMoves
    if (moves.isNullOrEmpty()) return FreshYes.Go(null)
    val answer = CompletableDeferred<Boolean>()
    _freshAsk.value = FreshAsk(grantId, moves, answer)
    val yes = try { answer.await() } finally { _freshAsk.update { if (it?.answer === answer) null else it } }
    if (!yes || generation != accountGeneration) return FreshYes.Stop(Connected.Stopped)
    return FreshYes.Go(bot.tafs.app.kiff.FreshMoves.sha256(moves))
  }

  /**
   * [connect], with a new sign-in's list read and answered first ([freshYes]) where it's one: asked for one ([fresh]), or a grant
   * planque marks `reconnect: fresh`. Kept out of [connect] itself, whose code is at the size the JVM allows a method.
   */
  private suspend fun connectAfterFreshList(cardId: String, grantId: String, shownDigest: String?, again: Boolean, fresh: Boolean): Connected {
    val result = connectFreshListed(cardId, grantId, shownDigest, again, fresh)
    // planque held the sign-in for its person's yes over the account it landed on: nothing moved yet ([landedYes]).
    return if (result is Connected.Landed) landedYes(result.grant, accountGeneration) else result
  }

  private suspend fun connectFreshListed(cardId: String, grantId: String, shownDigest: String?, again: Boolean, fresh: Boolean): Connected {
    val freshly = fresh || _state.value.grants.firstOrNull { it.id == grantId }?.reconnectsFresh == true
    if (!freshly) return connect(cardId, grantId, shownDigest, again = again, fresh = fresh)
    return when (val yes = freshYes(grantId, accountGeneration)) {
      is FreshYes.Stop -> yes.result
      is FreshYes.Go -> {
        // Read for this yes, served or not ([freshListRead]): "read, and none served" goes on with no hash, "never read" stops.
        val sha = yes.withSha256
        freshListRead.add(grantId)
        if (sha != null) freshListSigned[grantId] = sha
        try {
          connect(cardId, grantId, shownDigest, again = again, fresh = fresh)
        } finally {
          freshListRead.remove(grantId)
          if (sha != null) freshListSigned.remove(grantId, sha)
        }
      }
    }
  }

  /**
   * What a confirm came back as: held for its person's yes over the account it landed on (`fresh_landed`, [Connected.Landed]),
   * connected or listed ([Connected.Done]), or anything else ([Connected.Failed], [told] for Coach). Kept out of [connect], whose
   * code is at the size the JVM allows a method.
   */
  private fun confirmedAs(connected: Grant, vendor: String, told: String): Connected = when {
    connected.freshLanded != null -> Connected.Landed(connected)
    !connected.connected && !connected.listed -> Connected.Failed(CoachWords.notConnected(vendor), told = told)
    else -> Connected.Done(connected)
  }

  /**
   * A sign-in planque holds after the vendor's page, waiting for its person, before the fingerprint: the account it landed on,
   * its mode and what a yes brings back, as planque served them on the grant read alone (`fresh_landed`). [answerLandedAsk]
   * answers it; the yes signs this phone's own hash of exactly what's drawn. A StateFlow of its own, beside AppState.
   */
  data class LandedAsk(val grant: Grant, val view: bot.tafs.app.kiff.LandedView, internal val answer: CompletableDeferred<Boolean>)

  private val _landedAsk = MutableStateFlow<LandedAsk?>(null)
  val landedAsk: StateFlow<LandedAsk?> = _landedAsk

  /** The person's answer on the landed account's sheet: Yes goes on to the fingerprint; Not this account ends it, nothing sent. */
  fun answerLandedAsk(yes: Boolean) {
    val ask = _landedAsk.value ?: return
    _landedAsk.value = null
    ask.answer.complete(yes)
  }

  /**
   * The yes over the account a held sign-in landed on (`connect-landed`): read alone, planque says the account, its mode and what
   * the yes brings back; the person reads them ([landedAsk]); the approval key behind its own fingerprint signs this phone's own
   * hash of what it drew ([bot.tafs.app.kiff.LandedAccount.yesSha256]), never planque's and never inside a window. No hash of
   * its own (the list couldn't be read, or planque's isn't what's drawn): no yes, and planque's "read them again" stands.
   * planque's own refusal (changed, expired, unnamed) is said in its words. "Not this account" sends nothing: the new sign-in
   * waits, and ends as a sign-in never confirmed does.
   */
  private suspend fun landedYes(held: Grant, generation: Int): Connected {
    val tenant = kiffTenant ?: return Connected.Failed(Words.Connect.landedChanged)
    val grant = try {
      planque.tenant = tenant
      planque.deviceLoader = { kiff.thisDeviceId() }
      val signer = signer
      planque.signer = { signer.signConfirmed(it) }
      try { planque.grantAlone(held.id) } finally { planque.signer = null }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      return Connected.Failed(Words.Connect.approveNotRead(why = ErrorWords.of(e)), "couldn't read the account the sign-in landed on: ${e.message}")
    }
    val view = grant?.freshLanded ?: return Connected.Failed(Words.Connect.landedChanged, "the sign-in no longer waits for a yes over its account")
    val sha = bot.tafs.app.kiff.LandedAccount.yesSha256(view)
      ?: return Connected.Failed(Words.Connect.landedChanged, "the account, its mode or the connections couldn't be read as planque hashed them: nothing was sent")
    val words = _state.value.profileWordsFor(grant)
    if (grant.request.profile != null && words == null) return Connected.Failed(Words.Connect.profileWordsUnread)
    val answer = CompletableDeferred<Boolean>()
    _landedAsk.value = LandedAsk(grant, view, answer)
    val yes = try { answer.await() } finally { _landedAsk.update { if (it?.answer === answer) null else it } }
    if (!yes || generation != accountGeneration) return Connected.Stopped
    return sendLanded(grant, words, sha)
  }

  /**
   * Sends the yes over the account [grant]'s new sign-in landed on: this phone's own hash [sha] of what it drew, signed by the
   * approval key behind its own fingerprint, naming [ask] where a computer asked. planque's own refusal (changed, expired, unnamed)
   * is said in its words.
   */
  private suspend fun sendLanded(grant: Grant, words: bot.tafs.app.kiff.ProfileWords?, sha: String, ask: String? = null): Connected {
    return try {
      val prompt = bot.tafs.app.model.ConnectionWords.connectPrompt(grant, _state.value.connectApps) { _state.value.taf(it)?.name }
      val approved = planque.connectLanded(grant, words, sha, ask) { built -> signer.signCritical(prompt, built) }
      refreshConnections()
      if (approved.status == "connected" || approved.status == "listed") Connected.Done(_state.value.grants.firstOrNull { it.id == grant.id } ?: grant.marked(true))
      else Connected.Failed(CoachWords.notConnected(grant.vendor), "the yes over the account it landed on came back ${approved.status}")
    } catch (e: CancellationException) {
      throw e
    } catch (e: SignerException) {
      Connected.Stopped
    } catch (e: bot.tafs.app.kiff.PlanqueError.Server) {
      refreshConnections()
      // planque's words where it sent them; its code names which of the three it is.
      val said = e.words ?: when (e.code) {
        "fresh_landed_expired" -> Words.Connect.landedExpired
        "fresh_landed_unnamed" -> Words.Connect.landedUnnamed(app = grant.vendor)
        else -> Words.Connect.landedChanged
      }
      Connected.Failed(said, "planque refused the yes over the account it landed on: ${e.code ?: e.status}")
    } catch (e: Exception) {
      refreshConnections()
      Connected.Failed(Words.Connect.notConnected(why = ErrorWords.of(e)), "Not connected: ${e.message}")
    }
  }

  /**
   * The hash of the list a new sign-in's person read ([freshYes]), by grant, while its [connect] runs: read at its one
   * `connect-fresh` call. Not a parameter of [connect]: each one is kept at every point where that suspending function waits,
   * and its code is at the size the JVM allows a method.
   */
  private val freshListSigned = java.util.concurrent.ConcurrentHashMap<String, String>()

  /**
   * The grants whose new sign-in's list was read for the yes now on its way, served or not: [connect] sends a new sign-in only
   * for one of these ([freshListCheck]). Apart from [freshListSigned], which holds only a hash that was drawn.
   */
  private val freshListRead: MutableSet<String> = java.util.concurrent.ConcurrentHashMap.newKeySet()

  /**
   * Where [connect] is asked for a new sign-in whose list wasn't read for this yes ([connectAfterFreshList], or a computer's ask
   * drawn over it): it sends nothing, whoever called it, and says it changed. That's so too where planque's read marks it to sign
   * in afresh and this phone's list didn't yet: the list takes planque's read, so the next tap shows what it brings back. It
   * throws, so [connect] answers it at its read of the grant ("Couldn't read what to approve. It changed in the meantime."), and
   * has no return of its own for it: each return there copies its `finally`, and its code is at the size the JVM allows a method.
   */
  private fun freshListCheck(ask: bot.tafs.app.kiff.Ask?, fresh: Boolean, grant: Grant, again: Boolean) {
    val freshly = fresh || (ask == null && grant.reconnectsFresh && (!grant.connected || again))
    if (!freshly || grant.id in freshListRead) return
    _state.update { s -> s.copy(grants = s.grants.map { if (it.id == grant.id) grant else it }) }
    throw bot.tafs.app.model.OwnWords(Words.Error.changed)
  }

  /** What a connection's approval came to. */
  sealed interface Connected {
    /** Connected, or its Cards confirmed. */
    data class Done(val grant: Grant) : Connected

    /** Nothing was done and nothing is to be told: the owner didn't confirm, the terms changed on the screen, or another approval is going through. */
    data object Stopped : Connected

    /** Approved before, with its own signature: connected, and its Card confirmed in KIFF. Nothing was signed this time. */
    data class AlreadyApproved(val grant: Grant) : Connected

    /**
     * It didn't go through: [why] for the owner, in the app's words; [told] for Coach, the card's answer, which keeps the server's own
     * reason so Coach can say what went wrong and ask again.
     */
    data class Failed(val why: String, val told: String = why, val notApprovable: Boolean = false) : Connected

    /**
     * planque holds the sign-in after the vendor's page, for its person's yes over the account it landed on (`fresh_landed`):
     * nothing is connected and nothing moved. [connectAfterFreshList] asks that yes ([landedYes]); it never reaches a caller.
     */
    data class Landed(val grant: Grant) : Connected
  }

  private fun note(cardId: String, words: String?) {
    words?.let(bot.tafs.app.drive.DriveDiagnostics::error)
    _state.update { it.copy(coachNotes = if (words == null) it.coachNotes - cardId else it.coachNotes + (cardId to words)) }
  }

  /**
   * Reads the grants. A read asks for no confirmation: it is signed with the phone's plain key so planque shows them only to a
   * device KIFF knows. It never touches the signer a confirmed step set: it runs whenever the app comes back to the front, which
   * is also when the owner returns from the vendor's sign-in, mid-way through a step that still needs its signer to confirm it.
   */
  suspend fun refreshConnections() {
    val tenant = kiffTenant
    if (_state.value.mode != Mode.kiff || !_state.value.sessionHasKey || tenant == null) return
    val generation = accountGeneration
    planque.tenant = tenant
    planque.deviceLoader = { kiff.thisDeviceId() }
    val signer = signer
    val list = try {
      planque.grants { signer.signConfirmed(it) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: PlanqueError.Server) {
      // planque has no account for this one, or doesn't know this device: nothing to approve from here. In the log too, by status.
      val line = "connections read: planque ${e.status}"
      bot.tafs.app.drive.DriveDiagnostics.error(line)
      runCatching { android.util.Log.w(bot.tafs.app.kiff.PlanqueClient.LOG_TAG, line) }
      if (generation == accountGeneration) {
        if (e.status in setOf(401, 403, 404)) _state.update { it.copy(planqueReady = false, connectionsError = null) }
        else _state.update { it.copy(connectionsError = ErrorWords.of(e)) }
      }
      return
    } catch (e: Exception) {
      // Said where the connections are drawn, and kept for diagnostics: a read that failed silently left rows that opened nothing.
      val line = "connections read: ${e::class.simpleName}"
      bot.tafs.app.drive.DriveDiagnostics.error(line)
      runCatching { android.util.Log.w(bot.tafs.app.kiff.PlanqueClient.LOG_TAG, line) }
      if (generation == accountGeneration) _state.update { it.copy(connectionsError = ErrorWords.of(e)) }
      return
    }
    if (generation != accountGeneration) return
    val wasReady = _state.value.planqueReady
    _state.update { it.copy(grants = list, planqueReady = true, connectionsError = null) }
    // Account reads the Chromes when it opens, and a read before planque is ready gets nothing: opened in the first seconds after
    // launch, its Chrome row stayed hidden (the owner's pairing run, 22 Nov). So the first time planque is ready, they're read.
    if (!wasReady && _state.value.chromes == null) refreshChromes()
  }

  /** What an approval needs to be shown: planque's grant and KIFF's draft, read when Coach's thread is. */
  private suspend fun readApprovals() {
    val generation = accountGeneration
    val approvals = _state.value.coachComponents.map { it.component }.filter { it.type == "approval" || it.type == "sign_in" }
    if (approvals.isEmpty()) return
    refreshConnections()
    // An open card that can't be drawn yet ("Reading what it asks for…"): planque doesn't list its grant, or the card names none
    // yet. tafs cloud can write a card before planque lists its grant, and name or change the card's grant after the card first
    // showed, with Coach's run done, so no stream reads the thread again: on 18 Nov the owner's card stayed on "Reading…" for
    // minutes, until the screen was left and opened again. While one waits, the whole thread is read again (planque's grants
    // with it), 3 s apart for the first minute and 10 s apart after (CARD_GRANT_READ_DELAYS), by one follower at a time, whatever
    // grant ids were followed before: a set of followed ids once kept a later card naming one of them from being read at all.
    // Started only once planque answers, so a read planque refused leaves the follow to the next thread read.
    val waiting = cardsWaiting(_state.value.coachComponents, _state.value.grants)
    _state.update { s -> if (s.cardsNotRead.isEmpty()) s else s.copy(cardsNotRead = s.cardsNotRead intersect waiting) }
    if (waiting.isNotEmpty() && _state.value.planqueReady && cardsFollow?.isActive != true) followCards(generation)
    // Each card's words for its own grant, by the card's grant id, read as the thread is: not left to the card being drawn.
    approvals.mapNotNull { it.grant }.distinct().forEach(::readProfileWords)
    for (c in approvals) {
      val id = c.draft ?: continue
      if (_state.value.setupDrafts[id]?.confirmed == true) continue
      loadDraft(id)
    }
    // A card's draft, read again while the card waits, whether this phone read it or not, as for planque's grants
    // (CARD_GRANT_READ_DELAYS): a read that failed once doesn't leave the card on "Reading KIFF's words…", and a draft read before
    // Coach had written all of it (its Card's lines, under the same id) is replaced by what KIFF holds now. On 26 Dec a money tool's
    // card showed neither of its person's figures until the chat was opened again. Approve signs the version drawn (draft?.version).
    // Past those ten minutes, every two minutes for as long as the card waits (CARD_WAITING_READ_MS), as the iPhone does; a follow
    // ends when its card is answered, leaves the chat or the account changes, and its ids are let go, so a card met again is
    // followed again.
    val waitedDrafts = draftsCardsWaitOn(_state.value.coachComponents, emptySet()).filter { draftsFollowed.add(it) }
    if (waitedDrafts.isNotEmpty()) scope.launch {
      try {
        for (wait in cardWaitingReads()) {
          delay(wait)
          if (generation != accountGeneration) return@launch
          val still = draftsCardsWaitOn(_state.value.coachComponents, emptySet())
            .filter { it in waitedDrafts && _state.value.setupDrafts[it]?.confirmed != true }
          if (still.isEmpty()) return@launch
          still.forEach { loadDraft(it) }
        }
      } finally {
        draftsFollowed.removeAll(waitedDrafts.toSet())
      }
    }
    // KIFF's words for a waiting card's connection, read again while they're missing and KIFF gave no reason: Approve waits on
    // them, and on 26 Dec a card said "Reading KIFF's words for this connection…" for minutes, until the chat was opened again.
    val waitedWords = profilesCardsWaitOn(_state.value).filter { profilesFollowed.add(it) }
    if (waitedWords.isNotEmpty()) scope.launch {
      try {
        for (wait in cardWaitingReads()) {
          delay(wait)
          if (generation != accountGeneration) return@launch
          val still = profilesCardsWaitOn(_state.value).filter { it in waitedWords }
          if (still.isEmpty()) return@launch
          still.forEach(::readProfileWords)
        }
      } finally {
        profilesFollowed.removeAll(waitedWords.toSet())
      }
    }
  }

  /**
   * KIFF's draft [id] for an approval card, read with this person's session. A read that fails is said on the card, with KIFF's
   * reason and Try again ([AppState.draftErrors]); it used to be dropped, and the card waited on "Reading KIFF's words…".
   */
  suspend fun loadDraft(id: String) {
    if (_state.value.mode != Mode.kiff) return
    val generation = accountGeneration
    val result = try {
      Result.success(kiff.draft(id))
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      Result.failure(e)
    }
    if (generation != accountGeneration) return
    result.onSuccess { d ->
      val before = _state.value.setupDrafts[id]
      _state.update { it.copy(setupDrafts = it.setupDrafts + (id to d), draftErrors = it.draftErrors - id) }
      if (before != null && before.version != d.version && before.cards != d.cards) {
        val stamp = ++draftChangeStamp
        _draftsChanged.update { it + (id to stamp) }
        scope.launch {
          delay(CARD_CHANGED_HOLD_MS)
          _draftsChanged.update { m -> if (m[id] == stamp) m - id else m }
        }
      }
      // Once per card and draft version: why a no-app card with tafs cloud's words offers no Approve, so a test account's
      // "changed since it was shown" is read from the diagnostics, never guessed.
      _state.value.coachComponents.map { it.component }.filter { isNoAppCard(it) && it.draft == id }.forEach { c ->
        val why = noAppRefused(c, d) ?: return@forEach
        if (noAppLogged.add("${c.id}@${d.version}")) bot.tafs.app.drive.DriveDiagnostics.error("no-app draft refused: $why")
      }
    }
      .onFailure { e -> _state.update { it.copy(draftErrors = it.draftErrors + (id to Words.Coach.cardDraftNotRead(why = ErrorWords.of(e)))) } }
  }

  /**
   * An approval in Coach's chat: one confirmation each. For a grant not yet connected, it approves planque's grant, then the
   * owner signs in on the vendor's own page and the phone confirms the sign-in with the code it brought back. For a connected
   * grant, it confirms the taf's draft: KIFF takes a Card only for a tool that is connected, so a draft comes only after its
   * grant. [shownDigest] is the grant's digest as the owner's screen showed it, and [shownDraft] the draft's version: the
   * confirmation signs exactly that. Terms that changed since are put on screen and not signed; nothing shown, nothing signed.
   */
  /** Connect apps: tafs cloud's list, the catalog first, for [q] when given. The sample has none. */
  suspend fun loadConnectApps(q: String? = null) {
    if (_state.value.mode != Mode.kiff) return
    connectAppsQuery = q
    // The account's connections too, so a connected app lists each one, with its taf and Disconnect.
    if (q == null) refreshConnections()
    // Only the newest search's answer is shown: an earlier one that comes back late (the first, unfiltered read) is dropped.
    val asked = ++connectAppsAsked
    val generation = accountGeneration
    try {
      val apps = cloud.connectApps(q, proof = connectAppsProof())
      if (generation == accountGeneration && asked == connectAppsAsked) _state.update { it.copy(connectApps = apps, connectAppsError = null) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(connectAppsError = Words.Connect.appsNotRead(why = ErrorWords.of(e))) }
    }
  }

  /**
   * This phone's signed grants read, as Setup sends it: with it tafs cloud says which removed taf's connections Clear may end, which
   * tafs need an app by their Card (`needed_by`) and which connections were made under a taf that doesn't (`misplaced`). Null when
   * it can't be signed; tafs cloud then decides from recipes alone.
   */
  private suspend fun connectAppsProof(): String? {
    planque.tenant = kiffTenant; planque.deviceLoader = { kiff.thisDeviceId() }
    return runCatching { planque.grantsReadProof { signer.signConfirmed(it) } }.getOrNull()
  }

  /** The search the shown list is for, sent again with the next page's cursor. */
  private var connectAppsQuery: String? = null

  /** How many searches were asked, so only the newest one's answer is shown. */
  private var connectAppsAsked = 0

  /** Show more apps: the next page of the managed provider's catalog, added under the ones shown. */
  suspend fun loadMoreConnectApps() {
    val now = _state.value.connectApps ?: return
    val cursor = now.nextCursor ?: return
    val generation = accountGeneration
    try {
      val page = cloud.connectApps(connectAppsQuery, now.provider, cursor, proof = connectAppsProof())
      if (generation == accountGeneration) _state.update { s ->
        val shown = s.connectApps ?: return@update s
        // The removed tafs stay as the first page read them, with its proof and its line when unread: a further page only adds apps.
        s.copy(connectApps = page.copy(apps = bot.tafs.app.kiff.mergedConnectApps(shown.apps, page.apps), removedTafs = shown.removedTafs, removedTafsNoteRead = shown.removedTafsNoteRead), connectAppsError = null)
      }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(connectAppsError = Words.Connect.appsNotRead(why = ErrorWords.of(e))) }
    }
  }

  /**
   * The owner's answer to "Did this happen?" for [call]: one fingerprint, the approval key signs it whichever the answer, and KIFF
   * keeps the first. **No** gives the Card its room back. Answered, the call leaves the list.
   */
  suspend fun answerDidThisHappen(call: bot.tafs.app.kiff.UnsureCall, happened: Boolean): Boolean {
    if (_state.value.mode != Mode.kiff || _state.value.answeringUnsure != null) return false
    val tenant = kiffTenant
    val key = call.proposal
    if (!_state.value.sessionHasKey || tenant == null) {
      _state.update { it.copy(unsureErrors = it.unsureErrors + (key to Words.SignIn.againToSignDevice(bot.tafs.app.model.ThisDevice.word))) }
      return false
    }
    if (_state.value.approvalKeyLost) {
      _state.update { it.copy(unsureErrors = it.unsureErrors + (key to KiffClient.APPROVAL_KEY_LOST)) }
      return false
    }
    val generation = accountGeneration
    _state.update { it.copy(answeringUnsure = key, unsureErrors = it.unsureErrors - key) }
    try {
      confirmGrant("tafs.did-this-happen.v1|$tenant|$key|$happened", bot.tafs.app.model.DidThisHappenWords.reason(happened))
      if (generation != accountGeneration) return false
      kiff.tenant = tenant
      val signer = signer
      kiff.setupSigner = { signer.signConfirmed(it) }
      kiff.answerDidThisHappen(key, happened)
    } catch (e: SignerException) {
      if (generation == accountGeneration) _state.update { it.copy(unsureErrors = it.unsureErrors + (key to notSigned(e, Words.Common.notSentUnconfirmed))) }
      return false
    } catch (_: KiffError.ApprovalKeyRequired) {
      if (generation == accountGeneration) _state.update { it.copy(unsureErrors = it.unsureErrors + (key to KiffClient.APPROVAL_KEY_LOST)) }
      return false
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(unsureErrors = it.unsureErrors + (key to Words.NeedsYou.Unsure.answerNotTaken(why = ErrorWords.of(e)))) }
      return false
    } finally {
      kiff.setupSigner = null
      if (generation == accountGeneration) _state.update { it.copy(answeringUnsure = null) }
    }
    if (generation == accountGeneration) _state.update { s -> s.copy(unsure = s.unsure.filterNot { it.proposal == key }) }
    // The Card's room may be back: read its numbers again.
    refresh()
    return true
  }

  /**
   * "Not sure, help me check" on [call]: KIFF takes it signed by the device key (it decides nothing), then tafs cloud opens a new
   * conversation with Coach on that call, which Coach opens on. The card stays until the owner answers it.
   */
  suspend fun checkDidThisHappen(call: bot.tafs.app.kiff.UnsureCall): Boolean {
    if (_state.value.mode != Mode.kiff || _state.value.answeringUnsure != null) return false
    val tenant = kiffTenant
    val key = call.proposal
    if (!_state.value.sessionHasKey || tenant == null) {
      _state.update { it.copy(unsureErrors = it.unsureErrors + (key to Words.SignIn.againToSignDevice(bot.tafs.app.model.ThisDevice.word))) }
      return false
    }
    val generation = accountGeneration
    _state.update { it.copy(answeringUnsure = key, unsureErrors = it.unsureErrors - key) }
    val sent = try {
      kiff.tenant = tenant
      val signer = signer
      kiff.checkDidThisHappen(key) { signer.signConfirmed(it) }
      cloud.checkCall(key)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(unsureErrors = it.unsureErrors + (key to Words.NeedsYou.Unsure.coachNotOpened(why = ErrorWords.of(e)))) }
      return false
    } finally {
      if (generation == accountGeneration) _state.update { it.copy(answeringUnsure = null) }
    }
    if (generation != accountGeneration) return false
    openCoachChat(sent.session)
    _state.update { it.copy(coachRequested = true) }
    return true
  }

  // Chrome (docs/chrome.md, docs/android-app.md "Pairing a Chrome"), as iOS's AppModel.

  /** Runs [block] with planque signing as this phone (no prompt): reads, opening a pairing, and unpairing. Null when it can't. */
  private suspend fun <T> chromeCall(block: suspend () -> T): T? {
    val tenant = kiffTenant
    if (_state.value.mode != Mode.kiff || !_state.value.sessionHasKey || tenant == null || !_state.value.planqueReady) return null
    planque.tenant = tenant
    planque.deviceLoader = { kiff.thisDeviceId() }
    val signer = signer
    planque.signer = { signer.signConfirmed(it) }
    try {
      return block()
    } finally {
      planque.signer = null
    }
  }

  /**
   * The picture kept just before a Chrome step acted, for [bot.tafs.app.views.ChromeShotSheet]: planque's checked picture, or
   * null when none is kept. Throws when planque can't be asked yet (signed out, no key, planque not ready), so the sheet says
   * the picture couldn't be loaded, never that none is kept.
   */
  suspend fun chromeScreenshot(step: String): bot.tafs.app.kiff.ChromeScreenshot? {
    var asked = false
    val shot = chromeCall { asked = true; planque.chromeScreenshot(step) }
    if (!asked) throw PlanqueError.NotSigning
    return shot
  }

  /**
   * The pictures kept for one operation's Chrome steps (a Record line's `proposalId`), for the receipt's "See the page before
   * this step" links. Empty when planque can't be asked yet: with no list, the receipt simply shows no link.
   */
  suspend fun chromeShots(op: String): List<bot.tafs.app.kiff.ChromeShotRef> = chromeCall { planque.chromeShots(op) }.orEmpty()

  /**
   * Coach step 4b: a link to watch [grant]'s runs in planque's hosted browser, signed by this device ([PlanqueClient.startRunWatch]),
   * as iOS's: on KIFF with planque ready, under this account and the read signer, cleared after. Throws when planque can't be
   * asked yet, so the sheet says so.
   */
  suspend fun startRunWatch(grant: String): String {
    var asked = false
    val link = chromeCall { asked = true; routineInWindow(Words.WatchRun.open) { planque.startRunWatch(grant) } }
    if (!asked || link == null) throw PlanqueError.NotSigning
    return link
  }

  /** One poll of a watch link ([PlanqueClient.runWatchFrame]). */
  suspend fun runWatchFrame(link: String): bot.tafs.app.kiff.RunWatchFrame = planque.runWatchFrame(link)

  /** Reads the person's code sign-in setting (Account › Sign-in). A KIFF without the route (404) leaves the section out. */
  suspend fun loadCodeSignIn() {
    if (_state.value.mode != Mode.kiff) return
    val generation = accountGeneration
    try {
      val setting = kiff.codeSignIn()
      if (generation == accountGeneration) _state.update { it.copy(codeSignIn = setting, codeSignInError = null) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: KiffError.Server) {
      if (generation != accountGeneration) return
      if (e.status == 404) _state.update { it.copy(codeSignIn = null, codeSignInError = null) }
      else _state.update { it.copy(codeSignInError = Words.Settings.SignInCode.notLoaded(why = ErrorWords.of(e))) }
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(codeSignInError = Words.Settings.SignInCode.notLoaded(why = ErrorWords.of(e))) }
    }
  }

  // MARK: Account › Brand (docs/api.md, contracts/brand-kit*.json)

  /** Reads the account's brand kit: the row and the screen draw it in tafs cloud's words. A failed read keeps what was read before. */
  suspend fun loadBrand(): bot.tafs.app.kiff.Brand? {
    if (_state.value.mode != Mode.kiff) return null
    val generation = accountGeneration
    val read = try { cloud.brand() } catch (e: CancellationException) { throw e } catch (_: Exception) { return _state.value.brand }
    if (generation == accountGeneration) _state.update { it.copy(brand = read) }
    return read
  }

  /** The kit's fields as typed, checked by tafs cloud and never kept: the check to sign, or none for an answer this phone can't read. */
  suspend fun checkBrand(fields: kotlinx.serialization.json.JsonObject): bot.tafs.app.kiff.BrandCheck? = cloud.brandCheck(fields)

  /** The draft as real mail draws it (tafs cloud's preview), never kept or sent. */
  suspend fun previewBrand(fields: kotlinx.serialization.json.JsonObject): bot.tafs.app.kiff.BrandPreview = cloud.brandPreview(fields)

  /** A picked logo, uploaded: tafs cloud draws it again as a PNG and answers its hash. */
  suspend fun uploadBrandLogo(bytes: ByteArray): bot.tafs.app.kiff.UploadedLogo = cloud.uploadBrandLogo(bytes)

  /** A signed logo's bytes, read by its hash only and kept only when they hash to it. */
  suspend fun brandLogo(sha256: String): ByteArray? = cloud.brandLogo(sha256)

  /**
   * Signs the kit like a taf's removal: the approval key signs `kiff.request.v1` over `PUT /v1/brand` and its exact body, behind
   * the fingerprint, with tafs cloud's prompt as the reason ([bot.tafs.app.kiff.BrandCheck.prompt]). Only a check the phone rebuilt
   * and tied to its form is signed ([bot.tafs.app.kiff.BrandCheck.signable]); a closed prompt sends nothing. Answers the kit as read again.
   */
  suspend fun signBrand(check: bot.tafs.app.kiff.BrandCheck): bot.tafs.app.kiff.Brand {
    val tenant = kiffTenant
    if (_state.value.mode != Mode.kiff || tenant == null) throw CloudError(0, Words.Error.signInFirst)
    val generation = accountGeneration
    val read = cloud.putBrand(check) { method, path, body ->
      cloud.doorSignature(tenant, method, path, body) { built -> signer.signCritical(check.prompt) { built() } }
    }
    if (generation == accountGeneration) _state.update { it.copy(brand = read) }
    return read
  }

  /**
   * Turns code sign-in off, straight from the app: it needs no recent sign-in, and KIFF emails the person about the change.
   * Turning it on opens KIFF's own page instead (`KiffClient.codeSignInPage`), and the setting is read again on return.
   */
  suspend fun turnCodeSignInOff() {
    if (_state.value.mode != Mode.kiff || _state.value.codeSignInBusy) return
    val generation = accountGeneration
    _state.update { it.copy(codeSignInBusy = true) }
    try {
      val setting = kiff.turnCodeSignInOff()
      if (generation == accountGeneration) _state.update { it.copy(codeSignIn = setting, codeSignInError = null) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(codeSignInError = Words.Settings.SignInCode.notChanged(why = ErrorWords.of(e))) }
    } finally {
      _state.update { it.copy(codeSignInBusy = false) }
    }
  }

  /** KIFF's page where the person turns code sign-in on. */
  val codeSignInPage: String get() = kiff.codeSignInPage

  suspend fun refreshChromes() {
    val generation = accountGeneration
    try {
      val list = chromeCall { planque.chromes() }
      if (generation != accountGeneration) return
      _state.update { it.copy(chromes = list, chromesError = null) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: PlanqueError.Server) {
      if (generation != accountGeneration) return
      if (e.status == 404) _state.update { it.copy(chromes = null, chromesError = null) }
      else _state.update { it.copy(chromesError = Words.Chrome.notLoaded(why = ErrorWords.of(e))) }
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(chromesError = Words.Chrome.notLoaded(why = ErrorWords.of(e))) }
    }
  }

  /**
   * A pairing in progress, with the secret only the owner's two devices hold: one this phone opened (the code typed into
   * Chrome is `lookup-secret`), or, with [qr], one a Chrome started and this phone claimed by scanning its QR (docs/chrome.md,
   * "Pairing by QR"), whose proofs also bind the lookup.
   */
  data class ChromePairingInProgress(val pairing: String, val lookup: String, val secret: String, val qr: Boolean = false) {
    val code: String get() = bot.tafs.app.kiff.ChromePairing.code(lookup, secret)
    // The secret never goes in a log line.
    override fun toString(): String = pairing

    /** Whether [proof] is the extension's own over [key] and its offer, under this pairing's secret (and lookup, for a QR). */
    fun extensionProofHolds(key: ByteArray, proof: String, kiffOffer: String): Boolean =
      if (qr) bot.tafs.app.kiff.ChromeQrPairing.extensionProofHolds(bot.tafs.app.kiff.ChromeQrPairing.Code(lookup, secret), key, proof, kiffOffer)
      else bot.tafs.app.kiff.ChromePairing.extensionProofHolds(secret, key, proof, kiffOffer)

    /** This phone's proof of its key and the extension's: the QR form binds the lookup too. */
    fun phoneProof(phoneKey: ByteArray, chromeKey: ByteArray): String =
      if (qr) bot.tafs.app.kiff.ChromeQrPairing.phoneProof(bot.tafs.app.kiff.ChromeQrPairing.Code(lookup, secret), phoneKey, chromeKey)
      else bot.tafs.app.kiff.ChromePairing.phoneProof(secret, phoneKey, chromeKey)
  }

  /** A QR pairing this phone claimed, whose extension proved its key: the match code to ask the owner about, and the offer. */
  data class ChromeQrClaimed(val pairing: ChromePairingInProgress, val offer: bot.tafs.app.kiff.ChromeOffer, val match: String)

  /** Why a QR or typed code didn't lead to a match code. */
  sealed interface ChromeQrOutcome {
    data class Claimed(val claimed: ChromeQrClaimed) : ChromeQrOutcome
    /** The text isn't a pairing code of ours (a URL, another version, a typo). */
    data object NotACode : ChromeQrOutcome
    /** No Chrome shows that code now (expired, or claimed already). */
    data object Gone : ChromeQrOutcome
    /** The extension's proof didn't hold: it wasn't made by a Chrome that holds the code's secret. Nothing was paired. */
    data object ProofFailed : ChromeQrOutcome
    data class Failed(val why: String) : ChromeQrOutcome
  }

  /**
   * Claims the pairing a Chrome shows (docs/chrome.md, "Pairing by QR"), from the QR's text or the typed fallback: this phone's
   * approval key and its proof under the code's secret. Only once the extension's own proof holds (its key, the lookup and its
   * offer under that secret, which planque never sees) is the match code worked out, for the owner to compare with the side
   * panel's before the fingerprint. A failed proof ends the pairing on planque.
   */
  suspend fun claimChromeQr(text: String, typed: Boolean = false): ChromeQrOutcome {
    val qr = bot.tafs.app.kiff.ChromeQrPairing
    val code = (if (typed) qr.readTyped(text) else qr.readQr(text)) ?: return ChromeQrOutcome.NotACode
    val phoneKey = signer.approvalPublicKeyDER
    if (phoneKey.isEmpty()) return ChromeQrOutcome.Failed(Words.Approval.setAScreenLock)
    fun failed(e: Exception) =
      if (e is PlanqueError.Server && e.status == 404) ChromeQrOutcome.Gone else ChromeQrOutcome.Failed(ErrorWords.of(e))
    // 1. Read the Chrome behind the code, claiming nothing, and check its proof under the QR's secret, which planque never
    //    sees: only a Chrome that holds the secret could have made it, so planque can't swap the key unseen.
    val read = try {
      chromeCall { planque.readStartedChrome(code.lookup) } ?: return ChromeQrOutcome.Gone
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      return failed(e)
    }
    val chromeKey = bot.tafs.app.kiff.ChromePairing.base64UrlDecoded(read.key)
    val unclaimed = ChromePairingInProgress("", code.lookup, code.secret, qr = true)
    if (chromeKey == null || !unclaimed.extensionProofHolds(chromeKey, read.proof, read.kiffOffer) || chromeKiffDevice(read) == null) {
      return ChromeQrOutcome.ProofFailed
    }
    // 2. Claim with this phone's proof, which binds the Chrome's key just checked.
    val phoneProof = unclaimed.phoneProof(phoneKey, chromeKey)
    val claimed = try {
      chromeCall { routineInWindow(Words.Chrome.pair) { planque.claimChromePairing(code.lookup, bot.tafs.app.kiff.ChromePairing.base64Url(phoneKey), phoneProof) } } ?: return ChromeQrOutcome.Gone
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      return failed(e)
    }
    val p = ChromePairingInProgress(claimed.pairing, code.lookup, code.secret, qr = true)
    // 3. The claim's offer must be the Chrome that was read and checked, byte for byte; anything else ends the pairing.
    val offer = claimed.state.offer
    if (offer == null || offer.key != read.key || offer.proof != read.proof || offer.kiffOffer != read.kiffOffer) {
      cancelChromeQr(p)
      return ChromeQrOutcome.ProofFailed
    }
    return ChromeQrOutcome.Claimed(ChromeQrClaimed(p, offer, qr.matchCode(code, chromeKey, phoneKey)))
  }

  /** Ends a claimed QR pairing: the owner said the codes differ, or stopped. Best effort; it ends on planque by itself too. */
  suspend fun cancelChromeQr(p: ChromePairingInProgress) {
    try {
      chromeCall { planque.cancelChromePairing(p.pairing) }
    } catch (e: CancellationException) {
      throw e
    } catch (_: Exception) {
    }
  }

  /**
   * Ends a claimed QR pairing the owner left (they closed the sheet before confirming), in the model's own scope: the sheet's
   * scope ends with it. Without this the claim held its code on planque until it expired.
   */
  fun abandonChromeQr(p: ChromePairingInProgress) {
    scope.launch { cancelChromeQr(p) }
  }

  /**
   * Opens a pairing, or says why it couldn't. A phone without an approval key can't pair: its other key signs with no prompt,
   * so it could never be what opens a sealed value (the Keystore, not the app, would have to ask for the finger).
   */
  suspend fun openChromePairing(): ChromePairingInProgress? {
    if (signer.approvalPublicKeyDER.isEmpty()) {
      _state.update { it.copy(chromesError = Words.Chrome.pairNotStarted(why = Words.Approval.setAScreenLock)) }
      return null
    }
    return try {
      chromeCall { routineInWindow(Words.Chrome.pair) { planque.openChromePairing() } }?.let { ChromePairingInProgress(it.pairing, it.lookup, bot.tafs.app.kiff.ChromePairing.newSecret()) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      _state.update { it.copy(chromesError = Words.Chrome.pairNotStarted(why = ErrorWords.of(e))) }
      null
    }
  }

  /** What became of a pairing: waiting for the extension, an offer whose proof holds (only then shown), or over. */
  sealed interface ChromePairingStep {
    data object Waiting : ChromePairingStep
    data class Offered(val offer: bot.tafs.app.kiff.ChromeOffer) : ChromePairingStep
    data object Refused : ChromePairingStep
    data object Expired : ChromePairingStep
  }

  suspend fun chromePairingStep(p: ChromePairingInProgress): ChromePairingStep {
    val read = try {
      chromeCall { planque.chromePairing(p.pairing) } ?: return ChromePairingStep.Expired
    } catch (e: CancellationException) {
      throw e
    } catch (e: PlanqueError.Server) {
      return if (e.status == 404) ChromePairingStep.Expired else ChromePairingStep.Waiting
    } catch (e: Exception) {
      return ChromePairingStep.Waiting
    }
    return when (read.status) {
      // Another extension that used the lookup can't prove its key: it doesn't have the secret.
      "waiting_for_phone" -> {
        val offer = read.offer ?: return ChromePairingStep.Refused
        val key = bot.tafs.app.kiff.ChromePairing.base64UrlDecoded(offer.key) ?: return ChromePairingStep.Refused
        val holds = p.extensionProofHolds(key, offer.proof, offer.kiffOffer)
        if (holds && chromeKiffDevice(offer) != null) ChromePairingStep.Offered(offer) else ChromePairingStep.Refused
      }
      // Confirmed already, and not by this sheet; or contested (planque#336): more than one Chrome tried the code, so it's spent.
      "confirmed", "contested" -> ChromePairingStep.Refused
      else -> ChromePairingStep.Waiting
    }
  }

  /**
   * The extension's own KIFF device, from the offer its proof covers: [ChromeKiffDevice.None] for an extension that sends none,
   * the device for KIFF's `chrome` `extension` offer, and null for anything else, which pairs nothing.
   */
  private fun chromeKiffDevice(offer: bot.tafs.app.kiff.ChromeOffer): ChromeKiffDevice? =
    if (offer.kiffOffer.isEmpty()) ChromeKiffDevice.None else PairQr.readChromeExtension(offer.kiffOffer)?.let { ChromeKiffDevice.Offered(it) }

  private sealed interface ChromeKiffDevice {
    data object None : ChromeKiffDevice
    data class Offered(val device: PairQr) : ChromeKiffDevice
  }

  /**
   * Confirms the pairing behind a fingerprint naming the Chrome: the approval key, and only it, signs this phone's proof and
   * the extension's key under the secret; the extension checks that signature itself. Its view-only KIFF device is paired
   * next, as Add a device pairs a computer, and before planque hears the confirmation, so a Chrome is never confirmed without
   * the device it reads and chats as. The approval key unlocks for one signature, so an extension that checks one-touch
   * gets both under one `kiff.requests.v1` signature ([confirmChromeOneTouch]); an older one gets the two prompts. False when it didn't go through.
   */
  /**
   * The connections that move when [old] is replaced, as the owner reads them before the fingerprint: each this phone signed for
   * [old], checked with its own key ([bot.tafs.app.kiff.ChromePairing.carriedFrom]). [confirmChrome] signs this list and no other.
   */
  fun chromeMoves(old: bot.tafs.app.kiff.Chrome): List<bot.tafs.app.kiff.ChromePairing.Carried> =
    bot.tafs.app.kiff.ChromePairing.carriedFrom(old, _state.value.grants, signer.approvalPublicKeyDER)

  suspend fun confirmChrome(
    p: ChromePairingInProgress, offer: bot.tafs.app.kiff.ChromeOffer, typed: String,
    replaces: bot.tafs.app.kiff.Chrome? = null, shown: List<bot.tafs.app.kiff.ChromePairing.Carried> = emptyList(),
  ): Boolean {
    val pairing = bot.tafs.app.kiff.ChromePairing
    val chromeKey = pairing.base64UrlDecoded(offer.key) ?: return false
    if (!p.extensionProofHolds(chromeKey, offer.proof, offer.kiffOffer)) return false
    val kiffDevice = chromeKiffDevice(offer) ?: return false
    val phoneKey = signer.approvalPublicKeyDER
    if (phoneKey.isEmpty()) return false.also { _state.update { it.copy(chromesError = Words.Chrome.pairNotStarted(why = Words.Approval.setAScreenLock)) } }
    // Only an approval device pairs another device: said before the first fingerprint, not after it.
    if (kiffDevice is ChromeKiffDevice.Offered && (!_state.value.sessionHasKey || !sessionHasApprovalKey || _state.value.approvalKeyLost)) {
      return false.also { _state.update { it.copy(chromesError = KiffClient.APPROVAL_KEY_LOST) } }
    }
    val generation = accountGeneration
    val name = pairing.name(typed, Words.Chrome.browserOn(browser = offer.browser, system = offer.os))
    // A re-pairing (docs/chrome.md "Your Chrome" 1): the connections that move are those this phone signed for the replaced
    // Chrome, checked with its own key; they go inside the pairing the extension checks, so planque can't change them. Read
    // again just now, as iOS does, so what's signed is live; and signed only if it's what the owner was shown. If it changed
    // (a connection ended, the Chrome went), nothing is signed, and the sheet says so over the new list, to pair again on. A
    // read that failed signs nothing either, with its own line: the list it would sign is no longer known to be live.
    val changed = { false.also { _state.update { it.copy(chromesError = Words.Chrome.replaceChanged) } } }
    val old = replaces?.let { r ->
      refreshChromes()
      if (_state.value.chromesError != null) return false
      refreshConnections()
      _state.value.connectionsError?.let { why -> return false.also { _state.update { it.copy(chromesError = Words.Chrome.notLoaded(why = why)) } } }
      _state.value.chromes?.firstOrNull { it.id == r.id } ?: return changed()
    }
    val carried = old?.let { pairing.carriedFrom(it, _state.value.grants, phoneKey) }.orEmpty()
    if (old != null && carried != shown) return changed()
    val confirmation = pairing.confirmation(p.secret, chromeKey, name, phoneKey).copy(carried = carried, phoneProof = p.phoneProof(phoneKey, chromeKey))
    val reason = Words.Chrome.pairPrompt(name = name)
    // One fingerprint for both acts where the extension checks it (docs/chrome.md "Your Chrome" 5): the pairing it verifies and
    // its KIFF device, under one `kiff.requests.v1` signature. Else the two prompts an older extension expects.
    val oneTouch = offer.oneTouch && pairing.oneTouchProofHolds(p.secret, chromeKey, offer.oneTouchProof, offer.kiffOffer)
    if (oneTouch && kiffDevice is ChromeKiffDevice.Offered) return confirmChromeOneTouch(p, confirmation, chromeKey, kiffDevice.device, reason, generation, replaces?.id)
    val sig = try {
      val der = signer.signCritical(reason) { pairing.signedBytes(p.pairing, confirmation) }
      pairing.rawSignature(java.util.Base64.getMimeDecoder().decode(der)) ?: throw SignerException(Words.Approval.keyCouldNotSign)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(chromesError = Words.Common.didntGoThrough(what = reason, why = ErrorWords.of(e))) }
      return false
    }
    if (generation != accountGeneration) return false
    if (kiffDevice is ChromeKiffDevice.Offered && !pairChromeDevice(kiffDevice.device, reason, generation)) return false
    try {
      val chromeId = chromeCall { routineInWindow(reason) { planque.confirmChromePairing(p.pairing, confirmation, sig, replaces = replaces?.id) } } ?: return false
      pinChrome(chromeId, chromeKey, replaces?.id)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      _state.update { it.copy(chromesError = Words.Common.didntGoThrough(what = reason, why = ErrorWords.of(e))) }
      return false
    }
    refreshChromes()
    return true
  }

  /**
   * The pairing under one fingerprint (docs/chrome.md "Your Chrome" 5): the approval key signs `kiff.requests.v1` once, over
   * the SHA-256 of the pairing bytes the extension checks and of KIFF's `kiff.request.v1` for the extension's device, with one
   * `signed_at`. KIFF gets its request with that signature and the pairing's hash (`v3`, `with=`); planque's confirm carries the
   * same signature as `phone_sig` (raw r‖s) with the tenant, `signed_at` and KIFF's hash, which the extension rebuilds it from.
   * The device goes before the confirm, as in two prompts: a Chrome is never confirmed without the device it reads as.
   */
  private suspend fun confirmChromeOneTouch(
    p: ChromePairingInProgress, confirmation: bot.tafs.app.kiff.ChromePairing.Confirmation, chromeKey: ByteArray, device: PairQr, reason: String, generation: Int,
    replaces: String? = null,
  ): Boolean {
    val pairing = bot.tafs.app.kiff.ChromePairing
    val tenant = kiffTenant ?: return false
    kiff.tenant = tenant
    var signedAt = ""
    var pairHash = ""
    var prepared: KiffClient.Prepared? = null
    val der = try {
      // The time is taken once the person approved, inside the prompt's success, as for any signed call.
      signer.signCritical(reason) {
        signedAt = kiff.nextSignedAt()
        pairHash = KiffClient.messageHash(pairing.signedBytes(p.pairing, confirmation))
        val req = kiff.prepare("POST", KiffClient.PAIRINGS, device.body(), gateway = false, signedAt = signedAt)
        prepared = req
        KiffClient.requestsMessage(tenant, signedAt, pairHash, req.hash)
      }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(chromesError = Words.Common.didntGoThrough(what = reason, why = ErrorWords.of(e))) }
      return false
    }
    val kiffRequest = prepared ?: return false
    val phoneSig = pairing.rawSignature(java.util.Base64.getMimeDecoder().decode(der))
    if (phoneSig == null || generation != accountGeneration) return false
    try {
      kiff.sendTogether(kiffRequest, der, with = pairHash)
    } catch (e: CancellationException) {
      throw e
    } catch (_: KiffError.ApprovalKeyRequired) {
      if (generation == accountGeneration) _state.update { it.copy(chromesError = KiffClient.APPROVAL_KEY_LOST) }
      return false
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(chromesError = Words.Common.didntGoThrough(what = reason, why = pairingWhy(e))) }
      return false
    }
    if (generation != accountGeneration) return false
    try {
      val chromeId = chromeCall {
        routineInWindow(reason) { planque.confirmChromePairing(p.pairing, confirmation, phoneSig, together = bot.tafs.app.kiff.ChromeTogether(tenant, signedAt, kiffRequest.hash), replaces = replaces) }
      } ?: return false
      pinChrome(chromeId, chromeKey, replaces)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      _state.update { it.copy(chromesError = Words.Common.didntGoThrough(what = reason, why = ErrorWords.of(e))) }
      return false
    }
    refreshChromes()
    return true
  }

  /**
   * Pairs a Chrome extension's view-only KIFF device (KIFF's `POST /v1/me/pairings`), signed by the approval key behind a
   * fingerprint named as the Chrome's, as [pairComputer] does. False when it didn't go through, why in [AppState.chromesError].
   */
  private suspend fun pairChromeDevice(device: PairQr, reason: String, generation: Int): Boolean {
    val tenant = kiffTenant ?: return false
    approvalReason = reason
    kiff.tenant = tenant
    val signer = signer
    kiff.setupSigner = { signer.signConfirmed(it) }
    try {
      kiff.pair(device)
    } catch (e: CancellationException) {
      throw e
    } catch (_: KiffError.ApprovalKeyRequired) {
      if (generation == accountGeneration) _state.update { it.copy(chromesError = KiffClient.APPROVAL_KEY_LOST) }
      return false
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(chromesError = Words.Common.didntGoThrough(what = reason, why = pairingWhy(e))) }
      return false
    } finally {
      kiff.setupSigner = null
      approvalReason = Words.Approval.Prompt.approveOnKiff
    }
    return generation == accountGeneration
  }

  /**
   * Moves [grant] to [to] ("Your Chrome" 2), where planque offers `use_another_chrome`: the sites this phone signed for it
   * ([bot.tafs.app.kiff.ChromePairing.signedSites], never planque's list as given) are signed for [to] with the approval key
   * behind one fingerprint naming that Chrome, then planque moves it, and the connections and Chromes are read again. False when
   * it didn't go through, with the line saying why.
   */
  suspend fun switchChrome(grant: bot.tafs.app.kiff.Grant, to: bot.tafs.app.kiff.Chrome): Boolean {
    val tenant = kiffTenant
    if (_state.value.mode != Mode.kiff || !_state.value.sessionHasKey || tenant == null || !_state.value.planqueReady) return false
    val pairing = bot.tafs.app.kiff.ChromePairing
    val prompt = Words.Chrome.switchPrompt(name = to.name)
    val sites = pairing.signedSites(grant, signer.approvalPublicKeyDER)
      ?: return false.also { fail(Words.Common.didntGoThrough(what = prompt, why = ErrorWords.of(bot.tafs.app.kiff.PlanqueError.DigestMismatch))) }
    val generation = accountGeneration
    val sig = try {
      val der = signer.signCritical(prompt) { pairing.sitesBytes(to.id, grant.id, sites) }
      pairing.rawSignature(java.util.Base64.getMimeDecoder().decode(der)) ?: throw SignerException(Words.Approval.keyCouldNotSign)
    } catch (e: CancellationException) {
      throw e
    } catch (_: SignerException) {
      return false
    }
    if (generation != accountGeneration) return false
    planque.tenant = tenant
    planque.deviceLoader = { kiff.thisDeviceId() }
    val signer = signer
    planque.signer = { signer.signConfirmed(it) }
    try {
      routineInWindow(prompt) { planque.switchChrome(grant.id, to.id, sig) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      fail(Words.Common.didntGoThrough(what = prompt, why = ErrorWords.of(e)))
      return false
    } finally {
      planque.signer = null
    }
    refreshConnections()
    refreshChromes()
    return true
  }

  /**
   * Pins [chromeKey], the signing key the extension proved with the typed code, under the `chrome_id` planque confirmed it as
   * (sealed fill v2: the phone takes that Chrome's encryption key only under this key's signature). Nothing when planque sent no id.
   * The id is planque's word, and planque mints a new one for every confirm, a re-pairing's included: an id this phone already
   * pinned is never pinned over, and the pairing doesn't complete. A Chrome this pairing [replaces] is retired, so its pin goes.
   * On that clash the phone leaves planque's record as it is: the id is the already-paired Chrome's, so removing it would unpair
   * that Chrome too. planque then lists a confirm the phone refused, and the person sees the pairing didn't go through.
   */
  private fun pinChrome(chromeId: String, chromeKey: ByteArray, replaces: String?) {
    if (chromeId.isEmpty()) return
    if (chromePins.pinned(chromeId) != null) throw PinnedToAnother()
    chromePins.pin(chromeId, chromeKey)
    replaces?.takeIf { it != chromeId }?.let(chromePins::forget)
  }

  /** A confirm naming a Chrome already pinned: the pairing doesn't complete, in the app's usual words for that. */
  private class PinnedToAnother : IllegalStateException()

  /** The signing key pinned for [chromeId] at its pairing, or null for a Chrome paired before the pin. */
  fun chromePin(chromeId: String): bot.tafs.app.kiff.ChromePins.Pin? = chromePins.pinned(chromeId)

  /** Unpairs a Chrome: planque deletes its key at once. It takes power away, so this phone's own signature is enough. */
  suspend fun removeChrome(chrome: bot.tafs.app.kiff.Chrome) {
    try {
      chromeCall { planque.removeChrome(chrome.id) } ?: return
      chromePins.forget(chrome.id)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      _state.update { it.copy(chromesError = Words.Common.didntGoThrough(what = Words.Chrome.removeNamed(name = chrome.name), why = ErrorWords.of(e))) }
      return
    }
    refreshChromes()
  }

  /**
   * Reads this phone's open asks again (KIFF's `GET /v1/me/asks?for=me&says=who_asks`). One that won't load leaves the list as it was and says
   * so ([asksUnread]), never as nothing asked; the log keeps the read's outcome, its status and never its content.
   */
  /**
   * While tafs is in front, a computer's ask is looked for by itself, every [every] ms: a phone that's open and left alone needs
   * no alert, pull or return to show one. Signed out, it reads nothing ([loadAsks]). It runs until its caller's scope ends: the
   * screen's while it's resumed, so nothing is read in the background.
   */
  suspend fun lookForAsksWhileInFront(every: Long = ASKS_LOOK_MS) {
    while (true) {
      kotlinx.coroutines.delay(every)
      loadAsks()
    }
  }

  suspend fun loadAsks() {
    if (_state.value.mode != Mode.kiff) return
    val generation = accountGeneration
    val asks = try { kiff.asksForMe() } catch (e: CancellationException) { throw e } catch (e: Exception) {
      runCatching { android.util.Log.w(ASKS_LOG, "asks read failed: " + ((e as? bot.tafs.app.kiff.KiffError.Server)?.status?.toString() ?: e.javaClass.simpleName)) }
      if (generation == accountGeneration) _asksUnread.value = true
      return
    }
    val unchecked = mutableSetOf<String>()
    val why = java.util.concurrent.ConcurrentHashMap<String, String>()
    // One answered here stays off while KIFF still lists it; once a read leaves it out, it's forgotten.
    val answered = askAnswered.value.filterTo(mutableSetOf()) { id -> asks.any { it.id == id } }
    val open = asks.filter { it.id !in answered }
    val refused = askRefused.value.filterTo(mutableSetOf()) { id -> open.any { it.id == id } }
    val frames = open.filter { it.id !in refused }.mapNotNull { ask -> askFrame(ask, unchecked, why)?.let { ask.id to it } }.toMap()
    if (generation != accountGeneration) return
    askAnswered.value = answered
    askRefused.value = refused
    runCatching { android.util.Log.i(ASKS_LOG, "asks read: ${asks.size} open, ${frames.size} ready") }
    _askFrames.value = frames
    _askUnchecked.value = unchecked
    _askWhy.value = why.toMap()
    _asks.value = open
    _asksUnread.value = false
  }

  /**
   * The frame [ask] is drawn with, read from what it names: KIFF's lines for a new Card, the draft for a confirm, the version and
   * its draft for a switch or live. Null for an act with no frame here (extra room, go back, a trial) or one that couldn't be
   * read: that ask offers only Decline, so the phone never signs what it doesn't show.
   */
  /** An ask with no frame, logged with the step that said no: its act's kind and a fixed reason, never its id or content. */
  private fun notDrawn(act: bot.tafs.app.kiff.AskAct?, why: String): bot.tafs.app.kiff.AskFrame? {
    runCatching { android.util.Log.i(ASKS_LOG, "ask not drawn: " + (act?.let { it::class.simpleName } ?: "-") + " " + why) }
    return null
  }

  private suspend fun askFrame(
    ask: bot.tafs.app.kiff.Ask, unchecked: MutableSet<String>? = null, why: MutableMap<String, String>? = null,
  ): bot.tafs.app.kiff.AskFrame? {
    val act = askAct(ask) ?: return notDrawn(null, "no_act")
    return try {
      when (act) {
        bot.tafs.app.kiff.AskAct.NewCard -> kiff.previewCard(ask.body.toByteArray()).takeIf { it.isNotEmpty() }?.let { bot.tafs.app.kiff.AskFrame.Lines(it) }
        is bot.tafs.app.kiff.AskAct.ConfirmDraft -> {
          // KIFF confirms the version the body names, and `as` or `hold` would install a trial or the version too: the body may
          // name only the draft version that's drawn, and nothing more.
          val fields = bot.tafs.app.kiff.Asks.bodyFields(ask) ?: return null
          if (fields.keys.any { it != "version" }) return null
          val named = (fields["version"] as? kotlinx.serialization.json.JsonPrimitive)?.content ?: return null
          val draft = kiff.draft(act.draft)
          when {
            draft.version != named -> null
            // A card that names no taf is Decline alone, whatever it holds: the phone is the last screen before the fingerprint.
            !draft.cards.isNullOrEmpty() && !draft.namesTaf -> null
            !draft.cards.isNullOrEmpty() -> bot.tafs.app.kiff.AskFrame.Draft(draft)
            // A taf with no app: its Cards read and none, by the draft half of the phone's own no-app rule. Unread is never none.
            noAppDraft(draft, act.draft, named) -> bot.tafs.app.kiff.AskFrame.NoApp(draft)
            else -> null
          }
        }
        // A switch's `stop_blocking` (stopping tasks that wait on the owner) or `redraft`, and going live's `check`, aren't drawn:
        // a body that asks for any of them, or for anything else, gets no frame.
        is bot.tafs.app.kiff.AskAct.Switch -> if (asksOnlyDrawn(ask)) versionFrame(act.taf, act.version) else null
        is bot.tafs.app.kiff.AskAct.Live -> if (asksOnlyDrawn(ask)) versionFrame(act.taf, act.version) else null
        is bot.tafs.app.kiff.AskAct.ApproveOnce -> bot.tafs.app.kiff.AskFrame.Held(act.exception)
        // Coach's tools step: drawn from this phone's own start and KIFF's own lines for its draft, never from the ask.
        bot.tafs.app.kiff.AskAct.CoachTools -> coachToolsAsked(ask)
        is bot.tafs.app.kiff.AskAct.PlanqueGrant -> planqueGrantAsked(ask, act, unchecked, why)
        else -> null
      }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      notDrawn(act, "error_" + e.javaClass.simpleName)
    }
  }

  /**
   * A computer's ask for Coach's tools step, drawn only as this phone's own start would sign it: a start that signs the batch
   * and the draft together and passes its own checks (the step's lines, the batch only the step's tools), KIFF's own lines for
   * the draft in hand, and the ask's batch the very JSON of this start's. Its frame is KIFF's lines; anything else, no frame.
   */
  private fun coachToolsAsked(ask: bot.tafs.app.kiff.Ask): bot.tafs.app.kiff.AskFrame? {
    if (_state.value.coachCloudId != null) return coachToolsAskedAfter(ask, _state.value.coachTools)
    val start = _state.value.coachStart ?: return null
    if (_state.value.coachCloudId != null || !start.startable || !start.together) return null
    // As this phone's own start signs it (startCoachTogether): where tafs cloud draws the step, both its checks hold.
    if (start.words?.title?.isNotBlank() == true && (!start.cardStepSigns || !start.batchSigns(cloud.mcpUrl))) return null
    val own = start.connect?.body ?: return null
    val asked = runCatching { KiffClient.json.parseToJsonElement(ask.body) }.getOrNull() ?: return null
    if (asked != own) return null
    val lines = (_coachDraftCheck.value?.out as? bot.tafs.app.kiff.SignCheck.Out.Sign)?.lines?.flatten()?.filter { it.isNotBlank() }
    return lines?.takeIf { it.isNotEmpty() }?.let { bot.tafs.app.kiff.AskFrame.Lines(it) }
  }

  /**
   * A computer's ask for Coach's tools step once Coach exists, drawn only as this phone's own Give gives it ([giveCoachTools]):
   * tafs cloud's step to give, with both its batch and its Cards' draft, passing the phone's own checks (the batch only the
   * step's tools; the Card step where it's marked; every Card worded), and the asked batch the very JSON of the step's. Its
   * frame is the step's Cards in KIFF's words. A batch alone, or another one, has no frame: Decline only.
   */
  private fun coachToolsAskedAfter(ask: bot.tafs.app.kiff.Ask, tools: bot.tafs.app.kiff.CoachTools?): bot.tafs.app.kiff.AskFrame? {
    if (tools == null || !tools.toGive) return null
    val connect = tools.connect ?: return null
    val card = tools.card ?: return null
    if (!tools.batchSigns(cloud.mcpUrl) || card.unworded) return null
    val step = tools.step
    if (step != null && step.marksDraft && !bot.tafs.app.kiff.CardStepCheck.matches(step, card.body, "")) return null
    val asked = runCatching { KiffClient.json.parseToJsonElement(ask.body) }.getOrNull() ?: return null
    if (asked != connect.body) return null
    val lines = card.words.flatMap { it.second }.filter { it.isNotBlank() }
    return lines.takeIf { it.isNotEmpty() }?.let { bot.tafs.app.kiff.AskFrame.Lines(it) }
  }

  /** The stored body asks for nothing beyond the act itself: every field absent, null or false. */
  private fun asksOnlyDrawn(ask: bot.tafs.app.kiff.Ask): Boolean =
    bot.tafs.app.kiff.Asks.bodyFields(ask)?.values?.all(bot.tafs.app.kiff.Asks::asksNothing) == true

  private suspend fun versionFrame(taf: String, n: Int): bot.tafs.app.kiff.AskFrame? {
    val version = cloud.versionState(taf).versions.firstOrNull { it.n == n } ?: return null
    // The version's note is drawn above a yes, so it's drawn as KIFF's lines are: marks that turn text out, and words that show
    // nothing are no note.
    val note = version.note?.let(bot.tafs.app.kiff.KiffMapping::visibleLines)?.takeIf(bot.tafs.app.kiff.KiffMapping::shows)
    // What its yes signs, asked of tafs cloud as this phone's person: the draft it makes ready, none where the Cards in force stay,
    // or its words for why it can't be. Unread, it's no frame: Decline only.
    val ready = try {
      cloud.versionReady(taf, n)
    } catch (e: CancellationException) {
      throw e
    } catch (e: bot.tafs.app.kiff.CloudError) {
      // tafs cloud saying it can't be made ready is a 409 with its words; anything else is no frame, and the next look asks again.
      val words = e.words?.takeIf { e.status == 409 && it.isNotBlank() } ?: return null
      return bot.tafs.app.kiff.AskFrame.Version(note, null, refused = words)
    } catch (e: Exception) {
      return null
    }
    // One fingerprint for the version and its Card, where tafs cloud says one signature takes both: the draft it named, as KIFF
    // serves it, open at that version, with Cards to read and a job it can draw. Then the yes signs both.
    val together = ready.draft?.takeIf { ready.together && it.isNotBlank() && !ready.version.isNullOrBlank() }?.let { id ->
      kiff.draft(id).takeIf { d -> d.version == ready.version && d.status == "draft" && !d.cards.isNullOrEmpty() && !d.jobUnshown }
    }
    if (together != null) return bot.tafs.app.kiff.AskFrame.Version(note, together, together = ready)
    ready.draft?.let { id ->
      val draft = kiff.draft(id).takeIf { !it.cards.isNullOrEmpty() } ?: return null
      // Signed already: its lines are the Card in force, drawn as they are. Otherwise this yes signs the version alone, and the
      // Card comes next for a yes of its own, so none of its lines stand above this one.
      return if (draft.signed) bot.tafs.app.kiff.AskFrame.Version(note, draft) else bot.tafs.app.kiff.AskFrame.Version(note, null, cardNext = true)
    }
    // No draft: the taf's Cards in force stay, every one KIFF holds for its agent, each drawn in KIFF's own lines, read from KIFF
    // here and never from another's list of them. One that can't be read, or has none, leaves nothing drawn, and so no yes
    // (versionAskDrawable).
    val agent = _state.value.tafs.firstOrNull { it.cloudId == taf }?.id?.takeIf { it.isNotBlank() }
    val inForce = agent?.let { a -> try { kiff.cardLinesInForce(a) } catch (e: CancellationException) { throw e } catch (e: Exception) { null } }
    val kept = inForce?.takeIf { it.isNotEmpty() && it.none(List<String>::isEmpty) }
    // Nothing to draw (no note, no Cards): the title alone is no frame, so it offers Decline only.
    if (kept == null && note == null) return null
    return bot.tafs.app.kiff.AskFrame.Version(note, null, kept = kept)
  }

  /** What [ask] asks for, when this phone has a screen for it; null draws it as one a phone can't approve. */
  fun askAct(ask: bot.tafs.app.kiff.Ask): bot.tafs.app.kiff.AskAct? =
    bot.tafs.app.kiff.Asks.act(ask, kiff.baseUrl, cloud.baseUrl, kiff.gatewayUrl, planque.baseUrl)

  /**
   * A connection's approve a computer asked for, drawn from this phone's own read of planque on its own account, by the ask's own
   * digest: a request nobody answered, in the words that digest is of, worked out again here, and this phone's own approve body
   * byte for byte the ask's. Anything else gets no frame, so the ask offers Decline only; one whose digest planque refused or
   * that didn't check here is put in [unchecked], and the card says so.
   */
  private suspend fun planqueGrantAsked(
    ask: bot.tafs.app.kiff.Ask, act: bot.tafs.app.kiff.AskAct.PlanqueGrant, unchecked: MutableSet<String>? = null,
    why: MutableMap<String, String>? = null,
  ): bot.tafs.app.kiff.AskFrame? {
    if (act.tenant != kiffTenant) return notDrawn(act, "other_account")
    // planque is read first, then asked whether it's ready: at a start the asks are read before planque is, and judged by the
    // state before that read, a connection asked for was never drawn, however long it waited.
    refreshConnections()
    if (!_state.value.planqueReady) return notDrawn(act, "planque_not_ready")
    val digest = askedDigest(ask) ?: return notDrawn(act, "no_digest")
    // Read by the ask's own digest (kiff/planque#1010): planque answers in the words that digest is of, which are the computer's
    // language when it reads planque in another, and this phone works the digest out again over them. A digest planque refuses,
    // or one that doesn't check here, is never drawn: the card says so.
    val read = try {
      grantByDigest(act.grant, digest)
    } catch (e: PlanqueError.Server) {
      if (e.status != 404) throw e
      unchecked?.add(ask.id)
      return notDrawn(act, "digest_not_this")
    }
    val grant = askedGrant(read, digest) ?: run { unchecked?.add(ask.id); return notDrawn(act, "digest_unchecked") }
    if (act.landed) return landedAsked(ask, act, grant, why)
    if (!askWaits(act.fresh, grant)) return notDrawn(act, "grant_not_waiting")
    // A new sign-in's ask: this phone reads, alone, the list it brings back, and draws the ask only where its own hash of that
    // list is the ask's: what the person reads is what the computer drew, and what this phone signs.
    val moves = if (act.fresh) freshMovesOf(grant.id) ?: return notDrawn(act, "fresh_list_unread") else null
    val mine = (if (moves != null) bot.tafs.app.kiff.PlanqueClient.askedFreshBody(grant, bot.tafs.app.kiff.FreshMoves.sha256(moves))
      else bot.tafs.app.kiff.PlanqueClient.askedApproveBody(grant)) ?: return notDrawn(act, "no_body_here")
    if (!mine.contentEquals(ask.body.toByteArray())) return notDrawn(act, if (moves != null) "fresh_list_differs" else "body_differs")
    // A profile is drawn, and signed, only with KIFF's words for exactly it: unread, the ask offers Decline only.
    if (grant.request.profile == null) return bot.tafs.app.kiff.AskFrame.Grant(grant, freshMoves = moves)
    loadProfileWords(grant.id)
    val words = _state.value.profileWordsFor(grant) ?: return notDrawn(act, "profile_words_unread")
    return bot.tafs.app.kiff.AskFrame.Grant(grant, words, moves)
  }

  /**
   * A computer's ask for the yes over the account a new sign-in landed on (`connect-landed`): this phone reads, alone, the account
   * planque holds the sign-in on, its mode and the connections a yes brings back, and draws the ask only where its own hash of them
   * ([bot.tafs.app.kiff.LandedAccount.yesSha256]) makes the ask's body byte for byte. A sign-in that no longer waits, a hash this
   * phone can't make, or one that isn't the computer's: no frame, so the ask offers Decline only.
   */
  private suspend fun landedAsked(
    ask: bot.tafs.app.kiff.Ask, act: bot.tafs.app.kiff.AskAct.PlanqueGrant, grant: Grant, why: MutableMap<String, String>?,
  ): bot.tafs.app.kiff.AskFrame? {
    fun no(reason: String, words: String): bot.tafs.app.kiff.AskFrame? { why?.put(ask.id, words); return notDrawn(act, reason) }
    val view = landedViewOf(grant.id) ?: return no("landed_unread", Words.Approval.digestUnchecked)
    // It waited past planque's own end for it: said so, never drawn for a yes that can't count.
    val until = view.until?.let { runCatching { java.time.Instant.parse(it) }.getOrNull() }
    if (until != null && !clock().isBefore(until)) return no("landed_expired", Words.Connect.landedExpired)
    val sha = bot.tafs.app.kiff.LandedAccount.yesSha256(view) ?: return no("landed_unhashed", Words.Connect.landedChanged)
    val mine = bot.tafs.app.kiff.PlanqueClient.askedLandedBody(grant, sha) ?: return notDrawn(act, "no_body_here")
    if (!mine.contentEquals(ask.body.toByteArray())) return no("landed_differs", Words.Connect.landedChanged)
    if (grant.request.profile == null) return bot.tafs.app.kiff.AskFrame.Grant(grant, landed = view)
    loadProfileWords(grant.id)
    val words = _state.value.profileWordsFor(grant) ?: return notDrawn(act, "profile_words_unread")
    return bot.tafs.app.kiff.AskFrame.Grant(grant, words, landed = view)
  }

  /** The account a held new sign-in on [grantId] landed on, read alone, signed by this device; null where it couldn't be read. */
  private suspend fun landedViewOf(grantId: String): bot.tafs.app.kiff.LandedView? {
    val tenant = kiffTenant ?: return null
    return try {
      planque.tenant = tenant
      planque.deviceLoader = { kiff.thisDeviceId() }
      val signer = signer
      planque.signer = { signer.signConfirmed(it) }
      try { planque.grantAlone(grantId)?.freshLanded } finally { planque.signer = null }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      null
    }
  }

  /**
   * Whether a computer's ask can still be answered for [grant]: an approve, while the request waits; a new sign-in, while planque
   * takes one, signed out (`needs_reconnect`) or marked to sign in afresh. A connection answered or removed since isn't drawn.
   */
  private fun askWaits(fresh: Boolean, grant: Grant): Boolean =
    if (fresh) grant.status == "needs_reconnect" || grant.reconnectsFresh else grant.status == "pending"

  /**
   * Whether [ask] no longer matches what this phone would send for [grant]: never once asked again. An approve: the body this phone
   * builds, on a request still pending. A new sign-in: its body with this phone's own hash of the list it drew ([freshListSigned]).
   * Kept out of [connect], whose code is at the size the JVM allows a method.
   */
  private fun askedOut(ask: bot.tafs.app.kiff.Ask, grant: Grant, fresh: Boolean, again: Boolean): Boolean {
    if (again || !askWaits(fresh, grant)) return true
    val mine = if (fresh) freshListSigned[grant.id]?.let { bot.tafs.app.kiff.PlanqueClient.askedFreshBody(grant, it) }
      else if (grant.reconnectsFresh) null else bot.tafs.app.kiff.PlanqueClient.askedApproveBody(grant)
    return mine?.contentEquals(ask.body.toByteArray()) != true
  }

  /** The connections a new sign-in on [grantId] brings back, read alone, signed by this device; null where they couldn't be read. */
  private suspend fun freshMovesOf(grantId: String): List<bot.tafs.app.kiff.FreshMove>? {
    val tenant = kiffTenant ?: return null
    return try {
      planque.tenant = tenant
      planque.deviceLoader = { kiff.thisDeviceId() }
      val signer = signer
      planque.signer = { signer.signConfirmed(it) }
      try { planque.grantAlone(grantId)?.freshMoves } finally { planque.signer = null }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      null
    }
  }

  /** The digest a connection's ask approves, from its body (`digest`), or null. */
  private fun askedDigest(ask: bot.tafs.app.kiff.Ask): String? =
    (bot.tafs.app.kiff.Asks.bodyFields(ask)?.get("digest") as? kotlinx.serialization.json.JsonPrimitive)
      ?.takeIf { it.isString }?.content?.takeIf { it.isNotEmpty() }

  /** planque's grant [id] in the words of [digest], read signed by this device, as the list is ([refreshConnections]). */
  private suspend fun grantByDigest(id: String, digest: String): Grant? {
    planque.tenant = kiffTenant ?: return null
    planque.deviceLoader = { kiff.thisDeviceId() }
    val signer = signer
    return planque.grant(id, digest) { signer.signConfirmed(it) }
  }

  /**
   * Approves [ask]: the stored request, sent by this phone byte for byte, signed with the approval key behind a fingerprint
   * named [reason], and naming the ask. KIFF's acts go to KIFF; a version's or a trial's go to tafs cloud, signed as its own
   * version calls are. One with no screen here is never sent. False when it didn't go through, why in [askError].
   */
  suspend fun approveAsk(ask: bot.tafs.app.kiff.Ask, reason: String): Boolean {
    val act = askAct(ask) ?: return false
    // Signed only as drawn: an ask with no frame shown offers Decline only, and is never sent from here either.
    val frame = _askFrames.value[ask.id] ?: return false
    // A version whose Card isn't drawn whole is Decline alone here, and never sent from here either.
    if (frame is bot.tafs.app.kiff.AskFrame.Version && !bot.tafs.app.views.versionAskDrawable(frame)) return false
    val tenant = kiffTenant ?: return false
    if (act is bot.tafs.app.kiff.AskAct.ApproveOnce) return approveHeldAsk(ask, act)
    if (act is bot.tafs.app.kiff.AskAct.PlanqueGrant) return approvePlanqueAsk(ask, act)
    // Coach's tools step goes through this phone's own Coach start, with the ask's batch, only while it still matches.
    if (act is bot.tafs.app.kiff.AskAct.CoachTools) {
      // Shown = signed: the step as it reads now must still draw the very frame the person saw, never another draft's lines.
      val shown = _askFrames.value[ask.id]
      val now = coachToolsAsked(ask)
      if (now != shown || now == null) {
        // Drawn again as the step reads now (or with no frame, Decline only), and nothing asked or sent.
        _askFrames.update { frames -> if (now == null) frames - ask.id else frames + (ask.id to now) }
        return false
      }
      _askError.value = null
      _askOutcome.value = null
      val done = if (_state.value.coachCloudId != null) giveCoachTools(asked = ask)
        else _state.value.coachStart?.let { startCoachTogether(it, asked = ask) } ?: false
      if (!done) _askError.value = _state.value.coachToolsError ?: Words.Common.notSentUnconfirmed else answeredAsk(ask.id)
      loadAsks()
      return done
    }
    // planque's grant approve is never sent to KIFF or tafs cloud: it has its own way to planque, above, or none.
    if (act.onPlanque) return false
    val path = java.net.URI(ask.url).rawPath
    val body = ask.body.toByteArray()
    _askError.value = null
    _askOutcome.value = null
    try {
      kiff.tenant = tenant
      when (act) {
        is bot.tafs.app.kiff.AskAct.ConfirmDraft, bot.tafs.app.kiff.AskAct.NewCard, is bot.tafs.app.kiff.AskAct.ExtraRoom -> {
          approvalReason = reason
          val signer = signer
          kiff.setupSigner = { signer.signConfirmed(it) }
          try { kiff.answerAsk(path, body, ask.id) } finally { kiff.setupSigner = null; approvalReason = Words.Approval.Prompt.approveOnKiff }
        }
        else -> {
          // The pair as drawn when Approve was pressed: the switch and that draft at that version, under one fingerprint. The
          // confirm is written from what was drawn, never from tafs cloud's answer; anything else signs the switch alone.
          val shown = frame as? bot.tafs.app.kiff.AskFrame.Version
          val pair = shown?.together
          val drawn = shown?.draft
          if (act is bot.tafs.app.kiff.AskAct.Switch && pair != null && drawn != null && drawn.id == pair.draft && drawn.version == pair.version) {
            cloud.answerAskTogether(path, body, ask.id, tenant, drawn.id, drawn.version) { built -> signer.signCritical(reason) { built() } }
          } else {
            cloud.answerAsk(path, body, ask.id, tenant) { built -> signer.signCritical(reason) { built() } }
          }
        }
      }
    } catch (e: CancellationException) {
      throw e
    } catch (e: SignerException) {
      _askError.value = notSigned(e, Words.Common.didntGoThrough(what = reason, why = ErrorWords.of(e)))
      return false
    } catch (e: Exception) {
      _askError.value = Words.Common.didntGoThrough(what = reason, why = ErrorWords.of(e))
      // Refused by KIFF or tafs cloud: this request has no yes here any more, only Decline.
      if (e is bot.tafs.app.kiff.KiffError.Server || e is bot.tafs.app.kiff.CloudError) {
        askRefused.update { it + ask.id }
        _askFrames.update { it - ask.id }
      }
      return false
    }
    answeredAsk(ask.id)
    loadAsks()
    refresh()
    return true
  }

  /**
   * A computer's ask to approve a connection: through the connection's own approval, as this phone's own card would approve it
   * (its fingerprint, its vendor sign-in, here), with the grant's digest the one drawn. What went wrong is said on the ask.
   */
  private suspend fun approvePlanqueAsk(ask: bot.tafs.app.kiff.Ask, act: bot.tafs.app.kiff.AskAct.PlanqueGrant): Boolean {
    val drawn = (_askFrames.value[ask.id] as? bot.tafs.app.kiff.AskFrame.Grant)?.grant ?: return false
    if (drawn.id != act.grant) return false
    _askError.value = null
    _askOutcome.value = null
    if (act.landed) return approveLandedAsk(ask)
    // The ask's own key for what the connection would say on a card: read back here, then dropped.
    val key = "ask:" + ask.id
    // A new sign-in: signed over the list drawn, by this phone's own hash of it, never the ask's.
    val moves = (_askFrames.value[ask.id] as? bot.tafs.app.kiff.AskFrame.Grant)?.freshMoves
    if (act.fresh && moves == null) return false
    val sha = moves?.let(bot.tafs.app.kiff.FreshMoves::sha256)
    if (sha != null) freshListSigned[act.grant] = sha
    // The list was drawn for this ask: read for its yes ([freshListRead]).
    if (act.fresh) freshListRead.add(act.grant)
    val connected = try { connect(key, act.grant, drawn.digest, ask = ask, fresh = act.fresh) } finally {
      if (act.fresh) freshListRead.remove(act.grant)
      if (sha != null) freshListSigned.remove(act.grant, sha)
    }
    // A landing here is always this phone's own: [connect] ran the sign-in on this phone and confirmed it at planque itself. So
    // planque holds it for this phone's own yes over the account, as its own card's is ([connectAfterFreshList]); the computer
    // holds nothing of it. KIFF closed the computer's ask at the approve, so that yes names no ask. A computer's own landed ask
    // is another one ([approveLandedAsk], above).
    val result = if (connected is Connected.Landed) landedYes(connected.grant, accountGeneration) else connected
    val done = when (val c = result) {
      is Connected.Done, is Connected.AlreadyApproved -> true
      is Connected.Failed -> { _askError.value = c.why; false }
      // Never from [landedYes], which answers the landing.
      is Connected.Landed -> false
      // Stopped says what stopped it on the card's note, when there is one; no line of the app's own stands in for it.
      Connected.Stopped -> { _askError.value = _state.value.coachNotes[key]; false }
    }
    _state.update { it.copy(coachNotes = it.coachNotes - key) }
    if (done) answeredAsk(ask.id)
    loadAsks()
    return done
  }

  /**
   * A computer's ask for the yes over the account a new sign-in landed on: the account this phone drew ([AskFrame.Grant.landed]),
   * signed by its own hash of it behind the fingerprint, naming the ask, as the phone's own yes is ([sendLanded]). Nothing of the
   * computer's is signed. One no longer drawn, or whose hash this phone can't make again, sends nothing.
   */
  private suspend fun approveLandedAsk(ask: bot.tafs.app.kiff.Ask): Boolean {
    val frame = _askFrames.value[ask.id] as? bot.tafs.app.kiff.AskFrame.Grant ?: return false
    val view = frame.landed ?: return false
    val sha = bot.tafs.app.kiff.LandedAccount.yesSha256(view) ?: return false
    val done = when (val c = sendLanded(frame.grant, frame.words, sha, ask.id)) {
      is Connected.Done, is Connected.AlreadyApproved -> true
      is Connected.Failed -> { _askError.value = c.why; false }
      else -> false
    }
    if (done) answeredAsk(ask.id)
    loadAsks()
    return done
  }

  /**
   * A computer's ask to approve a held call once: the held call this phone drew ([AskFrame.Held]), answered as Needs you answers
   * it ([answer]), the approval key signing KIFF's record behind the fingerprint, and naming the ask. Nothing of the computer's
   * is sent or signed. A call no longer held or drawn sends nothing.
   */
  private suspend fun approveHeldAsk(ask: bot.tafs.app.kiff.Ask, act: bot.tafs.app.kiff.AskAct.ApproveOnce): Boolean {
    if ((_askFrames.value[ask.id] as? bot.tafs.app.kiff.AskFrame.Held)?.exception != act.exception) return false
    val call = _state.value.heldAskable(act.exception, clock()) ?: return false
    _askError.value = null
    _askOutcome.value = null
    val before = _state.value.lastError
    val done = answer(call, Answer.ApproveOnce, ask = ask.id)
    if (!done) _askError.value = _state.value.lastError?.takeIf { it != before } ?: Words.Common.notSentUnconfirmed else answeredAsk(ask.id)
    loadAsks()
    return done
  }

  /** Declines [ask] (KIFF's `POST /v1/me/asks/{id}/decline`), signed by the approval key behind a fingerprint named [reason]. */
  suspend fun declineAsk(ask: bot.tafs.app.kiff.Ask, reason: String, notMe: Boolean = false): Boolean {
    val tenant = kiffTenant ?: return false
    // "This wasn't me" only where KIFF said a computer no phone paired asks: never on any other ask.
    if (notMe && ask.unpaired == null) return false
    _askError.value = null
    _askOutcome.value = null
    var signedOut = false
    try {
      kiff.tenant = tenant
      // The fingerprint's own sheet says what Decline does, and to which computer: it approves nothing.
      approvalReason = bot.tafs.app.views.askComputer(ask).takeIf { it.isNotBlank() }?.let(Words.Approval::askDeclineSheet) ?: reason
      val signer = signer
      kiff.setupSigner = { signer.signConfirmed(it) }
      try { signedOut = kiff.declineAsk(ask.id, notMe) } finally { kiff.setupSigner = null; approvalReason = Words.Approval.Prompt.approveOnKiff }
    } catch (e: CancellationException) {
      throw e
    } catch (e: SignerException) {
      _askError.value = notSigned(e, Words.Common.didntGoThrough(what = reason, why = ErrorWords.of(e)))
      return false
    } catch (e: Exception) {
      _askError.value = Words.Common.didntGoThrough(what = reason, why = ErrorWords.of(e))
      return false
    }
    answeredAsk(ask.id)
    // What "This wasn't me" did, in KIFF's word: signed out, or still signed in (then Devices is the way).
    if (notMe) _askOutcome.value = if (signedOut) AskOutcome(Words.Approval.Unpaired.declined, stillIn = false)
      else AskOutcome(Words.Approval.Unpaired.declinedStillSignedIn, stillIn = true)
    loadAsks()
    return true
  }

  /** Opens [run] of [tafId], step by step (K5). Someone else's request is only for whoever manages the taf: tafs cloud says no. */
  suspend fun openRequest(tafId: String, run: String) {
    if (_state.value.mode != Mode.kiff) return
    val cloudId = _state.value.taf(tafId)?.cloudId ?: return
    val generation = accountGeneration
    _state.update { it.copy(requestError = null) }
    try {
      val detail = cloud.request(cloudId, run)
      if (generation == accountGeneration) _state.update { it.copy(openRequest = tafId to detail) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(requestError = Words.NeedsYou.requestNotRead(why = ErrorWords.of(e))) }
    }
  }

  /** From the dial's rim: the request it points at, the first not done, else the newest. Reads the taf's work first. */
  suspend fun openRimRequest(tafId: String) {
    loadWork(tafId)
    val requests = _state.value.works[tafId]?.requests.orEmpty()
    val request = requests.firstOrNull { it.state != "done" } ?: requests.firstOrNull() ?: return
    openRequest(tafId, request.id)
  }

  fun closeRequest() = _state.update { it.copy(openRequest = null, requestError = null) }

  /**
   * A browser connection's sign-in to a site (kiff/planque#86): planque's live view, asked for with this device's signature and
   * opened as it comes. A view that isn't on planque's own address is never opened. A refusal is said on the connection.
   */
  suspend fun openSiteSignIn(grantId: String) {
    val tenant = kiffTenant
    if (_state.value.mode != Mode.kiff || tenant == null || _state.value.openingSiteSignIn != null || _state.value.siteSignIn != null) return
    val generation = accountGeneration
    _state.update { it.copy(openingSiteSignIn = grantId, coachNotes = it.coachNotes - grantId) }
    planque.tenant = tenant
    planque.deviceLoader = { kiff.thisDeviceId() }
    val signer = signer
    try {
      // Routine at planque: in a window, or under the approval key (`routineInWindow`); the device key signs only inside one.
      val view = deviceSigned(signer) { routineInWindow(Words.Connect.signInAgain) { planque.siteSignIn(grantId) } }
      if (generation != accountGeneration) return
      if (!onPlanque(view.view)) {
        note(grantId, Words.Connect.SignInView.wrongAddress)
        return
      }
      _state.update { it.copy(siteSignIn = view) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      // planque's own words say why (a view already open, the connection not connected); anything else, in the app's.
      if (generation == accountGeneration) note(grantId, Words.Connect.SignInView.notOpened(why = ErrorWords.of(e)))
    } finally {
      if (generation == accountGeneration) _state.update { it.copy(openingSiteSignIn = null) }
    }
  }

  /**
   * Closes a view planque opened (a sign-in, a Your turn, a held send), then reads Home again: a send pressed or put off on
   * planque's page leaves its row only when tafs cloud says so, never on the app's own guess.
   */
  fun closeSiteSignIn(): kotlinx.coroutines.Job? {
    val open = _state.value.siteSignIn != null
    _state.update { it.copy(siteSignIn = null) }
    return if (open) scope.launch { refresh() } else null
  }

  /** A sign-in item's key: its connection and site. */
  /** Later on a sign-in that needs the owner soon: tafs cloud hides it for the whole account until the next check. */
  suspend fun signInLater(item: bot.tafs.app.kiff.SignInItem): Boolean = answerSignIn(item) { cloud.signInLater(item.grant, item.site) }

  /** Skip this run, held for a sign-in that stopped: tafs cloud drops that run; the item stays until the sign-in works again. */
  suspend fun skipHeldRun(item: bot.tafs.app.kiff.SignInItem): Boolean {
    val id = item.taf?.id?.takeIf { it.isNotBlank() } ?: return false
    return answerSignIn(item) { cloud.skipHeldRun(id) }
  }

  private suspend fun answerSignIn(item: bot.tafs.app.kiff.SignInItem, call: suspend () -> Unit): Boolean {
    if (_state.value.mode != Mode.kiff || _state.value.answeringSignIn != null) return false
    val generation = accountGeneration
    _state.update { it.copy(answeringSignIn = item.key) }
    try {
      call()
      if (generation != accountGeneration) return false
      // Later hides it; Skip keeps it until the sign-in works, so the list is read again rather than guessed.
      refresh()
      return true
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(lastError = ErrorWords.of(e)) }
      return false
    } finally {
      if (generation == accountGeneration) _state.update { it.copy(answeringSignIn = null) }
    }
  }

  /**
   * Opens a step a taf handed its owner in the hosted browser ("Your turn"): planque's live view, asked for with this device's
   * signature and opened as the site sign-in's is, only on planque's own address. The owner does the step there, and Done or Not
   * now is the page's own. A step that no longer waits (410) leaves the list.
   */
  suspend fun openYourTurn(turn: bot.tafs.app.kiff.YourTurn) = answerTurn(turn) {
    // A held send's Open only opens planque's page, where Send it is: its fingerprint says it shows what it sends, never the
    // send's own title ("Send this to …?"), which reads as if the fingerprint sent it.
    val reason = if (turn.kind == bot.tafs.app.kiff.YourTurn.SEND) Words.Protect.Ask.seeSent else turn.words.title.ifBlank { Words.Connect.signInAgain }
    val view = deviceSigned(signer) { routineInWindow(reason) { planque.handView(turn.grant, turn.hand) } }
    if (!onPlanque(view.view)) {
      fail(Words.Connect.SignInView.wrongAddress)
      return@answerTurn
    }
    _state.update { it.copy(siteSignIn = view) }
  }

  /**
   * A send the hosted browser held for the person (`held_sends`), drawn with Your turn only with tafs cloud's words for it: a held
   * send with its title, Open and Not now; one planque couldn't show with its title and OK. Open asks planque for the hand's view,
   * signed, as a Your turn does: planque's page shows what it would send, with Send it and Don't send. Not now (or OK) declines it.
   */
  private fun drawableHeldSend(t: bot.tafs.app.kiff.YourTurn): Boolean {
    if (t.grant.isBlank() || t.hand.isBlank() || t.words.title.isBlank()) return false
    return when (t.kind) {
      bot.tafs.app.kiff.YourTurn.SEND -> t.words.open.isNotBlank() && t.words.notNow.isNotBlank()
      bot.tafs.app.kiff.YourTurn.SEND_NOT_SHOWN -> t.words.ok.isNotBlank()
      else -> false
    }
  }

  /** Not now on a handed step: signed, nothing kept, and the row goes. */
  suspend fun declineYourTurn(turn: bot.tafs.app.kiff.YourTurn) = answerTurn(turn) {
    deviceSigned(signer) { routineInWindow(turn.words.notNow.ifBlank { turn.words.ok.ifBlank { turn.words.title.ifBlank { Words.Connect.signInAgain } } }) { planque.handDecline(turn.grant, turn.hand) } }
    _state.update { s -> s.copy(yourTurns = s.yourTurns.filterNot { it.hand == turn.hand }) }
  }

  private suspend fun answerTurn(turn: bot.tafs.app.kiff.YourTurn, act: suspend () -> Unit) {
    val tenant = kiffTenant
    if (_state.value.mode != Mode.kiff || tenant == null || _state.value.answeringTurn != null) return
    val generation = accountGeneration
    _state.update { it.copy(answeringTurn = turn.hand) }
    planque.tenant = tenant
    planque.deviceLoader = { kiff.thisDeviceId() }
    try {
      act()
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation != accountGeneration) return
      if (e is PlanqueError.Server && e.status == 410) {
        // It no longer waits: done, put off or lapsed. Gone from the list, and the next read agrees.
        _state.update { s -> s.copy(yourTurns = s.yourTurns.filterNot { it.hand == turn.hand }) }
      } else if (e !is SignerException) {
        fail(Words.Connect.SignInView.notOpened(why = ErrorWords.of(e)))
      }
    } finally {
      if (generation == accountGeneration) _state.update { it.copy(answeringTurn = null) }
    }
  }

  /** Whether [url] is on planque's own https origin (scheme, host and port): the only place a sign-in view may come from. */
  private fun onPlanque(url: String): Boolean = bot.tafs.app.views.sameHttpsOrigin(url, planque.baseUrl)

  /** The channels a Slack bot connection can see, from planque: a signed read, for picking a Slack door's channel. */
  suspend fun loadSlackChannels(grantId: String) {
    val tenant = kiffTenant
    if (_state.value.mode != Mode.kiff || !_state.value.sessionHasKey || tenant == null) return
    val generation = accountGeneration
    planque.tenant = tenant
    planque.deviceLoader = { kiff.thisDeviceId() }
    val signer = signer
    val channels = try {
      planque.slackChannels(grantId) { signer.signConfirmed(it) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      return
    }
    if (generation == accountGeneration) _state.update { it.copy(slackChannels = it.slackChannels + (grantId to channels)) }
  }

  /**
   * A Slack door: planque first, then tafs cloud. One confirmation, then this device signs planque's subscription of the Slack bot
   * to new messages in that channel, and only then is the door added in tafs cloud (`{app: "slack", grant, channel}`). If the door
   * can't be added, the subscription is removed again, so nothing listens for a door that isn't there.
   */
  suspend fun addSlackDoor(tafId: String, app: DoorApp, grant: bot.tafs.app.kiff.Grant, channel: bot.tafs.app.kiff.SlackChannel): Door? {
    val tenant = kiffTenant
    val taf = _state.value.taf(tafId)
    val cloudId = taf?.cloudId
    val account = grant.account
    if (_state.value.mode != Mode.kiff || tenant == null || cloudId == null) return null
    if (account == null) {
      updateDoors(tafId) { it.copy(error = DoorWords.SLACK_NO_ACCOUNT) }
      return null
    }
    val generation = accountGeneration
    doorChanged(tafId)
    updateDoors(tafId) { it.copy(busy = true, error = null) }
    planque.tenant = tenant
    planque.deviceLoader = { kiff.thisDeviceId() }
    val signer = signer
    try {
      val reason = DoorWords.slackReason(taf.name, channel.name.ifBlank { channel.id })
      planque.signer = { signer.signConfirmed(it) }
      // Where a window opens for the subscription, its fingerprint is the person's yes; else the step asks as it did.
      val yes: suspend () -> Unit = {
        signer.sign("tafs.slack-door.v1|$tenant|${grant.id}|${channel.id}".toByteArray(), reason)
        if (generation != accountGeneration) throw AccountChanged()
      }
      val trigger = try {
        routineInWindow(reason, yes) { planque.subscribe(grant.id, account, DoorWords.SLACK_CHANNEL_MESSAGES, listOf(channel.id)) }
      } catch (e: CancellationException) {
        throw e
      } catch (_: AccountChanged) {
        return null
      } catch (e: SignerException) {
        updateDoors(tafId) { it.copy(error = notSigned(e, Words.Door.notAddedUnconfirmed)) }
        return null
      } catch (e: Exception) {
        if (generation == accountGeneration) updateDoors(tafId) { it.copy(error = Words.Door.slackCantListen(why = ErrorWords.of(e))) }
        return null
      }
      if (generation != accountGeneration) return null
      // The read proof, under the same confirmation: tafs cloud reads the account's grants through planque as this phone, to check
      // the door's grant is the taf's own Slack bot. It signs and grants nothing there; without it the door goes as before. A
      // cancelled door stays cancelled: only a failed read is no proof.
      val proof = try {
        planque.grantsReadProof { signer.signConfirmed(it) }
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        null
      }
      val door = try {
        // planque's subscription id goes with the door, so removing the door can remove it.
        cloud.addDoor(cloudId, app.id, mapOf("grant" to grant.id, "channel" to channel.id) + (trigger.key?.let { mapOf("trigger" to it) } ?: emptyMap()), proof)
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        // No door: the subscription goes again, so nothing listens for it.
        trigger.key?.let { key -> runCatching { planque.unsubscribe(grant.id, key, account) } }
        if (generation == accountGeneration) updateDoors(tafId) { it.copy(error = Words.Door.slackNotAdded(why = ErrorWords.of(e))) }
        return null
      }
      if (generation == accountGeneration) loadDoors(tafId)
      return door
    } finally {
      planque.signer = null
      if (generation == accountGeneration) updateDoors(tafId) { it.copy(busy = false) }
    }
  }

  /**
   * A bot door, such as Telegram's: the owner's bot connection, as tafs cloud's door (`{app, grant, bot?}`). planque listens to the bot
   * from its connection on, so there's nothing to subscribe and nothing to sign; who may give work is paired after, from their knock.
   */
  suspend fun addBotDoor(tafId: String, app: DoorApp, grant: bot.tafs.app.kiff.Grant): Door? {
    if (_state.value.mode != Mode.kiff) return null
    return doorWork(tafId) { cloud.addDoor(it, app.id, mapOf("grant" to grant.id) + (grant.botName?.let { bot -> mapOf("bot" to bot) } ?: emptyMap())) }
  }

  /** A subscription planque made for an approved event that tafs cloud hasn't recorded yet: kept only to record it again. */
  private data class EventReceipt(val version: Int, val approval: bot.tafs.app.kiff.KnobWire.Approval, val subscription: String)

  /** Those receipts, by taf and trigger, so recording again neither asks the owner nor subscribes twice. */
  private val eventReceipts = mutableMapOf<Pair<String, String>, EventReceipt>()

  /**
   * Approves an app's event on the dial (`ok: approve`): the live dial is read again first, so only the filters it still shows
   * are approved; the owner confirms with the approval key, over the taf, version, trigger, connection, event and the filters'
   * hash; planque subscribes exactly those filters, signed by this device; then tafs cloud records planque's id for that
   * version. Whether it's approved is tafs cloud's answer alone. A subscription made but not recorded is kept, to record again.
   */
  suspend fun approveKnobEvent(tafId: String, triggerId: String): Boolean {
    val tenant = kiffTenant
    val cloudId = _state.value.taf(tafId)?.cloudId
    if (_state.value.mode != Mode.kiff || !_state.value.manages(tafId) || tenant == null || cloudId == null) return false
    if (!_state.value.sessionHasKey || !_state.value.planqueReady) return knobError(tafId, Words.Setup.Knob.eventsNotSetUp)
    val shown = _state.value.knobs[tafId] ?: return false
    val item = shown.item(triggerId)?.takeIf { it.kind == "app_event" && it.ok == "approve" } ?: return false
    val approval = item.approval?.takeIf { it.needed } ?: return false
    val version = shown.version ?: return false
    val generation = accountGeneration
    if (!approvingEvents.add(tafId)) return false
    _state.update { it.copy(knobErrors = it.knobErrors - tafId, approvingEvent = it.approvingEvent + tafId) }
    try {
      // Read the live dial before asking: a draft or an older dial must not subscribe other filters.
      val live = cloud.knob(cloudId)
      if (generation != accountGeneration) return false
      val current = live.item(triggerId)?.approval
      if (live.version != version || current == null || current.grant != approval.grant || current.event != approval.event ||
        bot.tafs.app.kiff.Jcs.canonical(current.config) != bot.tafs.app.kiff.Jcs.canonical(approval.config)
      ) {
        loadKnob(tafId)
        return knobError(tafId, bot.tafs.app.model.KnobWords.EVENT_CHANGED)
      }
      if (current.state == "approved") {
        eventReceipts.remove(tafId to triggerId)
        loadKnob(tafId)
        return true
      }
      val key = tafId to triggerId
      val receipt = eventReceipts[key]?.takeIf { it.version == version && it.approval == approval } ?: run {
        refreshConnections()
        if (generation != accountGeneration) return false
        val grant = _state.value.grants.firstOrNull { it.id == approval.grant && it.connected && it.request.agent == tafId }
        val account = grant?.account?.takeIf { it.isNotBlank() } ?: return knobError(tafId, bot.tafs.app.model.KnobWords.CONNECT_FIRST)
        val filters = PlanqueClient.sha256Hex(bot.tafs.app.kiff.Jcs.canonical(approval.config).toByteArray())
        val signer = signer
        // Where a window opens for the subscription, its fingerprint is the person's yes; else the step asks as it did.
        val yes: suspend () -> Unit = {
          signer.sign("tafs.event.v1|$tenant|$cloudId|$version|$triggerId|${approval.grant}|${approval.event}|$filters".toByteArray(), item.words)
          if (generation != accountGeneration) throw AccountChanged()
        }
        planque.tenant = tenant
        planque.deviceLoader = { kiff.thisDeviceId() }
        planque.signer = { signer.signConfirmed(it) }
        val made = try {
          routineInWindow(item.words, yes) { planque.subscribeEvent(approval.grant, account, approval.event, approval.config) }
        } catch (_: AccountChanged) {
          return false
        } catch (e: SignerException) {
          return knobError(tafId, notSigned(e, Words.Setup.Knob.notApprovedUnconfirmed))
        } finally {
          planque.signer = null
        }
        if (generation != accountGeneration) return false
        val id = made.key ?: return knobError(tafId, Words.Setup.Knob.noSubscription)
        EventReceipt(version, approval, id).also { eventReceipts[key] = it }
      }
      val updated = cloud.recordKnobSubscription(cloudId, triggerId, receipt.subscription, receipt.version)
      if (generation != accountGeneration) return false
      _state.update { it.copy(knobs = it.knobs + (tafId to updated)) }
      val recorded = updated.item(triggerId)?.approval
      if (recorded?.state != "approved" || recorded.subscription != receipt.subscription) return knobError(tafId, bot.tafs.app.model.KnobWords.NOT_RECORDED)
      eventReceipts.remove(key)
      // Shown as tafs cloud has it now, the waiting version included.
      loadKnob(tafId)
      return true
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation != accountGeneration) return false
      // tafs cloud's own line for a 409 it words for the person; planque's raw reason never (a plain line by status), as on iOS.
      val said = (e as? bot.tafs.app.kiff.CloudError)?.takeIf { it.status == 409 && it.words == null }?.message
      return knobError(tafId, Words.Setup.Knob.notApproved(why = said ?: ErrorWords.of(e)))
    } finally {
      approvingEvents.remove(tafId)
      if (generation == accountGeneration) _state.update { it.copy(approvingEvent = it.approvingEvent - tafId) }
    }
  }

  private val approvingEvents = mutableSetOf<String>()

  private fun knobError(tafId: String, words: String): Boolean {
    _state.update { it.copy(knobErrors = it.knobErrors + (tafId to words)) }
    return false
  }

  /** The Record's search box words, read once from tafs cloud; the app's own stand in until they come. */
  suspend fun loadRecordHint() {
    if (_state.value.mode != Mode.kiff || _state.value.recordHint != null) return
    val hint = try { cloud.searchRecord("", limit = 1).hint } catch (e: CancellationException) { throw e } catch (_: Exception) { return }
    if (hint.isNotBlank()) _state.update { it.copy(recordHint = hint) }
  }

  /**
   * Searches the Record across the person's tafs (`GET /v1/record?q=`). A blank [q] clears the search and shows the Record as before.
   * [more] reads the next page of the same search; a cursor tafs cloud refuses (409, a call made since) searches again from the top.
   */
  suspend fun searchRecord(q: String, more: Boolean = false) {
    if (_state.value.mode != Mode.kiff) return
    val asked = q.trim()
    if (asked.isEmpty()) { _state.update { it.copy(recordSearch = null) }; return }
    val current = _state.value.recordSearch?.takeIf { it.q == asked }
    if (more && (current == null || current.loading || current.nextCursor == null)) return
    val cursor = if (more) current?.nextCursor else null
    _state.update { it.copy(recordSearch = (if (more) current!! else RecordSearch(asked)).copy(loading = true, error = null)) }
    val generation = accountGeneration
    val page = try {
      cloud.searchRecord(asked, cursor)
    } catch (e: CancellationException) {
      throw e
    } catch (e: CloudError) {
      if (generation != accountGeneration) return
      if (more && e.status == 409) { searchRecord(asked); return }
      _state.update { s -> s.copy(recordSearch = s.recordSearch?.takeIf { it.q == asked }?.copy(loading = false, error = ErrorWords.of(e))) }
      return
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { s -> s.copy(recordSearch = s.recordSearch?.takeIf { it.q == asked }?.copy(loading = false, error = ErrorWords.of(e))) }
      return
    }
    if (generation != accountGeneration) return
    _state.update { s ->
      val now = s.recordSearch?.takeIf { it.q == asked } ?: return@update s
      s.copy(recordSearch = now.copy(pages = (if (more) now.pages else emptyList()) + page, loading = false, error = null), recordHint = page.hint.ifBlank { s.recordHint ?: "" }.ifBlank { null })
    }
  }

  /** Opens one case from the Record: every call about [about], oldest first, and the step that didn't go through. */
  suspend fun openRecordCase(about: String) {
    if (_state.value.mode != Mode.kiff || about.isBlank()) return
    val generation = accountGeneration
    _state.update { it.copy(recordCase = bot.tafs.app.kiff.RecordCase(about), recordCaseError = null) }
    val case = try {
      cloud.recordCase(about)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(recordCaseError = ErrorWords.of(e)) }
      return
    }
    if (generation == accountGeneration) _state.update { s -> if (s.recordCase?.about == about) s.copy(recordCase = case) else s }
  }

  fun closeRecordCase() = _state.update { it.copy(recordCase = null, recordCaseError = null) }

  /** The receipts of [from] to [to] for an accountant, as tafs cloud exports them; why not, in words, when it can't. */
  suspend fun exportReceipts(from: String, to: String): ReceiptsResult {
    if (_state.value.mode != Mode.kiff) return ReceiptsResult.NotExported(Words.Error.signInFirst)
    return try {
      ReceiptsResult.Ready(cloud.exportReceipts(from, to))
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      ReceiptsResult.NotExported(ErrorWords.of(e))
    }
  }

  /**
   * How long a case of the taf may wait before its phones are told (`PUT …/promise`), for whoever manages it; then its work is read
   * again, which says the promise as tafs cloud keeps it. A refusal says why on the work's panel.
   */
  suspend fun setPromise(tafId: String, hours: Int?) {
    if (_state.value.mode != Mode.kiff || !_state.value.manages(tafId)) return
    val cloudId = _state.value.taf(tafId)?.cloudId ?: return
    val generation = accountGeneration
    try {
      cloud.setPromise(cloudId, hours)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(workErrors = it.workErrors + (tafId to Words.Work.answerWithinNotSet(why = ErrorWords.of(e)))) }
      return
    }
    if (generation != accountGeneration) return
    loadWork(tafId)
  }

  /**
   * Where the taf's results go, of tafs' own places (`PUT …/results`), for whoever manages it; then the dial is read again, which
   * says which places are on. tafs cloud keeps at least one on.
   */
  suspend fun setResults(tafId: String, places: List<String>) {
    if (_state.value.mode != Mode.kiff || !_state.value.manages(tafId)) return
    val cloudId = _state.value.taf(tafId)?.cloudId ?: return
    val generation = accountGeneration
    val kept = try {
      cloud.setResults(cloudId, places)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(knobErrors = it.knobErrors + (tafId to Words.Setup.Knob.notChanged(why = ErrorWords.of(e)))) }
      return
    }
    if (generation != accountGeneration) return
    // The live places, as tafs cloud now keeps them: what the switches show.
    _state.update { s -> s.copy(knobErrors = s.knobErrors - tafId, tafs = s.tafs.map { if (it.id == tafId) it.copy(results = kept ?: places) else it }) }
    loadKnob(tafId)
  }

  /** Removes a follow-up the taf set itself, from the dial's face, then reads the dial again. */
  suspend fun removeFollowUp(tafId: String, followUp: String) {
    if (_state.value.mode != Mode.kiff || !_state.value.manages(tafId)) return
    val cloudId = _state.value.taf(tafId)?.cloudId ?: return
    val generation = accountGeneration
    try {
      cloud.removeFollowUp(cloudId, followUp)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(knobErrors = it.knobErrors + (tafId to Words.Setup.Knob.notRemoved(why = ErrorWords.of(e)))) }
      return
    }
    if (generation == accountGeneration) _state.update { it.copy(knobErrors = it.knobErrors - tafId) }
    loadKnob(tafId)
  }

  /**
   * Taf dials that couldn't be read, by taf id, with why: a card that waits on one says so, with Try again (CoachViews'
   * KnobDraftCard, AppEventCard). A StateFlow of its own, beside AppState.
   */
  private val _knobUnread = MutableStateFlow<Map<String, String>>(emptyMap())
  val knobUnread: StateFlow<Map<String, String>> = _knobUnread

  /** The taf ids a card named that this phone's list didn't hold, each looked for once ([readTafsFor]). */
  private val tafsLookedFor = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()

  /** At an account's change: the tafs this phone looked for and couldn't find, and a new sign-in's list left open (Not now). */
  private fun forgetLookedFor() {
    tafsLookedFor.clear()
    _tafsMissing.value = emptyMap()
    _freshAsk.value?.let { answerFreshAsk(false) }
  }

  /**
   * The taf ids a card named that the list still didn't hold once it was looked for, with the line the card says in place of
   * "Reading…": the list couldn't be read (why), or it was read and the taf isn't on it. Try again looks once more
   * ([readTafsAgain]). A StateFlow of its own, beside AppState.
   */
  private val _tafsMissing = MutableStateFlow<Map<String, String>>(emptyMap())
  val tafsMissing: StateFlow<Map<String, String>> = _tafsMissing

  /**
   * A card names [id], a taf this phone's list doesn't hold (made on another device, or by a yes, after the list was read):
   * the list is read again for that id, so the card can read the taf's dial: once, then a few times a few seconds apart while
   * it's read and the taf isn't on it yet (tafs cloud may answer before Home lists a taf, as for a taf set up here). One still
   * missing after that is said on the card ([tafsMissing]), never "Reading…" for ever. One already held reads nothing.
   */
  suspend fun readTafsFor(id: String) {
    if (_state.value.mode != Mode.kiff) return
    if (listed(id)) return
    if (!tafsLookedFor.add(id)) return
    val generation = accountGeneration
    try {
      refresh()
      var tries = 0
      while (!listed(id) && _state.value.unreachable == null && tries < SET_UP_READS) {
        delay(SET_UP_READ_MS)
        if (generation != accountGeneration) return
        refresh()
        tries++
      }
    } catch (e: CancellationException) {
      // The card went (scrolled away, the chat closed) before the look ended: looked for again when it's back.
      tafsLookedFor.remove(id)
      throw e
    }
    if (generation != accountGeneration) return
    if (listed(id)) {
      _tafsMissing.update { it - id }
      return
    }
    // The list couldn't be read: why, as the app says it. Read, with the taf not on it: this taf isn't there.
    val line = _state.value.unreachable?.let { Words.Knob.dialCouldNotRead(why = it) } ?: Words.Taf.gone
    _tafsMissing.update { it + (id to line) }
  }

  /** Try again on a card whose taf was missing ([tafsMissing]): the list is looked at for it once more. */
  suspend fun readTafsAgain(id: String) {
    tafsLookedFor.remove(id)
    _tafsMissing.update { it - id }
    readTafsFor(id)
  }

  /** Whether this phone's list holds the taf [id], by tafs cloud's id or its agent's. */
  private fun listed(id: String) = _state.value.tafs.any { it.cloudId == id || it.id == id }

  /**
   * A taf's dial (`GET /v1/tafs/{id}/knob`), read quietly: with none, its Doors tab keeps the doors' own dial. While a change
   * waits to go live (tafs cloud's `pending`), the dial shows that version (`?version=N`), so the next − or + builds on it and a
   * door or ⏻ doesn't lose it from view. [version] reads that one directly.
   */
  suspend fun loadKnob(tafId: String, version: Int? = null) {
    if (_state.value.mode != Mode.kiff) return
    val cloudId = _state.value.taf(tafId)?.cloudId ?: return
    val generation = shownGeneration()
    val first = try {
      cloud.knob(cloudId, version)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == shownGeneration()) {
        // A version tafs cloud made that couldn't be read: the dial stays behind it. The dial itself that couldn't be read is
        // said on the card that waits for it, with why and a way to read it again ([knobUnread]), never "Reading…" for ever.
        if (version != null) _state.update { it.copy(knobBehind = it.knobBehind + (tafId to version)) }
        else _knobUnread.update { it + (tafId to ErrorWords.of(e)) }
      }
      return
    }
    if (version == null) _knobUnread.update { it - tafId }
    val waiting = first.pending?.version
    val want = version ?: waiting
    val knob = if (version == null && waiting != null && first.shown != waiting) {
      try {
        cloud.knob(cloudId, waiting)
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        first
      }
    } else first
    val behind = want != null && knob.shown != want
    if (generation == shownGeneration()) _state.update {
      it.copy(knobs = it.knobs + (tafId to knob), knobBehind = if (behind) it.knobBehind + (tafId to want) else it.knobBehind - tafId)
    }
  }

  /**
   * − or + on the dial: the stop's next choice, sent as its whole `setting` to `PUT …/knob`, which makes the taf's next version.
   * That version is then read (`?version=N`), so the next − or + builds on it. Nothing runs from it until the owner makes the
   * changes live ([confirmKnobChange]).
   */
  suspend fun changeKnobSize(tafId: String, setting: kotlinx.serialization.json.JsonObject): Boolean {
    if (_state.value.mode != Mode.kiff || !_state.value.manages(tafId)) return false
    // A change not read back yet: a choice from the dial before it would undo it.
    if (tafId in _state.value.knobBehind) return false
    val cloudId = _state.value.taf(tafId)?.cloudId ?: return false
    val generation = accountGeneration
    _state.update { it.copy(knobErrors = it.knobErrors - tafId) }
    return try {
      val change = cloud.changeKnob(cloudId, setting)
      if (generation != accountGeneration) return false
      _state.update { it.copy(knobBehind = it.knobBehind + (tafId to change.version)) }
      loadKnob(tafId, change.version)
      true
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      // A form the scheduler can't keep exactly: tafs cloud's words name the nearest one.
      if (generation == accountGeneration) _state.update { it.copy(knobErrors = it.knobErrors + (tafId to Words.Setup.Knob.notChanged(why = ErrorWords.of(e)))) }
      false
    }
  }

  /**
   * Makes the dial's change live: the version tafs cloud says waits (`pending`, from − and + or Coach's draft), switched as any
   * version is (with the fingerprint where its Card changes).
   */
  suspend fun confirmKnobChange(tafId: String): Boolean {
    val pending = _state.value.knobs[tafId]?.pending ?: return false
    loadVersions(tafId)
    val version = _state.value.versions[tafId]?.firstOrNull { it.n == pending.version } ?: run {
      _state.update { it.copy(knobErrors = it.knobErrors + (tafId to Words.Setup.Knob.versionNotRead(n = pending.version.toString()))) }
      return false
    }
    if (!useVersion(version, tafId)) return false
    loadKnob(tafId)
    return true
  }

  /**
   * Connect from Connect apps: starts the app's grant (or, for one to sign in again, takes the grant it has) and opens its
   * approval over the list. A vendor that takes an API key (`needs_key`) takes it on the same sheet ([startGiveKey]).
   */
  suspend fun startConnectApp(app: bot.tafs.app.kiff.ConnectApps.App, tafId: String? = null, login: String? = null) {
    if (_state.value.mode != Mode.kiff || _state.value.startingApp != null) return
    // An app to sign in again opens its connections, the signed-out ones first, each with its own Sign in again that names its
    // taf: its row names one connection however many are signed out, so nothing starts from the row itself (28 Dec:
    // two tafs signed out of Stripe, and the row's button couldn't know which).
    if (app.needsReconnect) {
      _connectionsToOpen.value = app.entry
      return
    }
    // The taf it's for, by its tafs cloud id: the one the person named, never a guess (not even the only one they manage).
    val taf = tafId?.let { id -> _state.value.taf(id) }
    val cloudId = taf?.cloudId ?: return
    val generation = accountGeneration
    _state.update { it.copy(startingApp = app.entry, connectAppsError = null) }
    try {
      val started = cloud.startConnect(app.entry, cloudId, proof = connectAppsProof(), login = login?.trim()?.takeIf { app.login })
      if (generation != accountGeneration) return
      refreshConnections()
      if (generation == accountGeneration) {
        _state.update { it.copy(listApproval = started.grant, listApprovalNeedsKey = started.needsKey, listApprovalAgain = false) }
        followListApproval()
      }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      // A login tafs cloud refused (`login_invalid`, no words of its own): the app's line for it. Nothing started.
      val why = if (e is bot.tafs.app.kiff.CloudError && e.code == "login_invalid") Words.Connect.loginInvalid else ErrorWords.of(e)
      if (generation == accountGeneration) _state.update { it.copy(connectAppsError = Words.Connect.appNotStarted(app = app.displayName, why = why)) }
    } finally {
      if (generation == accountGeneration) _state.update { it.copy(startingApp = null) }
    }
  }

  /** Approve on the sheet over Connect apps: the same as Coach's card (KIFF's words, the signature, the vendor's sign-in), then the list again. */
  fun startListApproval(grantId: String, shownDigest: String) {
    listApprovalJob?.cancel()
    val again = _state.value.listApprovalAgain && _state.value.listApproval == grantId
    listApprovalJob = scope.launch { restartable({ startListApproval(grantId, shownDigest) }) { approveFromList(grantId, shownDigest, again) } }
  }

  /** The approval the sheet over Connect apps started, while it runs: "Not now" ends it, and with it the vendor's wait. */
  private var listApprovalJob: Job? = null

  /** The one follower reading planque's grants while the sheet over Connect apps waits for its connection ([followListApproval]). */
  private var listFollow: Job? = null

  /**
   * The sheet over Connect apps opened on a connection planque doesn't list yet: planque's grants are read again, 3 s apart for
   * a minute and 10 s apart after (CARD_GRANT_READ_DELAYS), until it does, the sheet closes or the account changes. A minute in,
   * the sheet says it couldn't be read, with Try again, and the reads go on. Before, it read planque once and stayed on
   * "Reading what it asks for…" (the Coach card's bug, on this sheet).
   */
  private fun followListApproval() {
    listFollow?.cancel()
    listFollow = null
    val grantId = _state.value.listApproval ?: return
    if (_state.value.grants.any { it.id == grantId }) return
    val generation = accountGeneration
    listFollow = scope.launch {
      var waited = 0L
      for (wait in CARD_GRANT_READ_DELAYS) {
        delay(wait)
        waited += wait
        if (generation != accountGeneration || _state.value.listApproval != grantId) return@launch
        refreshConnections()
        if (_state.value.grants.any { it.id == grantId }) {
          _state.update { it.copy(listApprovalNotRead = false) }
          return@launch
        }
        if (waited >= CARD_NOT_READ_MS) _state.update { it.copy(listApprovalNotRead = true) }
      }
    }
  }

  /** The sheet's Try again, once it said its connection couldn't be read: planque read now, and a new minute of reads. */
  fun retryListApproval() {
    _state.update { it.copy(listApprovalNotRead = false) }
    scope.launch {
      refreshConnections()
      followListApproval()
    }
  }

  /**
   * Whether planque holds [g]'s sign-in, so the approval run again with no tap is answered with its confirm code and no page:
   * signed in, or connected. A grant only listed may hold none, and running its approval again would open a vendor's page
   * unasked, so it never counts.
   */
  internal fun listSignInHeld(g: bot.tafs.app.kiff.Grant): Boolean = g.signedIn == true || g.connected

  /**
   * Whether the list's watch runs the approval again by itself: only for a sign-in planque came to hold after this approval
   * started ([listSignInHeld] now, not when it started). A grant already held then (Sign in again on a connected one) reads
   * held at once, and running it again would open a new vendor's page with no tap.
   */
  internal fun listWatchReruns(heldAtStart: Boolean, now: bot.tafs.app.kiff.Grant): Boolean = !heldAtStart && listSignInHeld(now)

  /**
   * While the sheet's approval waits on the vendor's page, planque's grants are read again (3 s apart for a minute, then 10 s, as
   * for a card). A sign-in that finished with no link back to tafs (the person backed out, then signed in) shows there: planque
   * says it holds the sign-in, and the approval runs again ([reopenSignIn]), which planque answers with its confirm code, no page.
   * Before, nothing on the sheet read planque again, and it stayed on "Approving…".
   */
  private suspend fun watchListSignIn(grantId: String) {
    val heldAtStart = _state.value.grants.firstOrNull { it.id == grantId }?.let(::listSignInHeld) == true
    for (wait in CARD_GRANT_READ_DELAYS) {
      delay(wait)
      if (!_state.value.vendorPageOpen) continue
      refreshConnections()
      val g = _state.value.grants.firstOrNull { it.id == grantId } ?: continue
      if (listWatchReruns(heldAtStart, g)) {
        reopenSignIn(auto = true, grant = grantId)
        return
      }
    }
  }

  /** The approval from Connect apps, run to its end: then what came of it is said at once, and the list read again. */
  suspend fun approveFromList(grantId: String, shownDigest: String, again: Boolean = false) {
    val watch = scope.launch { watchListSignIn(grantId) }
    try {
      approveFromListOnce(grantId, shownDigest, again)
    } finally {
      watch.cancel()
      if (noPageFor == grantId) noPageFor = null
    }
  }

  private suspend fun approveFromListOnce(grantId: String, shownDigest: String, again: Boolean) {
    run {
      when (val result = connectAfterFreshList(ConnectWords.cardKey(grantId), grantId, shownDigest, again = again, fresh = false)) {
        is Connected.Done, is Connected.AlreadyApproved -> {
          note(ConnectWords.cardKey(grantId), null)
          // Said at once: signed in, and what comes next, as planque says the grant is now.
          val done = (result as? Connected.Done)?.grant
          // A sign-in again keeps the connection it had: no "connected now" to choose its actions again.
          _state.update { it.copy(listApproval = null, listApprovalAgain = false, connectedNow = done?.takeIf { g -> !again && (g.listed || g.connected) }) }
          loadConnectApps()
        }
        is Connected.Failed -> note(ConnectWords.cardKey(grantId), result.why)
        // Asked inside connectAfterFreshList ([landedYes]): never returned from it.
        Connected.Stopped, is Connected.Landed -> Unit
      }
    }
  }

  fun dismissConnectedNow() = _state.update { it.copy(connectedNow = null) }

  /**
   * The sheet closed ("Not now", or Cancel): the approval it started ends with it, so its vendor's wait ends and the one-approval
   * lock is free. Before, the approval kept waiting in the model, and the next Connect said another approval was going through
   * until tafs was stopped.
   */
  fun closeListApproval() {
    listApprovalJob?.cancel()
    listApprovalJob = null
    listFollow?.cancel()
    listFollow = null
    _state.update { it.copy(listApproval = null, listApprovalNeedsKey = false, listApprovalAgain = false, listApprovalNotRead = false, keyForCard = null, keyReceipt = null) }
  }

  /** The secure sheet's words for [grantId], read from tafs cloud when the key sheet opens, once per grant. */
  suspend fun loadSecureSheet(grantId: String) {
    if (_state.value.mode != Mode.kiff || _state.value.secureSheets.containsKey(grantId)) return
    _state.update { it.copy(secureSheetErrors = it.secureSheetErrors - grantId) }
    val generation = accountGeneration
    try {
      // This phone's signed grants read: tafs cloud reads the grant from planque only as this phone.
      planque.tenant = kiffTenant; planque.deviceLoader = { kiff.thisDeviceId() }
      val proof = runCatching { planque.grantsReadProof { signer.signConfirmed(it) } }.getOrNull()
      val sheet = cloud.connectSheet(grantId, proof)
      if (generation == accountGeneration) _state.update { it.copy(secureSheets = it.secureSheets + (grantId to sheet)) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) {
        _state.update { it.copy(secureSheetErrors = it.secureSheetErrors + (grantId to Words.Connect.approveNotRead(why = ErrorWords.of(e)))) }
      }
    }
  }

  /** Disconnect from the receipt: the connection goes, as from Connect apps, and the sheet closes. */
  fun disconnectFromReceipt(grantId: String) {
    closeListApproval()
    scope.launch { if (disconnect(grantId)) loadConnectApps() }
  }

  /** "Allow this from now on" tapped on a held call: the sheet opens, and tafs cloud makes the offer now, never before. */
  fun openAllow(call: HeldCall) {
    scope.launch { openAllowNow(call) }
  }

  /** The sheet open on [call], and tafs cloud's offer read: true when it's what was offered and can be signed. */
  suspend fun openAllowNow(call: HeldCall): Boolean {
    if (!call.allowable) return false
    _state.update { it.copy(allow = AllowSheetState(call, busy = true)) }
    return loadAllow(round = false)
  }

  /** Round up to the figure the offer named: tafs cloud makes the rounded draft, shown and checked the same way. */
  fun roundAllow() {
    if (_state.value.allow?.busy != false) return
    _state.update { s -> s.copy(allow = s.allow?.copy(busy = true, error = null)) }
    scope.launch { loadAllow(round = true) }
  }

  fun setAllowSendHeld(on: Boolean) = _state.update { s -> s.copy(allow = s.allow?.copy(sendHeld = on)) }

  fun closeAllow() = _state.update { it.copy(allow = null) }

  fun startConfirmAllow() {
    scope.launch { confirmAllow() }
  }

  /**
   * tafs cloud's offer for the open sheet's held call, then KIFF's draft, read by this phone: the sheet shows KIFF's own lines
   * under tafs cloud's words, and signs only when the draft is what was offered ([bot.tafs.app.model.HoldAllow.matches]).
   */
  suspend fun loadAllow(round: Boolean): Boolean {
    val open = _state.value.allow ?: return false
    val call = open.call
    val cloudId = _state.value.holder(call.tafId)?.cloudId
    val exception = call.kiffId
    if (cloudId == null || exception == null) {
      _state.update { s -> s.copy(allow = s.allow?.copy(busy = false, error = Words.NeedsYou.answerNotTaken)) }
      return false
    }
    val generation = accountGeneration
    try {
      val answer = cloud.allowOffer(cloudId, exception, round)
      val offer = answer.offer
      val read = offer?.draft?.takeIf { it.isNotEmpty() }?.let { kiff.draftRaw(it) }
      val draft = read?.first
      if (generation != accountGeneration) return false
      // Signed only when it's what was offered and every key of its Cards is one the check reads.
      val matches = offer != null && read != null && bot.tafs.app.model.HoldAllow.keysKnown(read.second) &&
        bot.tafs.app.model.HoldAllow.matches(read.first, offer, call.tafId, call.kiffId, call.proposed.action)
      // A late answer for a call whose sheet is no longer open changes nothing. Rounding up keeps the person's switch.
      _state.update { s ->
        val now = s.allow
        if (now == null || now.call.id != call.id) s
        else s.copy(allow = now.copy(
          answer = answer, draft = draft, matches = matches, busy = false, error = null,
          sendHeld = if (round) now.sendHeld else offer?.sendHeld ?: true, rounded = round,
        ))
      }
      return matches
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) {
        _state.update { s ->
          val now = s.allow
          if (now == null || now.call.id != call.id) s
          else s.copy(allow = now.copy(busy = false, error = Words.Version.cardNotRead(why = ErrorWords.of(e))))
        }
      }
      return false
    }
  }

  /**
   * One signature: KIFF's draft as this phone read it, confirmed with the approval key, with the held call when the switch is on,
   * so KIFF lets it go under the same signature. With it off, the Card changes and the call still waits for its own answer.
   */
  suspend fun confirmAllow(): Boolean {
    val open = _state.value.allow ?: return false
    val draft = open.draft ?: return false
    if (!open.matches || open.busy || draft.confirmed) return false
    val tenant = kiffTenant ?: return false
    if (_state.value.approvalKeyLost) {
      _state.update { s -> s.copy(allow = s.allow?.copy(error = KiffClient.APPROVAL_KEY_LOST)) }
      return false
    }
    val hold = if (open.sendHeld) holdAnswered(open.call) else null
    val generation = accountGeneration
    _state.update { s -> s.copy(allow = s.allow?.copy(busy = true, error = null)) }
    try {
      confirmGrant("tafs.cards.v1|$tenant|${draft.id}|${draft.version}", Words.NeedsYou.allowTitle)
      if (generation != accountGeneration) return false
      val signer = signer
      kiff.setupSigner = { signer.signConfirmed(it) }
      if (hold == null) kiff.confirmDraft(draft.id, draft.version) else kiff.confirmDraft(draft.id, draft.version, hold)
    } catch (e: SignerException) {
      if (generation == accountGeneration) {
        _state.update { s -> s.copy(allow = s.allow?.copy(busy = false, error = notSigned(e, Words.Common.notDoneUnconfirmed))) }
      }
      return false
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) {
        _state.update { s -> s.copy(allow = s.allow?.copy(busy = false, error = Words.Version.cardNotRead(why = ErrorWords.of(e)))) }
      }
      return false
    } finally {
      kiff.setupSigner = null
    }
    if (generation != accountGeneration) return false
    closeAllow()
    // The Card changed, and with the switch on the call went: Needs you and the taf read again.
    refresh()
    return true
  }

  /**
   * Coach's card for an app connected with a key: its key screen, the Connect sheet's own, full screen and outside the chat, so
   * a secret is never typed into Coach's conversation. Given there, the card is answered ([startGiveKey]).
   */
  fun openCardKeySheet(c: SetupComponent, shownDraft: String?) {
    val grant = c.grant ?: return
    _state.update { it.copy(listApproval = grant, listApprovalNeedsKey = true, listApprovalAgain = false, keyForCard = KeyForCard(c, shownDraft)) }
    followListApproval()
  }

  /**
   * Replace a key-based connection's key (gap 13): the key sheet over Connect apps, for this grant. planque checks the signed
   * key as for a first one; a grant it won't take a key for now says why there.
   */
  fun openReplaceKey(grant: bot.tafs.app.kiff.Grant) {
    if (grant.takesKey) _state.update { it.copy(listApproval = grant.id, listApprovalNeedsKey = true, listApprovalAgain = false) }
  }

  /** Give the key on the sheet over Connect apps, run by the model as an approval is; then the list again. */
  fun startGiveKey(grantId: String, shownDigest: String, key: String) {
    scope.launch { giveKeyOnSheet(grantId, shownDigest, key) }
  }

  /**
   * The key given on the key sheet. Opened from Coach's card ([openCardKeySheet]): the key, then that card's answer, as an
   * approval. Else the key alone, then Connect apps' list again. The sheet closes once it went.
   */
  suspend fun giveKeyOnSheet(grantId: String, shownDigest: String, key: String): Boolean {
    val card = _state.value.keyForCard?.takeIf { it.card.grant == grantId }
    val given = if (card != null) approveCoachWithKey(card.card, shownDigest, card.draft, key) else giveKey(grantId, shownDigest, key)
    if (!given) return false
    // With tafs cloud's secure sheet open, its receipt shows there until the person closes it; else the sheet closes now.
    if (_state.value.listApproval == grantId && _state.value.secureSheets.containsKey(grantId)) {
      _state.update { it.copy(keyReceipt = KeyReceipt(grantId, bot.tafs.app.model.SecureSheetWords.last4(key))) }
    } else {
      closeListApproval()
    }
    if (card == null) loadConnectApps()
    return true
  }

  /**
   * Gives an API-key connection its key: the same checks as approving one (the digest the owner was shown, KIFF's words for its
   * profile), confirmed with the approval key, then sent to planque signed by this device. The key goes to planque once and is
   * kept nowhere here. What went wrong is said on the sheet.
   */
  suspend fun giveKey(grantId: String, shownDigest: String, key: String): Boolean {
    val noteKey = ConnectWords.cardKey(grantId)
    val tenant = kiffTenant
    if (_state.value.mode != Mode.kiff || !_state.value.sessionHasKey || tenant == null || !_state.value.planqueReady) {
      note(noteKey, Words.Connect.notSetUpHere)
      return false
    }
    if (_state.value.approvalKeyLost) return false.also { note(noteKey, KiffClient.APPROVAL_KEY_LOST) }
    if (key.isBlank() || _state.value.connecting != null) return false
    _state.update { it.copy(connecting = grantId, coachNotes = it.coachNotes - noteKey) }
    connectAttempt = currentCoroutineContext()[Job]
    val generation = accountGeneration
    planque.tenant = tenant
    planque.deviceLoader = { kiff.thisDeviceId() }
    val signer = signer
    planque.signer = { signer.signConfirmed(it) }
    try {
      val grant = try {
        planque.grants().firstOrNull { it.id == grantId }
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        return false.also { note(noteKey, Words.Connect.approveNotRead(why = ErrorWords.of(e))) }
      } ?: return false.also { note(noteKey, Words.Connect.noSuchConnection) }
      if (!grant.digestMatches) return false.also { note(noteKey, PlanqueError.DigestMismatch.message!!) }
      if (grant.digest != shownDigest) {
        _state.update { s -> s.copy(grants = s.grants.map { if (it.id == grant.id) grant else it }) }
        return false.also { note(noteKey, VersionWords.OUT_OF_DATE_CARD) }
      }
      val words = grant.request.profile?.let {
        _state.value.profileWordsFor(grant) ?: return false.also { note(noteKey, Words.Connect.profileWordsUnread) }
      }
      val keyPrompt = bot.tafs.app.model.ConnectionWords.giveKeyPrompt(grant, _state.value.connectApps) { _state.value.taf(it)?.name }
      // Where a window opens for the key, its fingerprint is the person's yes; else the step asks as it did.
      val yes: suspend () -> Unit = {
        signer.sign("tafs.connect.v1|$tenant|${grant.id}|${grant.digest}".toByteArray(), keyPrompt)
        if (generation != accountGeneration) throw AccountChanged()
      }
      try {
        routineInWindow(keyPrompt, yes) { planque.giveKey(grant, key, words) }
      } catch (e: CancellationException) {
        throw e
      } catch (_: AccountChanged) {
        return false
      } catch (_: SignerException) {
        return false.also { note(noteKey, Words.Common.notDoneUnconfirmed) }
      } catch (e: Exception) {
        return false.also { note(noteKey, Words.Connect.keyNotGiven(why = ErrorWords.of(e))) }
      }
      refreshConnections()
      return true
    } finally {
      planque.signer = null
      if (generation == accountGeneration) _state.update { it.copy(connecting = null) }
      connectAttempt = null
    }
  }

  /** The profiles whose words are being read now, by grant and digest: one read each, however many cards or reads ask. */
  private val profileWordsReading: MutableSet<String> = java.util.Collections.synchronizedSet(mutableSetOf())

  /**
   * Reads [grantId]'s words in the model's own scope, never a card's: an approval card that is drawn again (two cards arriving in
   * the same second, Coach's thread read while its run streams) cancelled the card's own read, and nothing read them again until
   * the card left the screen and came back, so it said "Reading KIFF's words…" with Approve greyed.
   */
  fun readProfileWords(grantId: String) {
    val s = _state.value
    val grant = s.grants.firstOrNull { it.id == grantId } ?: return
    val digest = s.profileDigest(grant) ?: return
    if (s.profileWordsFor(grant) != null) return
    val reading = "$grantId:$digest"
    if (!profileWordsReading.add(reading)) return
    scope.launch { try { loadProfileWords(grantId) } finally { profileWordsReading.remove(reading) } }
  }

  /**
   * KIFF's words for [grantId]'s profile (KIFF's profile contract, `kiff.words.v1`), read with this person's session and checked against their digests, so
   * the card shows them before any approval. Nothing is read for a grant with no profile.
   */
  suspend fun loadProfileWords(grantId: String) {
    if (_state.value.mode != Mode.kiff) return
    val grant = _state.value.grants.firstOrNull { it.id == grantId } ?: return
    val profile = grant.request.profile ?: return
    // Read once per profile, not per connection: tools added to it change its profile under the same id.
    if (_state.value.profileWordsFor(grant) != null) return
    // An earlier profile's refusal isn't this one's.
    _state.update { it.copy(profileWordsErrors = it.profileWordsErrors - grantId) }
    val generation = accountGeneration
    val result = try {
      Result.success(kiff.profileWords(profile, bot.tafs.app.model.Res.language))
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      Result.failure(e)
    }
    if (generation != accountGeneration) return
    result.onSuccess { w -> _state.update { it.copy(profileWords = it.profileWords + (grantId to w), profileWordsErrors = it.profileWordsErrors - grantId) } }
      .onFailure { e ->
        val words = if (e is bot.tafs.app.kiff.ProfileWords.Mismatch) e.message!! else Words.Connect.profileWordsNotRead(why = ErrorWords.of(e))
        _state.update { it.copy(profileWordsErrors = it.profileWordsErrors + (grantId to words)) }
      }
  }

  suspend fun connect(
    cardId: String, grantId: String, shownDigest: String?, draftId: String? = null, shownDraft: String? = null,
    /** Sign in again (gap 13): a connected grant goes through its vendor's sign-in again, kept apart until this phone confirms it. */
    again: Boolean = false,
    /** A new sign-in (`connect-fresh`) for a connection planque can't sign in again on its old account. */
    fresh: Boolean = false,
    /**
     * A computer asked this phone for this approve. Only for a grant still pending, and only while the ask's body is the one this
     * phone builds from its own read (`PlanqueClient.askedApproveBody`); then this phone's own full approve body goes, with KIFF's
     * words for a profile as shown, naming the ask, signed with the approval key and never in a window.
     */
    ask: bot.tafs.app.kiff.Ask? = null,
  ): Connected {
    val tenant = kiffTenant
    if (_state.value.mode != Mode.kiff || !_state.value.sessionHasKey || tenant == null || !_state.value.planqueReady) {
      return Connected.Failed(Words.Connect.notSetUpHereIphone, told = "Connecting tools isn't set up for this account from this phone. Start from tafs on an iPhone.")
    }
    if (_state.value.approvalKeyLost) return Connected.Failed(KiffClient.APPROVAL_KEY_LOST)
    if (_state.value.connecting != null && !giveWayToNewApproval()) {
      note(cardId, Words.Connect.anotherApproval)
      return Connected.Stopped
    }
    _state.update { it.copy(connecting = grantId, coachNotes = it.coachNotes - cardId) }
    connectAttempt = currentCoroutineContext()[Job]
    val generation = accountGeneration
    // Whether this connection opened KIFF's window, which it closes when it ends.
    var ownWindow = false
    planque.tenant = tenant
    planque.deviceLoader = { kiff.thisDeviceId() }
    val signer = signer
    val sign: (ByteArray) -> String = { signer.signConfirmed(it) }
    planque.signer = sign
    kiff.tenant = tenant
    try {
      // What the owner approves, read as it is now.
      val grant: Grant
      var draft: AgentDraft? = null
      try {
        // A computer's ask is read by the digest it was drawn by (planqueGrantAsked), in the words that digest is of: the list is in
        // this phone's language, and where the computer read planque in another, its grant's digest isn't the ask's. The checks
        // below hold it as they hold the list's: its digest worked out again here, the one drawn, and the approve body the ask's.
        val read = if (ask != null && shownDigest != null) planque.grant(grantId, shownDigest) else planque.grants().firstOrNull { it.id == grantId }
        grant = read ?: return Connected.Failed(Words.Connect.noSuchConnection, told = "There's no connection with that id.")
        // A new sign-in brings back other connections: it goes only on a list its person read for this yes, never with none.
        freshListCheck(ask, fresh, grant, again)
        if (draftId != null && grant.connected) draft = kiff.draft(draftId)
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        return Connected.Failed(Words.Connect.approveNotRead(why = ErrorWords.of(e)), "couldn't read what to approve: ${e.message}")
      }
      // A computer's ask approves a pending grant only: one answered or connected by the tap says it can't be approved here, before
      // any other step (the connected path's re-ask or Card confirm is never taken for an ask).
      if (ask != null && !askWaits(fresh, grant)) {
        note(cardId, Words.Approval.askCantApproveHere)
        return Connected.Stopped
      }
      if (grant.connected && !again) {
        // The second approval: the vendor is connected, and the taf's Cards over its tools wait as a draft. One confirmation confirms them.
        // Done only after a signature made here: a connection already connected with no Cards left to confirm signs nothing, so it
        // isn't approved. Coach hears that, and asks for what it needs as a new grant.
        // planque asks again for Setup's reads on it (a re-ask): the owner's approve of that, with any "It only reads" said.
        grant.setupReadsAsk?.takeIf { draftId == null }?.let { return approveReask(cardId, grant, it, shownDraft, generation) }
        val d = draft
        if (d == null) return Connected.Failed(CoachWords.nothingToApprove(grant.vendor), "${grant.vendor} is already connected; nothing new to approve")
        // Its Card confirmed already: a real approval, signed earlier. Said as that, never as done here, nor as failed.
        if (d.confirmed) return Connected.AlreadyApproved(grant)
        if (d.version != shownDraft) {
          _state.update { it.copy(setupDrafts = it.setupDrafts + (d.id to d)) }
          note(cardId, VersionWords.OUT_OF_DATE_CARD)
          return Connected.Stopped
        }
        try {
          // The person's kinds, if any, go with the confirm under this one fingerprint, held to the lines they read (the preview's
          // kinds_said); with picks but no preview read for them, nothing is signed: the Card is read again first.
          val kinds = kindsToConfirm(d)
          if (kinds == KindsToConfirm.Refused) {
            note(cardId, VersionWords.OUT_OF_DATE_CARD)
            return Connected.Stopped
          }
          confirmGrant("tafs.cards.v1|$tenant|${d.id}|${d.version}", Words.Connect.Prompt.giveCard(agent = d.agentId))
          if (generation != accountGeneration) return Connected.Stopped
          kiff.setupSigner = sign
          if (kinds is KindsToConfirm.Picked) kiff.confirmDraft(d.id, d.version, kinds.kinds, kinds.said) else kiff.confirmDraft(d.id, d.version)
          keepKiffAlerts()
        } catch (e: SignerException) {
          note(cardId, notSigned(e, Words.Common.notDoneUnconfirmed))
          return Connected.Stopped
        } catch (e: CancellationException) {
          throw e
        } catch (e: Exception) {
          return Connected.Failed(Words.Connect.cardsNotIssued(why = ErrorWords.of(e)), "KIFF didn't issue the taf's Cards: ${e.message}")
        }
        return Connected.Done(grant)
      }
      // A grant its vendor signed out (needs_reconnect) is approved and signed in again, as a new one is.
      // A connected one signs in again in place (gap 13): planque keeps the sign-in in use until this phone confirms the new one.
      if (grant.status !in setOf("pending", "approved", "signed_in", "needs_reconnect") && !(again && grant.connected)) {
        return Connected.Failed(
          // What the person reads: planque's words for the grant's state, in their language, else the app's own "Not connected".
          // Never planque's `reason` or its status code: those are English, for the log and for Coach (`told`).
          grant.statusWords?.takeIf { it.isNotBlank() } ?: Words.Coach.Shape.notConnected,
          told = "This connection is ${grant.status.replace('_', ' ')}" + (grant.reason?.let { ": $it" } ?: "."),
          notApprovable = true,
        )
      }
      if (!grant.digestMatches) return Connected.Failed(PlanqueError.DigestMismatch.message!!)
      // Asked by a computer: only the approve this phone would send itself, byte for byte, on a request nobody answered yet.
      val askedOut = ask != null && askedOut(ask, grant, fresh, again)
      if (grant.digest != shownDigest || askedOut) {
        _state.update { s -> s.copy(grants = if (s.grants.any { it.id == grant.id }) s.grants.map { if (it.id == grant.id) grant else it } else s.grants + grant) }
        // An ask can't be approved again from here once it no longer matches: it says so, never "read it again, then approve".
        note(cardId, if (ask != null) Words.Approval.askCantApproveHere else VersionWords.OUT_OF_DATE_CARD)
        return Connected.Stopped
      }
      // A connection with a profile is approved only with KIFF's words for exactly that profile, as the owner read them.
      val words = grant.request.profile?.let {
        _state.value.profileWordsFor(grant) ?: return Connected.Failed(Words.Connect.profileWordsUnread, told = "KIFF's words for this connection aren't read yet. Nothing was approved.")
      }
      // The person's yes, behind the fingerprint: an approval window at KIFF (kiff/tafs#494), so planque's approve and confirm go
      // as taps that KIFF says are inside it (`v2`, the window's id), as Coach's step does. Where KIFF opens none (a KIFF from
      // before windows, no approval key, a drive), the phone asks for the fingerprint itself and the device key signs as before.
      val prompt = bot.tafs.app.model.ConnectionWords.connectPrompt(grant, _state.value.connectApps) { _state.value.taf(it)?.name }
      // KIFF's window is opened signed: the approval key, behind the fingerprint, as KiffClient signs what grants authority.
      kiff.setupSigner = sign
      // A connection's own fingerprint opens its own window: one held from an earlier approval is closed first, so connecting is
      // never a tap riding on it, and the connection's window doesn't outlive it (closed in `finally`).
      if (kiff.window != null) closeWindow()
      windowAsked = false
      // A grant that uses the owner's own Chrome: its fingerprint signs the grant's sites with the approval key (`chrome_sites_sig`),
      // never a window's tap, so the one prompt is the person's yes and the signature the extension checks.
      var sitesSig: String? = null
      val windowed = try {
        // An asked approve never opens a window: KIFF closes the ask only on the approval key's signature, made with the approve.
        if (ask != null) false
        else if (grant.request.usesOwnChrome) {
          sitesSig = bot.tafs.app.kiff.ChromePairing.sitesSignature(grant.request.browser, grant.id) { signer.signCritical(prompt, it) }
          false
        } else holdWindow(prompt).also { ownWindow = it } || run {
          // No window: the phone asks for the fingerprint itself, unless the window's prompt just came up (a KIFF from before
          // windows answers 404 only after it), so the person is asked once.
          if (!windowAsked) signer.sign("tafs.connect.v1|$tenant|${grant.id}|${grant.digest}".toByteArray(), prompt)
          false
        }
      } catch (e: SignerException) {
        note(cardId, notSigned(e, Words.Common.notDoneUnconfirmed))
        return Connected.Stopped
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        return Connected.Failed(Words.Connect.notConnected(why = ErrorWords.of(e)), "Not connected: ${e.message}")
      }
      if (generation != accountGeneration) return Connected.Stopped
      if (windowed) planque.window = kiff.window?.id
      // planque says the window ended before the call was done (nothing was): a new one, behind the fingerprint, and that call
      // once more. A sign-in at the vendor can outlast a window, so it's the confirm that most often meets this.
      suspend fun <T> inWindow(call: suspend () -> T): T? = try {
        call()
      } catch (e: PlanqueError.WindowRequired) {
        if (!windowed) throw e
        // planque said this window ended, so it's forgotten before a new one is opened. Nothing else holds it meanwhile: one
        // connection runs at a time (`connecting`), and Coach's step makes its calls through this same model.
        kiff.window = null
        if (!holdWindow(prompt)) throw e
        if (generation != accountGeneration) null else {
          planque.window = kiff.window?.id
          call()
        }
      }
      try {
        // A connection planque can't sign in again on its old account starts a new sign-in instead, which brings back every
        // connection signed out on it: never a reconnect it would refuse first.
        val approved = if (ask != null) {
          planque.approveAsked(grant, ask.id, words, freshListSigned[grant.id]) { built -> signer.signCritical(prompt, built) }
        } else {
          inWindow { if (fresh || grant.reconnectsFresh) planque.connectFresh(grant, words, sitesSig, freshListSigned[grant.id]) else planque.approve(grant, words, sitesSig) }
        } ?: return Connected.Stopped
        val url = approved.signInUrl
        if (url == null && approved.status == "signed_in" && !approved.confirm.isNullOrBlank()) {
          // Signed in at the provider already (the person's account there is held): no second sign-in, never a failure. This
          // phone confirms with planque's one-use code, as with the browser's, and goes on to the tools (docs/connect-apps.md).
          if (generation != accountGeneration) return Connected.Stopped
          _state.update { it.copy(connectStep = CoachWords.CHECKING_SIGN_IN) }
          val files = filesForSignIn(grant.id)
          val connected = if (files != null) confirmPicked(grant.id, approved.confirm, grant.vendor, files) { ids -> inWindow { planque.confirm(grant.id, approved.confirm, ids) } }
              ?: return Connected.Stopped
            else inWindow { planque.confirm(grant.id, approved.confirm) } ?: return Connected.Stopped
          refreshConnections()
          return confirmedAs(connected, grant.vendor, "The sign-in was held, but the connection is ${connected.status}.")
        }
        if (url == null) {
          // planque already holds the sign-in: approving the tools Setup chose from the vendor's list connected them, with no second sign-in.
          if (approved.status != "connected" && approved.status != "listed") {
            refreshConnections()
            return Connected.Failed(Words.Connect.noSignInLink(vendor = grant.vendor), told = "The connection came back ${approved.status} with no sign-in link. Nothing was connected.")
          }
          refreshConnections()
          return Connected.Done(_state.value.grants.firstOrNull { it.id == grant.id && it.connected } ?: grant.marked(true))
        }
        // Run again with no tap: never a vendor's page. Stopped quietly, for the person's own tap.
        if (noPageFor == grant.id) {
          noPageFor = null
          return Connected.Stopped
        }
        val back = vendorPageOpen { vendorSignIn.signIn(url) }
        val signedIn = PlanqueClient.signedIn(back)
        if (signedIn == null || signedIn.grant != grant.id || signedIn.tenant != tenant) {
          return Connected.Failed(Words.Connect.noConfirmationCode(vendor = grant.vendor), told = "The sign-in at ${grant.vendor} came back without its confirmation code. Nothing was connected.")
        }
        if (generation != accountGeneration) return Connected.Stopped
        // Back from the vendor: signed in only once planque says the grant is connected, never because the page closed.
        _state.update { it.copy(connectStep = CoachWords.CHECKING_SIGN_IN) }
        val files = filesForSignIn(grant.id)
        val connected = if (files != null) confirmPicked(grant.id, signedIn.code, grant.vendor, files) { ids -> inWindow { planque.confirm(grant.id, signedIn.code, ids) } }
            ?: return Connected.Stopped
          else inWindow { planque.confirm(grant.id, signedIn.code) } ?: return Connected.Stopped
        refreshConnections()
        // Listed is signed in too: planque holds the sign-in and listed the vendor's tools for Setup to choose from.
        return confirmedAs(connected, grant.vendor, "the sign-in at ${grant.vendor} came back, but planque says the connection is ${connected.status}")
      } catch (e: bot.tafs.app.kiff.VendorSignInReplaced) {
        // Given up for a new approval (reopenSignIn): nothing to say or answer; the approval runs again.
        refreshConnections()
        return Connected.Stopped
      } catch (e: VendorSignInCancelled) {
        refreshConnections()
        return Connected.Failed(Words.Connect.signInClosedNothingConnected, told = "The sign-in was closed. Nothing was connected.")
      } catch (e: SignerException) {
        // The fingerprint for a new window, after planque said the last one ended: not given, so nothing more was done.
        refreshConnections()
        note(cardId, notSigned(e, Words.Common.notDoneUnconfirmed))
        return Connected.Stopped
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        refreshConnections()
        return Connected.Failed(Words.Connect.notConnected(why = ErrorWords.of(e)), "Not connected: ${e.message}")
      }
    } finally {
      planque.signer = null
      planque.window = null
      kiff.setupSigner = null
      if (generation == accountGeneration) _state.update { it.copy(connecting = null, connectStep = null) }
      connectAttempt = null
      // The connection's own window ends with it, so the approvals after it each ask for their own fingerprint.
      if (ownWindow) kotlinx.coroutines.withContext(kotlinx.coroutines.NonCancellable) { closeWindow() }
      else if (generation == accountGeneration) readWindowWords()
    }
  }

  /**
   * The owner approves a card Coach asked about: the connection, or the Cards over it. What it came to goes back to Coach as the
   * card's answer: "approved", or "failed: why" so Coach can say what went wrong and ask again. Nothing is told for a step the
   * owner didn't confirm or whose terms changed on the screen.
   */
  /**
   * The card's approval, run by the model, not the screen: opening the vendor's page can tear the screen down, and the flow
   * (planque's confirm, the answer to Coach, reading the thread, following the run) goes on whatever happens to it.
   */
  fun startApproval(c: SetupComponent, shownDigest: String?, shownDraft: String?) {
    // Their first taf: its own Card on a page of its own first, whatever they've read.
    if (firstCardFirst(c)) { _firstCard.value = FirstCardAsk(c, shownDigest, shownDraft); return }
    scope.launch { restartable({ startApproval(c, shownDigest, shownDraft) }) { approveCoach(c, shownDigest, shownDraft) } }
  }

  /** How the approval waiting on a vendor's page now starts again, for [reopenSignIn]; none once it ended. */
  @Volatile private var signInRestart: (() -> Unit)? = null

  /**
   * The grant an approval run again with no tap is for ([reopenSignIn] with `auto`): its connect opens no vendor's page. If planque
   * answers it with one after all (the sign-in it held lapsed), the approval stops quietly, the card left to approve again with a
   * tap. Used once, and cleared when that approval ends.
   */
  @Volatile private var noPageFor: String? = null

  /** Bars [grantId]'s next connect from opening a vendor's page, as an approval run again with no tap does. */
  internal fun barPageFor(grantId: String) { noPageFor = grantId }

  private suspend fun <T> restartable(again: () -> Unit, run: suspend () -> T): T {
    signInRestart = again
    try {
      return run()
    } finally {
      if (signInRestart === again) signInRestart = null
    }
  }

  /**
   * Open again, on a sign-in the owner came back from with no link (docs/android-app.md › Connect apps). A vendor's sign-in link
   * is single-use: once its first redirect reached planque, the same page only says it's used. So the wait on it ends quietly
   * (nothing answered or reported), and the card's approval runs again, one fingerprint: planque answers a grant it holds
   * signed in with its confirm code (the signed-in path, no page), and any other with a fresh link. Where no approval can run
   * again, the same page opens, as before.
   */
  fun reopenSignIn(auto: Boolean = false, grant: String? = null) {
    // Run with no tap (the list's watch): only an approval run again, which planque answers with its confirm code, never a page.
    val again = signInRestart ?: return if (auto) Unit else vendorSignIn.reopen()
    signInRestart = null
    scope.launch {
      vendorSignIn.replace()
      // Once the approval that waited has stopped: only one runs at a time.
      withTimeoutOrNull(REPLACE_WAIT_MS) { _state.first { it.connecting == null } } ?: return@launch
      if (auto && grant != null) barPageFor(grant)
      again()
    }
  }

  /**
   * Another approval holds the one that runs at a time ([AppState.connecting]). A sign-in the owner came back from with no link
   * (its vendor's page left, [AppState.vendorPageLeft]) gives way to a new approval, as Open again does: its wait ends quietly,
   * its card shows Approve again, and the new one goes on once it has stopped. Before, it held every other card until the app
   * was opened again, with no word why. One still on the vendor's page doesn't give way. True once nothing holds it.
   */
  private suspend fun giveWayToNewApproval(): Boolean {
    if (_state.value.connecting == null) return true
    if (!_state.value.vendorPageLeft) return false
    signInRestart = null
    vendorSignIn.replace()
    return withTimeoutOrNull(REPLACE_WAIT_MS) { _state.first { it.connecting == null } } != null
  }

  /**
   * Coach's approval card for an app connected with a key (planque's `api_key`), not connected yet, given on the key sheet the card
   * opened ([openCardKeySheet]): planque approves such a grant only with its key. So the key goes first, as on the Connect sheet ([giveKey]: the shown digest checked, confirmed with
   * the approval key, sent signed by this device, kept nowhere here). Then the card is answered as any approval is: tafs cloud
   * finds it connected and Coach goes on, or asks for its Cards. A key that didn't go answers nothing, and says why on the card.
   */
  suspend fun approveCoachWithKey(c: SetupComponent, shownDigest: String, shownDraft: String?, key: String): Boolean {
    val grantId = c.grant ?: return false
    // One fingerprint for the key and its Card (docs/secure-connection.md): asked for only by a phone with an approval key, on
    // a card with a Card's draft. tafs cloud offers it (`key_and_cards`) or answers the two steps, and then nothing was signed.
    if (c.draft != null && sessionHasApprovalKey && !_state.value.approvalKeyLost) {
      if (approveCoach(c, shownDigest, shownDraft, together = key)) {
        return _state.value.grants.firstOrNull { it.id == grantId }?.status == "connected"
      }
    }
    if (!giveKey(grantId, shownDigest, key)) return false
    val digest = _state.value.grants.firstOrNull { it.id == grantId }?.digest ?: shownDigest
    approveCoach(c, digest, shownDraft)
    return true
  }

  /** The sign-in card's Sign in again, run by the model for the same reason as [startApproval]. */
  fun startSignInAgain(c: SetupComponent) {
    // Started again from the card waiting now, never the one this attempt began on: that one may be answered since.
    scope.launch { restartable({ startSignInAgain(liveSignInCard(c)) }) { signInAgain(c) } }
  }

  /**
   * The sign-in card a sign-in for [c]'s grant answers: the newest one in Coach's thread still waiting for that grant, else [c].
   * A sign-in can outlive its card, since a vendor's page waits up to an hour. Meanwhile the card can be answered ("Not now") and
   * Coach can show a new one for the same grant, and an answer to the old card is refused (409), which left the new card on
   * "Sign in" after a sign-in that worked (seen on 7 Dec).
   */
  internal fun liveSignInCard(c: SetupComponent): SetupComponent {
    val grant = c.grant ?: return c
    val taken = _state.value.cardsTaken
    return _state.value.coachComponents.lastOrNull {
      it.component.type == "sign_in" && it.component.grant == grant && it.answer == null && it.ref !in taken
    }?.component ?: c
  }

  /** A taf page's Sign in again (a connection its vendor signed out), run by the model for the same reason. */
  /** Re-read the signed grant before opening its existing device approval flow. */
  fun startReconnectId(id: String) {
    viewModelScope.launch {
      val gen = accountGeneration
      refreshConnections()
      if (gen == accountGeneration) _state.value.grants.firstOrNull { it.id == id }?.let { startReconnect(it) }
    }
  }

  /**
   * Sign in again on a connection (a row's, a taf's): the approval sheet first, as Coach's card and a new connection have it.
   * planque's words for the connection as it is now, KIFF's words, then Approve. Only Approve's fingerprint signs, and it signs
   * the digest the sheet drew: a request that changed after it was shown (more tools) signs nothing and is shown again.
   */
  fun startReconnect(grant: Grant) {
    // A provider's connection is disconnected and connected again instead: planque would refuse, so nothing is asked.
    if (grant.signsInThroughProvider) { note(grant.id, bot.tafs.app.model.ConnectionWords.throughProvider(grant)); return }
    listApprovalJob?.cancel()
    _state.update { it.copy(listApproval = grant.id, listApprovalNeedsKey = false, listApprovalAgain = true, listApprovalNotRead = false) }
  }

  fun startConnectAgain(tafId: String) {
    scope.launch { connectAgain(tafId) }
  }

  /**
   * Approve on a Coach card (kiff/tafs#413): tafs cloud decides. The phone sends that Approve was tapped, with what the card
   * showed; tafs cloud reads planque's grant (as this phone) and KIFF's draft and says what needs signing, if anything. With
   * nothing to sign it answers Coach itself (already approved, or failed with why), and the card shows its note. Otherwise the
   * phone signs exactly the message it's given, under the fingerprint, makes the one call it names as given (planque's approve
   * and the vendor's sign-in, or KIFF's draft confirm), and reports what came of it, signed as a setup call. tafs cloud checks
   * the report with KIFF and the service before Coach hears "approved". The phone never builds an approval's answer.
   */
  suspend fun approveCoach(c: SetupComponent, shownDigest: String?, shownDraft: String?, together: String? = null): Boolean {
    // A taf with no app (docs/chat.md): its card names KIFF's draft and no grant, and its Approve signs that draft alone. Only on
    // tafs cloud's mark that it does (`signs.card`): a card that merely lacks a grant is never approved on that alone.
    val noApp = isNoAppCard(c)
    // And only under tafs cloud's checked words and KIFF's draft as this phone read it, agreeing: no words drawn, no signature.
    val noAppWords = if (noApp) noAppApprovable(c, c.draft?.let { _state.value.setupDrafts[it] }) else null
    if (noApp && (noAppWords == null || together != null)) { note(c.id, VersionWords.OUT_OF_DATE_CARD); return true }
    @Suppress("NAME_SHADOWING") val shownDraft = noAppWords?.draftVersion ?: shownDraft
    val grantId = c.grant ?: if (noApp) "" else return true
    val tenant = kiffTenant
    val cloudId = _state.value.coachCloudId
    if (_state.value.mode != Mode.kiff || !_state.value.sessionHasKey || tenant == null || cloudId == null || !_state.value.planqueReady) {
      note(c.id, CoachWords.NOT_SET_UP_HERE)
      return true
    }
    if (_state.value.approvalKeyLost) { note(c.id, KiffClient.APPROVAL_KEY_LOST); return true }
    if (_state.value.connecting != null && !giveWayToNewApproval()) { note(c.id, CoachWords.ANOTHER_APPROVAL); return true }
    // What the button said, as it was tapped: "Approve" rides on the approval window this phone holds; "Approve with your
    // fingerprint" asks for it. So a held window is used only where the button said so, never under a fingerprint's words.
    val shownSetup = (_state.value.coachComponents.lastOrNull { it.id == c.id && it.answer == null } ?: _state.value.coachComponents.lastOrNull { it.id == c.id })
      ?.session?.ifEmpty { null } ?: _state.value.coachChat
    val shownAsTap = CoachWords.approvesAsTap(c, _state.value.windowWords, _state.value.windowSetup, shownSetup)
    _state.update { it.copy(connecting = if (noApp) noAppConnecting(c) else grantId, coachNotes = it.coachNotes - c.id) }
    connectAttempt = currentCoroutineContext()[Job]
    val generation = accountGeneration
    planque.tenant = tenant
    planque.deviceLoader = { kiff.thisDeviceId() }
    val signer = signer
    val sign: (ByteArray) -> String = { signer.signConfirmed(it) }
    kiff.tenant = tenant
    val shown = _state.value.coachComponents.lastOrNull { it.id == c.id && it.answer == null } ?: _state.value.coachComponents.lastOrNull { it.id == c.id }
    val session = shown?.session?.ifEmpty { null } ?: _state.value.coachChat
    val key = shown?.ref ?: CoachWords.cardKey(session, c.id)
    try {
      // The read proof: planque shows the grant to tafs cloud only as this phone; it signs and grants nothing there.
      val proof = runCatching { planque.grantsReadProof(sign) }.getOrNull()
      // The words for the profile as it is now: an earlier profile's would name another digest, and tafs cloud refuses it.
      val words = if (noApp) null else _state.value.grants.firstOrNull { it.id == grantId }?.let { _state.value.profileWordsFor(it) }
      val ask = kotlinx.serialization.json.buildJsonObject {
        // A taf with no app sends no grant key at all (never null or empty): tafs cloud reads its draft alone.
        if (!noApp) put("grant", grantId)
        shownDigest?.let { put("shown_digest", it) }
        c.draft?.let { put("draft", it) }
        shownDraft?.let { put("shown_draft", it) }
        words?.let { put("words", it.approval()) }
        session?.let { put("session", it) }
        // This build signs the key and its Card under one fingerprint: tafs cloud offers that step only when it's asked for. Without
        // a key, a connection's tools and its Card the same way (`tools_and_cards`), where the session's approval key can sign.
        // `signs` only from a card that carries tafs cloud's mark: then what it drew is what tafs cloud offers. A card read without
        // it (no read proof, or tafs cloud's read timed out) never says it draws it, so a held sign-in's first tools and their
        // Card are never offered under one fingerprint the card didn't show.
        val drawsSigns = if (c.signs != null) listOf("signs") else emptyList()
        val can = when {
          noApp -> emptyList()
          together != null -> listOf("key_and_cards") + drawsSigns
          // Not for a grant that uses the owner's own Chrome: its sites take the approval key's one signature behind the fingerprint.
          c.draft != null && sessionHasApprovalKey && !_state.value.approvalKeyLost && !ownChrome(grantId) -> listOf("tools_and_cards") + drawsSigns
          else -> emptyList()
        }
        if (can.isNotEmpty()) put("can", kotlinx.serialization.json.buildJsonArray { can.forEach { add(kotlinx.serialization.json.JsonPrimitive(it)) } })
      }
      val decision = cloud.approval(cloudId, c.id, ask, proof)
      if (generation != accountGeneration) return true
      when (decision.outcome) {
        "answered" -> { note(c.id, decision.note); coachAnswered(cloudId, key, decision.session, decision.run) }
        "read_again" -> { note(c.id, decision.note ?: VersionWords.OUT_OF_DATE_CARD); readApprovals() }
        "sign" -> {
          val asked = decision.ask ?: return true
          // Asked for one signature and answered the two steps: nothing is signed here, and the key goes the two-step way.
          if (together != null && asked.step != "key_and_cards") return false
          // A taf with no app signs its Card's draft and nothing else: no connection, no tools.
          if (noApp && asked.step != "cards") { note(c.id, CoachWords.ASK_NOT_THIS_CARDS); return true }
          // The phone is the last check, not a signing service: it signs only the message this card implies, rebuilt from
          // what it holds (its own account, the card's grant or draft, the ask's digest or version), and refuses any other.
          // KIFF's words for the connection's profile, as the card showed them: the approve body carries their digests, or none.
          val cardGrant = c.grant?.let { g -> _state.value.grants.firstOrNull { it.id == g } }
          // planque's re-ask of Setup's reads on this connected grant, as the card showed it: its approve is the digest alone.
          val reaskGrant = cardGrant?.takeIf { g -> g.connected && c.draft == null && g.setupReadsAsk?.digest?.let { it == shownDigest } == true }
          val shownProfile = cardGrant?.takeIf { reaskGrant == null }?.let { _state.value.profileWordsFor(it) }?.approval()
          if (asked.message != expectedApprovalMessage(asked, c, tenant, shownDigest, shownDraft, shownProfile)) { note(c.id, CoachWords.ASK_NOT_THIS_CARDS); return true }
          // What the card drew is what the fingerprint signs: tafs cloud's mark was its prediction when the thread was read, and the
          // grant can change before the tap. A step that disagrees with it is never signed: the card is read again.
          if (!stepMatchesMark(c.signs?.card, asked.step)) {
            note(c.id, VersionWords.OUT_OF_DATE_CARD)
            readThread(COACH_CHAT)
            return true
          }
          val came: Came
          if (asked.step == "key_and_cards") {
            // The key and its Card under one signature, built here from the two requests: never without the pasted key.
            val key = together ?: run { note(c.id, CoachWords.ASK_NOT_THIS_CARDS); return true }
            came = keyAndCards(asked, c.id, grantId, shownDigest, key, tenant) ?: return true
          } else if (asked.step == "tools_and_cards") {
            // The connection's tools and its Card under one signature, built here from the two requests.
            came = toolsAndCards(asked, c.id, grantId, shownDigest, tenant) ?: return true
          } else if (reaskGrant != null && asked.step == "connect" && askedDigest(asked) == reaskGrant.setupReadsAsk?.digest) {
            // tafs cloud's connect step at the re-ask's digest: the person's picks go in, from KIFF's preview read for exactly them,
            // and the approval key signs it behind its own fingerprint, never a window's tap, whatever tafs cloud's hint says.
            val base = _reaskCards.value[reaskGrant.id]?.takeIf { it.version == shownDigest }
            val kinds = base?.let { kindsToConfirm(it) }
            if (base == null || kinds == KindsToConfirm.Refused) {
              note(c.id, VersionWords.OUT_OF_DATE_CARD)
              return true
            }
            val picked = kinds as? KindsToConfirm.Picked
            came = try {
              planque.approveReask(reaskGrant, picked?.kinds, picked?.said) { built -> signer.signCritical(asked.reason, built) }
              Came.Of("connected")
            } catch (e: SignerException) {
              note(c.id, notSigned(e, Words.Common.notDoneUnconfirmed))
              return true
            } catch (e: CancellationException) {
              throw e
            } catch (e: Exception) {
              Came.Of("failed", why = failedWhy(e))
            }
          } else {
            // tafs cloud's hint that the call takes an approval window (kiff/tafs#494): one fingerprint opens it, unless this
            // phone holds one, and the call goes as a tap. The service decides; a KIFF without windows leaves the step as it was.
            kiff.setupSigner = sign
            var windowed = false
            // A grant that uses the owner's own Chrome is approved with this phone's signature over its sites, made with the approval
            // key behind this approval's fingerprint, over the sites the digest the owner saw covers. Never a window's tap.
            val chromeGrant = asked.planque?.takeIf { asked.step != "cards" }?.let { p -> _state.value.grants.firstOrNull { it.id == p.grant } }?.takeIf { it.request.usesOwnChrome }
            if (chromeGrant != null && (!chromeGrant.digestMatches || chromeGrant.digest != shownDigest || chromeGrant.digest != askedDigest(asked))) {
              note(c.id, VersionWords.OUT_OF_DATE_CARD)
              return true
            }
            var sitesSig: String? = null
            try {
              // A window this phone already holds is ridden only where the button said "Approve"; with none held, one is opened
              // behind the fingerprint, as the button said.
              // A window is one setup's (one taf's): one held for another is closed, and this step opens its own behind the fingerprint.
              if (chromeGrant == null && asked.key == "window" && kiff.window != null && _state.value.windowSetup != shownSetup) closeWindow()
              windowed = chromeGrant == null && asked.key == "window" && (kiff.window == null || shownAsTap) && holdWindow(asked.reason, shownSetup, stepAgent(asked))
              // The Cards step grants authority: the approval key signs it where the session has one; a connection, the device's key.
              if (!windowed) {
                when {
                  asked.step == "cards" -> confirmGrant(asked.message, asked.reason)
                  chromeGrant != null -> sitesSig = bot.tafs.app.kiff.ChromePairing.sitesSignature(chromeGrant.request.browser, chromeGrant.id) { signer.signCritical(asked.reason, it) }
                  else -> signer.sign(asked.message.toByteArray(), asked.reason)
                }
              }
            } catch (e: SignerException) {
              note(c.id, notSigned(e, Words.Common.notDoneUnconfirmed))
              return true
            } catch (e: PlanqueError.DigestMismatch) {
              // The grant names no Chrome or no sites: nothing is signed over an open list.
              note(c.id, VersionWords.OUT_OF_DATE_CARD)
              return true
            } catch (e: KiffError.Server) {
              // KIFF didn't open the window behind the fingerprint: nothing was sent, and the card stays to approve again.
              note(c.id, windowRefused(e))
              return true
            }
            if (generation != accountGeneration) return true
            planque.signer = sign
            if (windowed) planque.window = kiff.window?.id
            // KIFF's own requests ride the window only where the button said "Approve" (a tap) or this step opened the window;
            // under "Approve with your fingerprint" every one asks for it.
            kiff.signsInWindow = windowed || shownAsTap
            var made = try {
              makeAskedCall(asked, sitesSig)
            } catch (e: SignerException) {
              // The fingerprint inside the call didn't happen: the card waits, Approve again, and tafs cloud hears nothing.
              note(c.id, notSigned(e, Words.Common.notDoneUnconfirmed))
              return true
            }
            // planque says the window ended before anything was done: a new one, behind the fingerprint, and the call once more.
            if (windowed && made == Came.WindowEnded) {
              kiff.window = null
              try {
                holdWindow(asked.reason, shownSetup, stepAgent(asked))
              } catch (e: SignerException) {
                note(c.id, notSigned(e, Words.Common.notDoneUnconfirmed))
                return true
              } catch (e: KiffError.Server) {
                note(c.id, windowRefused(e))
                return true
              }
              if (generation != accountGeneration) return true
              planque.window = kiff.window?.id
              made = try {
                makeAskedCall(asked)
              } catch (e: SignerException) {
                note(c.id, notSigned(e, Words.Common.notDoneUnconfirmed))
                return true
              }
            }
            came = made
          }
          // Given up for a new approval: tafs cloud hears nothing of this one, and the card waits for the next.
          if (came == Came.Replaced) return true
          val report = kotlinx.serialization.json.buildJsonObject {
            when (val c2 = came) {
              is Came.Of -> { put("result", c2.result); c2.status?.let { put("status", it) }; c2.why?.let { put("why", it) } }
              Came.WindowEnded, Came.Replaced -> put("result", "failed")
            }
            session?.let { put("session", it) }
          }
          if (generation != accountGeneration) return true
          refreshConnections()
          // A fresh read proof for the report: the first was spent by the approval's read, and planque takes each signed
          // request once, within minutes (a vendor sign-in can take longer).
          val reportProof = runCatching { planque.grantsReadProof(sign) }.getOrNull()
          val outcome = cloud.approvalReport(cloudId, c.id, asked.id, report, reportProof, tenant, sign)
          if (generation != accountGeneration) return true
          // tafs cloud's decision: approved ticks success, anything it answered as failed a warning.
          if (outcome.answer?.startsWith("failed") == true) bot.tafs.app.design.Haptics.warning() else bot.tafs.app.design.Haptics.success()
          note(c.id, outcome.note)
          coachAnswered(cloudId, key, outcome.session, outcome.run)
        }
        else -> note(c.id, Words.Coach.unknownAnswer)
      }
      return true
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation != accountGeneration) return true
      // Which call threw, by kind and status only, so the next one names itself in the phone's log.
      runCatching { android.util.Log.w(AnswerLog.TAG, AnswerLog.line(e)) }
      bot.tafs.app.design.Haptics.warning()
      // A sign-in planque holds but this phone hasn't confirmed yet: tafs cloud's own line, as it is (as on iPhone and iPad).
      val confirmFirst = when (e) {
        is CloudError -> e.takeIf { it.code == "sign_in_not_confirmed" }?.let { it.words ?: it.message }
        is KiffError.Server -> e.takeIf { it.code == "sign_in_not_confirmed" }?.words
        else -> null
      }?.takeIf { it.isNotBlank() }
      note(c.id, confirmFirst ?: Words.Coach.answerNotReached(why = ErrorWords.of(e)))
      readThread(COACH_CHAT)
      return true
    } finally {
      planque.signer = null
      planque.window = null
      kiff.signsInWindow = false
      kiff.setupSigner = null
      if (generation == accountGeneration) _state.update { it.copy(connecting = null, connectStep = null) }
      connectAttempt = null
      if (generation == accountGeneration) readWindowWords()
    }
  }

  /**
   * A connection's tools and its Card under one signature (`tools_and_cards`, `kiff.requests.v1`, docs/secure-connection.md):
   * planque's approve, with the body exactly as tafs cloud built it, and KIFF's draft confirm, each built here with one
   * `signed_at`, both hashes signed once with the approval key behind the fingerprint. The Card is confirmed only once planque
   * says the connection is connected; tafs cloud checks both services before Coach hears "approved". Null when nothing was
   * signed (said on the card).
   */
  private suspend fun toolsAndCards(asked: bot.tafs.app.kiff.ApprovalAsk, noteKey: String, grantId: String, shownDigest: String?, tenant: String): Came? {
    val p = asked.planque ?: return Came.Of("failed", why = Words.Connect.tafsCloudNamedNoConnection)
    val k = asked.kiff ?: return Came.Of("failed", why = Words.Coach.noDraftNamed)
    val grant = _state.value.grants.firstOrNull { it.id == grantId } ?: return Came.Of("failed", why = Words.Connect.connectionNotOnPhone)
    // What the person read: the grant as shown.
    if (!grant.digestMatches || grant.digest != shownDigest) { note(noteKey, VersionWords.OUT_OF_DATE_CARD); return null }
    // The body is built here from what the person read: the digest shown, and KIFF's words for its profile when it has one. An
    // ask whose body says anything else (a profile never read, any other field) is refused, and nothing is signed.
    val words = grant.request.profile?.let { _state.value.profileWordsFor(grant) ?: run { note(noteKey, Words.Connect.profileWordsUnread); return null } }
    val built = kotlinx.serialization.json.JsonObject(buildMap {
      put("digest", kotlinx.serialization.json.JsonPrimitive(grant.digest))
      words?.let { put("kiff_profile", it.approval()) }
    })
    if (p.body != built) { note(noteKey, CoachWords.ASK_NOT_THIS_CARDS); return null }
    // Encoded once, so the hash signed is the hash of what's sent.
    val body = KiffClient.json.encodeToString(kotlinx.serialization.json.JsonObject.serializer(), built).toByteArray()
    planque.tenant = tenant
    planque.deviceLoader = { kiff.thisDeviceId() }
    kiff.tenant = tenant
    var signedAt = ""
    var approveHash = ""
    var confirmHash = ""
    approvalReason = asked.reason
    val signature = try {
      signer.signApproval(asked.reason) {
        signedAt = kiff.nextSignedAt()
        approveHash = KiffClient.messageHash(planque.approveMessage(grantId, body, signedAt))
        confirmHash = KiffClient.messageHash(kiff.confirmMessage(k.draft, k.version, signedAt))
        KiffClient.requestsMessage(tenant, signedAt, approveHash, confirmHash)
      }
    } catch (e: SignerException) {
      note(noteKey, notSigned(e, Words.Common.notDoneUnconfirmed))
      return null
    }
    val approved = try {
      planque.approveTogether(grantId, body, signedAt, signature, with = confirmHash)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      return Came.Of("failed", why = failedWhy(e))
    }
    // The tools first, then the Card: a Card is never confirmed for tools that aren't connected.
    if (approved.status != "connected") return Came.Of("not_connected", status = approved.status)
    return try {
      kiff.confirmDraftTogether(k.draft, k.version, signedAt, signature, with = approveHash)
      keepKiffAlerts()
      Came.Of("confirmed")
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      // The tools went in and the Card didn't: tafs cloud says so, and Coach's next card asks for the Card alone.
      Came.Of("failed", why = failedWhy(e))
    }
  }

  /**
   * The key and its Card under one signature (`kiff.requests.v1`, docs/secure-connection.md). The phone builds both requests
   * itself (planque's key request, as [PlanqueClient.giveKey] sends it, and KIFF's draft confirm) with one `signed_at`, hashes
   * each message, and signs both hashes once with the approval key, behind the fingerprint. Each request goes with that one
   * signature and the other's hash; each service rebuilds its own and checks it. Null when nothing was signed (said on the card).
   */
  private suspend fun keyAndCards(asked: bot.tafs.app.kiff.ApprovalAsk, noteKey: String, grantId: String, shownDigest: String?, key: String, tenant: String): Came? {
    val k = asked.kiff ?: return Came.Of("failed", why = Words.Coach.noDraftNamed)
    val grant = _state.value.grants.firstOrNull { it.id == grantId } ?: return Came.Of("failed", why = Words.Connect.connectionNotOnPhone)
    // What the person read: the grant as shown, and KIFF's words for its profile when it has one.
    if (!grant.digestMatches || grant.digest != shownDigest) { note(noteKey, VersionWords.OUT_OF_DATE_CARD); return null }
    val words = grant.request.profile?.let { _state.value.profileWordsFor(grant) ?: run { note(noteKey, Words.Connect.profileWordsUnread); return null } }
    planque.tenant = tenant
    planque.deviceLoader = { kiff.thisDeviceId() }
    kiff.tenant = tenant
    var signedAt = ""
    var keyHash = ""
    var confirmHash = ""
    approvalReason = asked.reason
    val signature = try {
      // The time is taken once the person approved, as for any signed call: inside the prompt's success.
      signer.signApproval(asked.reason) {
        signedAt = kiff.nextSignedAt()
        keyHash = KiffClient.messageHash(planque.keyMessage(grant, key, words, signedAt))
        confirmHash = KiffClient.messageHash(kiff.confirmMessage(k.draft, k.version, signedAt))
        KiffClient.requestsMessage(tenant, signedAt, keyHash, confirmHash)
      }
    } catch (e: SignerException) {
      note(noteKey, notSigned(e, Words.Common.notDoneUnconfirmed))
      return null
    }
    val given = try {
      planque.giveKeyTogether(grant, key, words, signedAt, signature, with = confirmHash)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      return Came.Of("failed", why = failedWhy(e))
    }
    // The key first, then the Card: a Card is never confirmed for a key that didn't connect.
    if (given.status != "connected") return Came.Of("not_connected", status = given.status)
    return try {
      kiff.confirmDraftTogether(k.draft, k.version, signedAt, signature, with = keyHash)
      keepKiffAlerts()
      Came.Of("confirmed")
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      // The key went in and the Card didn't: tafs cloud says so, and Coach's next card asks for the Card alone.
      Came.Of("failed", why = failedWhy(e))
    }
  }

  /** What came of the call tafs cloud asked for, as the report says it: never an answer, only what happened. */
  private sealed interface Came {
    data class Of(val result: String, val status: String? = null, val why: String? = null) : Came

    /** planque refused it: signed in an approval window that had ended, so nothing was done. */
    data object WindowEnded : Came

    /** The vendor's page was given up for a new approval (reopenSignIn): nothing is reported; the approval runs again. */
    data object Replaced : Came
  }

  /**
   * An approval window held at KIFF (kiff/tafs#494): true at once while this phone holds one, else one fingerprint (the approval
   * key, with [reason]'s words) opens one for five minutes. False where it can't: no approval key in KIFF, or a KIFF without
   * windows; the step then signs as it did. Whether the window is open is KIFF's to say, at each call.
   */
  /** Whether the last [holdWindow] asked for the fingerprint (the approval key signs the window's opening), held or not. */
  private var windowAsked = false

  /** A message's one id (`client_message_id`, docs/api.md), made when the owner sends it. */
  private fun newMessageId(): String = java.util.UUID.randomUUID().toString()

  private suspend fun holdWindow(reason: String, setup: String? = null, agent: String? = null): Boolean {
    // While Coach drives, the approval window is suspended: every confirming signature asks for the fingerprint (docs/drive.md).
    if (drive.on) return false
    if (!sessionHasApprovalKey || kiff.approvalSigner == null) return false
    if (kiff.window != null) return true
    approvalReason = reason
    // The approval key's prompt comes up as the window is opened, whatever KIFF answers.
    windowAsked = true
    val sign = kiff.approvalSigner ?: return false
    return try {
      val opened = kiff.openWindow(WINDOW_SECONDS, agent, clock, sign)
      _state.update { it.copy(windowWords = opened.words, windowSetup = setup) }
      true
    } catch (e: KiffError.Server) {
      // A KIFF from before the window has no such route: the step goes on as before.
      if (e.status == 404 || e.status == 405) false else throw e
    }
  }

  /**
   * What a window KIFF wouldn't open says on the card: KIFF's own words where it sends them, else that it took too long and to try
   * again. Nothing was sent, and the card stays answerable: never "didn't understand each other".
   */
  private fun windowRefused(e: KiffError.Server): String = e.words?.takeIf { it.isNotBlank() } ?: Words.Approval.nothingApprovedRequestKeptApprove

  /**
   * The KIFF agent of the taf whose step [asked] is: its planque grant's agent, else the agent of KIFF's draft it confirms (read
   * from KIFF). None when neither says, and the window then confirms no Card. Read only when a window is opened.
   */
  private suspend fun stepAgent(asked: bot.tafs.app.kiff.ApprovalAsk): String? {
    if (kiff.window != null) return null
    asked.planque?.grant?.let { id -> _state.value.grants.firstOrNull { it.id == id }?.request?.agent?.takeIf { it.isNotBlank() }?.let { return it } }
    val draft = asked.kiff?.draft ?: return null
    return runCatching { kiff.draft(draft).agentId }.getOrNull()?.takeIf { it.isNotBlank() }
  }

  /** KIFF's words for the next approval, while a window is held; none once it's gone. */
  private suspend fun readWindowWords() {
    if (kiff.window == null) {
      _state.update { it.copy(windowWords = null) }
      return
    }
    val read = runCatching { kiff.readWindow() }.getOrNull() ?: return
    if (read.window?.open != true) kiff.window = null
    _state.update { it.copy(windowWords = read.window?.takeIf { w -> w.open }?.words) }
  }

  private var windowClosing: Job? = null

  /**
   * The app left the foreground: the fingerprint session goes on. A vendor's sign-in page, the share sheet or a call doesn't end
   * it; only KIFF's idle clock and the screen locking ([screenLocked]) do, so the step that sent the person to the vendor's page
   * isn't asked for a second fingerprint on the way back.
   */
  fun wentToBackground() {
    foreground.value = false
  }

  /** Back on screen: KIFF's words read again, so a session its clock ended in the meantime is shown as ended. */
  fun cameToForeground() {
    foreground.value = true
    if (kiff.window != null) scope.launch { readWindowWords() }
  }

  /** The screen turned off: the window this phone holds is dropped at once. */
  fun screenLocked() {
    dropWindow()
  }

  /**
   * Forgets the held window here before anything else runs, so no tap can ride on it, then tells KIFF to close it. A close that
   * never reaches KIFF leaves a window this phone no longer uses; KIFF ends it at its own time.
   */
  private fun dropWindow() {
    val held = kiff.window ?: return
    kiff.window = null
    _state.update { it.copy(windowWords = null, windowSetup = null) }
    val signer = signer
    windowClosing = scope.launch { runCatching { kiff.closeWindow(held) { signer.signConfirmed(it) } } }
  }

  /** When this phone last told KIFF the person was using the app, for [usedApp]'s pacing. */
  private var renewedAt: Instant? = null

  /**
   * The person used the app (a touch or a key: `MainActivity.onUserInteraction`). While an approval window is held, KIFF slides it
   * five minutes from now, so it ends after five minutes of no use, not five minutes after it opened (the fingerprint
   * session). At most one renewal every [WINDOW_RENEW_EVERY], as the iPhone and Windows pace it. Nothing is sent with no window.
   */
  fun usedApp() {
    val held = kiff.window ?: return
    val now = clock()
    renewedAt?.let { if (java.time.Duration.between(it, now) < WINDOW_RENEW_EVERY) return }
    renewedAt = now
    scope.launch { renewWindow(held) }
  }

  /**
   * One renewal of [held], signed by the device key. KIFF's words for the next tap follow its answer; a window KIFF no longer holds
   * open (409, 404) is forgotten with its words, so the next approval asks for the fingerprint. Offline or a 503 changes nothing.
   */
  internal suspend fun renewWindow(held: bot.tafs.app.kiff.ApprovalWindow) {
    val signer = signer
    val slid = runCatching { kiff.renewWindow(held) { signer.signConfirmed(it) } }
    when {
      kiff.window == null -> _state.update { it.copy(windowWords = null, windowSetup = null) }
      slid.getOrNull()?.words != null -> _state.update { it.copy(windowWords = slid.getOrNull()?.words) }
    }
  }

  /**
   * A failed approval's `why`, which tafs cloud shows under the card and tells Coach: the app's words in the person's language
   * ([bot.tafs.app.model.ErrorWords]), never an English line of the app's or a raw exception. A refusal from planque that carries
   * no `words` of its own passes planque's reason on as it came, as before: planque words those refusals itself, and the app
   * never matches its text.
   */
  private fun failedWhy(e: Throwable): String =
    (e as? bot.tafs.app.kiff.PlanqueError.Server)?.takeIf { it.words.isNullOrBlank() }?.message?.takeIf { it.isNotBlank() }
      ?: bot.tafs.app.model.ErrorWords.of(e)

  private suspend fun closeWindow() {
    val signer = signer
    // Forgotten here whether or not KIFF heard: a window it still holds ends at its own time, and the next approval asks again.
    runCatching { kiff.closeWindow { signer.signConfirmed(it) } }
    _state.update { it.copy(windowWords = null, windowSetup = null) }
  }

  /** One routine call's window at a time: which window it goes in, and whether its step's own yes is asked, decided under it. */
  private val routineWindow = kotlinx.coroutines.sync.Mutex()

  /**
   * One of planque's routine routes (`PlanqueRoutine`: a door's subscription, a key, the picker, a Chrome's pairing or switch,
   * Sign in again, Watch the run, the account's erase) outside a step that holds its own window. With `PLANQUE_WINDOW_REQUIRED`
   * on, planque takes those only with the approval key, or with the device key inside an open approval window. As the iPhone's
   * `routineInWindow`:
   * - Already inside a step's window (connect, approve): the call goes in it.
   * - A window held at KIFF is used; else one fingerprint ([reason]'s words) opens one for this call, closed after it.
   * - A phone that can hold none (a drive, a KIFF without windows) signs this one call with its approval key, behind its own
   *   fingerprint.
   * - A phone with no approval key sends as before, and planque decides (refusing it with the switch on, which the app says).
   * - A window that ended before planque read the call: one more fingerprint, one new window, the call once more; KIFF opening
   *   none then stops, with nothing sent again.
   * Never the device key alone where a window or the approval key could sign.
   *
   * [ownYes] is the step's own prompt (a Slack door, an approved event, Give a key), asked whenever this call doesn't open its
   * own window: only that window's fingerprint, or the approval key's, both in [reason]'s words, stands in for it. A window
   * another step holds, or no approval key, asks it as before windows. Decided under [routineWindow], with the call, so no other
   * call's window can come between the two.
   *
   * The window, or the approval key, goes with this call alone (`PlanqueCall`), never on [planque]: a call made beside it signs as
   * it would have.
   */
  internal suspend fun <T> routineInWindow(reason: String, ownYes: (suspend () -> Unit)? = null, call: suspend () -> T): T {
    if (planque.window != null || currentCoroutineContext()[PlanqueCall]?.window != null) {
      ownYes?.invoke()
      return call()
    }
    if (!sessionHasApprovalKey || kiff.approvalSigner == null) {
      ownYes?.invoke()
      return call()
    }
    if (drive.on) return withApprovalKey(reason, call)
    return routineWindow.withLock {
      val held = kiff.window != null
      if (held) ownYes?.invoke()
      else if (!holdWindow(reason)) return@withLock withApprovalKey(reason, call)
      try {
        try {
          inRoutineWindow(kiff.window?.id, call)
        } catch (e: PlanqueError.WindowRequired) {
          // planque said this window ended: forgotten, and one new one behind the fingerprint, for the call once more.
          kiff.window = null
          if (!holdWindow(reason)) throw e
          inRoutineWindow(kiff.window?.id, call)
        }
      } finally {
        if (!held && kiff.window != null) closeWindow()
      }
    }
  }

  /** [call]'s planque calls in window [id], signed by the device key [call] runs under, for this call alone. */
  private suspend fun <T> inRoutineWindow(id: String?, call: suspend () -> T): T =
    withContext(PlanqueCall(window = id, signer = currentCoroutineContext()[PlanqueCall]?.signer)) { call() }

  /** planque's calls in [call] signed by this device's key, confirmed ([signer]'s `signConfirmed`), for [call] alone. */
  private suspend fun <T> deviceSigned(signer: bot.tafs.app.signing.ApprovalSigning, call: suspend () -> T): T =
    withContext(PlanqueCall(signer = { signer.signConfirmed(it) })) { call() }

  /** planque's routine call with no window to hold: signed by the approval key, behind its own fingerprint ([reason]). */
  private suspend fun <T> withApprovalKey(reason: String, call: suspend () -> T): T {
    val signer = signer
    return withContext(PlanqueCall(approval = { built -> signer.signApproval(reason, built) })) { call() }
  }

  /** The account changed while a step's own yes was asked: the step stops, and nothing is sent. */
  private class AccountChanged : Exception()

  /** Whether a window opens for a step's own call: none is held, and this phone can open one (Delete account opens it first). */
  private fun routineOpensWindow(): Boolean =
    planque.window == null && kiff.window == null && sessionHasApprovalKey && kiff.approvalSigner != null && !drive.on

  /**
   * The confirm after the vendor's page: leaving the app for that page doesn't end the fingerprint session, so the confirm is a tap
   * in the window the step rode. Only when KIFF's idle clock ended it while the page had the screen (planque answers
   * `window_required` at the signature, before it reads the code) does the confirm ask for its own fingerprint, in [reason]'s words
   * (the step's own: "Connect Stripe to Refunds"), the approval key signing it with the same code. A step that rode no window, or a
   * phone with no approval key, confirms as before.
   */
  private suspend fun confirmAfterVendor(grantId: String, code: String, reason: String): bot.tafs.app.kiff.Grant {
    if (planque.window == null || signer.approvalPublicKeyDER.isEmpty()) return planque.confirm(grantId, code)
    try {
      return planque.confirm(grantId, code)
    } catch (_: PlanqueError.WindowRequired) {
      // The session ended by KIFF's clock: it's forgotten here, so nothing else rides it, and the confirm asks once.
      kiff.window = null
      planque.window = null
      _state.update { it.copy(windowWords = null, windowSetup = null) }
    }
    val signer = signer
    return planque.confirmWithApprovalKey(grantId, code) { built -> signer.signApproval(reason, built) }
  }

  /**
   * For an app that reaches only the files the owner picks, the files picked on planque's picker page for this sign-in, read
   * from planque's list now ([bot.tafs.app.kiff.Grant.pickedForSignIn]); null for any other app, and then its confirm is as it
   * always was. As iOS's `confirmSignIn`.
   */
  private suspend fun filesForSignIn(grantId: String): List<bot.tafs.app.kiff.PickedFile>? {
    refreshConnections()
    return _state.value.grants.firstOrNull { it.id == grantId }?.pickedForSignIn
  }

  /**
   * Confirms a sign-in with exactly the [files] picked for it, under a fingerprint whose prompt names them ("Let Google Sheets
   * reach only: Budget, Leads"): the approval came before the pick, so it named no file. The approval key signs the confirm
   * itself, so the ids signed are the ones sent. A session KIFF holds no approval key for (or a phone with none) confirms its
   * presence first, as [confirmGrant] does, and then [sendPlain] sends the confirm the way the step sends any other app's
   * (null: the step stopped). Such a session never holds a window (`holdWindow`), so its confirm is the device key's, as before. Cancelled, nothing is confirmed, and planque revokes the sign-in
   * when its time is up.
   */
  private suspend fun confirmPicked(
    grantId: String, code: String, vendor: String?, files: List<bot.tafs.app.kiff.PickedFile>,
    sendPlain: suspend (ids: List<String>) -> bot.tafs.app.kiff.Grant?,
  ): bot.tafs.app.kiff.Grant? {
    val app = vendor ?: _state.value.grants.firstOrNull { it.id == grantId }?.vendor.orEmpty()
    val reason = Words.Connect.Picked.sign(app = app, files = bot.tafs.app.kiff.Grant.shownTitles(files))
    _state.update { it.copy(connectStep = reason) }
    val ids = files.map { it.id }
    val signer = signer
    // The approval key signs only a key KIFF holds for this session (planque asks KIFF), as a window needs (`holdWindow`).
    if (!sessionHasApprovalKey || signer.approvalPublicKeyDER.isEmpty()) {
      signer.signApproval("tafs.picked.v1|${planque.tenant}|$grantId|${ids.joinToString(",")}".toByteArray(), reason)
      return sendPlain(ids)
    }
    return planque.confirmWithApprovalKey(grantId, code, ids) { built -> signer.signApproval(reason, built) }
  }

  /**
   * Changes which files a connection that reaches only picked files can act on. One fingerprint asks planque for its picker
   * page; the owner picks there and closes it. A second fingerprint, whose prompt names exactly the files picked, signs them, and
   * they replace the connection's. Until then the old files stay, and closing the page without picking changes nothing. As
   * iOS's `changePicked`.
   */
  fun changePicked(grant: bot.tafs.app.kiff.Grant) {
    scope.launch { changePickedNow(grant) }
  }

  /** [changePicked], awaited: true once the files picked replaced the connection's. */
  internal suspend fun changePickedNow(grant: bot.tafs.app.kiff.Grant): Boolean {
    val s = _state.value
    if (s.mode != Mode.kiff || !s.planqueReady || !s.canManageCards || !grant.picksFiles || !grant.connected) return false
    var started = false
    _pickedFiles.update { if (it.changing != null) it else { started = true; it.copy(changing = grant.id, errors = it.errors - grant.id) } }
    if (!started) return false
    run {
      val gen = accountGeneration
      val failed = runCatching { pickAgain(grant, gen) }.exceptionOrNull()
      if (gen != accountGeneration) return false
      _pickedFiles.update { st ->
        val why = when {
          failed == null -> null
          failed is SignerException -> notSigned(failed, otherwise = failed.message ?: Words.Error.down, closed = Words.Approval.cancelled)
          failed is PickedNotChanged -> failed.message
          else -> Words.Common.didntGoThrough(what = Words.Connect.Picked.change, why = (failed as? bot.tafs.app.kiff.PlanqueError)?.message ?: failed.message.orEmpty())
        }
        st.copy(changing = null, errors = if (why == null) st.errors - grant.id else st.errors + (grant.id to why))
      }
      return failed == null
    }
  }

  /** [changePicked]'s steps; throws why it stopped, and reads the connections again at the end, whatever came of it. */
  private suspend fun pickAgain(grant: bot.tafs.app.kiff.Grant, gen: Int) {
    val signer = signer
    val withKey = signer.approvalPublicKeyDER.isNotEmpty()
    val ask = Words.Connect.Picked.change
    if (!withKey) signer.signApproval("tafs.picking.v1|${planque.tenant}|${grant.id}".toByteArray(), ask)
    val link = planque.askPicking(grant.id, if (withKey) { built -> signer.signApproval(ask, built) } else null)
    if (gen != accountGeneration) return
    // The page says to come back once the files are picked: closing it is how the owner does.
    try { vendorPageOpen { vendorSignIn.signIn(link) } } catch (_: VendorSignInCancelled) {}
    if (gen != accountGeneration) return
    refreshConnections()
    val files = _state.value.grants.firstOrNull { it.id == grant.id }?.pickedForChange ?: throw PickedNotChanged(Words.Connect.Picked.nothingPicked)
    val ids = files.map { it.id }
    val reason = Words.Connect.Picked.sign(app = grant.vendor, files = bot.tafs.app.kiff.Grant.shownTitles(files))
    try {
      if (!withKey) signer.signApproval("tafs.picked.v1|${planque.tenant}|${grant.id}|${ids.joinToString(",")}".toByteArray(), reason)
      planque.setPicked(grant.id, ids, if (withKey) { built -> signer.signApproval(reason, built) } else null)
    } finally {
      if (gen == accountGeneration) refreshConnections()
    }
  }

  /** Whether [grantId] uses the owner's own Chrome, as this phone holds the grant. */
  private fun ownChrome(grantId: String): Boolean = _state.value.grants.firstOrNull { it.id == grantId }?.request?.usesOwnChrome == true

  /** The digest in the approve body tafs cloud built, or null: the sites are signed only for the grant the owner was shown. */
  private fun askedDigest(asked: bot.tafs.app.kiff.ApprovalAsk): String? =
    runCatching { (asked.planque?.body as? kotlinx.serialization.json.JsonObject)?.get("digest")?.let { (it as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { p -> p.isString }?.content } }.getOrNull()

  /** Makes the one call tafs cloud asked for, as given, and says what came of it. */
  private suspend fun makeAskedCall(asked: bot.tafs.app.kiff.ApprovalAsk, chromeSitesSig: String? = null): Came = try {
    when (asked.step) {
      "cards" -> {
        val k = asked.kiff ?: return Came.Of("failed", why = Words.Coach.noDraftNamed)
        kiff.confirmDraft(k.draft, k.version)
        keepKiffAlerts()
        Came.Of("confirmed")
      }
      else -> {
        val p = asked.planque ?: return Came.Of("failed", why = Words.Connect.tafsCloudNamedNoConnection)
        val approved = planque.approveAsAsked(p.grant, p.body, chromeSitesSig)
        val url = approved.signInUrl
        if (url == null && approved.status == "signed_in" && !approved.confirm.isNullOrBlank()) {
          // Signed in at the provider already: no second sign-in. planque revokes the held sign-in unless this phone confirms it
          // with its one-use code, so it's confirmed first, then reported as planque answers it (tafs cloud approves listed).
          _state.update { it.copy(connectStep = CoachWords.CHECKING_SIGN_IN) }
          val files = filesForSignIn(p.grant)
          val connected = if (files != null) confirmPicked(p.grant, approved.confirm, null, files) { ids -> planque.confirm(p.grant, approved.confirm, ids) }!!
            else planque.confirm(p.grant, approved.confirm)
          if (connected.connected || connected.listed) Came.Of(connected.status) else Came.Of("not_connected", status = connected.status)
        } else if (url == null) {
          // planque already holds the sign-in: approving connected it, with no second sign-in.
          if (approved.status == "connected" || approved.status == "listed") Came.Of(approved.status) else Came.Of("not_connected", status = approved.status)
        } else {
          val back = vendorPageOpen { vendorSignIn.signIn(url) }
          val signedIn = PlanqueClient.signedIn(back)
          if (signedIn == null || signedIn.grant != p.grant || signedIn.tenant != planque.tenant) Came.Of("no_code")
          else {
            // Back from the vendor: connected only once planque says so, never because the page closed.
            _state.update { it.copy(connectStep = CoachWords.CHECKING_SIGN_IN) }
            val files = filesForSignIn(p.grant)
            val connected = if (files != null) confirmPicked(p.grant, signedIn.code, null, files) { ids -> planque.confirm(p.grant, signedIn.code, ids) }!!
              else confirmAfterVendor(p.grant, signedIn.code, asked.reason)
            if (connected.connected || connected.listed) Came.Of("connected") else Came.Of("failed", why = Words.Connect.signCameBackConnection(status = connected.status))
          }
        }
      }
    }
  } catch (e: bot.tafs.app.kiff.VendorSignInReplaced) {
    Came.Replaced
  } catch (e: VendorSignInCancelled) {
    Came.Of("sign_in_closed")
  } catch (e: bot.tafs.app.kiff.PlanqueError.WindowRequired) {
    Came.WindowEnded
  } catch (e: CancellationException) {
    throw e
  } catch (e: SignerException) {
    // A fingerprint asked inside the call (a Card's confirm signs with the approval key there) that didn't happen: closed,
    // timed out, not recognised. Nothing was approved and nothing failed: the caller says so on the card and reports nothing,
    // so the approval stays waiting. Never "failed", which tafs cloud would tell Coach as a refusal.
    throw e
  } catch (e: Exception) {
    Came.Of("failed", why = failedWhy(e))
  }

  /**
   * Each taken card's content as it was taken, by its ref: a card Coach sends again under the same id with other content is open
   * again ([readThread]). Not in [AppState], since nothing draws it; an entry goes once its card is no longer taken.
   */
  private val takenAs = java.util.concurrent.ConcurrentHashMap<String, SetupComponent>()

  /** Remembers the card [key] names as it is now, as it's taken; and forgets the cards that are no longer taken. */
  private fun took(key: String) {
    val s = _state.value
    (s.coachComponents + s.tafCards.values.flatten()).firstOrNull { it.ref == key }?.let { takenAs[key] = it.component }
    takenAs.keys.retainAll(s.cardsTaken + key)
  }

  /**
   * Coach heard the card's answer from tafs cloud: the card shows it's answered until the thread's words for it come, and
   * the run that paused on it is followed to its end, which reads the thread again.
   */
  private suspend fun coachAnswered(cloudId: String, key: String, session: String?, run: String?) {
    took(key)
    _state.update { it.copy(cardsTaken = it.cardsTaken + key) }
    session?.let { if (_state.value.coachChat == null) settleCoachChat(it) }
    _state.update { it.copy(chatAwaiting = it.chatAwaiting + (COACH_CHAT to clock()), chatEnded = it.chatEnded - COACH_CHAT) }
    readThread(COACH_CHAT)
    // Answered: Coach no longer waits on it, so Home is read again and its waiting row and the badge go (the owner's row stayed
    // after setup ended).
    scope.launch { refresh() }
    run?.let { resumeChat(COACH_CHAT, cloudId, it, again = true) } ?: followChat(COACH_CHAT)
  }

  /** The coroutine of the connection under way (`connecting`): Cancel ends it wherever it is ([cancelConnecting]). */
  @Volatile private var connectAttempt: Job? = null

  /**
   * Cancel on a sign-in under way. While the vendor's page waits, its wait ends as a closed sign-in, as before. Before that (the
   * approval still on its way, the fingerprint asked, or a request that never came back), the attempt itself ends: the card goes
   * back to its sign-in, nothing is answered to Coach, and the owner can start it again. Before, Cancel there did nothing, and
   * the card stayed on "Opening the sign-in…".
   */
  fun cancelConnecting() {
    if (!_state.value.vendorPageOpen) { connectAttempt?.cancel(); return }
    // The vendor's page is open: its link stays good at planque for its whole life (60 minutes) unless planque hears the Cancel, and
    // a page finished after it would hold a token nobody asked for (1 Dec). So planque is told, signed by the device key alone, as
    // a disconnect is; a timeout or Open again never sends it. A Cancel planque didn't hear leaves its confirm window as the backstop.
    val grant = _state.value.connecting?.takeIf { id -> _state.value.grants.any { it.id == id } }
    vendorSignIn.cancel()
    if (grant != null) {
      val signer = signer
      scope.launch { runCatching { planque.cancelSignIn(grant) { signer.signConfirmed(it) } } }
    }
  }

  /** The card says "finish it there" only while the vendor's page is actually open: an approval that reuses a sign-in opens none. */
  private suspend fun <T> vendorPageOpen(open: suspend () -> T): T {
    _state.update { it.copy(vendorPageOpen = true, vendorPageLeft = false) }
    val left = scope.launch { vendorSignIn.left.collect { l -> _state.update { it.copy(vendorPageLeft = l) } } }
    try { return open() } finally {
      left.cancel()
      _state.update { it.copy(vendorPageOpen = false, vendorPageLeft = false) }
    }
  }

  /**
   * Sign in again, for a grant whose sign-in was left: a new approval, one confirmation. What it came to goes back to Coach as the
   * card's answer: "signed in", or "failed: why".
   */
  suspend fun signInAgain(c: SetupComponent) {
    val grantId = c.grant ?: return
    // The sign-in card shows no terms: it approves the grant as the app last showed it.
    note(c.id, null)
    // A connection planque marks to sign in afresh shows its list first, as every other way in does ([connectAfterFreshList]).
    val result = connectAfterFreshList(c.id, grantId, _state.value.grants.firstOrNull { it.id == grantId }?.digest, again = false, fresh = false)
    // Answered on the card waiting now for this grant: Coach may have shown a new one while the vendor's page was open.
    val card = liveSignInCard(c)
    when (result) {
      is Connected.Done -> answerCard("sign_in", card.id, "signed in")
      // Only an approval with a Card to confirm comes back already approved; a sign-in has none.
      is Connected.AlreadyApproved -> Unit
      is Connected.Failed -> {
        // A connection that takes no approval now (signed in already, or past approving): tafs cloud answers the card in the
        // person's words, never planque's status ("This connection is listed."). Where it can't be asked, the app's line stands.
        if (result.notApprovable && notApprovableAnswered(card, grantId)) return
        note(card.id, result.why)
        answerCard("sign_in", card.id, "failed: " + result.told)
      }
      // Asked inside connectAfterFreshList ([landedYes]): never returned from it.
      Connected.Stopped, is Connected.Landed -> Unit
    }
  }

  /** Asks tafs cloud about a sign-in card whose connection takes no approval now; true once it answered Coach, with its note shown. */
  private suspend fun notApprovableAnswered(c: SetupComponent, grantId: String): Boolean {
    val cloudId = _state.value.coachCloudId ?: return false
    val shown = _state.value.coachComponents.lastOrNull { it.id == c.id && it.answer == null } ?: _state.value.coachComponents.lastOrNull { it.id == c.id }
    val session = shown?.session?.ifEmpty { null } ?: _state.value.coachChat
    val key = shown?.ref ?: CoachWords.cardKey(session, c.id)
    val generation = accountGeneration
    val decision = try {
      val ask = kotlinx.serialization.json.buildJsonObject { put("grant", grantId); session?.let { put("session", it) } }
      cloud.approval(cloudId, c.id, ask, coachReadProof())
    } catch (e: CancellationException) { throw e
    } catch (_: Exception) { return false }
    if (generation != accountGeneration || decision.outcome != "answered") return false
    note(c.id, decision.note?.takeIf { it.isNotBlank() })
    coachAnswered(cloudId, key, decision.session, decision.run)
    return true
  }

  // MARK: Coach's hand-overs

  /** The tafs tafs cloud said it set up that the list was read again for, so a taf not listed yet is read for once. */
  private val setUpTafs = mutableSetOf<String>()

  /** The one follower reading Coach's thread again while an open card can't be drawn ([readApprovals]). */
  private var cardsFollow: kotlinx.coroutines.Job? = null

  /** The cards whose reason for not being drawn was logged: each once ([followCards]). */
  private val cardsLogged = mutableSetOf<String>()
  /** No-app cards whose draft was refused, logged once each per draft version ([loadDraft]). */
  private val noAppLogged = mutableSetOf<String>()

  /**
   * Reads Coach's thread again until no open card waits ([cardsWaiting]): each read takes the cards as tafs cloud has them now
   * and planque's grants with them. A minute in, the cards still waiting say they couldn't be read ([AppState.cardsNotRead]),
   * and the reads go on, ten minutes at most.
   */
  private fun followCards(generation: Int) {
    cardsFollow = scope.launch {
      var waited = 0L
      for (wait in CARD_GRANT_READ_DELAYS) {
        delay(wait)
        waited += wait
        if (generation != accountGeneration) return@launch
        readThread(COACH_CHAT)
        val waiting = _state.value.let { cardsWaiting(it.coachComponents, it.grants) }
        if (waiting.isEmpty()) return@launch
        if (waited >= CARD_NOT_READ_MS) {
          _state.update { it.copy(cardsNotRead = waiting) }
          // Once per card: why it couldn't be drawn, so the next "Reading…" is a read of the diagnostics, not a guess.
          _state.value.coachComponents.filter { it.component.id in waiting && cardsLogged.add(it.component.id) }.forEach {
            bot.tafs.app.drive.DriveDiagnostics.error("approval card not drawn: ${notDrawnWhy(it.component, _state.value.grants)}")
          }
        }
      }
    }
  }

  /** A card's Try again, once it said it couldn't be read: Coach's thread read now, which follows the cards again if they wait. */
  fun retryCards() {
    // A new minute from now: the follower that said it couldn't be read ends, and the thread's read starts a new one if the card
    // still waits (before, the old one said it again at its next tick, ten seconds on).
    cardsFollow?.cancel()
    cardsFollow = null
    _state.update { it.copy(cardsNotRead = emptySet()) }
    scope.launch { readThread(COACH_CHAT) }
  }

  /** The drafts an open approval card names, each followed once: read again while its card waits. */
  private val draftsFollowed = mutableSetOf<String>()

  /** The grants whose KIFF words an open approval card waits on, each followed once: read again while they're missing. */
  private val profilesFollowed = mutableSetOf<String>()

  /** The versions tafs cloud said it made from an improvement, by taf and number, that the taf's Versions were read again for. */
  private val versionsRead = mutableSetOf<String>()

  /**
   * Coach's results, each tafs cloud's to hand over: it sets up a new taf, or makes an improved taf's next version, and answers
   * the card itself; the phone only shows the answer. It reads the list again for a taf it set up until the list has it (a few
   * times, a few seconds apart: tafs cloud may answer the card before Home lists the taf, and the card would say "Setting up…"
   * and the Tafs tab stay empty until a pull), and a taf's Versions once for a version it made, so it's there to try.
   */
  private suspend fun followHandOvers() {
    if (_state.value.mode != Mode.kiff) return
    val unlisted = mutableListOf<Pair<String, String>>()
    for (shown in _state.value.coachComponents.filter { it.component.type == "result" }) {
      val c = shown.component
      val taf = c.taf ?: continue
      if (taf.improves != null) {
        val n = shown.answer?.outcome?.version ?: continue
        val improved = improvedTaf(c) ?: continue
        if (versionsRead.add("${improved.id}#$n")) loadVersions(improved.id)
        continue
      }
      val id = shown.answer?.outcome?.tafId ?: continue
      if (!listed(id, taf.agent) && setUpTafs.add(id)) unlisted += id to taf.agent
    }
    if (unlisted.isEmpty()) return
    val generation = accountGeneration
    refresh()
    if (unlisted.all { (id, agent) -> listed(id, agent) }) return
    // Not listed yet: read again a few seconds apart, in the background, until it is.
    scope.launch {
      repeat(SET_UP_READS) {
        delay(SET_UP_READ_MS)
        if (generation != accountGeneration) return@launch
        refresh()
        if (unlisted.all { (id, agent) -> listed(id, agent) }) return@launch
      }
    }
  }

  private fun listed(tafId: String, agent: String) = _state.value.tafs.any { it.cloudId == tafId || it.id == agent }

  /** The taf an improvement result improves, as this phone lists it: by its tafs id, else by its agent's. */
  private fun improvedTaf(c: SetupComponent): Taf? = c.taf?.let { t -> _state.value.tafs.firstOrNull { it.cloudId == t.improves || it.id == t.improves || it.id == t.agent } }

  /**
   * Clears the connections of tafs removed since, from Connect apps (the owner's ask): one confirmation, one fingerprint, then the
   * device key signs each disconnect, as removing a taf does. Only the ones tafs cloud lists, and one a live taf's Card still uses
   * (tafs cloud's `used_by`) is kept, with the line naming that taf.
   */
  suspend fun clearRemovedConnections(grantIds: List<String>): Boolean {
    val tenant = kiffTenant
    // Only a connection tafs cloud lists as a removed taf's (`removed_tafs[].grants`): never one whose taf the phone merely can't
    // see. Which to keep is tafs cloud's word too: one a live taf's Card still uses (`used_by`) is kept, and the line names it.
    val listed = _state.value.connectApps?.removedTafs.orEmpty().flatMap { it.grants.orEmpty() }.associateBy { it.grant }
    val grants = _state.value.grants.filter { it.id in grantIds && it.id in listed }
    if (_state.value.mode != Mode.kiff || !_state.value.sessionHasKey || tenant == null || grants.isEmpty() || !_state.value.planqueReady) return false
    if (_state.value.clearingRemoved) return false
    val keptBy = grants.mapNotNull { g -> listed[g.id]?.usedBy?.takeIf { it.isNotEmpty() } }
    val ending = grants.filter { listed[it.id]?.usedBy.isNullOrEmpty() }
    if (ending.isEmpty()) {
      _state.update { it.copy(clearNote = bot.tafs.app.model.ConnectionWords.cleared(0, keptBy.size, keptBy.flatten().map { u -> u.name }, 0)) }
      return true
    }
    val generation = accountGeneration
    _state.update { it.copy(clearingRemoved = true, clearNote = null) }
    try {
      try {
        signer.sign("tafs.disconnect.v1|$tenant|${ending.joinToString(",") { it.id }}".toByteArray(), bot.tafs.app.model.ConnectionWords.clearTitle(ending.size))
      } catch (e: SignerException) {
        if (generation == accountGeneration) _state.update { it.copy(clearNote = notSigned(e, Words.Common.notDoneUnconfirmed)) }
        return false
      }
      if (generation != accountGeneration) return false
      var left = 0
      run {
        planque.tenant = tenant
        planque.deviceLoader = { kiff.thisDeviceId() }
        val signer = signer
        planque.signer = { signer.signConfirmed(it) }
        try {
          for (g in ending) {
            if (generation != accountGeneration) return false
            try {
              planque.disconnect(g.id)
            } catch (e: CancellationException) {
              throw e
            } catch (_: Exception) {
              left += 1
            }
          }
        } finally {
          planque.signer = null
        }
      }
      refreshConnections()
      if (generation == accountGeneration) _state.update { it.copy(clearNote = bot.tafs.app.model.ConnectionWords.cleared(ending.size - left, keptBy.size, keptBy.flatten().map { u -> u.name }, left)) }
      return left == 0
    } finally {
      if (generation == accountGeneration) _state.update { it.copy(clearingRemoved = false) }
    }
  }

  /** Disconnects a vendor: planque removes its tools from KIFF and revokes the sign-in at the vendor. Asks for the owner's confirmation. */
  /**
   * Disconnect on a connection tafs cloud offered as unused (docs/api.md, "A connection no version uses"): tafs cloud checks again
   * first, with this phone's signed grants read. Still unused, it's planque's own disconnect, as any other. In use now, nothing is
   * disconnected: tafs cloud's words say why, and the setup is read again. True when it was disconnected.
   */
  suspend fun disconnectUnused(tafId: String, grantId: String): Boolean {
    if (_state.value.mode != Mode.kiff) return false
    // tafs cloud knows the taf by its own id, as the setup read sends it; the phone's id for it is KIFF's agent, which tafs cloud
    // answers 404 "no such taf" (154 sent that, and the check could never pass). A taf tafs cloud doesn't list: nothing is asked.
    val id = _state.value.taf(tafId)?.cloudId ?: return false
    try {
      cloud.disconnectCheck(id, grantId, connectAppsProof())
    } catch (e: CancellationException) {
      throw e
    } catch (e: CloudError) {
      note(grantId, e.words?.takeIf { it.isNotBlank() } ?: ErrorWords.of(e))
      runCatching { loadTafSetup(tafId) }
      return false
    } catch (e: Exception) {
      note(grantId, ErrorWords.of(e))
      return false
    }
    return disconnect(grantId)
  }

  suspend fun disconnect(grantId: String): Boolean {
    if (_state.value.disconnecting != null) return false
    _state.update { it.copy(disconnecting = grantId) }
    return try {
      disconnectNow(grantId)
    } finally {
      _state.update { if (it.disconnecting == grantId) it.copy(disconnecting = null) else it }
    }
  }

  private suspend fun disconnectNow(grantId: String): Boolean {
    val tenant = kiffTenant
    val grant = _state.value.grants.firstOrNull { it.id == grantId }
    if (_state.value.mode != Mode.kiff || !_state.value.sessionHasKey || tenant == null || grant == null || !_state.value.planqueReady) return false
    val generation = accountGeneration
    try {
      // The fingerprint prompt asks what the confirmation asked: this taf's connection, by name.
      val taf = _state.value.tafs.firstOrNull { it.id == grant.request.agent && it.state != TafState.revoked }?.name
      val alsoStops = _state.value.tafsUsing(grant, except = grant.request.agent).map { it.name }
      signer.sign("tafs.disconnect.v1|$tenant|$grantId".toByteArray(), bot.tafs.app.model.ConnectionWords.disconnectTitle(grant, taf, alsoStops))
    } catch (_: SignerException) {
      return false
    }
    if (generation != accountGeneration) return false
    planque.tenant = tenant
    planque.deviceLoader = { kiff.thisDeviceId() }
    val signer = signer
    planque.signer = { signer.signConfirmed(it) }
    try {
      planque.disconnect(grantId)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      fail(Words.Connect.notDisconnected(why = ErrorWords.of(e)))
      // planque may have ended it before its answer was lost (a timeout, a dropped connection): read again, so no screen goes on
      // saying Connected about a connection planque has ended.
      readConnectionsAgain()
      return false
    } finally {
      planque.signer = null
    }
    readConnectionsAgain()
    return true
  }

  /** Connect apps' list is tafs cloud's, and says Connected: read again with the grants, so it shows what's left at once. */
  private suspend fun readConnectionsAgain() {
    if (_state.value.connectApps != null) loadConnectApps(connectAppsQuery) else refreshConnections()
  }

  /**
   * Reports an answer Coach or a taf wrote (docs/chat.md): by tafs cloud's id for it, in the chat it's in. tafs cloud keeps the
   * answer as kiff/agents holds it and a person at KIFF reads the report. Nothing on the phone changes.
   */
  suspend fun reportAnswer(tafId: String, message: ChatMessage, reason: String, note: String?): ReportResult {
    val cloudId = _state.value.taf(tafId)?.cloudId
    val id = message.serverId
    if (_state.value.mode != Mode.kiff || cloudId == null || id == null || message.from != ChatMessage.From.taf) {
      return ReportResult.NotSent(ErrorWords.CHANGED)
    }
    val session = message.session.takeIf { it.isNotEmpty() && it != "pending" && it != "sample" }
    return try {
      ReportResult.Sent(first = cloud.report(cloudId, id, reason, note?.trim()?.takeIf { it.isNotEmpty() }, session).new)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      ReportResult.NotSent(ErrorWords.of(e))
    }
  }

  /** The person's own chats, for their own copy (docs/data.md): tafs cloud's export, as the two files Settings saves. */
  suspend fun exportChats(): ExportResult {
    if (_state.value.mode != Mode.kiff) return ExportResult.NotExported(ErrorWords.CHANGED)
    return try {
      ExportResult.Ready(cloud.exportChats())
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      ExportResult.NotExported(ErrorWords.of(e))
    }
  }

  /**
   * Download my data (docs/data.md): tafs cloud's word on the person's download, null while unread or when tafs cloud offers
   * none (Settings then keeps Export my chats). A StateFlow of its own: AppState is at the JVM's size limit.
   */
  private val _dataExport = MutableStateFlow<bot.tafs.app.kiff.DataExportStatus?>(null)
  val dataExport: StateFlow<bot.tafs.app.kiff.DataExportStatus?> = _dataExport

  /**
   * Why the download's status can't be read now, in the app's words: tafs cloud refused the session (401, signed out elsewhere or
   * expired), so "You're signed out" shows under the row and its poll stops, as on Linux and Windows. Null once a read goes
   * through, and when the account changes. Apart from AppState, at its size limit.
   */
  private val _dataExportWhy = MutableStateFlow<String?>(null)
  val dataExportWhy: StateFlow<String?> = _dataExportWhy

  /** Reads the download's status again, and answers it; a read that fails keeps what was shown. */
  suspend fun readDataExport(): bot.tafs.app.kiff.DataExportStatus? {
    if (_state.value.mode != Mode.kiff) return null
    val generation = accountGeneration
    val read = try {
      cloud.dataExport()
    } catch (e: CancellationException) {
      throw e
    } catch (e: bot.tafs.app.kiff.CloudError) {
      // The session is gone: said under the row, and the row stops reading. Any other refusal keeps what was shown.
      // Signed out, or not allowed (as iPhone, Windows and Linux): said under the row, which stops reading until a read goes through.
      if (generation == accountGeneration) when (e.status) {
        401 -> _dataExportWhy.value = ErrorWords.SIGNED_OUT
        403 -> _dataExportWhy.value = ErrorWords.NOT_ALLOWED
      }
      return _dataExport.value
    } catch (_: Exception) {
      return _dataExport.value
    }
    if (generation != accountGeneration) return null
    _dataExportWhy.value = null
    _dataExport.value = read
    return read
  }

  /**
   * The person's tap on Download my data: tafs cloud builds the one .zip. The phone signs planque's export reads for tafs cloud
   * to pass on: the person's own part always, the account's only for an admin (KIFF's `account.export`), as planque gives it to
   * no one else. A proof that can't be made is left out, and README.txt says that part wasn't read. Null when it started, else
   * why not, in the app's words.
   */
  suspend fun startDataExport(): String? {
    if (_state.value.mode != Mode.kiff) return ErrorWords.CHANGED
    val generation = accountGeneration
    // As every read proof: this account's planque, and only where this session holds the device's key.
    val keyed = kiffTenant?.takeIf { _state.value.sessionHasKey }?.also { planque.tenant = it; planque.deviceLoader = { kiff.thisDeviceId() } } != null
    // A proof that can't be made is left out; a cancelled tap stays cancelled.
    suspend fun proof(account: Boolean): String? = if (!keyed) null else try {
      planque.exportReadProof(account) { signer.signConfirmed(it) }
    } catch (e: CancellationException) { throw e } catch (_: Exception) { null }
    val mine = proof(account = false)
    val admin = _state.value.kiffAccount?.capabilities?.contains("account.export") == true
    val account = if (admin) proof(account = true) else null
    // KIFF's whole-account part, for an admin only: this device's signature over KIFF's GET /v1/me/export, signed with the
    // device key as every read proof is (exporting approves nothing, so no fingerprint), and passed on by tafs cloud as it came.
    // Without it, tafs cloud doesn't ask KIFF for the account's part, and README.txt says it's exported on kiff.dev.
    val tenant = kiffTenant
    val kiffSignature = if (!(keyed && admin && tenant != null)) null else try {
      cloud.doorSignature(tenant, "GET", cloud.kiffExportPath, ByteArray(0)) { built -> signer.signConfirmed(built()) }
    } catch (e: CancellationException) { throw e } catch (_: Exception) { null }
    // The account changed while the proofs were made: they never go out under the next account's session.
    if (generation != accountGeneration) return ErrorWords.CHANGED
    return try {
      val started = cloud.startDataExport(mine, account, kiffSignature)
      if (generation == accountGeneration) _dataExport.value = started
      null
    } catch (e: CancellationException) {
      throw e
    } catch (e: java.io.IOException) {
      // One that never left (no address, no route, refused) is said as offline. One cut off midway or timed out may have reached
      // tafs cloud, which then prepares it: its state, read once, says so, and nothing failed (as on the iPhone).
      if (e is java.net.UnknownHostException || e is java.net.ConnectException || e is java.net.NoRouteToHostException) return ErrorWords.of(e)
      readDataExport()
      if (generation != accountGeneration) return ErrorWords.CHANGED
      if (_dataExport.value?.preparing == true) null else ErrorWords.of(e)
    } catch (e: Exception) {
      ErrorWords.of(e)
    }
  }

  /** The store's screenshots are being taken: the sample shows the Coach button ([AppState.screenshots]). Debug builds only. */
  fun showForScreenshots() {
    _state.update { it.copy(screenshots = true) }
  }

  // MARK: Your brief (Missions design v2.1 §7)

  /** The sample's brief, for the store's screenshots only (the `brief` extra, debug builds), and with an urgent decision leading it. */
  private var sampleBrief = false
  private var sampleBriefUrgent = false

  /** "Your brief" in Needs you's place over the sample, for the store's screenshots: filtered to [label] from the start. */
  fun showBriefForScreenshots(label: String? = null, urgent: Boolean = false) {
    sampleBrief = true
    sampleBriefUrgent = urgent
    _state.update { it.copy(briefLabel = label) }
    showSampleBrief()
  }

  private fun showSampleBrief() {
    if (_state.value.mode == Mode.sample && sampleBrief) {
      _state.update { it.copy(brief = bot.tafs.app.model.SampleBrief.brief(it.briefLabel, sampleBriefUrgent)) }
    }
  }

  /**
   * Reads the brief for the label chosen: the sample's for the screenshots, else tafs cloud's. The switch is the route itself: until
   * tafs cloud serves `GET /v1/brief` it answers 404 and there's no brief, so Needs you is as today. Any other failure keeps Needs
   * you too: the brief never hides what waits.
   */
  suspend fun loadBrief() {
    val s = _state.value
    if (s.mode == Mode.sample && sampleBrief) return showSampleBrief()
    if (s.mode != Mode.kiff) {
      if (s.brief != null) _state.update { it.copy(brief = null) }
      return
    }
    val generation = accountGeneration
    val label = s.briefLabel
    val read = attempt { cloud.brief(label) }
    // Another account, or another label chosen meanwhile: that read is the one that shows.
    if (generation != accountGeneration || _state.value.briefLabel != label) return
    // A held call answered here stays off it while tafs cloud still lists it; once a read leaves it out, it's forgotten.
    read?.let { r -> briefAnswered.update { ids -> ids.filterTo(mutableSetOf()) { id -> r.decisions.any { it.ref.kind == "hold" && it.ref.id == id } } } }
    val brief = withoutAnswered(read)?.takeIf { it.drawable }
    // With no brief, nothing stays open over it.
    _state.update { it.copy(brief = brief, briefOpen = if (brief == null) null else it.briefOpen) }
    // Read, with a brief or none: the bell tab knows its page now.
    _briefRead.value = true
  }

  /** The brief filtered to [label] (null is All), as tafs cloud filters it. */
  suspend fun filterBrief(label: String?) {
    _state.update { it.copy(briefLabel = label, briefSetAside = emptySet()) }
    loadBrief()
  }

  /**
   * One tap on an answer opens its decision where its own signed answer is given ([BriefRoutes.destination]): a held call on its own
   * card with no answer chosen, a step, a taf's page (on the tafs tab, as a door's alert opens it), else Needs you's list. Nothing is
   * answered, signed or sent from the brief; the person answers there, with the fingerprint asked there. The sample's card is set
   * aside, as there is nothing to open.
   */
  fun answerBrief(decision: bot.tafs.app.kiff.Brief.Decision, answer: bot.tafs.app.kiff.Brief.Answer) {
    if (_state.value.mode != Mode.kiff) {
      _state.update { it.copy(briefSetAside = it.briefSetAside + decision.id) }
      return
    }
    val open = BriefRoutes.destination(decision, answer)
    // A connection to sign in again opens Connect apps, and that app's sign-in there when tafs cloud names its entry.
    if (open == BriefRoutes.CONNECT_APPS) {
      _state.update { it.copy(briefOpen = null) }
      signInAgainOnConnectApps(decision.ref.entry, decision.ref.taf.ifBlank { null }, decision.ref.grant)
      return
    }
    // A taf's page isn't drawn over the brief: it opens on the tafs tab, as a door's alert does.
    BriefRoutes.tafOf(open)?.let { cloudId ->
      _state.update { it.copy(briefOpen = null) }
      requestOpen(bot.tafs.app.push.AlertPayload.taf(cloudId))
      return
    }
    _state.update { it.copy(briefOpen = open) }
  }

  /**
   * Sign in again, from the brief's `connection` decision or Needs you's reconnect row: Connect apps opens, and the very connection
   * tafs cloud names for the taf ([grant]) is signed in again there, as that connection's own Sign in again on the app's sheet does
   * ([startReconnect]): never another taf's connection, and never a new one. It's never looked for on the app's row, which names
   * one connection however many of the app's are signed out (on 28 Dec, with two tafs signed out of Stripe, this button
   * did nothing). planque's grants are read afresh for this tap (never a list kept from earlier, which may be stale), at most
   * [SIGN_IN_AGAIN_WAIT_MS], and it starts only while planque says that very connection needs signing in again. No tap ends on
   * nothing:
   *  - planque says it's signed in again already: that app's connections open, and its row says so (`coach.nothing_to_approve`);
   *  - no connection named, planque doesn't list it as that app's, or its read failed or was slow: that app's connections open on Connect apps
   *    ([connectionsToOpen]), the signed-out ones first, each with its own Sign in again, and the sheet says why when it can't
   *    list them;
   *  - no app named at all, or the sample: Connect apps opens as it is, each app's row opening its own connections.
   * Nothing is answered or sent from the brief or Needs you. A second tap replaces the wait, and closing Connect apps ends it
   * ([endConnectAppsSignIn]). [tafCloudId] is the taf tafs cloud names; the connection names its own taf, so it isn't read here.
   */
  @Suppress("UNUSED_PARAMETER")
  fun signInAgainOnConnectApps(entry: String?, tafCloudId: String?, grant: String? = null) {
    open(AppRoute.AccountApps)
    connectAppsSignInJob?.cancel()
    val wanted = entry?.takeIf(String::isNotBlank) ?: return
    if (_state.value.mode != Mode.kiff) return
    val named = grant?.takeIf(String::isNotBlank)
    if (named == null) {
      _connectionsToOpen.value = wanted
      return
    }
    val generation = accountGeneration
    connectAppsSignInJob = scope.launch {
      val read = withTimeoutOrNull(SIGN_IN_AGAIN_WAIT_MS) { refreshConnections(); true } == true
      if (generation != accountGeneration) return@launch
      // Held to the app the brief names too: a connection of another app opens this app's connections, and starts nothing.
      val entries = _state.value.connectApps?.apps?.firstOrNull { wanted in it.entries }?.entries ?: setOf(wanted)
      val connection = _state.value.grants.firstOrNull { it.id == named }?.takeIf { read && _state.value.connectionsError == null && it.entry in entries }
      if (connection?.status == "needs_reconnect") {
        // A provider's connection isn't signed in again in place: its row on the app's sheet says how (startReconnect's note).
        if (connection.signsInThroughProvider) _connectionsToOpen.value = wanted
        startReconnect(connection)
        return@launch
      }
      // Signed in again already: said on that connection's own row, where the sheet opens.
      connection?.let { c ->
        val vendor = c.vendorName?.takeIf(String::isNotBlank)
          ?: _state.value.connectApps?.apps?.firstOrNull { wanted in it.entries }?.displayName ?: wanted
        note(c.id, Words.Coach.nothingToApprove(vendor = vendor))
      }
      _connectionsToOpen.value = wanted
    }
  }

  /** The wait [signInAgainOnConnectApps] runs for Connect apps' list, while it runs. */
  private var connectAppsSignInJob: Job? = null

  /** Connect apps closed: a sign-in still waited for isn't started later, over another screen, and no app's connections open. */
  fun endConnectAppsSignIn() {
    connectAppsSignInJob?.cancel()
    connectAppsSignInJob = null
    _connectionsToOpen.value = null
  }

  /** Needs you's list, opened from the brief's line for it, or from a held call's alert: over the brief, when there is one. */
  fun openNeedsYouFromBrief() = _state.update { if (it.brief == null) it else it.copy(briefOpen = BriefRoutes.NEEDS_YOU) }

  /** Back to the brief from what an answer opened. */
  fun closeBriefOpen() = _state.update { it.copy(briefOpen = null) }

  /**
   * "Later": the decision moves to the next brief (`POST /v1/brief/decisions/{id}/later`). The card goes only once tafs cloud took it;
   * else it stays, to answer or try again, and says why. Never on an urgent decision, whatever was sent.
   */
  suspend fun laterBrief(decision: bot.tafs.app.kiff.Brief.Decision): Boolean {
    if (decision.laterShown == null) return false
    if (_state.value.mode != Mode.kiff) {
      _state.update { it.copy(briefSetAside = it.briefSetAside + decision.id) }
      return true
    }
    val generation = accountGeneration
    try {
      cloud.briefLater(decision.id)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) fail(ErrorWords.of(e))
      return false
    }
    if (generation != accountGeneration) return false
    _state.update { it.copy(briefSetAside = it.briefSetAside + decision.id) }
    return true
  }

  /** Start the next move: Coach opens on a new conversation with it in the message box, for the person to take on. Nothing is sent. */
  fun startNextMove(move: bot.tafs.app.kiff.Brief.NextMove) {
    _state.update { it.copy(nextMoveDismissed = true) }
    openCoachWith(move.words)
  }

  fun dismissNextMove() = _state.update { it.copy(nextMoveDismissed = true) }

  /** Ask Coach about a mission, from its log: a new conversation with the mission's name in the message box. Nothing is sent. */
  fun askCoachAboutMission(title: String) = openCoachWith(title)

  private fun openCoachWith(words: String) {
    if (_state.value.mode != Mode.kiff || !_state.value.mayUseCoach) return
    newCoachChat()
    setDraft(COACH_CHAT, words)
    _state.update { it.copy(coachRequested = true) }
  }

  /**
   * "Open in the taf's chat" on Coach's [ASK_TAF] card: the person's words go in that taf's message box, ahead of anything typed
   * there and not twice, and nothing is sent. The taf's local id to open, or null where there's nothing to open: sample data, a
   * taf that isn't in the list, or one tafs cloud doesn't say they may ask (`may_ask`). tafs cloud checks it again when they send.
   */
  fun openTafChatWith(cloudId: String, words: String): String? {
    val s = _state.value
    if (s.mode != Mode.kiff || words.isBlank()) return null
    val taf = s.tafByCloudId(cloudId) ?: return null
    if (!taf.mayAsk) return null
    val typed = s.drafts[s.chatKey(taf.id)].orEmpty()
    setDraft(taf.id, if (typed.isBlank()) words else if (typed.startsWith(words)) typed else words + "\n\n" + typed)
    return taf.id
  }

  /** The owner's answer to one of Coach's cards. */
  fun answerCoach(type: String, id: String, answer: String) {
    viewModelScope.launch { answerCard(type, id, answer) }
  }

  /** The owner's Agree on one of Coach's confirms, over the rows the screen drew (their digest, or none). */
  fun agreeCoach(id: String, drawn: String?) {
    viewModelScope.launch { answerCard("confirm", id, "agree", drawn = drawn, fromScreen = true) }
  }

  // MARK: Coach drives the app (docs/drive.md)

  /** The activity on screen gives its windows to the drive; with none, a step is refused. */
  val driveHost = bot.tafs.app.drive.DriveHostProxy()

  /** The person's drive on this phone: one at a time, never outliving the app. */
  val drive: bot.tafs.app.drive.DriveController by lazy { bot.tafs.app.drive.DriveController(cloud, driveHost, scope).also { watchDrive(it) } }

  private fun watchDrive(d: bot.tafs.app.drive.DriveController) {
    d.onResumed = { turn -> scope.launch { coachGoesOn(turn) } }
    scope.launch {
      d.state.collect { s ->
        when (s) {
          is bot.tafs.app.drive.DriveState.On -> bot.tafs.app.drive.DriveInput.turn(true)
          is bot.tafs.app.drive.DriveState.Over -> {
            bot.tafs.app.drive.DriveInput.turn(false)
            // The chat opens again with what was done, in the thread at the time the drive ended (kiff/tafs#568): tafs cloud
            // writes it from its record of the steps, not Coach's memory of them, once the end has reached it.
            d.settled()
            runCatching { readThread(COACH_CHAT) }
            // Coach may still be at work after the drive's last step: the chat follows it to its end, as after Continue.
            followChat(COACH_CHAT)
          }
          bot.tafs.app.drive.DriveState.Off -> bot.tafs.app.drive.DriveInput.turn(false)
        }
      }
    }
  }

  /**
   * Approve on a drive card: the approval key, behind the fingerprint, signs the Start of this one request (docs/drive.md). tafs
   * cloud starts it only for that key, outside any window; an approval window this phone holds is closed first, as the drive
   * suspends it. A refusal is said on the card in tafs cloud's words, and nothing starts.
   */
  fun approveDrive(c: SetupComponent) {
    viewModelScope.launch { startDrive(c) }
  }

  suspend fun startDrive(c: SetupComponent) {
    val tenant = kiffTenant
    if (_state.value.mode != Mode.kiff || tenant == null) return
    val shown = _state.value.coachComponents.lastOrNull { it.id == c.id && it.answer == null } ?: _state.value.coachComponents.lastOrNull { it.id == c.id }
    val session = shown?.session?.ifEmpty { null } ?: _state.value.coachChat ?: return
    val key = shown?.ref ?: CoachWords.cardKey(session, c.id)
    if (_state.value.driveStarting != null) return
    if (_state.value.approvalKeyLost) { note(c.id, KiffClient.APPROVAL_KEY_LOST); return }
    val task = (c.text ?: c.title).orEmpty().trim().take(2_000)
    _state.update { it.copy(driveStarting = key, coachNotes = it.coachNotes - c.id) }
    val generation = accountGeneration
    try {
      if (kiff.window != null) closeWindow()
      val info = cloud.startDrive(session, task, c.id, tenant) { built -> signer.signApproval(bot.tafs.app.drive.DriveWords.approval(task)) { built() } }
      if (generation != accountGeneration) return
      took(key)
      _state.update { it.copy(cardsTaken = it.cardsTaken + key) }
      drive.begin(info)
    } catch (e: CancellationException) {
      throw e
    } catch (e: SignerException) {
      note(c.id, notSigned(e, Words.Coach.Drive.notStartedUnconfirmed))
    } catch (e: Exception) {
      note(c.id, Words.Coach.Drive.cant(why = ErrorWords.of(e)))
      bot.tafs.app.drive.DriveDiagnostics.error("Coach can't drive: ${ErrorWords.of(e)}")
    } finally {
      _state.update { it.copy(driveStarting = null) }
    }
  }

  /** The person ended the drive: their back, their typing, a third tap, Stop, the Coach button, the app leaving the screen, the lock. */
  fun stopDrive(why: String) {
    drive.stop(why)
  }

  /** The person tapped Continue on a paused drive: the keyboard goes away, and Coach goes on with a look. */
  fun resumeDrive() {
    drive.resume()
  }

  /**
   * Continue went through, and Coach's turn goes on: the run that was parked, or the turn Continue started, as tafs cloud names
   * it. While a run is parked the chat may have stopped following it, so it's followed again here, to its end, which reads the
   * thread, as an answered card's run is. Without a name, the thread is read, and a run at work in it is picked up.
   */
  private suspend fun coachGoesOn(turn: bot.tafs.app.drive.DriveCoachTurn?) {
    val cloudId = _state.value.taf(COACH_CHAT)?.cloudId ?: return
    if (turn == null) { readThread(COACH_CHAT); return }
    // Another Coach conversation is on screen now: that one's run isn't followed into it.
    val shown = _state.value.coachChat
    if (turn.session != null && shown != null && turn.session != shown) return
    resumeChat(COACH_CHAT, cloudId, turn.run, again = true)
  }

  /** A drive still on after the app restarted outlived it: it ends now, and never resumes (docs/drive.md). */
  private fun endDriveLeftOn() {
    scope.launch {
      val left = runCatching { cloud.readDrive() }.getOrNull()?.drive?.takeIf { it.ended == null } ?: return@launch
      if (!drive.on) runCatching { cloud.stopDrive(left.id, "left_app") }
    }
  }

  /**
   * Answers one of Coach's cards as data (docs/chat.md): tafs cloud hands it to the run that waits on the card, which goes on.
   * The card shows the answer once the thread has it, in kiff/agents' words; until then it says the answer is on its way. The
   * run that goes on is followed like any run at work, so Coach's next words show without leaving it. A questions card's
   * answer is its JSON. A card that no longer waits (409) is read again as it is. Only signed in: the sample has no Coach.
   */
  suspend fun answerCard(type: String, id: String, answer: String, chat: String = COACH_CHAT, drawn: String? = null, fromScreen: Boolean = false): Boolean {
    if (_state.value.mode != Mode.kiff) return false
    val coach = chat == COACH_CHAT
    val cloudId = (if (coach) _state.value.coachCloudId else _state.value.taf(chat)?.cloudId) ?: return false
    // The card answered: the one waiting under that id, since Coach can use an id again.
    val cards = if (coach) _state.value.coachComponents else _state.value.tafCards[chat].orEmpty()
    val shown = cards.lastOrNull { it.id == id && it.answer == null } ?: cards.lastOrNull { it.id == id }
    val session = shown?.session?.ifEmpty { null } ?: if (coach) _state.value.coachChat else null
    val key = shown?.ref ?: CoachWords.cardKey(session, id)
    if (key in _state.value.cardsAnswering) return false
    // On its way from here: the proof read below suspends, and a second tap in that wait must find it answering, never send twice.
    _state.update { it.copy(cardsAnswering = it.cardsAnswering + key, cardErrors = it.cardErrors - key) }
    val value: kotlinx.serialization.json.JsonElement =
      if (type == "questions") runCatching { KiffClient.json.parseToJsonElement(answer) }.getOrElse { kotlinx.serialization.json.JsonPrimitive(answer) }
      else kotlinx.serialization.json.JsonPrimitive(answer)
    // An Agree goes with the digest of the rows drawn above it, when its notice is served with KIFF's rows: tafs cloud takes it
    // over exactly those rows, and reads a 409 (`rows_changed`, `rows_none`) as other rows, so the thread is read again.
    // From the screen, the digest it drew (none when it drew no rows), never the thread as it reads now: a reload between the draw and
    // the tap would otherwise agree to rows the owner didn't see.
    val rowsDigest = if (type != "confirm" || answer != "agree") null
      else if (fromScreen) drawn
      else shown?.let { bot.tafs.app.kiff.agreedNotice(it, cards) }?.component?.rowsDigest
    // With it, a fresh planque read proof: tafs cloud builds the rows again from this phone's grants, and takes each proof once,
    // so it's signed now, never the thread read's. Without one (no planque here), tafs cloud answers 409 `rows_none`.
    val rowsProof = if (rowsDigest != null) coachReadProof() else null
    val generation = accountGeneration
    val answered = try {
      cloud.answerCard(cloudId, id, value, session, rowsDigest, rowsProof)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation != accountGeneration) return false
      val gone = e is CloudError && e.status == 409
      // Refused until AI use is allowed: its screen is up and says why, so the card keeps its answer with no line of its own.
      val needsConsent = e is CloudError && e.code == bot.tafs.app.kiff.AI_CONSENT_REQUIRED
      if (!gone && !needsConsent) _state.update { it.copy(cardErrors = it.cardErrors + (key to Words.Coach.cardAnswerNotSent(why = ErrorWords.of(e)))) }
      _state.update { it.copy(cardsAnswering = it.cardsAnswering - key) }
      readThread(chat)
      // Refused as no longer waiting (409): the thread read again shows the card's own answer. A card it still shows waiting says
      // its answer wasn't sent, in tafs cloud's words, never a silent return to its buttons (a sign-in that worked left the card on
      // "Sign in" with nothing said, 7 Dec).
      if (gone && generation == accountGeneration) {
        val now = if (coach) _state.value.coachComponents else _state.value.tafCards[chat].orEmpty()
        if (now.any { it.ref == key && it.answer == null }) {
          _state.update { it.copy(cardErrors = it.cardErrors + (key to Words.Coach.cardAnswerNotSent(why = ErrorWords.of(e)))) }
        }
      }
      return false
    } finally {
      // Whatever comes after (the thread read, following the run), the answer is no longer on its way once tafs cloud has
      // answered: a screen torn down meanwhile (the vendor's page opening) never leaves the card on "Sending your answer…".
      _state.update { it.copy(cardsAnswering = it.cardsAnswering - key) }
    }
    if (generation != accountGeneration) return false
    // Taken: the card shows it's answered at once, until the thread's words for it come. In Coach's chat it takes the pin, since its
    // answer starts Coach's next answer.
    took(key)
    _state.update { it.copy(cardsTaken = it.cardsTaken + key, coachAnsweredCard = if (coach) key else it.coachAnsweredCard) }
    if (coach) answered.session?.let { if (_state.value.coachChat == null) settleCoachChat(it) }
    // Coach or the taf is at work again: it reads as thinking until its run is followed, and the run's end reads the thread again.
    _state.update { it.copy(chatAwaiting = it.chatAwaiting + (chat to clock()), chatEnded = it.chatEnded - chat) }
    readThread(chat)
    // The run paused on the card and goes on now: its stream is followed to its end, which reads the thread again.
    answered.run?.let { resumeChat(chat, cloudId, it, again = true) } ?: followChat(chat)
    return true
  }

  /** The owner's answer to a card in a taf's own chat (the loop card's Read on or Stop here), answered as Coach's are. */
  fun answerTafCard(tafId: String, type: String, id: String, answer: String) {
    viewModelScope.launch { answerCard(type, id, answer, chat = tafId) }
  }

  /**
   * Sends what the owner wrote, from a screen: it shows at once and the taf answers after it. [withFiles] takes the files
   * ready in the chat's tray with it; Send again and Retry send the words only. [onNotSent] gets the words back when they
   * didn't go, so the screen can keep them.
   */
  fun sendChat(text: String, tafId: String, withFiles: Boolean = false, onNotSent: (String) -> Unit) {
    // No internet: it waits in its chat, in memory only, and goes by itself once the phone is back online ([sendWaiting]).
    // The sample needs none.
    if (_offline.value && _state.value.mode == Mode.kiff) return waitForInternet(text, tafId, withFiles, onNotSent)
    // Words go back only to the account they were written in: another one signed in meanwhile never finds them in its box.
    // The Coach conversation it was written in, and its box, taken before any wait: it goes there or nowhere.
    val conversation = coachGeneration
    val box = _state.value.chatKey(tafId)
    val account = accountGeneration
    // Words go back only to the account they were written in, and to their own box: another one signed in meanwhile never
    // finds them, and a Coach conversation left meanwhile gets them in its own box, never the one now on screen (the screen's
    // callback would write where it is now).
    val giveBack = { words: String ->
      if (account == accountGeneration) {
        if (tafId == COACH_CHAT && conversation != coachGeneration) {
          // A new one never named has no key of its own any more (the next new one has it): its box waits where leaving put it.
          val own = if (box.startsWith("$COACH_CHAT@new:")) sendingKey(conversation) else box
          _state.update { s -> if (s.drafts[own].isNullOrEmpty()) s.copy(drafts = s.drafts + (own to words)) else s }
        } else onNotSent(words)
      }
    }
    scope.launch {
      // Coach not started on this phone yet: the first message starts it, behind its one fingerprint, then goes. Not started
      // (the fingerprint cancelled, or Start refused), nothing is sent and the words go back to the box; why shows above it.
      if (tafId == COACH_CHAT && _state.value.coachCloudId == null && !startCoach()) {
        giveBack(text)
        return@launch
      }
      // Another conversation was opened while Coach started (Improve on another taf, a new one): sent now, the words would go
      // to that one, or down another taf's improve route. Nothing is sent, and they go back to the box they came from.
      if (tafId == COACH_CHAT && conversation != coachGeneration) {
        giveBack(text)
        return@launch
      }
      // One that was tried and refused stays in the thread, marked not sent: it never comes back to the box as well.
      if (!deliverChat(text, tafId, withFiles) && _state.value.let { it.chatUnsent[it.chatKey(tafId)] }.orEmpty().none { it.message.text == text.trim() }) giveBack(text)
    }
  }

  /**
   * A message written with no internet (design/no-internet-mockup): in its chat, marked "Waiting to send", with Don't send. It's
   * held in memory only, never on the disk: tafs ended by Android ends it, unsent, and it's never sent later. It goes once, in
   * order, as soon as the phone is back online while tafs runs. [key] is the conversation it was written in; [account], whose.
   */
  data class Waiting(val tafId: String, val key: String, val text: String, val files: List<PendingFile>, val messageId: String, val account: Int)

  private val _offline = MutableStateFlow(false)

  /** No internet, as the phone says ([networkChanged]): the chat says so above its box, and what's sent waits. */
  val offline: StateFlow<Boolean> = _offline

  private val _waiting = MutableStateFlow<List<Waiting>>(emptyList())

  /** What waits for the internet, in the order it was written. Its own flow, beside [state], which is at the JVM's limit. */
  val waiting: StateFlow<List<Waiting>> = _waiting

  /** Whether [sendWaiting] is at work: one at a time, so nothing goes twice. */
  private var sendingWaiting = false

  /**
   * The phone's network came or went (the app's own callback, or a test): no internet, and the chat says so; back, and what
   * waits goes, in order.
   */
  fun networkChanged(online: Boolean) {
    if (_offline.value == !online) return
    _offline.value = !online
    if (online) scope.launch { sendWaiting() }
  }

  /** [sendChat] with no internet: a message too long says so and comes back, as a send would; any other waits ([Waiting]). */
  private fun waitForInternet(text: String, tafId: String, withFiles: Boolean, onNotSent: (String) -> Unit) {
    val words = text.trim()
    if (words.length > Chat.LIMIT) {
      _state.update { it.copy(chatErrors = it.chatErrors + (tafId to Words.Chat.tooLong(count = Chat.LIMIT))) }
      onNotSent(text)
      return
    }
    val s = _state.value
    val key = s.chatKey(tafId)
    // The tray's files that went up already go with it; one still going up stays in the tray, as a send would leave it.
    val files = if (withFiles && s.canAttach(tafId) && !s.holdsSend(tafId)) takeFiles(key).also { taken ->
      putBackFiles(taken.filter { it.ref == null }, tafId)
    }.filter { it.ref != null } else emptyList()
    if (words.isEmpty() && files.isEmpty()) return
    _state.update { it.copy(chatErrors = it.chatErrors - tafId) }
    _waiting.update { it + Waiting(tafId, key, words, files, newMessageId(), accountGeneration) }
  }

  /**
   * What waits goes, once each, in the order it was written, while the phone stays online, to the conversation it was written in,
   * on screen or not ([sendWaitingElsewhere]). One refused stays in its conversation as Not sent, as any message does. One that
   * found no internet again, with no answer, waits on under its own id, ahead of what came after it. One whose Coach couldn't
   * start goes back to its own box.
   */
  private suspend fun sendWaiting() {
    if (sendingWaiting) return
    sendingWaiting = true
    try {
      while (!_offline.value) {
        val w = _waiting.value.firstOrNull() ?: return
        _waiting.update { it - w }
        if (w.account != accountGeneration) continue
        if (w.tafId == COACH_CHAT && _state.value.coachCloudId == null && !startCoach()) {
          giveBack(w)
          continue
        }
        if (_state.value.chatKey(w.tafId) != w.key) {
          if (sendWaitingElsewhere(w) == null) return waitOn(w)
          continue
        }
        // One at a time in a chat: a send of the person's own goes first.
        while (w.tafId in _state.value.chatSending) delay(100)
        val sent = if (w.files.isNotEmpty()) deliverToTafsCloud(w.text, w.tafId, again = w.files, messageId = w.messageId)
          else deliverChat(w.text, w.tafId, messageId = w.messageId)
        if (sent) continue
        val unsent = _state.value.chatUnsent[w.key].orEmpty()
        // Not reached, and the phone is offline again: it isn't Not sent but waiting, under the same id, as it was.
        val lost = unsent.lastOrNull { it.messageId == w.messageId && it.message.text == w.text && it.halted == null }
        if (lost != null && _offline.value) {
          _state.update { s -> s.copy(chatUnsent = s.chatUnsent + (w.key to s.chatUnsent[w.key].orEmpty().filterNot { it === lost })) }
          return waitOn(w)
        }
        if (unsent.none { it.message.text == w.text }) giveBack(w)
      }
    } finally {
      sendingWaiting = false
    }
  }

  /** [w] waits again, first, as it did: the internet went before it was answered. */
  private fun waitOn(w: Waiting) {
    if (w.account == accountGeneration) _waiting.update { listOf(w) + it }
  }

  /**
   * A message that waited in a Coach conversation that isn't the one open now goes to its own, as it would have from there: into
   * its session, or as the new conversation it was to start (on its taf's improve route), or to the latest. Nothing of it lands on
   * the conversation on screen; its own shows it once it's opened. Refused, it's that conversation's Not sent, with why, or, for
   * credits or AI use, its words go back to that box. True when it went or was kept; null when there was no answer and the phone is
   * offline again, so it waits on.
   */
  private suspend fun sendWaitingElsewhere(w: Waiting): Boolean? {
    val cloudId = _state.value.coachCloudId ?: return false.also { giveBack(w) }
    val place = w.key.removePrefix("$COACH_CHAT@")
    val refs = w.files.mapNotNull { it.ref }
    try {
      when {
        place.startsWith("chat:") ->
          cloud.sendMessage(cloudId, w.text, refs, session = place.removePrefix("chat:"), followsNewChat = true, clientMessageId = w.messageId)
        place.startsWith("new:") -> {
          val improving = place.removePrefix("new:").takeIf { it.isNotEmpty() }?.let { _state.value.taf(it)?.cloudId }
          if (improving != null) cloud.improve(improving, w.text)
          else cloud.sendMessage(cloudId, w.text, refs, newChat = true, followsNewChat = true, clientMessageId = w.messageId)
        }
        else -> cloud.sendMessage(cloudId, w.text, refs, followsNewChat = true, clientMessageId = w.messageId)
      }
      return true
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      // Signed out meanwhile: nothing of the last account's is kept.
      if (w.account != accountGeneration) return true
      if (e !is CloudError && _offline.value) return null
      if (creditsRefusal(e) != null || e is CloudError && (e.code == bot.tafs.app.kiff.AI_CONSENT_REQUIRED || e.code == HELD_FULL)) {
        giveBack(w)
        return true
      }
      val message = ChatMessage(nextStamp(COACH_CHAT), ChatMessage.From.owner, w.text, Unsent.SESSION, attachments = refs)
      val why = sendFailure(e, _state.value.taf(COACH_CHAT)?.name ?: Words.Coach.title)
      val unsent = Unsent(message, why, w.files, messageId = w.messageId.takeIf { Unsent.keepsId(e) })
      _state.update { s -> s.copy(chatUnsent = s.chatUnsent + (w.key to (s.chatUnsent[w.key].orEmpty() + unsent))) }
      return true
    }
  }

  /**
   * Don't send, under a message that waits: it leaves the chat, and its words go back in its own box, before what's in it now, and
   * its files in the tray. Nothing is sent.
   */
  fun dontSend(waiting: Waiting) {
    var taken = false
    _waiting.update { if (waiting in it) { taken = true; it - waiting } else it }
    if (taken) giveBack(waiting)
  }

  /** [waiting]'s words back in the box it was written in, ahead of what's there now, and its files in the tray. */
  private fun giveBack(waiting: Waiting) {
    if (waiting.account != accountGeneration) return
    _state.update { s ->
      val now = s.drafts[waiting.key].orEmpty()
      s.copy(drafts = s.drafts + (waiting.key to if (now.isBlank()) waiting.text else waiting.text + "\n" + now))
    }
    if (waiting.files.isNotEmpty()) putBackFiles(waiting.files, waiting.tafId)
  }

  /**
   * Try again under a failed run's line ([AppState.failedRetry]): the person's words for that run go again as a new message,
   * once. The button goes as it's pressed, so a second tap finds nothing; not sent, the words stay, as any message's do.
   */
  fun retryFailed(tafId: String, onNotSent: (String) -> Unit) {
    var again: FailedRetry? = null
    _state.update { s ->
      again = s.failedRetry(tafId)
      again?.let { s.copy(chatFailedRetried = s.chatFailedRetried + (tafId to it.run)) } ?: s
    }
    again?.let { sendChat(it.text, tafId, false, onNotSent) }
  }

  /**
   * Sends a message that wasn't sent, once: it leaves the thread's "Not sent" as it goes, so a second tap finds nothing to
   * send. Refused again, it's back, with the new reason.
   */
  fun retryUnsent(tafId: String, message: ChatMessage) {
    viewModelScope.launch { resendUnsent(tafId, message) }
  }

  /** [retryUnsent], waited for: whether it went. A second tap finds nothing left to send; refused again, deliverChat keeps it. */
  suspend fun resendUnsent(tafId: String, message: ChatMessage): Boolean {
    val s = _state.value
    // The conversation it was written in, where it's kept (chatKey): a Coach conversation's own, a taf's chat.
    val own = s.chatKey(tafId)
    val kept = s.chatUnsent[own]?.firstOrNull { it.message == message } ?: return false
    // Nothing is tried while it can't go: it stays Not sent, words and files, for a later Retry. Checked before it leaves
    // the thread, since a send refused before it starts keeps nothing.
    if (s.holdsRetry(tafId, kept)) return false
    if (s.mode == Mode.kiff && s.taf(tafId)?.cloudId == null) {
      _state.update { it.copy(chatErrors = it.chatErrors + (tafId to NOT_ON_CLOUD)) }
      return false
    }
    // Remembered only once it went: tried and not sent, it's still owed. Meanwhile it's held in memory, so the thread read the send
    // makes, while tafs cloud still lists it, doesn't bring it back.
    val unsent = takeUnsent(tafId, message, remember = false) ?: return false
    unsent.notSentKey?.let { (settledNotSent() as MutableSet<String>).add(it) }
    // With its own files, never the tray's.
    // Under its own id: if the first try reached tafs cloud after all, this one gets that run back, not a second.
    val id = unsent.messageId ?: newMessageId()
    // The account it was retried in, taken before the wait: its row comes back only to it.
    val account = accountGeneration
    val sent = if (_state.value.mode == Mode.kiff && unsent.files.isNotEmpty()) deliverToTafsCloud(message.text, tafId, again = unsent.files, messageId = id)
    else deliverChat(message.text, tafId, messageId = id)
    unsent.notSentKey?.let { key -> if (sent) rememberNotSent(listOf(key)) else (settledNotSent() as MutableSet<String>).remove(key) }
    // Not sent: its row goes back to the conversation it was written in, whichever is on screen now, never to another one.
    // Another account now: it isn't kept here, and tafs cloud's `not_sent` brings it back in its own thread on the next read.
    if (!sent && account == accountGeneration) keepUnsent(own, unsent)
    return sent
  }

  /**
   * A Retry that didn't send: the Not sent row its failure kept carries [unsent]'s `not_sent` key on, as iOS's does, so a restart still
   * brings it back. With no row kept (refused before it was tried), [unsent] is back as it was.
   */
  private fun keepUnsent(key: String, unsent: Unsent) = _state.update { s ->
    val kept = s.chatUnsent[key].orEmpty()
    val again = kept.indexOfLast { it.message.text == unsent.message.text && it.notSentKey == null }
    val next = if (again >= 0) kept.toMutableList().also { it[again] = it[again].copy(notSentKey = unsent.notSentKey) } else kept + unsent
    s.copy(chatUnsent = s.chatUnsent + (key to next))
  }

  /** Deletes a message that wasn't sent, for good: it leaves the thread, and one of tafs cloud's `not_sent` never comes back. */
  fun deleteUnsent(tafId: String, message: ChatMessage) {
    takeUnsent(tafId, message)
  }

  /** Takes a message that wasn't sent out of the thread, to change it in the box: its words, or null when it's gone already. */
  fun editUnsent(tafId: String, message: ChatMessage): String? {
    val unsent = takeUnsent(tafId, message) ?: return null
    // Its files go back in the tray, with its words in the box.
    putBackFiles(unsent.files, tafId)
    return message.text
  }

  private fun takeUnsent(tafId: String, message: ChatMessage, remember: Boolean = true): Unsent? {
    var taken: Unsent? = null
    _state.update { s ->
      // From the conversation on screen, the one its row is shown in.
      val own = s.chatKey(tafId)
      val kept = s.chatUnsent[own].orEmpty()
      taken = kept.firstOrNull { it.message == message }
      val left = kept.filterNot { it.message == message }
      s.copy(chatUnsent = if (left.isEmpty()) s.chatUnsent - own else s.chatUnsent + (own to left))
    }
    // One of tafs cloud's `not_sent`, taken by Edit or Delete: remembered now, so it never comes back.
    if (remember) taken?.notSentKey?.let { rememberNotSent(listOf(it)) }
    return taken
  }

  /**
   * Sends the owner's message to the taf and waits for its answer. The sample answers from its
   * own record; signed in, the thread is tafs cloud's. A message may be words, files, or both.
   */
  suspend fun deliverChat(text: String, tafId: String, withFiles: Boolean = false, messageId: String? = null): Boolean =
    // A send that goes through ticks success; one refused or failed, a warning (docs/android-app.md, "Haptics").
    deliverChatNow(text, tafId, withFiles, messageId).also { sent -> if (sent) bot.tafs.app.design.Haptics.success() else if (text.isNotBlank() || withFiles) bot.tafs.app.design.Haptics.warning() }

  private suspend fun deliverChatNow(text: String, tafId: String, withFiles: Boolean, messageId: String? = null): Boolean {
    val words = text.trim()
    val files = withFiles && _state.value.mode == Mode.kiff && _state.value.files(tafId).any { it.ref != null }
    if (words.isEmpty() && !files) return false
    if (words.length > Chat.LIMIT) {
      _state.update { it.copy(chatErrors = it.chatErrors + (tafId to Words.Chat.tooLong(count = Chat.LIMIT))) }
      return false
    }
    if (_state.value.mode == Mode.kiff) return deliverToTafsCloud(words, tafId, withFiles, messageId = messageId ?: newMessageId())
    if (tafId in _state.value.chatSending) return false
    _state.update { it.copy(chatSending = it.chatSending + tafId, chatErrors = it.chatErrors - tafId, chatPlanNeeded = it.chatPlanNeeded - tafId) }
    try {
      val pending = ChatMessage(nextStamp(tafId), ChatMessage.From.owner, words, "pending")
      append(tafId, pending)
      // It answers from what it did, as a taf does: the reply is worked out now, shown after a beat.
      val reply = sampleReply(words, tafId)
      if (sampleReplyDelayMs > 0) delay(sampleReplyDelayMs)
      // The message shown while it worked gives way to the thread's stored copy, under another id.
      _state.update { s ->
        s.copy(chats = s.chats + (tafId to (s.chats[tafId] ?: emptyList()).map { if (it == pending) it.copy(session = "sample") else it }))
      }
      say(tafId, ChatMessage.From.taf, reply)
      return true
    } finally {
      _state.update { it.copy(chatSending = it.chatSending - tafId) }
    }
  }

  /**
   * Sends the owner's message to a taf that runs on tafs cloud: into the run at work, which reads it at its next
   * step, or, when none is at work (or it just ended), as a new message that starts one. It shows at once, dimmed,
   * until the thread has it; then the thread is read and followed as the taf answers.
   */
  private suspend fun deliverToTafsCloud(
    words: String, tafId: String, withFiles: Boolean = false, again: List<PendingFile> = emptyList(),
    /** The message's one id, on its stream, its plain send and its steer alike, and kept for its Retry (docs/api.md). */
    messageId: String = newMessageId(),
  ): Boolean {
    val taf = _state.value.taf(tafId)
    val cloudId = taf?.cloudId
    if (cloudId == null) {
      _state.update { it.copy(chatErrors = it.chatErrors + (tafId to NOT_ON_CLOUD)) }
      return false
    }
    if (tafId in _state.value.chatSending) return false
    // Files go with a message of their own, never into a run at work, and never while one is still going up.
    if (withFiles && _state.value.holdsSend(tafId)) return false
    // A message sent again (Retry) goes with its own files; a new one takes the tray's.
    // The conversation the files were picked in, kept for putting them back if this send doesn't take them.
    val fileKey = _state.value.chatKey(tafId)
    val files = again.ifEmpty { if (withFiles) takeFiles(fileKey) else emptyList() }
    val refs = files.mapNotNull { it.ref }
    _state.update { it.copy(chatSending = it.chatSending + tafId, chatErrors = it.chatErrors - tafId, chatPlanNeeded = it.chatPlanNeeded - tafId) }
    val generation = accountGeneration
    // A send to a Coach conversation left while it was on its way (another taf's, a new one) goes on at tafs cloud, but nothing
    // of it lands on the conversation now shown.
    val coachToken = coachGeneration
    fun current() = generation == accountGeneration && (tafId != COACH_CHAT || coachToken == coachGeneration)
    // The question above the box as the person sent, read before their own line stands below it ([AppState.openQuestion]).
    val answering = if (tafId == COACH_CHAT || refs.isNotEmpty() || isTrialChat(tafId)) null else _state.value.openQuestion(tafId)
    val pending = ChatMessage(nextStamp(tafId), ChatMessage.From.owner, words, "pending", attachments = refs)
    append(tafId, pending)
    // A message sent to Coach takes the pin itself: the card answered before no longer does, as iOS sets it again on each send.
    _state.update {
      it.copy(
        chatSent = it.chatSent + (tafId to (it.chatSent[tafId].orEmpty() + pending)), chatEnded = it.chatEnded - tafId,
        coachAnsweredCard = if (tafId == COACH_CHAT) null else it.coachAnsweredCard,
      )
    }
    var streamed: kotlinx.coroutines.flow.Flow<StreamEvent>? = null
    try {
      if (isTrialChat(tafId)) {
        // A trial's turn runs in the background, and its chat is read again as it goes.
        cloud.trialMessage(cloudId, words)
      } else {
        // Coach's conversations (kiff/tafs#73): the one shown, or a new one the owner asked for. A new one on a taf starts
        // with the improve route, which puts the taf's job, Card and latest calls in front of the owner's words.
        val coach = tafId == COACH_CHAT
        val fresh = coach && _state.value.coachFresh
        val improving = if (fresh) _state.value.coachImproving?.let { _state.value.taf(it)?.cloudId } else null
        val session = if (coach && !fresh) _state.value.coachChat else null
        if (improving != null) {
          val begun = cloud.improve(improving, words).session
          if (current()) settleCoachChat(begun) else if (fresh) boxNamed(coachToken, begun)
        } else {
          // Under the taf's own open question ([answering]), the line names it and goes on the plain route alone, never steered
          // or streamed: the stream refuses it, and the run that asked waits paused (docs/chat.md "A taf's question").
          val run = if (fresh || answering != null) null else _state.value.chatLive[tafId]?.run ?: _state.value.chatWorking[tafId]?.run
          var steered = false
          if (run != null && refs.isEmpty()) {
            try {
              val steer = cloud.steer(cloudId, run, words, clientMessageId = messageId)
              steered = true
              // Sent once (docs/chat.md): what the run didn't take is tafs cloud's, held in this chat until the taf is done, or sent
              // at once as the next message. The thread shows which, a held one as what waits, so its pending copy goes now.
              if (steer.sent != null || steer.held != null || steer.status.isEmpty()) {
                if (current() && coach) steer.sent?.let { settleCoachChat(it.session) }
                _state.update { s ->
                  val left = s.chatSent[tafId].orEmpty().filterNot { it == pending }
                  s.copy(
                    chats = s.chats + (tafId to s.chats[tafId].orEmpty().filterNot { it == pending }),
                    chatSent = if (left.isEmpty()) s.chatSent - tafId else s.chatSent + (tafId to left),
                  )
                }
              }
            } catch (e: CloudError) {
              // An older tafs cloud, which holds nothing: a run that has ended throws 409 with no code, and the message goes as a new one.
              if (e.status != 409 || e.code != null) throw e
            }
          }
          // Streamed, so the taf's words show as it writes them; sent plainly when the stream can't open.
          // One id for the message, on the stream and on the plain send that takes it when the stream can't open: a stream that
          // reached tafs cloud before it failed is then the same message, never run a second time.
          if (!steered && answering == null) streamed = openStream(cloudId, words, refs, session, fresh, followsNewChat = coach, messageId = messageId)
          if (!steered && streamed == null) cloud.sendMessage(cloudId, words, refs, session, fresh, followsNewChat = coach, clientMessageId = messageId, answers = answering).also { sent ->
            if (current()) {
              if (coach) coachSession(sent.session, sent.newSession)
              sent.message?.let { markSent(tafId, pending, it.id) }
            } else if (fresh) boxNamed(coachToken, sent.session)
          }
        }
      }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      val waitsForCredits = creditsRefusal(e)
      val needsConsent = e is CloudError && e.code == bot.tafs.app.kiff.AI_CONSENT_REQUIRED
      if (current() && (waitsForCredits != null || needsConsent || e is CloudError && e.code == HELD_FULL)) {
        // As much waits as one message can be, the tafs wait on credits, or the person hasn't allowed AI use yet (its screen shows):
        // tafs cloud's words, as they are, and the owner's go back in the box to send later. No Not sent row: Retry would change
        // nothing until then (docs/accounts.md#in-the-apps).
        _state.update { s ->
          val left = s.chatSent[tafId].orEmpty().filterNot { it == pending }
          s.copy(
            chats = s.chats + (tafId to s.chats[tafId].orEmpty().filterNot { it == pending }),
            chatSent = if (left.isEmpty()) s.chatSent - tafId else s.chatSent + (tafId to left),
            // Refused until AI use is allowed: its screen is up and says why, so no line under the box as well.
            chatErrors = if (needsConsent) s.chatErrors - tafId else s.chatErrors + (tafId to (waitsForCredits ?: e.message ?: "")),
            chatPlanNeeded = if (waitsForCredits != null && (e as? CloudError)?.code == NO_PLAN) s.chatPlanNeeded + (tafId to waitsForCredits) else s.chatPlanNeeded - tafId,
          )
        }
        if (waitsForCredits != null || needsConsent) putBackFiles(files, fileKey)
        return false
      }
      if (current()) {
        _state.update { s ->
          val left = s.chatSent[tafId].orEmpty().filterNot { it == pending }
          // Its words stay where they were written, marked not sent with why, for Retry or Edit (kiff/tafs#476).
          val unsent = Unsent(pending.copy(session = Unsent.SESSION), sendFailure(e, taf.name), files, halted = (e as? CloudError)?.takeIf { it.code == "halted" }?.halted, messageId = messageId.takeIf { Unsent.keepsId(e) })
          s.copy(
            chats = s.chats + (tafId to s.chats[tafId].orEmpty().filterNot { it == pending }),
            chatSent = if (left.isEmpty()) s.chatSent - tafId else s.chatSent + (tafId to left),
            chatUnsent = if (words.isBlank()) s.chatUnsent else s.chatUnsent + (fileKey to (s.chatUnsent[fileKey].orEmpty() + unsent)),
            chatErrors = if (words.isBlank()) s.chatErrors + (tafId to sendFailure(e, taf.name)) else s.chatErrors,
          )
        }
        // Its files didn't go. With its words kept as not sent, they stay with it for Retry; files alone go back in the tray.
        if (words.isBlank()) putBackFiles(files, fileKey)
        // Refused for a halt: where it stands is read, so the row offers Resume while it holds.
        when ((e as? CloudError)?.takeIf { it.code == "halted" }?.halted) {
          Unsent.HALTED_ACCOUNT -> refreshHalt(null)
          Unsent.HALTED_TAF -> refreshHalt(tafId)
        }
      }
      return false
    } finally {
      if (current()) _state.update { it.copy(chatSending = it.chatSending - tafId) }
    }
    // tafs cloud took it: left meanwhile (another conversation, another account), it's still sent, and never comes back to a box.
    if (!current()) return true.also { namedByStream(streamed, coachToken, generation) }
    // The taf is answering now: until it has, or is at work, it reads as thinking.
    _state.update { it.copy(chatAwaiting = it.chatAwaiting + (tafId to clock())) }
    val events = streamed
    if (events != null) {
      _state.update { it.copy(chatLive = it.chatLive + (tafId to LiveAnswer(started = clock()))) }
      readThread(tafId)
      if (!current()) return true.also { namedByStream(events, coachToken, generation) }
      followStream(tafId, events, retry = words, sent = pending, coach = coachToken, account = generation)
      return true
    }
    readThread(tafId)
    followChat(tafId)
    return true
  }

  // MARK: Photos and files on a message (docs/attachments.md)

  /**
   * Where a chat's files go on tafs cloud: the taf, or Coach. Null where nothing can be attached: the sample, a trial's
   * chat, or a taf that doesn't run on tafs cloud.
   */
  fun filesTarget(tafId: String): String? = _state.value.takeIf { it.canAttach(tafId) }?.taf(tafId)?.cloudId

  /**
   * Adds a file to the chat's next message and uploads it: declared to tafs cloud, which checks its type and size, then its
   * bytes straight to storage. One that can't go says why in the tray, and holds the message until it's tried again and up,
   * or taken out ([holdsSend], [retryFile]).
   */
  suspend fun attach(file: PreparedFile, tafId: String) {
    val target = filesTarget(tafId) ?: return
    if (_state.value.files(tafId).size >= FilePrep.PER_MESSAGE) {
      refuseFile(Words.Chat.File.tooMany(count = FilePrep.PER_MESSAGE), tafId)
      return
    }
    val pending = PendingFile(name = file.name, mediaType = file.mediaType, thumbnail = file.thumbnail)
    // The conversation it was picked in: the upload may end after another is on screen.
    val key = _state.value.chatKey(tafId)
    _state.update { it.copy(chatFiles = it.chatFiles + (key to it.files(key) + pending), fileNotices = it.fileNotices - tafId) }
    upload(pending.id, file, target)
  }

  /**
   * A file's bytes, by its tray id, kept until it's up so Try again can send them again. Only in memory: gone when the file is
   * up, taken out, refused by tafs cloud for what it is, or the person signs out.
   */
  private val fileBytes = java.util.concurrent.ConcurrentHashMap<String, PreparedFile>()

  /** Declares the file to tafs cloud and puts its bytes straight to storage, then says how it went in its tray. */
  private suspend fun upload(id: String, file: PreparedFile, target: String) {
    fileBytes[id] = file
    val generation = accountGeneration
    val state = try {
      val (ref, upload) = cloud.attach(target, file.mediaType, file.name, file.data.size.toLong(), FilePrep.sha256(file.data))
      cloud.upload(file.data, upload)
      PendingFile.State.Ready(ref)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      PendingFile.State.Failed(
        // tafs cloud refused the file itself: the owner can pick another.
        if (e is CloudError && e.status in 400..499 && e.status !in listOf(401, 403, 409, 429)) FilePrep.NOT_TAKEN
        else if (e is bot.tafs.app.model.OwnWords) ErrorWords.of(e)
        else Words.Chat.File.notUploaded(why = ErrorWords.of(e)),
      )
    }
    if (generation != accountGeneration) return
    // Up, or refused for what it is: its bytes aren't sent again. Any other failure keeps them for Try again.
    if (state !is PendingFile.State.Failed || state.why == FilePrep.NOT_TAKEN) fileBytes.remove(id)
    // Wherever the file is now: its conversation may have been named meanwhile, and its box moved with it (boxFollows).
    _state.update { s -> s.copy(chatFiles = s.chatFiles.mapValues { (_, files) -> files.map { if (it.id == id) it.copy(state = state) else it } }) }
  }

  /** Whether a file in the tray that didn't go up can be tried again: its bytes are still here. */
  fun canRetryFile(id: String): Boolean = fileBytes.containsKey(id)

  /** A tray file that didn't go up goes again, at once: the person tapped Try again. */
  suspend fun retryFile(id: String, tafId: String) {
    val target = filesTarget(tafId) ?: return
    val file = fileBytes[id] ?: return
    val failed = _state.value.chatFiles.values.flatten().firstOrNull { it.id == id }?.state is PendingFile.State.Failed
    if (!failed) return
    _state.update { s -> s.copy(chatFiles = s.chatFiles.mapValues { (_, files) -> files.map { if (it.id == id) it.copy(state = PendingFile.State.Uploading) else it } }) }
    upload(id, file, target)
  }

  /** A file picked that can't be attached: said in the tray, never uploaded. */
  fun refuseFile(why: String, tafId: String) {
    _state.update { it.copy(fileNotices = it.fileNotices + (tafId to why)) }
  }

  fun removeFile(id: String, tafId: String) {
    fileBytes.remove(id)
    _state.update { s ->
      val key = s.chatKey(tafId)
      val left = s.files(key).filterNot { it.id == id }
      s.copy(chatFiles = if (left.isEmpty()) s.chatFiles - key else s.chatFiles + (key to left), fileNotices = s.fileNotices - tafId)
    }
  }

  /** The chat's ready files, taken for the message being sent. Ones that failed stay in the tray. */
  private fun takeFiles(key: String): List<PendingFile> {
    val ready = _state.value.files(key).filter { it.ref != null }
    if (ready.isEmpty()) return ready
    _state.update { s ->
      val left = s.files(key).filter { it.ref == null }
      s.copy(chatFiles = if (left.isEmpty()) s.chatFiles - key else s.chatFiles + (key to left))
    }
    return ready
  }

  /** Puts back files a message didn't take, ahead of any picked since. */
  private fun putBackFiles(taken: List<PendingFile>, tafId: String) {
    if (taken.isEmpty()) return
    _state.update { s -> val key = s.chatKey(tafId); s.copy(chatFiles = s.chatFiles + (key to taken + s.files(key))) }
  }

  /**
   * A file the person attached, downloaded to open full size: a copy under its own name in the app's own folder, removed on
   * sign-out. Null when it couldn't be read; the notice says why.
   */
  suspend fun openFile(ref: AttachmentRef, tafId: String): java.io.File? {
    val target = filesTarget(tafId) ?: return null
    return try {
      // tafs cloud's id and the person's name, each kept to one plain path part: neither can reach outside the folder.
      val folder = ref.id.filter { it.isLetterOrDigit() || it == '_' || it == '-' }.ifBlank { "file" }
      val dir = java.io.File(openedFiles, folder).apply { mkdirs() }
      val name = java.io.File(ref.name).name.takeUnless { it.isBlank() || it == "." || it == ".." } ?: "file"
      val copy = java.io.File(dir, name)
      // A copy already kept for this file is the same file (its id names it once): the thread's photos and the viewer read it
      // again without downloading it again. Sign-out removes the folder, as before.
      if (copy.isFile && copy.length() > 0 && (ref.size <= 0 || copy.length() == ref.size)) return copy
      val data = cloud.attachment(target, ref.id)
      copy.apply { writeBytes(data) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      refuseFile(Words.Chat.File.notOpened(file = ref.name, why = ErrorWords.of(e)), tafId)
      null
    }
  }

  /**
   * Opens the streamed send. Null when the stream couldn't open and the plain send should take the message (no network to it,
   * tafs cloud without the route, or failing); a refusal (the flood guard, the role) throws, as the plain send's would.
   */
  private suspend fun openStream(
    cloudId: String,
    text: String,
    files: List<AttachmentRef> = emptyList(),
    session: String? = null,
    newChat: Boolean = false,
    followsNewChat: Boolean = false,
    messageId: String? = null,
  ): kotlinx.coroutines.flow.Flow<StreamEvent>? = try {
    cloud.streamMessage(cloudId, text, files, session, newChat, followsNewChat, clientMessageId = messageId)
  } catch (e: CancellationException) {
    throw e
  } catch (e: CloudError) {
    if (e.status in 400..499 && e.status != 404 && e.status != 408) throw e
    null
  } catch (_: Exception) {
    null
  }

  /**
   * Follows a run's stream into the live answer (docs/chat.md): words as they're written, what it's thinking, each step in
   * words, a held call's card at once (KIFF is read when the stream says so, as iOS does), and how it ended. When it's over the
   * thread is read and the stored answer takes the live one's place. A stream that drops without an end leaves the thread to
   * show the rest, read as before.
   */
  /**
   * The message on its way takes tafs cloud's id for it, from its send or its stream: the thread's copy is then found by that
   * id alone (SentMessages.merge), never by its words.
   */
  private fun markSent(tafId: String, sent: ChatMessage, serverId: String) {
    val marked = sent.copy(serverId = serverId)
    _state.update { s ->
      s.copy(
        chats = s.chats + (tafId to s.chats[tafId].orEmpty().map { if (it == sent) marked else it }),
        chatSent = s.chatSent + (tafId to s.chatSent[tafId].orEmpty().map { if (it == sent) marked else it }),
      )
    }
  }

  private fun followStream(
    tafId: String, events: kotlinx.coroutines.flow.Flow<StreamEvent>, retry: String?, sent: ChatMessage? = null,
    // The account and Coach conversation this stream is of, taken before it was opened: once either has changed, nothing of it
    // shows.
    coach: Int = coachGeneration,
    account: Int = accountGeneration,
  ) {
    val generation = account
    fun current() = generation == accountGeneration && (tafId != COACH_CHAT || coach == coachGeneration)
    followers[tafId]?.cancel()
    followers[tafId] = scope.launch {
      // While the stream is open, the thread is read now and then: a run that ended without the stream saying so (it can stay
      // quiet for many minutes) shows as ended, never as "…" (readThread closes the stream then).
      val check = launch {
        while (true) {
          // Back from the background: read once at once (the stream may have gone quiet meanwhile), then every STREAM_CHECK_MS.
          if (!foreground.value) foreground.first { it } else delay(STREAM_CHECK_MS)
          if (current() && foreground.value) readThread(tafId)
        }
      }
      var ended: StreamEvent.End? = null
      // Paused on a card its person answers: Needs you is read at the end even when the stream closes with no end line, so
      // Coach's waiting row and the badge come while the chat is open (as iOS's does).
      var waitsOnYou = false
      fun live(change: (LiveAnswer) -> LiveAnswer) = _state.update { s ->
        s.chatLive[tafId]?.let { s.copy(chatLive = s.chatLive + (tafId to change(it))) } ?: s
      }
      try {
        events.collect { e ->
          if (!current()) throw CancellationException("another account or conversation")
          when (e) {
            is StreamEvent.Session -> {
              live { it.copy(session = e.session, run = e.run ?: it.run) }
              // A run this chat follows is never taken for a new one: a thread read that lands late, naming it, is not followed again.
              e.run?.let { resumedRuns += it; runTakenAt[tafId] = ++runsTaken }
              if (sent != null && e.messageId != null) markSent(tafId, sent, e.messageId)
              // A new Coach conversation is the one shown once it has begun, and so is one tafs cloud started after a hand-over.
              if (tafId == COACH_CHAT) coachSession(e.session, e.newSession)
              // At work in that chat, for steering and Stop.
              _state.update { it.copy(chatWorking = it.chatWorking + (tafId to ChatRun(e.session, e.run))) }
            }
            is StreamEvent.Text -> live { it.copy(text = it.text + e.text, activity = null, thinking = "") }
            is StreamEvent.Thinking -> live { it.copy(thinking = it.thinking + e.text) }
            is StreamEvent.State -> {
              live { it.copy(state = bot.tafs.app.model.LiveState(e.state, e.words)) }
              waitsOnYou = stillWaitsOnYou(waitsOnYou, e.state)
            }
            is StreamEvent.Activity -> live { a ->
              // The words written so far stay, and the answer goes on below them.
              val kept = if (a.text.isNotEmpty() && !a.text.endsWith("\n\n")) a.copy(text = a.text + "\n\n") else a
              // Only tafs cloud's words for a step: a call it gives none for (show, whose card shows itself) has no line.
              kept.began(e.tool, e.step.orEmpty(), e.call)
            }
            is StreamEvent.Step -> live { it.ended(e.call, LiveStep.Status.of(e.status)) }
            is StreamEvent.Held -> {
              live { it.ended(null, LiveStep.Status.held).copy(activity = null) }
              // KIFF is read for the card, where the call was made, and for Needs you.
              scope.launch { refresh() }
            }
            StreamEvent.Taken, StreamEvent.Said, StreamEvent.Component -> readThread(tafId, ownStream = true)
            StreamEvent.Part -> {
              // The part's words leave the live row in the update that brings them into the thread, never a frame before.
              readThread(tafId, alongside = { s -> s.chatLive[tafId]?.let { a -> s.copy(chatLive = s.chatLive + (tafId to a.newPart())) } ?: s }, ownStream = true)
            }
            is StreamEvent.End -> {
              ended = e
              live { it.copy(activity = null) }
            }
            StreamEvent.Broken -> Unit
          }
        }
      } catch (e: CancellationException) {
        throw e
      } catch (_: Exception) {
        // The stream dropped: the thread has the rest.
      } finally {
        check.cancel()
      }
      if (!current()) return@launch
      val end = ended
      val run = _state.value.chatLive[tafId]?.run
      _state.update { s ->
        val how = when {
          end == null -> null
          // No Retry where tafs cloud says `retry: false` (an AI limit until it resets), so a tap never meets the same limit again.
          // With no `retry` (a tafs cloud before it), as before; iOS reads it the same way.
          end.status == "ERROR" && retry != null -> ChatEnd.Failed(retry, end.done, end.words, run, retryable = end.retry != false)
          end.status == "CANCELLED" -> ChatEnd.Stopped
          end.stop in CAP_STOPS -> ChatEnd.Capped(end.stop)
          else -> null
        }
        s.copy(chatEnded = if (how != null) s.chatEnded + (tafId to how) else s.chatEnded - tafId)
      }
      // Over, or paused on a held call or a card: KIFF and Home are read at once, so the hold and Coach's waiting row show and
      // the Card's amounts are today's.
      if (end != null || waitsOnYou) refresh()
      // The live answer goes in the update that brings the answer into the thread: one row takes the other's place.
      val settle: (AppState) -> AppState = { s -> s.copy(chatLive = s.chatLive - tafId, chatAwaiting = if (end != null) s.chatAwaiting - tafId else s.chatAwaiting) }
      readThread(tafId, settle, ownStream = true)
      if (!current()) return@launch
      // Where the thread couldn't be read, the live answer goes all the same.
      _state.update(settle)
      // This stream no longer holds the chat. What goes on after it is read on a timer: a stream that dropped with no end, or a
      // run that paused and went on with no stream open, as Coach's does once tafs cloud answers its result. Its end must show.
      if (followers[tafId] === coroutineContext[kotlinx.coroutines.Job]) followers.remove(tafId)
      val handOver = if (end != null && tafId == COACH_CHAT) run else null
      if (busy(tafId) || (handOver != null && handingOver(handOver))) followChat(tafId, handOver)
    }
  }

  /** Stops what the taf is doing in its chat: its latest run is cancelled, and the chat says so. */
  suspend fun stopChat(tafId: String) {
    val cloudId = _state.value.taf(tafId)?.cloudId ?: return
    val session = _state.value.chatLive[tafId]?.session ?: _state.value.chatWorking[tafId]?.session ?: return
    val generation = accountGeneration
    try {
      cloud.stop(cloudId, session)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) fail(Words.Chat.notStopped(why = ErrorWords.of(e)))
      return
    }
    if (generation != accountGeneration) return
    followers.remove(tafId)?.cancel()
    _state.update {
      it.copy(chatLive = it.chatLive - tafId, chatAwaiting = it.chatAwaiting - tafId, chatWorking = it.chatWorking - tafId, chatEnded = it.chatEnded + (tafId to ChatEnd.Stopped))
    }
    readThread(tafId)
  }

  /** Runs this phone picked back up, so each is picked up once. */
  private val resumedRuns = mutableSetOf<String>()
  /** Counts each run a chat takes to follow; [runTakenAt] keeps the count when each chat took its current one. */
  private var runsTaken = 0L
  private val runTakenAt = mutableMapOf<String, Long>()

  /**
   * Back in a chat whose run is at work: its stream is picked back up once, its steps so far, then the rest, and the thread is
   * read on a timer when the stream can't open. [again]: a run the owner just set going again (a card answered) is followed in
   * place of whatever followed the chat.
   */
  private suspend fun resumeChat(tafId: String, cloudId: String, run: String, again: Boolean = false, readLeft: Long? = null) {
    if (isTrialChat(tafId)) return
    // A run tafs cloud started by itself while this chat follows another (Coach drafting again after a refused approval): the
    // stream still held is an older run's, so the new run is followed in its place, or the chat shows it at work and never
    // draws what it writes. One whose run isn't known yet (a send's stream before it says) is never cut.
    // A read that left before the chat took the run it follows is older than that run: what it names is stale, so it cuts
    // nothing and opens nothing. A read that leaves later names any run still at work, and that one is followed.
    if (readLeft != null && readLeft < (runTakenAt[tafId] ?: 0L)) return
    val elsewhere = _state.value.chatLive[tafId]?.run?.let { it != run } == true
    if (!again && ((followers[tafId]?.isActive == true && !elsewhere) || run in resumedRuns)) return
    if (elsewhere) followers.remove(tafId)?.cancel()
    resumedRuns += run
    // The account and Coach conversation it resumes for: a resume that lands after either changed writes nothing and follows nothing.
    val generation = accountGeneration
    val coach = coachGeneration
    fun current() = generation == accountGeneration && (tafId != COACH_CHAT || coach == coachGeneration)
    val events = try {
      cloud.resumeRun(cloudId, run)
    } catch (e: CancellationException) {
      throw e
    } catch (_: Exception) {
      // Its stream can't open: the thread is read on a timer while the run works, as before the stream.
      if (current()) followChat(tafId)
      return
    }
    if (!current()) return
    val working = _state.value.chatWorking[tafId]
    _state.update { it.copy(chatLive = it.chatLive + (tafId to LiveAnswer(started = clock(), session = working?.session, run = run))) }
    runTakenAt[tafId] = ++runsTaken
    followStream(tafId, events, retry = null, coach = coach, account = generation)
  }

  /**
   * Why a message wasn't sent, in words: tafs cloud's own where it says why (a run kiff/agents refused: the credits used, the taf
   * halted), else the app's for the status.
   */
  private fun sendFailure(e: Exception, name: String): String =
    if (e is CloudError && e.status == 429 && e.words == null) Words.Chat.tooMany(taf = name)
    else Words.Chat.notSent(why = ErrorWords.of(e))

  /** Puts away a chat's Choose a plan prompt (Not now, or Choose a plan on its way to Plan & usage): its line goes with it. */
  fun dismissPlanPrompt(chat: String) =
    _state.update { it.copy(chatErrors = it.chatErrors - chat, chatPlanNeeded = it.chatPlanNeeded - chat) }

  /**
   * A run refused because the tafs wait on credits (docs/accounts.md#the-balance-read): 409 with `credits_used_up`, `limit_reached`
   * or `no_plan`, and tafs cloud's words, which say what lets them go on. Shown as they are; null for any other refusal.
   */
  private fun creditsRefusal(e: Exception): String? =
    (e as? CloudError)?.takeIf { it.status == 409 && it.code in CREDITS_WAIT }?.words

  private fun nextStamp(tafId: String): Instant = Chat.stamp(_state.value.chats[tafId]?.maxOfOrNull { it.at }, clock())

  private fun append(tafId: String, message: ChatMessage) =
    _state.update { s -> s.copy(chats = s.chats + (tafId to ((s.chats[tafId] ?: emptyList()) + message))) }

  private fun say(tafId: String, from: ChatMessage.From, text: String) =
    append(tafId, ChatMessage(nextStamp(tafId), from, text, "sample"))

  /**
   * A sample taf answers from its own record: what it did and what waits. It never reads what the person meant from their words
   * (no word list decides a pause, a resume or a request): pausing is the Pause button, as for a real taf.
   */
  @Suppress("UNUSED_PARAMETER")
  private fun sampleReply(text: String, tafId: String): String {
    if (_state.value.taf(tafId) == null) return Words.Sample.Reply.gone
    val done = _state.value.entries(tafId).take(3).map { "• " + it.title }
    val waiting = _state.value.heldCalls(tafId).size
    val lines = mutableListOf<String>()
    lines += if (done.isEmpty()) Words.Sample.Reply.nothingDone else Words.Sample.Reply.lately(done = done.joinToString("\n"))
    if (waiting > 0) lines += Words.Sample.Reply.waiting(count = waiting)
    lines += Words.Sample.Reply.note
    return lines.joinToString("\n\n")
  }

  // MARK: What a taf remembers

  /** The taf's notes: signed in, read from tafs cloud; in the sample, the kind of thing a real one writes down as it learns. */
  fun loadAllMemory(tafId: String) {
    val id = _state.value.taf(tafId)?.cloudId ?: return
    val gen = accountGeneration
    viewModelScope.launch {
      try { val notes = cloud.memory(id, all = true); if (gen == accountGeneration) _state.update { it.copy(memories = it.memories + (tafId to notes), memoryErrors = it.memoryErrors - tafId) }
      } catch (e: CancellationException) { throw e
      } catch (e: Exception) { if (gen == accountGeneration) _state.update { it.copy(memoryErrors = it.memoryErrors + (tafId to ErrorWords.of(e))) } }
    }
  }

  fun loadMemory(tafId: String) {
    if (_state.value.mode == Mode.kiff) {
      viewModelScope.launch { readMemory(tafId) }
      return
    }
    if (_state.value.memories.containsKey(tafId)) return
    _state.update { it.copy(memories = it.memories + (tafId to sampleNotes(tafId, clock()))) }
  }

  /** Reads what a taf on tafs cloud remembers; one that can't be read says so in its panel. */
  suspend fun readMemory(tafId: String) {
    val cloudId = _state.value.taf(tafId)?.cloudId ?: return
    val generation = accountGeneration
    val notes = try {
      cloud.memory(cloudId)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(memoryErrors = it.memoryErrors + (tafId to Words.Taf.Memory.notLoaded(why = ErrorWords.of(e)))) }
      return
    }
    if (generation == accountGeneration) _state.update { it.copy(memories = it.memories + (tafId to notes), memoryErrors = it.memoryErrors - tafId) }
  }

  /** Forgets one note. It goes from the list at once; signed in, it comes back if tafs cloud refuses. */
  fun forget(note: MemoryNote, tafId: String) {
    _state.update { s -> s.copy(memories = s.memories + (tafId to (s.memories[tafId] ?: emptyList()).filterNot { it.id == note.id }), memoryErrors = s.memoryErrors - tafId) }
    if (_state.value.mode == Mode.kiff) viewModelScope.launch { forgetAtCloud(note, tafId) }
  }

  /** Tells tafs cloud to forget the note. Only that note comes back if it refuses: another Forget may have finished meanwhile. */
  suspend fun forgetAtCloud(note: MemoryNote, tafId: String): Boolean {
    val cloudId = _state.value.taf(tafId)?.cloudId ?: return false
    val generation = accountGeneration
    return try {
      cloud.forget(cloudId, note.id)
      true
    } catch (e: CancellationException) {
      throw e
    } catch (e: CloudError) {
      // Already gone.
      if (e.status == 404) return true
      putBack(note, tafId, generation, e)
      false
    } catch (e: Exception) {
      putBack(note, tafId, generation, e)
      false
    }
  }

  private fun putBack(note: MemoryNote, tafId: String, generation: Int, e: Exception) {
    if (generation != accountGeneration) return
    _state.update { s ->
      val notes = (s.memories[tafId].orEmpty().filterNot { it.id == note.id } + note).sortedByDescending { it.updatedAt }
      s.copy(memories = s.memories + (tafId to notes), memoryErrors = s.memoryErrors + (tafId to Words.Taf.Memory.notForgotten(why = ErrorWords.of(e))))
    }
  }

  private fun sampleNotes(tafId: String, now: Instant): List<MemoryNote> = listOf(
    Triple("/how-you-like-it.md", Words.Sample.Memory.explain, 3_600L),
    Triple("/customers/regulars.md", Words.Sample.Memory.regulars, 86_400L),
    Triple("/from-the-owner.md", Words.Sample.Memory.askFirst, 3 * 86_400L),
  ).mapIndexed { i, (path, content, ago) -> MemoryNote("sample-$tafId-$i", path, content, now.minusSeconds(ago)) }

  /** Plays the next scripted action of every working taf, so the sample shows the Card at work. */
  fun playNextDemoActions() {
    if (_state.value.mode != Mode.sample) return
    for (taf in _state.value.tafs.filter { it.state == TafState.working }) {
      val script = TafTemplates.template(_state.value.templateOf[taf.id])?.script ?: continue
      val position = _state.value.scriptPosition[taf.id] ?: 0
      if (position >= script.size) continue
      _state.update { it.copy(scriptPosition = it.scriptPosition + (taf.id to position + 1)) }
      propose(script[position], taf.id)
    }
    save()
  }

  /** Runs [proposed] through the taf's Card: allowed actions happen, others wait or are refused. */
  fun propose(proposed: ProposedAction, tafId: String) {
    val taf = _state.value.taf(tafId) ?: return
    when (val decision = CardCheck.decide(proposed, taf)) {
      Decision.Allowed -> {
        update(CardCheck.draw(proposed, taf).copy(state = TafState.working, now = proposed.summary))
        log(tafId, RecordEntry.Kind.done, proposed.summary, amountLine(proposed, { Words.Record.withinCard(amount = it) }, Words.Record.withinCardAlone), proposed)
      }
      is Decision.Held -> {
        val now = clock()
        val rule = taf.card.rules.firstOrNull { it.action == proposed.action }
        val call = HeldCall(tafId = tafId, proposed = proposed, reason = decision.reason, heldAt = now,
          expiresAt = now.plus(Duration.ofDays(1)), nextSteps = rule?.nextSteps ?: emptyList())
        _state.update { it.copy(held = listOf(call) + it.held) }
        update(taf.copy(state = TafState.waiting, now = Words.Taf.Now.waitingOn(summary = proposed.summary)))
        log(tafId, RecordEntry.Kind.held, Words.Record.held(summary = proposed.summary), decision.reason, proposed)
      }
      is Decision.Refused -> {
        update(taf.copy(now = Words.Taf.Now.refused(summary = proposed.summary)))
        log(tafId, RecordEntry.Kind.refused, Words.Record.refused(summary = proposed.summary), decision.reason, proposed)
      }
    }
  }

  // MARK: The owner answers

  /**
   * The owner's answer to a held call. It is confirmed on the phone first, then signed with a key
   * that never leaves it; the signature is kept with the answer. Returns whether it was answered:
   * not when the owner didn't confirm, and then the call still waits.
   *
   * [confirmed]: the owner confirmed this step already (installing the version Coach asked for), so the answer is signed
   * without asking again. [installed]: the version Coach's held call names is live already. [approvedWithCard]: KIFF approved
   * the call with the Card's confirm, under its one fingerprint, so nothing is signed or sent. [presigned]: the answer was signed
   * before the version went live, under the install's one fingerprint. [back]: answered on Needs you, so an approval goes back to
   * the chat that asked once tafs cloud names it (design/approve-back-to-chat-mockup); the chat's own card and the taf's page stay.
   */
  suspend fun answer(
    call: HeldCall,
    answer: Answer,
    confirmed: Boolean = false,
    installed: Boolean = false,
    approvedWithCard: Boolean = false,
    presigned: SignedAnswer? = null,
    shownPurchase: bot.tafs.app.model.PurchaseApproval? = null,
    back: Boolean = false,
    /** A computer's ask this answer is for: named to KIFF on Approve once, which closes it (`Kiff-Ask`). */
    ask: String? = null,
  ): Boolean =
    // A held call's answer that goes through ticks success; one that doesn't, a warning.
    answerNow(call, answer, confirmed, installed, approvedWithCard, presigned, shownPurchase, back, ask).also { done ->
      if (done) bot.tafs.app.design.Haptics.success() else bot.tafs.app.design.Haptics.warning()
    }

  private suspend fun answerNow(
    call: HeldCall,
    answer: Answer,
    confirmed: Boolean,
    installed: Boolean,
    approvedWithCard: Boolean,
    presigned: SignedAnswer?,
    shownPurchase: bot.tafs.app.model.PurchaseApproval?,
    back: Boolean = false,
    ask: String? = null,
  ): Boolean {
    val before = _state.value
    // Only an approval goes back to the chat that asked: Approve once and Extra room. A refusal stays on Needs you.
    val backAfter = back && (answer is Answer.ApproveOnce || answer is Answer.ExtraRoom)
    if (before.held.none { it.id == call.id }) return false
    // A call whose taf this phone can't name takes Refuse alone, from any screen: whose it is can't be told, so nothing of it is
    // approved (the card offers nothing else either).
    if (before.mode == Mode.kiff && answer !is Answer.Refuse && before.holder(call.tafId) == null) return false
    // A held purchase (docs/purchases.md) is answered with Approve once or Refuse only, and every answer signs its case's line.
    // Approve once only from its own card, the case it drew being the case held ([shownPurchase]): never from another screen, a
    // presigned answer or a Card's confirm. One whose case can't be read can't be signed at all; one whose words can't be read,
    // only refused.
    if (call.isPurchase) {
      val approving = answer is Answer.ApproveOnce
      if (call.purchaseLine == null || (answer !is Answer.ApproveOnce && answer !is Answer.Refuse) ||
        approving && (call.purchase == null || shownPurchase != call.purchase || presigned != null || confirmed || installed || approvedWithCard)
      ) {
        fail(Words.Purchase.unreadable)
        return false
      }
    }
    // Read only in part: Refuse only, from any caller (a notification's action, a window, the card).
    if ((call.unreadable || before.held.firstOrNull { it.id == call.id }?.unreadable == true) && answer !is Answer.Refuse) {
      fail(Words.NeedsYou.heldUnreadable)
      return false
    }
    // Approving Coach's install is installing it (kiff/tafs#206): the switch and its Card come first, then this answer, so
    // tafs never hears of a half-done install.
    if (call.install != null && answer is Answer.ApproveOnce && !confirmed && !installed) {
      fail(Words.NeedsYou.installFromCard)
      return false
    }
    val kiffId = call.kiffId
    // A step that fills a sign-in value in the person's Chrome is never allowed from the phone, which signs no release for one:
    // approving it, or giving it extra room, is refused here. Refusing it is always open.
    if (call.needsRelease && (answer is Answer.ExtraRoom || answer is Answer.ApproveOnce)) {
      fail(Words.Chrome.releaseUnreadable)
      return false
    }
    if (approvedWithCard && kiffId != null) {
      // KIFF holds the answer already: the Record says so, and the paused run goes on.
      answeredOnBrief(kiffId)
      applyAnswer(call, answer, null)
      goOn(call.tafId, kiffId, backAfter)
      refresh()
      return true
    }
    // A call KIFF holds is answered here only when KIFF checks this phone's signature on it (kiff/tafs#138).
    if (kiffId != null && !before.canAnswer(call)) {
      fail(
        if (!before.sessionHasKey) Words.NeedsYou.signInAgainToAnswer
        else Words.NeedsYou.answerInKiff,
      )
      return false
    }
    if (kiffId == null && clock() > call.expiresAt) {
      resolve(call)
      log(call.tafId, RecordEntry.Kind.refused, Words.Record.expired(summary = call.proposed.summary), Words.Record.expiredDetail)
      save()
      return true
    }
    // Approving, or raising a Card, needs the approval key KIFF holds: without it, only a new sign-in lets this
    // phone approve (kiff/tafs#233).
    if (before.approvalKeyLost && kiffId != null && (answer is Answer.ApproveOnce || answer is Answer.ExtraRoom)) {
      fail(KiffClient.APPROVAL_KEY_LOST)
      return false
    }
    val generation = accountGeneration
    val answered = try {
      presigned ?: signAnswer(
        call, answer,
        when {
          // KIFF's own words for what's bought: the shop and the total.
          call.purchase != null -> call.purchase.words.prompt
          else -> Words.NeedsYou.Prompt.answer(summary = call.proposed.summary)
        },
        confirmed,
      )
    } catch (e: SignerException) {
      // Nothing was sent, so the hold stays where it was; say so after why (requirement: a clear outcome, the request kept). A
      // closed prompt's line already says the request is kept.
      fail(
        if (e is bot.tafs.app.signing.PromptClosed) Words.Approval.cancelledNothingApprovedRequestKept
        else "${notSigned(e, Words.Common.notSentUnconfirmed)} ${bot.tafs.app.model.ApprovalWords.KEPT}",
      )
      return false
    }
    val signature = answered.value
    val signed = answered.kiff
    // The session ended, or another began, while the prompt was up: nothing of this answer goes to the new one.
    if (generation != accountGeneration) return false

    if (kiffId != null) {
      try {
        when (answer) {
          Answer.ApproveOnce -> kiff.approveOnce(kiffId, signed, ask = ask)
          Answer.Refuse -> kiff.reject(kiffId, null, signed)
          is Answer.NextStep -> kiff.reject(kiffId, answer.step, signed)
          is Answer.Change -> kiff.reject(kiffId, null, signed, answer.note)
          Answer.ExtraRoom -> kiff.changeCard(kiffId, signed)
        }
      } catch (_: KiffError.ApprovalKeyRequired) {
        fail(KiffClient.APPROVAL_KEY_LOST)
        return false
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        if (generation != accountGeneration) return false
        fail(AnswerRefusals.answerRefusedWords(e))
        AnswerRefusals.lastingRefusal(e)?.let { code -> _state.update { it.copy(unanswerable = it.unanswerable + (call.id to code)) } }
        // A conflict (answered on another device, or its hold ended): Your brief is read again, so a decision tafs cloud no longer
        // lists leaves it now, not at the next full refresh.
        if (e is KiffError.Server && e.status == 409) loadBrief()
        return false
      }
    }
    // KIFF took it: its card leaves Your brief now, and the brief is read again with the refresh below.
    if (kiffId != null) answeredOnBrief(kiffId)
    // Gone from the list meanwhile (a read of KIFF while the prompt was up, or KIFF's own news of the answer, landed first): nothing
    // to apply here. A call KIFF took this answer for still goes on, or its run waits for a continue nobody sends.
    if (_state.value.held.none { it.id == call.id }) {
      if (kiffId == null) return false
      goOn(call.tafId, kiffId, backAfter)
      refresh()
      return true
    }
    applyAnswer(call, answer, signature)
    if (kiffId != null) {
      goOn(call.tafId, kiffId, backAfter)
      // KIFF is read again for the Card's use and the call's outcome.
      refresh()
    }
    return true
  }

  /** An answer to a held call, signed: [value] for the Record, and [kiff] what KIFF checks, for a call KIFF holds. */
  class SignedAnswer(val value: String, val kiff: KiffClient.AnswerSignature?)

  /**
   * Signs [answer] to [call], behind the prompt with [reason]'s words: KIFF's message for a call KIFF holds, else the sample's.
   * Throws [SignerException] when the owner didn't confirm.
   */
  private suspend fun signAnswer(call: HeldCall, answer: Answer, reason: String, confirmed: Boolean): SignedAnswer {
    val kiffId = call.kiffId
    val tenant = kiffTenant
    val version = call.accountingVersion
    if (kiffId == null || tenant == null || version == null) return SignedAnswer(signer.sign(Messages.answer(call.id, answer), reason), null)
    // KIFF's message: this hold, this answer, the hold's version, and the time, taken once the owner confirmed.
    val step = (answer as? Answer.NextStep)?.step
    // Change's words are signed by their hash, so KIFF takes exactly the words the person saw before the fingerprint.
    val note = (answer as? Answer.Change)?.note
    var signedAt = ""
    val message = {
      signedAt = DateTimeFormatter.ISO_INSTANT.format(clock().truncatedTo(ChronoUnit.SECONDS))
      KiffClient.answerMessage(tenant, kiffId, answer.kiffName, step, note, version, signedAt, call.browserSha256.takeIf { call.purchaseLine == null }, call.purchaseLine)
    }
    // Approving, or raising a Card, grants authority: the approval key signs it, behind its own fingerprint, which
    // the key checks itself (kiff/tafs#233). An approval key KIFF doesn't hold yet registers first. A phone with no
    // approval key doesn't approve with the screen lock: it says to add a fingerprint. Refusing is the signing key's.
    val approving = answer is Answer.ApproveOnce || answer is Answer.ExtraRoom
    if (approving && !sessionHasApprovalKey && signer.approvalPublicKeyDER.isNotEmpty()) registerApprovalKey()
    val value = when {
      approving && (sessionHasApprovalKey || signer.approvalPublicKeyDER.isEmpty()) -> signer.signApproval(reason, message)
      confirmed -> signer.signConfirmed(message())
      else -> signer.sign(reason, message)
    }
    return SignedAnswer(value, KiffClient.AnswerSignature(signedAt, value))
  }

  /**
   * Coach's held call as a draft's confirm names it, so KIFF approves it under the confirm's fingerprint; null where this phone
   * can't answer it (no signing key in KIFF, no approval key, a call KIFF doesn't hold).
   */
  private fun holdAnswered(call: HeldCall): KiffClient.HoldAnswered? {
    val id = call.kiffId ?: return null
    val version = call.accountingVersion ?: return null
    val s = _state.value
    if (!s.canAnswer(call) || s.approvalKeyLost) return null
    return KiffClient.HoldAnswered(id, version)
  }

  /**
   * The run paused on the answered call goes on with the answer (kiff/tafs#102): the chat shows the taf working
   * and then its reply, as after a message. It is asked to go on now, not when KIFF's alert reaches it
   * (kiff/tafs#206), best effort: the alert and the hold's expiry still continue it. Only a taf's call has a run.
   */
  private fun goOn(tafId: String, kiffId: String, back: Boolean = false) {
    val cloudId = _state.value.taf(tafId)?.cloudId ?: return
    val generation = accountGeneration
    _state.update { it.copy(chatAwaiting = it.chatAwaiting + (tafId to clock())) }
    scope.launch {
      var runEnded: String? = null
      var asking: bot.tafs.app.kiff.AskingChat? = null
      try {
        asking = cloud.continueHeld(cloudId, kiffId).chat
      } catch (e: CancellationException) {
        throw e
      } catch (e: bot.tafs.app.kiff.CloudError) {
        // The yes landed after the run that waited on the call had ended: nothing ran, and the owner is told so in tafs cloud's
        // words, never silence. Any other refusal stays best effort: the alert and the hold's expiry still continue it.
        if (e.status == 404 && e.code == "run_ended") runEnded = e.words?.takeIf { it.isNotBlank() }
      } catch (_: Exception) {
      }
      if (generation != accountGeneration) return@launch
      if (runEnded != null) {
        runEndedAfterApproval(tafId, runEnded)
        readThread(tafId)
        return@launch
      }
      readThread(tafId)
      followChat(tafId)
      // Approved on Needs you: back to the chat that asked, at the request.
      if (back) backTo(asking, heldBy = cloudId)?.let { goBack(it) }
    }
  }

  /**
   * Back to the chat that asked after an approval made on Needs you (design/approve-back-to-chat-mockup): Coach's own chat for
   * Coach, for someone who may use Coach; else the taf's page on its chat. A taf this phone doesn't list opens nothing, and Needs you
   * stays. Then "{n} more need you" at that chat's top while others wait.
   */
  private suspend fun goBack(chat: bot.tafs.app.kiff.AskingChat) {
    val s = _state.value
    if (s.mode != Mode.kiff) return
    if (chat.taf == COACH_AGENT) {
      if (!s.mayUseCoach) return
      openCoachChat(chat.session)
      open(AppRoute.Coach)
    } else {
      if (s.tafs.none { it.cloudId == chat.taf }) return
      requestOpen(bot.tafs.app.push.AlertPayload.chat(chat.taf))
    }
    _moreNeedYou.value = _state.value.needsYouCount.takeIf { it > 0 }
  }

  /**
   * The owner approved a held call after its run had ended (tafs cloud answered `run_ended`): nothing ran. The chat ends as a run
   * that failed part-way does, in tafs cloud's [words], with Retry on the owner's last message, and nothing shows as working; the
   * screen they answered on says it too. Without a message to send again, only the words.
   */
  internal fun runEndedAfterApproval(tafId: String, words: String) {
    // Retry sends again what the owner typed, never a call's spoken turn.
    val retry = _state.value.chats[tafId]?.lastOrNull { it.from == ChatMessage.From.owner && !it.spoken }?.text?.takeIf { it.isNotBlank() }
    _state.update { s ->
      s.copy(
        lastError = words,
        chatAwaiting = s.chatAwaiting - tafId,
        chatEnded = if (retry != null) s.chatEnded + (tafId to ChatEnd.Failed(retry, emptyList(), words)) else s.chatEnded,
      )
    }
  }

  private fun applyAnswer(call: HeldCall, answer: Answer, signature: String?) {
    resolve(call)
    val taf = _state.value.taf(call.tafId)
    val summary = call.proposed.summary
    // The owner's decision stays in the Record where the call was held, at once and in its history
    // (kiff/tafs#138): "Refused by you · 22:41 · Refund €150.00".
    val at = shortTime(clock())
    // A call KIFF holds counts against the Card in KIFF; only the sample draws on the Card here.
    val sample = call.kiffId == null
    when (answer) {
      Answer.ApproveOnce -> {
        taf?.let { update((if (sample) CardCheck.draw(call.proposed, it) else it).copy(now = summary)) }
        decide(call, RecordEntry.Kind.approved, Words.Record.approvedOnce(at = at, summary = summary), amountLine(call.proposed, { Words.Record.approvedOnceBy(amount = it, owner = ownerName) }, Words.Record.approvedOnceByAlone(owner = ownerName)), signature)
      }
      is Answer.Change -> {
        taf?.let { update(it.copy(now = Words.Taf.Now.refused(summary = summary))) }
        // The person's own words for the taf, as signed: no Card next step was sent, so the Record never calls them one (as the iPhone).
        decide(call, RecordEntry.Kind.refused, Words.Record.refusedByYou(at = at, summary = summary), Words.Record.refusedWithWords(answer.note), signature)
      }
      is Answer.NextStep -> {
        taf?.let { update(it.copy(now = answer.step)) }
        decide(call, RecordEntry.Kind.refused, Words.Record.refusedNextStep(at = at, summary = summary), Words.Record.refusedNextStepDetail(step = answer.step), signature)
      }
      Answer.ExtraRoom -> {
        taf?.let { update(it.copy(now = summary)) }
        decide(call, RecordEntry.Kind.approved, Words.Record.extraRoom(at = at, summary = summary), Words.Record.extraRoomDetail, signature)
        call.kiffId?.let { id -> _state.update { it.copy(roomGiven = it.roomGiven + id) } }
      }
      Answer.Refuse -> {
        taf?.let { update(it.copy(now = Words.Taf.Now.refused(summary = summary))) }
        decide(call, RecordEntry.Kind.refused, Words.Record.refusedByYou(at = at, summary = summary), call.reason, signature)
      }
    }
    _state.value.taf(call.tafId)?.let { t ->
      if (t.state == TafState.waiting && _state.value.held.none { it.tafId == call.tafId }) update(t.copy(state = TafState.working))
    }
    save()
  }

  // MARK: Helpers

  // MARK: Versions

  private fun versionError(tafId: String, words: String?) =
    _state.update { it.copy(versionErrors = if (words == null) it.versionErrors - tafId else it.versionErrors + (tafId to words)) }

  /** Reloads a taf's versions from tafs cloud, which settles a switch that stopped half way first. */
  suspend fun loadVersions(tafId: String) {
    val cloudId = _state.value.taf(tafId)?.cloudId
    if (_state.value.mode != Mode.kiff || cloudId == null) return
    val generation = accountGeneration
    val read = try {
      cloud.versionState(cloudId)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) versionError(tafId, Words.Version.notLoaded(why = ErrorWords.of(e)))
      return
    }
    if (generation != accountGeneration || _state.value.mode != Mode.kiff) return
    _state.update {
      it.copy(
        versions = it.versions + (tafId to read.versions),
        switches = read.switching?.let { sw -> it.switches + (tafId to sw) } ?: (it.switches - tafId),
        versionErrors = it.versionErrors - tafId,
        // Move the check is for the version that's live: once tafs cloud says it isn't (another device made another live,
        // or a switch is under way), the button goes, so a stale tap never asks an older version to go live again.
        checksNotMoved = it.checksNotMoved[tafId]?.let { (n, _) ->
          if (read.switching == null && read.versions.any { v -> v.n == n && v.live }) it.checksNotMoved else it.checksNotMoved - tafId
        } ?: it.checksNotMoved,
      )
    }
  }

  /**
   * The Card a version brings, as the owner reads it before confirming: its draft, each revised Card with its
   * terms now. Null, with the reason in [AppState.versionErrors], when it can't be read.
   */
  suspend fun versionCard(version: Version, tafId: String): AgentDraft? {
    val tenant = kiffTenant
    val id = _state.value.switchDraft(version, tafId)
    if (_state.value.mode != Mode.kiff || tenant == null || id == null) return null
    val generation = accountGeneration
    kiff.tenant = tenant
    return try {
      // A Card that opens a category (K4) is drawn in KIFF's lines, which word the opening; without them, kiff.draft refuses it.
      kiff.draft(id).takeIf { generation == accountGeneration }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) versionError(tafId, Words.Version.cardNotRead(why = ErrorWords.of(e)))
      null
    }
  }

  /**
   * A switch that stopped a task waiting on the owner's answer (`stop_blocking`; the owner's panel test, 23 Nov): said in tafs
   * cloud's words, and the chat ends as a run that didn't go through, with Run again on the owner's last message of a stopped
   * session (one tap, never by itself). Nothing when nothing waiting was stopped.
   */
  internal fun switchStopped(tafId: String, begun: bot.tafs.app.kiff.SwitchResponse) {
    val words = begun.words?.takeIf { it.isNotBlank() } ?: return
    if (begun.stopped.isEmpty()) return
    val sessions = begun.stopped.map { it.session }.toSet()
    val retry = _state.value.chats[tafId]?.lastOrNull { it.from == ChatMessage.From.owner && !it.spoken && it.session in sessions }?.text?.takeIf { it.isNotBlank() }
    _state.update { s ->
      s.copy(
        lastError = words,
        chatAwaiting = s.chatAwaiting - tafId,
        chatEnded = if (retry != null) s.chatEnded + (tafId to ChatEnd.Failed(retry, emptyList(), words)) else s.chatEnded,
      )
    }
  }

  /**
   * Begins the switch to a version: tafs cloud prepares the Card draft it waits for, which the owner then reads, and
   * from here nothing of the taf runs. With [redraft], its Cards are drafted again. Null, with the reason in
   * [AppState.versionErrors], when it can't begin; a run in the way is named, with the one step that clears it.
   */
  suspend fun prepareSwitch(version: Version, tafId: String, redraft: Boolean = false, stopBlocking: Boolean = false): Switching? {
    val cloudId = _state.value.taf(tafId)?.cloudId
    if (_state.value.mode != Mode.kiff || cloudId == null || version.live) return null
    // Nor does a switch begin from a view-only session: it would stop the taf for an install that can't follow.
    if (_state.value.approvalViewOnly) {
      versionError(tafId, Words.Approval.viewOnly)
      return null
    }
    val generation = accountGeneration
    versionError(tafId, null)
    _state.update { it.copy(blockedInstalls = it.blockedInstalls - tafId) }
    return try {
      cloud.beginSwitch(cloudId, version.n, redraft, stopBlocking).let { begun ->
        if (generation != accountGeneration) return null
        val sw = begun.switching
        _state.update { it.copy(switches = it.switches + (tafId to sw), staleVersionCards = it.staleVersionCards - tafId) }
        switchStopped(tafId, begun)
        noteMovedCheck(tafId, version.n, begun)
        sw
      }
    } catch (e: CancellationException) {
      throw e
    } catch (e: CloudError) {
      if (generation != accountGeneration) return null
      if (e.status == 409 && e.blocking.isNotEmpty()) {
        _state.update { it.copy(blockedInstalls = it.blockedInstalls + (tafId to version.n)) }
        versionError(tafId, e.words ?: Words.Version.cantGoLive(n = version.n.toString(), why = ErrorWords.of(e)))
      } else {
        versionError(tafId, Words.Version.cantGoLive(n = version.n.toString(), why = ErrorWords.of(e)))
      }
      null
    } catch (e: Exception) {
      if (generation == accountGeneration) versionError(tafId, Words.Version.cantGoLive(n = version.n.toString(), why = ErrorWords.of(e)))
      null
    }
  }

  /**
   * Makes a version live, forward or back, behind one confirmation. When the version brings a Card revision, the
   * switch begins first, so nothing of the taf runs from then until it ends; then the owner's confirmation signs the
   * draft's confirmation, which KIFF verifies; then the version goes live. A switch that stops half way stays begun
   * (the taf doesn't run), and tafs cloud ends it once KIFF has the Card, or this phone finishes or cancels it.
   * Otherwise it only asks for the confirmation: nobody checks that signature, so it is the owner's presence, never a
   * record. Such a switch changes no authority; KIFF decides every call under the live Cards.
   *
   * [shownDraft] is the version of the draft the owner's screen showed: the confirmation signs exactly that, and a
   * version that brings a Card with nothing shown signs nothing.
   *
   * [approving]: the held version_install of Coach's this install answers (kiff/tafs#206): approved once the version is
   * live. With a Card, the Card's confirm names it, under the same one fingerprint, and KIFF approves it with the Card; a
   * KIFF that doesn't, or a call it didn't take, is answered as before, with a fingerprint of its own. Without a Card, the
   * answer is signed first (its own fingerprint), then the request that makes the version live is signed as every install
   * with no Card draft is (a second one: the approval key signs one message per fingerprint); the answer is sent after. What's in the
   * way of the switch is stopped first.
   *
   * Installed from anywhere else (the dial's card in a chat, Versions) with no [approving], Coach's held install of this very
   * version ([coachHeldInstall]) is answered too, so it leaves Needs you and Coach never asks again for a version that's live. With
   * a Card it goes with the Card's confirm, under the one fingerprint. With none, or where KIFF didn't take it with the confirm,
   * it's approved once the version is live, behind a fingerprint of its own (the approval key signs one message per fingerprint).
   */
  suspend fun useVersion(version: Version, tafId: String, shownDraft: String? = null, approving: HeldCall? = null): Boolean {
    val s = _state.value
    val tenant = kiffTenant
    val taf = s.taf(tafId)
    val cloudId = taf?.cloudId
    if (s.mode != Mode.kiff || tenant == null || taf == null || cloudId == null) return false
    if (version.live || tafId in s.switchingVersion) return false
    // A view-only session (KIFF's approval_mode "view") changes nothing: no version goes live from it, on a tap or signed.
    if (s.approvalViewOnly) {
      versionError(tafId, Words.Approval.viewOnly)
      return false
    }
    _state.update { it.copy(switchingVersion = it.switchingVersion + (tafId to version.n), changedVersionCards = it.changedVersionCards - tafId) }
    val held = approving?.let { HeldInstall(it) } ?: coachHeldInstall(s, cloudId, version.n)?.let { HeldInstall(it, foundHere = true) }
    try {
      if (!install(version, tafId, taf.name, cloudId, tenant, shownDraft, stopBlocking = approving != null, held = held)) return false
    } finally {
      kiff.setupSigner = null
      _state.update { it.copy(switchingVersion = it.switchingVersion - tafId) }
    }
    // Live: now Coach's held call is approved, with the confirmation just given. One found here that KIFF didn't take with a
    // Card's confirm is approved as Needs you approves an install that's live already: its own fingerprint, then Coach hears.
    if (held != null) {
      if (held.foundHere && !held.approvedWithCard) answer(held.call, Answer.ApproveOnce, installed = true)
      else answer(held.call, Answer.ApproveOnce, confirmed = true, approvedWithCard = held.approvedWithCard, presigned = held.signed)
    }
    return true
  }

  /**
   * Coach's held install as [install] goes: approved by KIFF with the Card's confirm, or its answer signed before going live.
   * [foundHere]: found by [coachHeldInstall] for an install begun elsewhere. It goes with a Card's confirm, but nothing is signed
   * for it before the version is live: a plain tap stays a plain tap.
   */
  private class HeldInstall(val call: HeldCall, val foundHere: Boolean = false) {
    var approvedWithCard = false
    var signed: SignedAnswer? = null
  }

  /**
   * Coach's held install of version [n] of the taf tafs cloud knows as [cloudId], as Needs you lists it: matched on KIFF's own
   * record of the held call (its `taf` and `n`, exactly, never its words), Coach's own call only ([HeldCall.install] is set for
   * no other), and one whose arguments read whole. One read only in part stays in Needs you, Refuse only.
   */
  private fun coachHeldInstall(s: AppState, cloudId: String, n: Int): HeldCall? =
    s.held.firstOrNull { it.install == VersionInstall(cloudId, n) && !it.unreadable }

  /** Coach's held install, ready for the owner: the taf, the version, and whether it brings a Card to read before the confirmation. */
  data class CoachInstall(val call: HeldCall, val tafId: String, val version: Version, val hasCard: Boolean)

  /**
   * The taf and version Coach's held install names (kiff/tafs#206), with its switch begun (what's in the way stopped first) and
   * the Card draft it waits for: the owner reads that Card before the one confirmation. A version live already is only told to
   * Coach, approving the held call. Null, with why, when it can't begin.
   */
  suspend fun beginCoachInstall(call: HeldCall): CoachInstall? {
    val ask = call.install ?: return null
    val tafs = _state.value.tafs
    val taf = tafs.firstOrNull { it.cloudId == ask.taf } ?: tafs.firstOrNull { it.name.equals(ask.taf, ignoreCase = true) }
    if (taf == null) {
      fail(Words.Version.coachUnknownTaf)
      return null
    }
    loadVersions(taf.id)
    val version = _state.value.versions[taf.id]?.firstOrNull { it.n == ask.n }
    if (version == null) {
      fail(Words.Version.noSuch(taf = taf.name, n = ask.n.toString()))
      return null
    }
    if (version.live) {
      // Live already: approving only tells Coach so.
      answer(call, Answer.ApproveOnce, installed = true)
      return null
    }
    val sw = prepareSwitch(version, taf.id, stopBlocking = true) ?: return null
    return CoachInstall(call, taf.id, version, hasCard = sw.draft != null)
  }

  /** The one app event an install carries: its stop on the dial, its connection, the account it's heard on, and its filters. */
  internal class CarriedEvent(val trigger: String, val grant: String, val account: String, val event: String, val config: kotlinx.serialization.json.JsonObject)

  /**
   * The app event version [n] can carry at install, read from that version's dial as tafs cloud serves it: the one app event still
   * waiting for its yes, heard through this taf's own connection, with the account planque names for it. Null (the install goes as
   * before, and the event asks on its own card) when there's none or more than one, when its connection isn't this taf's or has
   * no account, when this phone can't sign planque's half, or when the dial can't be read.
   */
  internal suspend fun eventToCarry(tafId: String, cloudId: String, n: Int): CarriedEvent? {
    val s = _state.value
    if (s.mode != Mode.kiff || !s.sessionHasKey || !s.planqueReady) return null
    val dial = try {
      cloud.knob(cloudId, n)
    } catch (e: CancellationException) {
      throw e
    } catch (_: Exception) {
      return null
    }
    val item = dial.wakes.filter { it.kind == "app_event" && it.approval?.needed == true }.singleOrNull() ?: return null
    val approval = item.approval ?: return null
    if (!Regex("^trg_event_[1-9][0-9]{0,3}$").matches(item.id) || approval.event.isBlank()) return null
    // Only an event this version brings or changes is carried: one the live version already wakes on, the same through the same
    // connection with the same filters, is a line the change's card needn't draw, and a fingerprint never signs what its card
    // didn't show. That one keeps its own card. The live dial unread: nothing is carried.
    val live = try {
      cloud.knob(cloudId)
    } catch (e: CancellationException) {
      throw e
    } catch (_: Exception) {
      return null
    }
    val unchanged = live.wakes.any { w ->
      val a = w.approval
      w.kind == "app_event" && a != null && a.grant == approval.grant && a.event == approval.event &&
        bot.tafs.app.kiff.Jcs.canonical(a.config) == bot.tafs.app.kiff.Jcs.canonical(approval.config)
    }
    if (unchanged) return null
    val grant = _state.value.grants.firstOrNull { it.id == approval.grant && it.connected && it.request.agent == tafId } ?: return null
    val account = grant.account?.takeIf { it.isNotBlank() } ?: return null
    return CarriedEvent(item.id, approval.grant, account, approval.event, approval.config)
  }

  /**
   * Makes version [n] live carrying [carried]: the install (`kiff.request.v1`) and planque's subscribe (`planque.request.v1`), each
   * built here with one `signed_at`, both hashes signed once by the approval key behind its fingerprint (`kiff.requests.v1`), as a
   * connection's tools and its Card are. tafs cloud checks the pair before anything is made and forwards the subscription as signed;
   * its read proof, under the same confirmation, lets it check the connection is this taf's own. Backed out, nothing is sent.
   */
  private suspend fun liveWithEvent(cloudId: String, n: Int, check: bot.tafs.app.kiff.CheckMoved?, tenant: String, carried: CarriedEvent, reason: String): bot.tafs.app.kiff.LiveAnswer {
    planque.tenant = tenant
    planque.deviceLoader = { kiff.thisDeviceId() }
    kiff.tenant = tenant
    val subscribe = planque.subscribeEventBody(carried.account, carried.event, carried.config)
    val body = cloud.liveBody(check, bot.tafs.app.kiff.TafsCloud.InstallEvent(carried.trigger, carried.grant, subscribe))
    val path = cloud.livePath(cloudId, n)
    var signedAt = ""
    var installHash = ""
    var subscribeHash = ""
    val signature = signer.signCritical(reason) {
      signedAt = kiff.nextSignedAt()
      installHash = KiffClient.messageHash(KiffClient.requestMessage(tenant, "POST", path, body, signedAt))
      subscribeHash = KiffClient.messageHash(planque.subscribeEventMessage(carried.grant, subscribe, signedAt))
      KiffClient.requestsMessage(tenant, signedAt, installHash, subscribeHash)
    }
    val headers = mapOf(
      "KIFF-Device-Signature" to "t=$signedAt,v3=$signature,with=sha256:$subscribeHash",
      "Planque-Subscribe-Signature" to planque.togetherSignature(signedAt, signature, with = installHash),
      "Planque-Device-Signature" to planque.grantsReadProof { signer.signConfirmed(it) },
    )
    return cloud.makeLiveTogether(cloudId, n, body, headers)
  }

  private suspend fun install(
    version: Version,
    tafId: String,
    name: String,
    cloudId: String,
    tenant: String,
    shownDraft: String?,
    stopBlocking: Boolean = false,
    held: HeldInstall? = null,
  ): Boolean {
    val generation = accountGeneration
    versionError(tafId, null)
    kiff.tenant = tenant

    // Begun before any Card changes, with the draft tafs cloud prepared: from here nothing of the taf runs. Again for
    // a switch under way is the same switch.
    val begun = try {
      cloud.beginSwitch(cloudId, version.n, stopBlocking = stopBlocking)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) versionError(tafId, Words.Version.cantGoLive(n = version.n.toString(), why = ErrorWords.of(e)))
      return false
    }
    if (generation != accountGeneration) return false
    val sw = begun.switching
    _state.update { it.copy(switches = it.switches + (tafId to sw)) }
    switchStopped(tafId, begun)
    noteMovedCheck(tafId, version.n, begun)

    var draft: AgentDraft? = null
    // Installed on a plain tap, as tafs cloud's `change` allows: nothing signed unless tafs cloud asks for it at `…/live`.
    var tapped = false
    if (sw.draft != null) {
      // Nothing shown, nothing signed.
      if (shownDraft == null) return false
      if (!_state.value.sessionHasKey) return dropSwitch(tafId, Words.SignIn.againToSignDevice(bot.tafs.app.model.ThisDevice.word))
      if (_state.value.approvalKeyLost) return dropSwitch(tafId, KiffClient.APPROVAL_KEY_LOST)
      draft = try {
        kiff.draft(sw.draft)
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        if (generation == accountGeneration) versionError(tafId, Words.Version.cardNotRead(why = ErrorWords.of(e)))
        return false
      }
    }
    if (generation != accountGeneration) return false

    // The Card changed since it was shown: the new one goes on screen, the switch is dropped, and the owner reads it
    // again before any confirmation.
    if (draft != null && draft.version != shownDraft && !draft.confirmed && draft.status != "claimed") {
      _state.update { it.copy(changedVersionCards = it.changedVersionCards + (tafId to draft)) }
      cancelSwitch(tafId)
      versionError(tafId, VersionWords.OUT_OF_DATE_CARD)
      return false
    }
    // A claimed draft is later than confirmed, its Cards issued all the same.
    if (draft != null && !draft.confirmed && draft.status != "claimed") {
      // Coach's held install goes with the Card's confirm, so the one fingerprint approves both, and the prompt says so.
      val hold = held?.let { holdAnswered(it.call) }
      try {
        confirmGrant("tafs.cards.v1|$tenant|${draft.id}|${draft.version}", if (hold != null) Words.Version.Prompt.useWithCardCoach(n = version.n.toString(), taf = name) else Words.Version.Prompt.useWithCard(n = version.n.toString(), taf = name))
        if (generation != accountGeneration) return false
        val signer = signer
        kiff.setupSigner = { signer.signConfirmed(it) }
        if (hold == null) {
          kiff.confirmDraft(draft.id, draft.version)
        } else {
          held.approvedWithCard = kiff.confirmDraft(draft.id, draft.version, hold).approvedHold(hold.id)
        }
        keepKiffAlerts()
      } catch (e: SignerException) {
        // The owner backed out before the Card changed: the taf runs again as it was.
        if (generation == accountGeneration) {
          cancelSwitch(tafId)
          notSigned(e, "").takeIf { it.isNotEmpty() }?.let { versionError(tafId, it) }
        }
        return false
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        if (generation != accountGeneration) return false
        if (e is KiffError.Server && e.status == 409 && e.reason == "card_revised") {
          // A Card moved on since it was drafted (KIFF's reason): drafted again, it is read again.
          _state.update { it.copy(staleVersionCards = it.staleVersionCards + (tafId to version.n)) }
          versionError(tafId, Words.Version.cardOutOfDate(n = version.n.toString()))
        } else {
          versionError(tafId, Words.Version.installUnconfirmed(n = version.n.toString(), why = ErrorWords.of(e)))
        }
        return false
      }
      // Coach's tools are never given inside another confirmation: still to give, their own step is asked.
      if (_state.value.coachTools?.toGive == true) _state.update { it.copy(coachToolsAsked = true) }
    } else if (held != null && !held.foundHere && holdAnswered(held.call) != null) {
      // Coach's install with no Card: approving Coach's held call is signed now, before the version goes live, and sent once
      // it is. Making the version live is signed on its own below, as every install with no Card draft is: the approval key
      // signs one message per fingerprint, so this path asks twice. Nothing goes live unless the owner gave both.
      try {
        held.signed = signAnswer(held.call, Answer.ApproveOnce, Words.Version.Prompt.useCoach(n = version.n.toString(), taf = name), confirmed = false)
      } catch (e: SignerException) {
        if (generation == accountGeneration) {
          cancelSwitch(tafId)
          notSigned(e, "").takeIf { it.isNotEmpty() }?.let { versionError(tafId, it) }
        }
        return false
      }
    } else if (begun.change?.installsOnTap == true && !_state.value.approvalKeyLost) {
      // tafs cloud says a plain tap installs it (docs/api.md, the switch's `change`): it widens nothing, and the Cards in force
      // hold every write. What it changes is shown first, with Install and Cancel, and no fingerprint. tafs cloud works it out
      // again at `…/live` and refuses the unsigned install if it no longer holds (below). As iOS's `installsOnTap`. A session
      // with no approval key here (view-only, or its key lost) never installs on a tap: it takes the signed path below, as before.
      if (!askTapInstall(version.n, begun.change!!, version.note)) {
        if (generation == accountGeneration) cancelSwitch(tafId)
        return false
      }
      tapped = true
    } else if (sw.draft != null) {
      // A Card KIFF has confirmed already: nothing to confirm again, only the owner's presence.
      try {
        signer.sign("tafs.version.v1|$tenant|$cloudId|${version.n}".toByteArray(), Words.Version.Prompt.use(n = version.n.toString(), taf = name))
      } catch (_: SignerException) {
        // Backed out: the switch it began is dropped, and the taf runs again as it was.
        if (generation == accountGeneration) cancelSwitch(tafId)
        return false
      }
    }
    // No Card draft, Coach's install included: the install is the phone's signed act, the approval key over the request itself
    // (docs/api.md, `…/live`), as a removal is signed, and as iOS signs it. Backed out, nothing is sent.
    val signsLive = sw.draft == null && !tapped
    if (generation != accountGeneration) return false
    // The one app event the version wakes on, still waiting for its yes, goes with the install under the same fingerprint
    // (docs/doors.md, "An app event at install"), so its card asks nothing more. None, or more than one: as before.
    val carried = if (signsLive) eventToCarry(tafId, cloudId, version.n) else null
    if (generation != accountGeneration) return false
    val plainLive: suspend () -> bot.tafs.app.kiff.LiveAnswer = {
      cloud.makeLiveSigned(cloudId, version.n, _state.value.movedCheck(tafId, version.n), tenant) { built ->
        signer.signCritical(Words.Version.Prompt.use(n = version.n.toString(), taf = name)) { built() }
      }
    }
    val signedLive: suspend () -> bot.tafs.app.kiff.LiveAnswer = {
      if (carried == null) plainLive()
      else try {
        liveWithEvent(cloudId, version.n, _state.value.movedCheck(tafId, version.n), tenant, carried, Words.Version.Prompt.use(n = version.n.toString(), taf = name))
      } catch (e: CloudError) {
        // tafs cloud refuses the whole install when the pair doesn't hold (`event_…`, `one_pair_per_install`): nothing was made, so
        // the install is asked once more on its own, and the event waits on its own card, as before. Any other refusal says so below.
        if (!(e.status == 400 || e.status == 409) || e.code?.let { it.startsWith("event_") || it == "one_pair_per_install" } != true || generation != accountGeneration) throw e
        plainLive()
      }
    }
    val live = try {
      if (signsLive) signedLive()
      else try {
        cloud.makeLive(cloudId, version.n, _state.value.movedCheck(tafId, version.n))
      } catch (e: CloudError) {
        // An install sent unsigned that tafs cloud refuses for its signature (403 `signature_required`): a tap whose change
        // moved between the switch and the install (a Card revoked meanwhile, say), or a switch whose Card was confirmed already
        // where tafs cloud's `…/live` finds no Card to go by. The approval key is asked once and the install sent once more,
        // signed; backed out, nothing more is sent. Never sent again unsigned, and any other refusal says so below.
        if (e.status != 403 || e.code != "signature_required" || generation != accountGeneration) throw e
        signedLive()
      }
    } catch (e: SignerException) {
      // Backed out: the switch it began is dropped, and the taf runs again as it was.
      if (generation == accountGeneration) cancelSwitch(tafId)
      return false
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) {
        versionError(
          tafId,
          if (sw.draft == null) Words.Version.notLive(n = version.n.toString(), why = ErrorWords.of(e))
          else Words.Version.installUnfinished(n = version.n.toString(), why = ErrorWords.of(e)),
        )
      }
      return false
    }
    if (generation != accountGeneration) return false
    _state.update { it.copy(movedChecks = it.movedChecks - tafId) }
    noteCheckNotMoved(tafId, version.n, live.notMoved)
    loadVersions(tafId)
    // Every install changes what the taf is: a version with a Card of its own issued it (the taf's page reads its Cards again,
    // or it shows the old limits), and any version can change when it runs. So the account is read again, and Home shows the
    // new version's next run and state at once, never the old one until the app is reopened.
    if (generation == accountGeneration) refresh()
    return generation == accountGeneration
  }

  /** Keeps tafs cloud's `check_not_moved` for the version that went live, or forgets any earlier one when the answer has none. */
  private fun noteCheckNotMoved(tafId: String, n: Int, notMoved: bot.tafs.app.kiff.CheckNotMoved?) {
    _state.update { if (notMoved != null) it.copy(checksNotMoved = it.checksNotMoved + (tafId to (n to notMoved))) else it.copy(checksNotMoved = it.checksNotMoved - tafId) }
  }

  /**
   * Move the check (`check_not_moved`'s button): the same read sent back to the live version, which runs only the move and
   * switches nothing. tafs cloud answers whether it moved; `check_not_moved` again keeps the button; 409 `check_changed`
   * (what it would read changed since it was shown) drops it, says tafs cloud's words, and the versions are read again.
   * True when nothing is left to move.
   */
  suspend fun moveCheck(tafId: String): Boolean {
    if (_state.value.mode != Mode.kiff) return false
    val (n, pending) = _state.value.checkNotMoved(tafId) ?: return false
    val cloudId = _state.value.taf(tafId)?.cloudId ?: return false
    val generation = accountGeneration
    _state.update { it.copy(versionErrors = it.versionErrors - tafId) }
    val answer = try {
      cloud.retryCheckMove(cloudId, n, pending)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation != accountGeneration) return false
      val cloudError = e as? bot.tafs.app.kiff.CloudError
      // check_changed (409): what it would read changed since it was shown; the button goes, and the versions are read again.
      if (cloudError?.status == 409) {
        _state.update { it.copy(checksNotMoved = it.checksNotMoved - tafId) }
        loadVersions(tafId)
        if (generation != accountGeneration) return false
      }
      // Said after any read of the versions, which clears what was said before.
      versionError(tafId, cloudError?.words ?: Words.Version.notLive(n = n.toString(), why = ErrorWords.of(e)))
      return false
    }
    if (generation != accountGeneration) return false
    noteCheckNotMoved(tafId, n, answer.notMoved)
    loadVersions(tafId)
    return _state.value.checkNotMoved(tafId) == null
  }

  /**
   * Keeps where the version's check moves, from tafs cloud's switch answer. An answer without it keeps what an earlier one said
   * for the same version (a switch asked again answers the switch alone); another version's is dropped. tafs cloud compares
   * what's carried back before it moves anything, so a kept one that went stale is refused there, never applied.
   */
  private fun noteMovedCheck(tafId: String, n: Int, begun: bot.tafs.app.kiff.SwitchResponse) {
    val moved = begun.checkMoved
    _state.update {
      when {
        moved != null -> it.copy(movedChecks = it.movedChecks + (tafId to (n to moved)))
        it.movedChecks[tafId]?.first != n -> it.copy(movedChecks = it.movedChecks - tafId)
        else -> it
      }
    }
  }

  /** A switch that can't go on from this phone is dropped, so the taf runs again as it was; says why. */
  private suspend fun dropSwitch(tafId: String, words: String): Boolean {
    cancelSwitch(tafId)
    versionError(tafId, words)
    return false
  }

  /**
   * Drops a taf's switch under way, while its Card isn't confirmed: the live version stays and the taf runs again.
   * Once its Card is confirmed, tafs cloud ends the switch instead. Either way the versions are read again.
   */
  /** The owner's answer to the tap install on screen, while it waits. */
  private var tapAnswer: CompletableDeferred<Boolean>? = null

  private val _tapInstall = MutableStateFlow<TapInstallAsk?>(null)

  /**
   * A version a plain tap installs, waiting on the owner's Install or Cancel ([askTapInstall]); none while nothing asks. Its own
   * flow, beside [state]: [AppState]'s constructor is at the JVM's limit on parameters.
   */
  val tapInstall: StateFlow<TapInstallAsk?> = _tapInstall.asStateFlow()

  /**
   * Shows what a tap-installed version changes ([TapInstallAsk]) and waits for Install (true) or Cancel (false), as iOS's
   * `askTapInstall`. A new one answers the one before it with Cancel.
   */
  internal suspend fun askTapInstall(n: Int, change: bot.tafs.app.kiff.VersionChange, note: String?): Boolean {
    answerTapInstall(false)
    val answer = CompletableDeferred<Boolean>()
    tapAnswer = answer
    _tapInstall.value = TapInstallAsk(n, tapLine(change), note?.takeIf { it.isNotBlank() })
    return try {
      answer.await()
    } finally {
      if (tapAnswer === answer) {
        tapAnswer = null
        _tapInstall.value = null
      }
    }
  }

  /** What a tap-installed version changes, in the owner's words: only how the taf is told to work, or a Card that allows nothing new. */
  internal fun tapLine(change: bot.tafs.app.kiff.VersionChange): String =
    if (change.kind == "narrow") Words.Version.tapNarrow else Words.Version.tapWords

  /** The owner's answer to the tap install on screen; nothing when none is. */
  fun answerTapInstall(ok: Boolean) {
    val asked = tapAnswer ?: return
    tapAnswer = null
    _tapInstall.value = null
    asked.complete(ok)
  }

  suspend fun cancelSwitch(tafId: String) {
    val cloudId = _state.value.taf(tafId)?.cloudId
    if (_state.value.mode != Mode.kiff || cloudId == null) return
    val generation = accountGeneration
    // Cancelled, the switch's word on the check goes with it: a new switch says it again.
    _state.update { it.copy(movedChecks = it.movedChecks - tafId) }
    val words = try {
      cloud.cancelSwitch(cloudId).words?.takeIf { it.isNotBlank() }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation != accountGeneration) return
      versionError(tafId, Words.Version.switchNotCancelled(why = ErrorWords.of(e)))
      null
    }
    loadVersions(tafId)
    // Cancelled because the version couldn't go live (its Card was confirmed already, and stays): tafs cloud's words say why,
    // so Cancel never looks like it quietly did nothing. Set after the read, which clears the taf's version error once it loads.
    if (words != null && generation == accountGeneration) versionError(tafId, words)
  }

  // MARK: Doors (docs/doors.md)

  private fun doorsOf(tafId: String): TafDoors = _state.value.doors[tafId] ?: TafDoors()

  private fun updateDoors(tafId: String, change: (TafDoors) -> TafDoors) =
    _state.update { it.copy(doors = it.doors + (tafId to change(it.doors[tafId] ?: TafDoors()))) }

  /**
   * How many door changes each taf has had sent from this phone (a door added, changed or removed, a draft approved, a key made, a
   * knock answered): a read of its doors begun before one is older than the change's own answer, so it's dropped rather than
   * drawn over that answer, or over the refusal it says.
   */
  private val doorChanges = java.util.concurrent.ConcurrentHashMap<String, Int>()

  private fun doorChanged(tafId: String) { doorChanges.merge(tafId, 1, Int::plus) }

  /**
   * Reads a taf's doors and the knocks waiting, trying again quietly when a read fails (a device's first request after it
   * wakes often times out); only a read that keeps failing says so, in plain words. A read a change from this phone overtook is
   * dropped, its failure too ([doorChanges]).
   */
  suspend fun loadDoors(tafId: String) {
    val cloudId = _state.value.taf(tafId)?.cloudId
    if (_state.value.mode != Mode.kiff || cloudId == null) return
    val generation = accountGeneration
    val changes = doorChanges[tafId] ?: 0
    for (attempt in 0..DOORS_RETRY_MS.size) {
      try {
        val read = cloud.doors(cloudId)
        if (generation != accountGeneration) return
        // A change sent since this read began: its answer is newer than this read. Drop the read; nothing is wiped.
        if ((doorChanges[tafId] ?: 0) != changes) return
        // The mail threads beside them: a read that fails leaves the last list and says so, and the doors read stands on its own.
        // While cases are kept the doors read leaves out what a case covers, so a silent failure would hide those mails.
        var casesError: String? = null
        // A 404 is tafs cloud saying this person has no cases here, as Windows and Linux read it: no cases, and nothing to say.
        val cases = try { cloud.cases(cloudId).cases } catch (e: CancellationException) { throw e } catch (e: bot.tafs.app.kiff.CloudError) {
          if (e.status == 404) emptyList() else { casesError = ErrorWords.of(e); null }
        } catch (e: Exception) { casesError = ErrorWords.of(e); null }
        if (generation != accountGeneration || (doorChanges[tafId] ?: 0) != changes) return
        // What the threads drew covers its items; a failed read keeps the last list on screen but covers nothing, so nothing hides.
        val covered = cases?.map { it.id }?.toSet() ?: emptySet()
        // A Card step offered here is checked against KIFF's own preview of its exact bytes before it's drawn (SignCheck).
        listOfNotNull(read.sendConnect?.card?.body, read.phoneConnect?.card?.body).forEach { checkStepDraft(it, tafId) }
        if (generation != accountGeneration) return
        updateDoors(tafId) { it.copy(doors = read.doors, apps = read.apps, knocks = read.knocks, replies = read.replies, unanswered = read.unanswered, cases = cases ?: it.cases, casesError = casesError, coveredCases = covered, sendConnect = read.sendConnect, phoneConnect = read.phoneConnect, loaded = true, error = null) }
        return
      } catch (e: CancellationException) {
        throw e
      } catch (_: Exception) {
        if (attempt >= DOORS_RETRY_MS.size) break
        delay(DOORS_RETRY_MS[attempt])
        if (generation != accountGeneration) return
      }
    }
    if (generation == accountGeneration && (doorChanges[tafId] ?: 0) == changes) updateDoors(tafId) { it.copy(error = Words.Door.notRead) }
  }

  /**
   * Gives a taf its door tools, or their Cards (`send_connect`, docs/doors.md, "Connecting them"), as tafs cloud reads them from
   * KIFF each time. The step is read again first: one that changed since it was drawn is drawn again and nothing is signed. Then
   * the phone holds it to the step's words (DoorSendCheck, vectors/door-send-connect.json): the batch only for this taf's two
   * tools in verify mode at this app's own tafs cloud, the Cards only as the step says (door_answer to exactly the door's paired
   * addresses, door_send holding every call). Anything looser is refused with nothing signed. The batch goes to KIFF's gateway
   * signed; the Cards' draft is submitted behind its own fingerprint. True once nothing's left to give.
   */
  suspend fun giveDoorTools(tafId: String): Boolean {
    val cloudId = _state.value.taf(tafId)?.cloudId ?: return false
    val tenant = kiffTenant ?: return false
    if (_state.value.mode != Mode.kiff) return false
    val generation = accountGeneration
    val shown = doorsOf(tafId).sendConnect ?: return false
    updateDoors(tafId) { it.copy(busy = true, sendError = null) }
    try {
      val read = cloud.doors(cloudId)
      if (generation != accountGeneration) return false
      read.sendConnect?.card?.let { checkStepDraft(it.body, tafId) }
      updateDoors(tafId) { it.copy(doors = read.doors, sendConnect = read.sendConnect) }
      val step = read.sendConnect ?: return true
      if (step.connect?.body != shown.connect?.body || step.card?.body != shown.card?.body) {
        updateDoors(tafId) { it.copy(sendError = VersionWords.OUT_OF_DATE_CARD) }
        return false
      }
      val ok = when {
        step.connect != null -> bot.tafs.app.kiff.DoorSendCheck.connectOk(step.connect.body, cloud.baseUrl, cloudId)
        // Shown = signed: only the exact bytes KIFF's own preview, asked by this phone, worded ([bot.tafs.app.kiff.SignCheck]).
        step.card != null -> stepDraftCheck(step.card.body).let { drawn -> drawn is bot.tafs.app.kiff.SignCheck.Out.Sign && checkStepDraft(step.card.body, tafId) == drawn }
        else -> false
      }
      if (!ok) {
        updateDoors(tafId) { it.copy(sendError = CoachWords.ASK_NOT_THIS_CARDS) }
        return false
      }
      val signer = signer
      kiff.tenant = tenant
      kiff.setupSigner = { signer.signConfirmed(it) }
      step.connect?.let { kiff.connectBatch(it.body) }
      step.card?.let {
        approvalReason = step.words.title
        kiff.submitDraftAsChecked(bot.tafs.app.kiff.Jcs.canonical(it.body).toByteArray())
      }
      if (generation != accountGeneration) return false
      val after = cloud.doors(cloudId)
      if (generation != accountGeneration) return false
      after.sendConnect?.card?.let { checkStepDraft(it.body, tafId) }
      if (generation != accountGeneration) return false
      updateDoors(tafId) { it.copy(doors = after.doors, sendConnect = after.sendConnect) }
      return after.sendConnect == null
    } catch (e: CancellationException) {
      throw e
    } catch (e: SignerException) {
      if (generation == accountGeneration) notSigned(e, "").takeIf { it.isNotEmpty() }?.let { w -> updateDoors(tafId) { it.copy(sendError = w) } }
      return false
    } catch (e: Exception) {
      if (generation == accountGeneration) updateDoors(tafId) { it.copy(sendError = ErrorWords.of(e)) }
      return false
    } finally {
      kiff.setupSigner = null
      if (generation == accountGeneration) updateDoors(tafId) { it.copy(busy = false) }
    }
  }

  /**
   * Gives the one step a taf's proposed phone line still needs (`phone_connect`, docs/doors.md, "A line proposed, signed and
   * claimed"), as tafs cloud reads it from KIFF each time. The step is read again first: one that changed since it was drawn is
   * drawn again and nothing is signed or sent. Then:
   * - **notice:** the person confirmed the callers' notice: `POST …/phone/notice`;
   * - **connect:** the account's two phone relay tools, held to the step's line first (PhoneConnectCheck,
   *   vectors/phone-connect.json), then signed to KIFF's gateway;
   * - **card:** the taf's phone Card, held to the line the same way and only as KIFF words it, then submitted behind its own
   *   fingerprint;
   * - **claim:** `POST …/phone/claim`, which starts the taf's claim. KIFF holds the line's month and asks the person for the
   *   claim itself in Needs you, as every call of that Card: the app draws no hold of its own.
   * Anything looser than the line is refused with nothing signed. The doors are read again after, which draws the next step.
   */
  suspend fun givePhoneStep(tafId: String): Boolean {
    val cloudId = _state.value.taf(tafId)?.cloudId ?: return false
    val tenant = kiffTenant ?: return false
    if (_state.value.mode != Mode.kiff) return false
    val generation = accountGeneration
    val shown = doorsOf(tafId).phoneConnect ?: return false
    updateDoors(tafId) { it.copy(busy = true, phoneError = null) }
    try {
      val read = cloud.doors(cloudId)
      if (generation != accountGeneration) return false
      read.phoneConnect?.card?.let { checkStepDraft(it.body, tafId) }
      updateDoors(tafId) { it.copy(doors = read.doors, phoneConnect = read.phoneConnect) }
      val step = read.phoneConnect ?: return true
      if (step != shown) {
        updateDoors(tafId) { it.copy(phoneError = VersionWords.OUT_OF_DATE_CARD) }
        return false
      }
      val ok = when {
        !step.notice.isNullOrBlank() || step.claim -> true
        step.connect != null -> bot.tafs.app.kiff.PhoneConnectCheck.connectOk(step.connect.body, cloud.baseUrl)
        step.card != null -> stepDraftCheck(step.card.body).let { drawn -> drawn is bot.tafs.app.kiff.SignCheck.Out.Sign && checkStepDraft(step.card.body, tafId) == drawn }
        else -> false
      }
      if (!ok) {
        updateDoors(tafId) { it.copy(phoneError = CoachWords.ASK_NOT_THIS_CARDS) }
        return false
      }
      when {
        !step.notice.isNullOrBlank() -> cloud.phoneNotice(cloudId)
        step.claim -> cloud.phoneClaim(cloudId)
        else -> {
          val signer = signer
          kiff.tenant = tenant
          kiff.setupSigner = { signer.signConfirmed(it) }
          step.connect?.let { kiff.connectBatch(it.body) }
          step.card?.let {
            approvalReason = step.words.title
            kiff.submitDraftAsChecked(bot.tafs.app.kiff.Jcs.canonical(it.body).toByteArray())
          }
        }
      }
      if (generation != accountGeneration) return false
      val after = cloud.doors(cloudId)
      if (generation != accountGeneration) return false
      after.phoneConnect?.card?.let { checkStepDraft(it.body, tafId) }
      if (generation != accountGeneration) return false
      updateDoors(tafId) { it.copy(doors = after.doors, phoneConnect = after.phoneConnect) }
      return true
    } catch (e: CancellationException) {
      throw e
    } catch (e: SignerException) {
      if (generation == accountGeneration) notSigned(e, "").takeIf { it.isNotEmpty() }?.let { w -> updateDoors(tafId) { it.copy(phoneError = w) } }
      return false
    } catch (e: Exception) {
      if (generation == accountGeneration) updateDoors(tafId) { it.copy(phoneError = ErrorWords.of(e)) }
      return false
    } finally {
      kiff.setupSigner = null
      if (generation == accountGeneration) updateDoors(tafId) { it.copy(busy = false) }
    }
  }

  /** A change on tafs cloud that answers with the door: it replaces the one shown. */
  private suspend fun doorWork(tafId: String, change: suspend (cloudId: String) -> Door?): Door? {
    val cloudId = _state.value.taf(tafId)?.cloudId
    if (_state.value.mode != Mode.kiff || cloudId == null) return null
    val generation = accountGeneration
    doorChanged(tafId)
    updateDoors(tafId) { it.copy(busy = true) }
    var changed = false
    return try {
      val door = change(cloudId)
      if (generation == accountGeneration && door != null) {
        updateDoors(tafId) { d -> d.copy(doors = if (d.doors.any { it.id == door.id }) d.doors.map { if (it.id == door.id) door else it } else d.doors + door, error = null) }
      }
      changed = true
      door
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) updateDoors(tafId) { it.copy(error = ErrorWords.of(e)) }
      null
    } finally {
      if (generation == accountGeneration) updateDoors(tafId) { it.copy(busy = false) }
      if (changed) doorsMoved(tafId, generation)
    }
  }

  /**
   * A door made, changed or removed changes what starts the taf, and tafs cloud's words for it: Setup's "Starts when" (its dial)
   * and the taf's line on Home ("Works from its doors and its chat"). Both are read again, so neither shows a door that's gone
   * (the doors proof, 21 Nov) or misses one just approved (the supplier proof, 3 Dec). The dial only where it was read; loadKnob
   * keeps it on a failed read, and so does the list's own refresh.
   */
  private suspend fun doorsMoved(tafId: String, generation: Int) {
    if (generation != accountGeneration) return
    if (_state.value.knobs.containsKey(tafId)) loadKnob(tafId)
    if (generation == accountGeneration) refresh()
  }

  /** Turns a door on: email at once. WhatsApp's signup runs in a browser the app doesn't open here yet. */
  suspend fun addDoor(tafId: String, app: DoorApp): Door? {
    if (app.kind == "whatsapp") {
      updateDoors(tafId) { it.copy(error = Words.Door.whatsappAndroid) }
      return null
    }
    return doorWork(tafId) { cloud.addDoor(it, app.id) }
  }

  suspend fun setDoorOpen(tafId: String, door: Door, open: Boolean) {
    // An `api` door opens again only signed ([reopenApiDoor]): pausing it is always safe.
    if (door.kind == "api" && open) return
    doorWork(tafId) { cloud.setDoorOpen(it, door.id, open) }
  }

  /**
   * The email door's answer settings (docs/doors.md): "answers anyone whose address is proven" (`proven_senders`) and "replies go by
   * themselves" (`replies: auto`). Turning either on lets the taf write to someone outside with no one reading first, so it's signed
   * over the exact request behind its own fingerprint, in [reason]'s words (tafs cloud's); turning them off is a tap. Only on an
   * email door that can prove who writes; tafs cloud decides the rest and answers with the door as it now is.
   */
  suspend fun setDoorAnswers(tafId: String, door: Door, replies: String? = null, provenSenders: Boolean? = null, reason: String) {
    val cloudId = _state.value.taf(tafId)?.cloudId
    if (_state.value.mode != Mode.kiff || cloudId == null || door.kind != "email" || door.proof != "proven") return
    if (replies == null && provenSenders == null) return
    val path = cloud.doorPath(cloudId, door.id)
    val body = bot.tafs.app.kiff.doorAnswersBody(replies, provenSenders)
    val signature = if (bot.tafs.app.kiff.doorAnswersWidens(replies, provenSenders)) signDoor(tafId, "PATCH", path, body, reason) ?: return else null
    doorWork(tafId) { cloud.setDoorAnswers(path, body, signature) }
  }

  /**
   * A phone door's own greeting (docs/doors.md): what every caller hears first, so setting it is signed over the exact request
   * behind its own fingerprint, in [reason]'s words (tafs cloud's); a closed prompt sends nothing. tafs cloud answers with the
   * door as it now is, or refuses in its words, and the greeting shown stays as it was.
   */
  suspend fun setDoorGreeting(tafId: String, door: Door, opening: String, language: String, reason: String) {
    val cloudId = _state.value.taf(tafId)?.cloudId
    if (_state.value.mode != Mode.kiff || cloudId == null || door.kind != "phone") return
    val path = cloud.doorPath(cloudId, door.id)
    val body = bot.tafs.app.kiff.doorGreetingBody(opening.trim(), language)
    val signature = signDoor(tafId, "PATCH", path, body, reason) ?: return
    doorWork(tafId) { cloud.setDoorGreeting(path, body, signature) }
  }

  /** Clearing it: the line's own greeting again, a tap, never signed. */
  suspend fun clearDoorGreeting(tafId: String, door: Door) {
    val cloudId = _state.value.taf(tafId)?.cloudId
    if (_state.value.mode != Mode.kiff || cloudId == null || door.kind != "phone") return
    val path = cloud.doorPath(cloudId, door.id)
    doorWork(tafId) { cloud.setDoorGreeting(path, bot.tafs.app.kiff.GREETING_CLEAR_BODY, null) }
  }

  // MARK: A door "From another application" (`api`, docs/doors.md): New key, Revoke, open again and Remove, each signed

  /** The fingerprint over the exact request, as a taf's removal is signed; null where it wasn't given (the door says why). */
  private suspend fun signDoor(tafId: String, method: String, path: String, body: ByteArray, reason: String): String? {
    val tenant = kiffTenant ?: return null
    return try {
      cloud.doorSignature(tenant, method, path, body) { built -> signer.signCritical(reason) { built() } }
    } catch (e: SignerException) {
      updateDoors(tafId) { it.copy(error = if (e is bot.tafs.app.signing.PromptClosed) null else e.message) }
      null
    }
  }

  /** Coach's drafted door for a taf tafs cloud runs, by its tafs cloud id: read to be drawn, never from Coach's words. */
  suspend fun doorDraft(cloudTaf: String, draftId: String): DoorDraft? {
    if (_state.value.mode != Mode.kiff) return null
    return cloud.doorDraft(cloudTaf, draftId)
  }

  /**
   * Approves Coach's drafted door, signed over exactly the draft's `body` (the fingerprint, the approval key): the door opens with
   * its first key, which the card shows once. Null when the person closed the fingerprint, or isn't the taf's manager: nothing sent.
   */
  suspend fun approveDoorDraft(cloudTaf: String, draft: DoorDraft, reason: String): AddedApiDoor? {
    val taf = _state.value.tafs.firstOrNull { it.cloudId == cloudTaf } ?: return null
    if (_state.value.mode != Mode.kiff || !_state.value.manages(taf.id)) return null
    val path = cloud.doorsPath(cloudTaf)
    val signature = signDoor(taf.id, "POST", path, draft.body, reason) ?: return null
    val generation = accountGeneration
    doorChanged(taf.id)
    val added = cloud.approveDoorDraft(cloudTaf, draft, signature)
    loadDoors(taf.id)
    doorsMoved(taf.id, generation)
    return added
  }

  /** New key, named by the owner: the key comes back once, held in [TafDoors.issued] until its screen closes. */
  suspend fun newApiKey(tafId: String, door: Door, name: String, reason: String): bot.tafs.app.kiff.IssuedKey? {
    val cloudId = _state.value.taf(tafId)?.cloudId
    if (_state.value.mode != Mode.kiff || cloudId == null || door.kind != "api" || name.isBlank()) return null
    val body = bot.tafs.app.kiff.newApiKeyBody(name.trim())
    val path = cloud.doorKeysPath(cloudId, door.id)
    val signature = signDoor(tafId, "POST", path, body, reason) ?: return null
    val generation = accountGeneration
    doorChanged(tafId)
    updateDoors(tafId) { it.copy(busy = true) }
    return try {
      val key = cloud.newApiKey(path, body, signature)
      if (generation == accountGeneration) updateDoors(tafId) { it.copy(issued = key, error = null) }
      loadDoors(tafId)
      key
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) updateDoors(tafId) { it.copy(error = ErrorWords.of(e)) }
      null
    } finally {
      if (generation == accountGeneration) updateDoors(tafId) { it.copy(busy = false) }
    }
  }

  /** The key's screen closed: nothing of the key is kept. */
  /** Where an `api` door's caller sends requests (as iOS's `endpoint`). */
  fun apiEndpoint(door: bot.tafs.app.kiff.Door): String = endpointOn(cloud.baseUrl, door.address)

  fun apiKeyShown(tafId: String) {
    updateDoors(tafId) { it.copy(issued = null) }
  }

  suspend fun revokeApiKey(tafId: String, door: Door, key: bot.tafs.app.kiff.DoorKey, reason: String) {
    val cloudId = _state.value.taf(tafId)?.cloudId
    if (_state.value.mode != Mode.kiff || cloudId == null || door.kind != "api") return
    val path = cloud.doorKeyPath(cloudId, door.id, key.id)
    val signature = signDoor(tafId, "DELETE", path, ByteArray(0), reason) ?: return
    doorWork(tafId) {
      cloud.revokeApiKey(path, signature)
      updateDoors(tafId) { d -> d.copy(doors = d.doors.map { if (it.id == door.id) it.copy(keys = it.keys.filterNot { k -> k.id == key.id }) else it }) }
      null
    }
  }

  suspend fun reopenApiDoor(tafId: String, door: Door, reason: String) {
    val cloudId = _state.value.taf(tafId)?.cloudId
    if (_state.value.mode != Mode.kiff || cloudId == null || door.kind != "api") return
    val path = cloud.doorPath(cloudId, door.id)
    val signature = signDoor(tafId, "PATCH", path, bot.tafs.app.kiff.REOPEN_BODY, reason) ?: return
    doorWork(tafId) { cloud.reopenApiDoor(path, signature) }
  }

  suspend fun removeApiDoor(tafId: String, door: Door, reason: String) {
    val cloudId = _state.value.taf(tafId)?.cloudId
    if (_state.value.mode != Mode.kiff || cloudId == null || door.kind != "api") return
    val path = cloud.doorPath(cloudId, door.id)
    val signature = signDoor(tafId, "DELETE", path, ByteArray(0), reason) ?: return
    doorWork(tafId) {
      cloud.removeApiDoor(path, signature)
      updateDoors(tafId) { d -> d.copy(doors = d.doors.filterNot { it.id == door.id }) }
      null
    }
  }

  suspend fun removeDoor(tafId: String, door: Door) {
    // An `api` door is never removed unsigned: it goes through [removeApiDoor].
    if (door.kind == "api") return
    // A door with planque's subscription (a Slack channel's, or a bot's): it goes first (a signed delete), then the door, so nothing listens for a door that's gone.
    if (door.grant != null && door.trigger != null) {
      val tenant = kiffTenant ?: return
      val account = _state.value.grants.firstOrNull { it.id == door.grant }?.account
      if (account != null) {
        planque.tenant = tenant
        planque.deviceLoader = { kiff.thisDeviceId() }
        val signer = signer
        try {
          planque.signer = { signer.signConfirmed(it) }
          planque.unsubscribe(door.grant, door.trigger, account)
        } catch (e: CancellationException) {
          throw e
        } catch (e: Exception) {
          updateDoors(tafId) { it.copy(error = if (door.kind == "slack") Words.Door.slackStillListens(why = ErrorWords.of(e)) else Words.Door.botStillListens(why = ErrorWords.of(e))) }
          return
        } finally {
          planque.signer = null
        }
      }
    }
    doorWork(tafId) { cloudId ->
      cloud.removeDoor(cloudId, door.id)
      updateDoors(tafId) { d -> d.copy(doors = d.doors.filterNot { it.id == door.id }) }
      null
    }
  }

  /** Pairs a sender with a door: their messages give work from now on, within the Card. */
  suspend fun pairDoor(tafId: String, door: Door, sender: String, name: String) {
    val who = sender.trim()
    if (who.isEmpty()) return
    doorWork(tafId) { cloud.pair(it, door.id, who, name.trim()) }
  }

  suspend fun unpairDoor(tafId: String, door: Door, key: DoorKey) {
    doorWork(tafId) { cloud.unpair(it, door.id, key.id) }
  }

  /** The owner's answer to a knock. "do" starts the taf's run from their words. */
  /**
   * Sets the taf's newest held reply aside from Needs you: tafs cloud keeps it and sends nothing, and it leaves Needs you and the
   * door's light; it stays in the doors list. Home is read again, so the row goes as tafs cloud says. A failure leaves the row.
   */
  suspend fun setAsideHeldReply(tafId: String) {
    val taf = _state.value.taf(tafId) ?: return
    val cloudId = taf.cloudId
    val run = taf.heldReplyRun
    if (_state.value.mode != Mode.kiff || cloudId == null || run == null) return
    _setAsideErrors.update { it - tafId }
    try {
      cloud.setAsideHeldReply(cloudId, run)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      // Said under the row, in the person's words; the reply stays held.
      _setAsideErrors.update { it + (tafId to ErrorWords.of(e)) }
      return
    }
    refresh()
  }

  suspend fun answerKnock(tafId: String, knock: Knock, action: String, say: String? = null) {
    val cloudId = _state.value.taf(tafId)?.cloudId
    if (_state.value.mode != Mode.kiff || cloudId == null) return
    val generation = accountGeneration
    doorChanged(tafId)
    updateDoors(tafId) { it.copy(busy = true) }
    try {
      cloud.answerKnock(cloudId, knock.id, action, say)
      if (generation != accountGeneration) return
      // Pairing keeps the message waiting, with Do it and Ignore.
      if (action == "pair") loadDoors(tafId) else updateDoors(tafId) { d -> d.copy(knocks = d.knocks.filterNot { it.id == knock.id }) }
      updateDoors(tafId) { it.copy(error = null) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation != accountGeneration) return
      // In the app's words, as the chat says it, not tafs cloud's.
      val words = if (e is CloudError && e.status == 429) Words.Door.Knock.tooMany else Words.Door.Knock.notSent(why = ErrorWords.of(e))
      updateDoors(tafId) { it.copy(error = words) }
    } finally {
      if (generation == accountGeneration) updateDoors(tafId) { it.copy(busy = false) }
    }
  }

  /**
   * Sends a held reply (docs/doors.md): the approval key, behind the fingerprint, signs `POST` with the hash of the exact text the
   * owner read, and tafs cloud sends only that text, to its writer only. A reply that changed since (409 `reply_changed`) sends
   * nothing and is read again. False when nothing went.
   */
  suspend fun sendHeldReply(tafId: String, reply: bot.tafs.app.kiff.HeldReply): Boolean {
    val cloudId = _state.value.taf(tafId)?.cloudId
    if (_state.value.mode != Mode.kiff || cloudId == null || !_state.value.manages(tafId)) return false
    val words = reply.words?.takeIf { bot.tafs.app.kiff.KiffMapping.shows(it.prompt) } ?: return false
    // The fingerprint binds the text this phone drew: its own hash of it, which must be the one tafs cloud gave. If they differ,
    // what would go isn't what's shown, so nothing is asked or sent, and the reply is read again.
    val shown = bot.tafs.app.kiff.PlanqueClient.sha256Hex(reply.text.toByteArray(Charsets.UTF_8))
    if (shown != reply.textSha256) {
      loadDoors(tafId)
      updateDoors(tafId) { it.copy(error = words.changed.ifBlank { null }) }
      return false
    }
    val path = cloud.heldReplyPath(cloudId, reply.run)
    val body = cloud.sendReplyBody(shown)
    val signature = signDoor(tafId, "POST", path, body, words.prompt) ?: return false
    val generation = accountGeneration
    updateDoors(tafId) { it.copy(busy = true) }
    try {
      cloud.sendHeldReply(cloudId, reply.run, body, signature)
      if (generation != accountGeneration) return false
      updateDoors(tafId) { d -> d.copy(replies = d.replies.filterNot { it.run == reply.run }, error = null) }
      refresh()
      return true
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation != accountGeneration) return false
      val changed = e is CloudError && e.status == 409 && e.code == "reply_changed"
      // A reply that changed is read again first, so the owner reads what would go now; then why nothing went.
      if (changed) loadDoors(tafId)
      if (generation == accountGeneration) updateDoors(tafId) { it.copy(error = if (changed) words.changed.ifBlank { ErrorWords.of(e) } else ErrorWords.of(e)) }
      return false
    } finally {
      if (generation == accountGeneration) updateDoors(tafId) { it.copy(busy = false) }
    }
  }

  /** Opens one of the taf's mail threads, read whole from tafs cloud (docs/doors.md#cases). */
  suspend fun openCase(tafId: String, caseId: String) {
    val cloudId = _state.value.taf(tafId)?.cloudId
    if (_state.value.mode != Mode.kiff || cloudId == null) return
    val generation = accountGeneration
    try {
      val view = cloud.case(cloudId, caseId)
      if (generation == accountGeneration) updateDoors(tafId) { it.copy(openCase = view, error = null) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) updateDoors(tafId) { it.copy(error = ErrorWords.of(e)) }
    }
  }

  /** Back from a thread to the list. */
  fun closeCase(tafId: String) = updateDoors(tafId) { it.copy(openCase = null) }

  /**
   * Takes one of a case's actions, as tafs cloud offers it (docs/doors.md#cases). Send and Reply myself are signed with the approval
   * key, under tafs cloud's prompt words for them, over the exact bytes sent: Send carries this phone's own hash of the draft it drew
   * (nothing is signed when that isn't tafs cloud's), or the owner's edit and its hash; Reply myself the owner's words and theirs.
   * Edit and Connect an app never reach tafs cloud: they're the app's editor and Coach's add-app flow. Afterwards the thread and the
   * list are read again, so what's drawn is what tafs cloud says now; a refusal (the case moved on, the text changed) reads the case
   * again before saying why. True when tafs cloud took it.
   */
  suspend fun actOnCase(tafId: String, view: bot.tafs.app.kiff.CaseView, action: bot.tafs.app.kiff.CaseAction, text: String?): Boolean {
    val cloudId = _state.value.taf(tafId)?.cloudId
    if (_state.value.mode != Mode.kiff || cloudId == null || !_state.value.manages(tafId)) return false
    if (action.id == "edit" || action.id == "connect_app") return false
    val body = when (action.id) {
      "send" -> {
        val draft = view.proposal?.draft ?: return false
        // What would go isn't what's drawn: nothing is signed, and the case is read again.
        if (!bot.tafs.app.kiff.DoorCases.drawnAsServed(draft)) { openCase(tafId, view.id); return false }
        bot.tafs.app.kiff.DoorCases.sendBody(draft, text)
      }
      "reply_myself" -> {
        val own = text?.takeIf { it.isNotBlank() } ?: return false
        bot.tafs.app.kiff.DoorCases.body("reply_myself", text = own, textSha256 = bot.tafs.app.kiff.DoorCases.textSha256(own))
      }
      // The owner's words for the taf, as a knock's Do it carries them.
      "do_it" -> bot.tafs.app.kiff.DoorCases.body("do_it", say = text?.trim())
      else -> bot.tafs.app.kiff.DoorCases.body(action.id)
    }
    val signature = if (action.signs) {
      // Only under tafs cloud's words for the prompt: the app has none of its own for an outside mail.
      val prompt = action.prompt?.takeIf(bot.tafs.app.kiff.KiffMapping::shows) ?: return false
      signDoor(tafId, "POST", cloud.caseActionPath(cloudId, view.id), body, prompt) ?: return false
    } else null
    val generation = accountGeneration
    updateDoors(tafId) { it.copy(busy = true) }
    try {
      cloud.actOnCase(cloudId, view.id, body, signature)
      if (generation != accountGeneration) return false
      updateDoors(tafId) { it.copy(error = null) }
      openCase(tafId, view.id)
      loadDoors(tafId)
      return true
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation != accountGeneration) return false
      openCase(tafId, view.id)
      if (generation == accountGeneration) updateDoors(tafId) { it.copy(error = ErrorWords.of(e)) }
      return false
    } finally {
      if (generation == accountGeneration) updateDoors(tafId) { it.copy(busy = false) }
    }
  }

  /** Doesn't send a held reply: nothing goes, so nothing is signed. */
  suspend fun discardHeldReply(tafId: String, reply: bot.tafs.app.kiff.HeldReply): Boolean {
    val cloudId = _state.value.taf(tafId)?.cloudId
    if (_state.value.mode != Mode.kiff || cloudId == null || !_state.value.manages(tafId)) return false
    val generation = accountGeneration
    updateDoors(tafId) { it.copy(busy = true) }
    try {
      cloud.discardHeldReply(cloudId, reply.run)
      if (generation != accountGeneration) return false
      updateDoors(tafId) { d -> d.copy(replies = d.replies.filterNot { it.run == reply.run }, error = null) }
      refresh()
      return true
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) updateDoors(tafId) { it.copy(error = ErrorWords.of(e)) }
      return false
    } finally {
      if (generation == accountGeneration) updateDoors(tafId) { it.copy(busy = false) }
    }
  }

  /**
   * Answers a writer the taf couldn't answer in the owner's own words (docs/doors.md): the approval key, behind the fingerprint,
   * signs `POST` with [text] exactly as typed and this phone's hash of it, and tafs cloud sends only that text, to that writer
   * only. False when nothing went.
   */
  suspend fun answerUnanswered(tafId: String, writer: bot.tafs.app.kiff.Unanswered, text: String): Boolean {
    val cloudId = _state.value.taf(tafId)?.cloudId
    if (_state.value.mode != Mode.kiff || cloudId == null || !_state.value.manages(tafId)) return false
    val words = writer.words?.takeIf { bot.tafs.app.kiff.KiffMapping.shows(it.prompt) } ?: return false
    if (text.isBlank()) return false
    val path = cloud.heldReplyPath(cloudId, writer.run)
    val body = cloud.ownReplyBody(text, bot.tafs.app.kiff.PlanqueClient.sha256Hex(text.toByteArray(Charsets.UTF_8)))
    val signature = signDoor(tafId, "POST", path, body, words.prompt) ?: return false
    val generation = accountGeneration
    updateDoors(tafId) { it.copy(busy = true) }
    try {
      cloud.sendHeldReply(cloudId, writer.run, body, signature)
      if (generation != accountGeneration) return false
      updateDoors(tafId) { d -> d.copy(unanswered = d.unanswered.filterNot { it.run == writer.run }, error = null) }
      refresh()
      return true
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      // tafs cloud's own words for why nothing went (an answer too long, say), or the app's when it sends none.
      if (generation == accountGeneration) updateDoors(tafId) { it.copy(error = ErrorWords.of(e)) }
      return false
    } finally {
      if (generation == accountGeneration) updateDoors(tafId) { it.copy(busy = false) }
    }
  }

  /** Ignores a writer the taf couldn't answer: nothing goes to them, so nothing is signed. */
  suspend fun ignoreUnanswered(tafId: String, writer: bot.tafs.app.kiff.Unanswered): Boolean {
    val cloudId = _state.value.taf(tafId)?.cloudId
    if (_state.value.mode != Mode.kiff || cloudId == null || !_state.value.manages(tafId)) return false
    val generation = accountGeneration
    updateDoors(tafId) { it.copy(busy = true) }
    try {
      cloud.discardHeldReply(cloudId, writer.run)
      if (generation != accountGeneration) return false
      updateDoors(tafId) { d -> d.copy(unanswered = d.unanswered.filterNot { it.run == writer.run }, error = null) }
      refresh()
      return true
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) updateDoors(tafId) { it.copy(error = ErrorWords.of(e)) }
      return false
    } finally {
      if (generation == accountGeneration) updateDoors(tafId) { it.copy(busy = false) }
    }
  }

  /** The doors error was read. */
  fun dismissDoorsError(tafId: String) = updateDoors(tafId) { it.copy(error = null) }

  // MARK: Trying a version (kiff/tafs#173)

  private fun trialError(tafId: String, words: String?) =
    _state.update { it.copy(trialErrors = if (words == null) it.trialErrors - tafId else it.trialErrors + (tafId to words)) }

  /** Marks a taf's trial as being worked on, so one tap does one thing; false when it already is. */
  private fun beginTrialWork(tafId: String): Boolean {
    var began = false
    _state.update { s -> if (tafId in s.trialBusy) s else { began = true; s.copy(trialBusy = s.trialBusy + tafId) } }
    return began
  }

  private fun endTrialWork(tafId: String) = _state.update { it.copy(trialBusy = it.trialBusy - tafId) }

  /** Shows a taf's open trial, or none: a trial that ended takes its chat with it. */
  private fun setTrial(open: OpenTrial?, tafId: String) {
    val chat = trialChatId(tafId)
    if (open == null) {
      followers.remove(chat)?.cancel()
      _state.update {
        it.copy(
          openTrials = it.openTrials - tafId,
          chats = it.chats - chat,
          chatSent = it.chatSent - chat,
          chatUnsent = it.chatUnsent - chat,
          chatErrors = it.chatErrors - chat,
          chatWorking = it.chatWorking - chat,
          chatAwaiting = it.chatAwaiting - chat,
        )
      }
    } else {
      _state.update { it.copy(openTrials = it.openTrials + (tafId to open)) }
    }
  }

  /** Reads a taf's open trial. A trial that ended elsewhere (Install, Go back, a week unused) leaves here too. */
  suspend fun loadTrial(tafId: String) {
    val cloudId = _state.value.taf(tafId)?.cloudId
    if (_state.value.mode != Mode.kiff || cloudId == null) return
    val generation = accountGeneration
    val open = try {
      cloud.openTrial(cloudId)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) trialError(tafId, Words.Version.Trial.notRead(why = ErrorWords.of(e)))
      return
    }
    if (generation == accountGeneration) setTrial(open, tafId)
  }

  /**
   * The Card a trial of version n runs under, as the owner reads it before confirming: the draft tafs cloud prepares
   * for it. Null, with the reason in [AppState.trialErrors], when it can't be read.
   */
  suspend fun trialCard(version: Version, tafId: String): AgentDraft? {
    val cloudId = _state.value.taf(tafId)?.cloudId
    val tenant = kiffTenant
    if (_state.value.mode != Mode.kiff || tenant == null || cloudId == null) return null
    val generation = accountGeneration
    kiff.tenant = tenant
    return try {
      // Tried with no Card: no draft to read, and nothing is an error.
      val id = trialDraftNoting(tafId, cloudId, version.n) ?: return null
      kiff.draft(id).takeIf { generation == accountGeneration }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) trialError(tafId, Words.Version.Trial.cardNotRead(n = version.n.toString(), why = ErrorWords.of(e)))
      null
    }
  }

  /**
   * The draft of version n's trial Card, from tafs cloud's Try, keeping where its check moves as the trial's Install makes it
   * live (`check_moved`): shown before that confirmation and carried back with it. A Try that says nothing forgets an earlier word.
   */
  private suspend fun trialDraftNoting(tafId: String, cloudId: String, n: Int): String? {
    val answer = cloud.trialDraft(cloudId, n)
    val moved = answer.checkMoved
    _state.update { if (moved != null) it.copy(movedChecks = it.movedChecks + (tafId to (n to moved))) else it.copy(movedChecks = it.movedChecks - tafId) }
    // A version tried with no Card is said by tafs cloud (cardless, no draft); a draft missing otherwise is an answer this app can't read.
    val cardless = answer.cardless && answer.draft == null
    if (cardless) cardlessTries[tafId] = n to answer.words.orEmpty() else cardlessTries.remove(tafId)
    // Said as the app's line for an answer it can't read (ErrorWords): no English of its own here.
    if (!cardless && answer.draft == null) throw IllegalStateException()
    return answer.draft
  }

  /**
   * tafId → (version n → tafs cloud's lines): the last Try that answered the version is tried with no Card. Kept off
   * [AppState] (its constructor is at the JVM's limit of arguments); the Try sheet reads it once its Card read is done.
   */
  private val cardlessTries = java.util.concurrent.ConcurrentHashMap<String, Pair<Int, List<String>>>()

  /** tafs cloud's lines for trying version [n] of [tafId] with no Card, when its last Try said so; null otherwise. */
  fun cardlessTry(tafId: String, n: Int): List<String>? = cardlessTries[tafId]?.takeIf { it.first == n }?.second

  /**
   * Starts trying version n: tafs cloud gives the draft of its trial Card, the owner read it ([shownDraft], its version),
   * one confirmation confirms it in KIFF as a trial, and the trial opens. Returns its chat's id.
   */
  suspend fun startTrying(version: Version, tafId: String, shownDraft: String): String? {
    val s = _state.value
    val tenant = kiffTenant
    val taf = s.taf(tafId)
    val cloudId = taf?.cloudId
    if (s.mode != Mode.kiff || tenant == null || taf == null || cloudId == null || version.live) return null
    if (!beginTrialWork(tafId)) return null
    try {
      trialError(tafId, null)
      if (!_state.value.sessionHasKey) {
        trialError(tafId, Words.SignIn.againToSignDevice(bot.tafs.app.model.ThisDevice.word))
        return null
      }
      if (_state.value.approvalKeyLost) {
        trialError(tafId, KiffClient.APPROVAL_KEY_LOST)
        return null
      }
      val generation = accountGeneration
      kiff.tenant = tenant
      val draftId = try {
        trialDraftNoting(tafId, cloudId, version.n)
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        if (generation == accountGeneration) trialError(tafId, Words.Version.Trial.cantTry(n = version.n.toString(), why = ErrorWords.of(e)))
        return null
      }
      if (generation != accountGeneration) return null
      // Tried with no Card: nothing to confirm in KIFF, so no confirmation. tafs cloud checks the case again as it opens it.
      if (draftId == null) {
        // The sheet showed a Card, and Try now says none: what's opened is read again first, never opened unseen.
        if (shownDraft.isNotEmpty()) {
          trialError(tafId, Words.Version.Trial.changed)
          return null
        }
        return try {
          val open = cloud.openTrial(cloudId, version.n, null)
          if (generation != accountGeneration) return null
          setTrial(open, tafId)
          trialChatId(tafId)
        } catch (e: CancellationException) {
          throw e
        } catch (e: Exception) {
          if (generation == accountGeneration) trialError(tafId, Words.Version.Trial.notStarted(n = version.n.toString(), why = ErrorWords.of(e)))
          null
        }
      }
      val draft = try {
        kiff.draft(draftId)
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        if (generation == accountGeneration) trialError(tafId, Words.Version.Trial.cantTry(n = version.n.toString(), why = ErrorWords.of(e)))
        return null
      }
      if (generation != accountGeneration) return null
      // What the owner read is what the confirmation signs: changed since, it is read again.
      if (draft.version != shownDraft) {
        _state.update { it.copy(changedVersionCards = it.changedVersionCards + (tafId to draft)) }
        trialError(tafId, Words.Version.Trial.changed)
        return null
      }
      try {
        confirmGrant("tafs.trial.v1|$tenant|${draft.id}|${draft.version}", Words.Version.Trial.prompt(n = version.n.toString(), taf = taf.name))
        if (generation != accountGeneration) return null
        val signer = signer
        kiff.setupSigner = { signer.signConfirmed(it) }
        val confirmed = kiff.confirmDraftAsTrial(draft.id, draft.version)
        // Only a KIFF that runs trials answers "trying"; anything else is never taken for a trial.
        if (confirmed.status != "trying") {
          if (generation == accountGeneration) {
            trialError(tafId, VersionWords.notATrial(confirmed.status))
            loadVersions(tafId)
          }
          return null
        }
        val open = cloud.openTrial(cloudId, version.n, draft.id)
        if (generation != accountGeneration) return null
        setTrial(open, tafId)
        return trialChatId(tafId)
      } catch (e: SignerException) {
        if (generation == accountGeneration) notSigned(e, "").takeIf { it.isNotEmpty() }?.let { trialError(tafId, it) }
        return null
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        if (generation == accountGeneration) trialError(tafId, Words.Version.Trial.notStarted(n = version.n.toString(), why = ErrorWords.of(e)))
        return null
      }
    } finally {
      kiff.setupSigner = null
      endTrialWork(tafId)
    }
  }

  /** The trial's Card draft as KIFF has it now, for the Install question to draw; null for a trial with no Card or one not read. */
  suspend fun trialDraft(tafId: String): bot.tafs.app.kiff.AgentDraft? {
    val open = _state.value.openTrials[tafId]?.takeIf { !it.cardless } ?: return null
    if (_state.value.mode != Mode.kiff || kiffTenant == null) return null
    return try {
      kiff.tenant = kiffTenant
      kiff.draft(open.draft)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      null
    }
  }

  /**
   * Install: one confirmation confirms the trial's Card live in KIFF, then the version goes live and the trial ends, its
   * chat deleted. [shownDraft] is the version of the trial's Card that stood on the question: what the confirmation signs. A
   * Card that changed since is drawn again and nothing is signed (docs/versions.md).
   */
  suspend fun installTrial(tafId: String, shownDraft: String): Boolean {
    val s = _state.value
    val tenant = kiffTenant
    val taf = s.taf(tafId)
    val cloudId = taf?.cloudId
    val open = s.openTrials[tafId]
    if (s.mode != Mode.kiff || tenant == null || taf == null || cloudId == null || open == null) return false
    // A view-only session installs no trial either.
    if (s.approvalViewOnly) {
      trialError(tafId, Words.Approval.viewOnly)
      return false
    }
    if (!beginTrialWork(tafId)) return false
    try {
      trialError(tafId, null)
      val generation = accountGeneration
      kiff.tenant = tenant
      var installed: bot.tafs.app.kiff.InstalledTrial? = null
      // A trial with no Card: its Install is /live's for a version with no Card draft, the screen lock, then tafs cloud.
      if (open.cardless) {
        try {
          // The approval key over the install request itself, as `…/live` is signed for a version with no Card draft.
          installed = cloud.installTrialSigned(cloudId, _state.value.movedCheck(tafId, open.n), tenant) { built ->
            signer.signCritical(Words.Version.Prompt.use(n = open.n.toString(), taf = taf.name)) { built() }
          }
        } catch (e: SignerException) {
          if (generation == accountGeneration) notSigned(e, "").takeIf { it.isNotEmpty() }?.let { trialError(tafId, it) }
          return false
        } catch (e: CancellationException) {
          throw e
        } catch (e: Exception) {
          if (generation == accountGeneration) trialError(tafId, Words.Version.Trial.installUnfinished(n = open.n.toString(), why = ErrorWords.of(e)))
          return false
        }
      } else try {
        val draft = kiff.draft(open.draft)
        if (generation != accountGeneration) return false
        // What the owner read is what the confirmation signs: changed since, or never shown, it's read again.
        if (draft.version != shownDraft) {
          _state.update { it.copy(changedVersionCards = it.changedVersionCards + (tafId to draft)) }
          trialError(tafId, Words.Version.Trial.changed)
          return false
        }
        if (!draft.confirmed) {
          if (!_state.value.sessionHasKey) {
            trialError(tafId, Words.SignIn.againToSignDevice(bot.tafs.app.model.ThisDevice.word))
            return false
          }
          confirmGrant("tafs.cards.v1|$tenant|${draft.id}|${draft.version}", Words.Version.Prompt.install(n = open.n.toString(), taf = taf.name))
          if (generation != accountGeneration) return false
          val signer = signer
          kiff.setupSigner = { signer.signConfirmed(it) }
          kiff.confirmDraft(draft.id, draft.version)
        }
        installed = cloud.installTrial(cloudId, _state.value.movedCheck(tafId, open.n))
      } catch (e: SignerException) {
        if (generation == accountGeneration) notSigned(e, "").takeIf { it.isNotEmpty() }?.let { trialError(tafId, it) }
        return false
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        if (generation == accountGeneration) trialError(tafId, Words.Version.Trial.installUnfinished(n = open.n.toString(), why = ErrorWords.of(e)))
        return false
      }
      if (generation != accountGeneration) return false
      setTrial(null, tafId)
      // The trial ended (installed, or gone back from): its word on the check goes with it.
      _state.update { it.copy(movedChecks = it.movedChecks - tafId) }
      noteCheckNotMoved(tafId, open.n, installed?.checkNotMoved)
      loadVersions(tafId)
      return true
    } finally {
      kiff.setupSigner = null
      endTrialWork(tafId)
    }
  }

  /** Go back: KIFF ends the trial's Cards, the trial's chat is deleted, and the live version stays as it was. It takes authority away, so no confirmation. */
  suspend fun goBackFromTrial(tafId: String): Boolean {
    val s = _state.value
    val tenant = kiffTenant
    val cloudId = s.taf(tafId)?.cloudId
    val open = s.openTrials[tafId]
    if (s.mode != Mode.kiff || tenant == null || cloudId == null || open == null) return false
    if (!beginTrialWork(tafId)) return false
    try {
      trialError(tafId, null)
      val generation = accountGeneration
      kiff.tenant = tenant
      val signer = signer
      kiff.setupSigner = { signer.signConfirmed(it) }
      try {
        // A trial with no Card has nothing in KIFF to end.
        if (!open.cardless) kiff.endTrial(open.draft)
        cloud.endTrial(cloudId)
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        if (generation == accountGeneration) trialError(tafId, Words.Version.Trial.notEnded(why = ErrorWords.of(e)))
        return false
      }
      if (generation != accountGeneration) return false
      setTrial(null, tafId)
      // The trial ended (installed, or gone back from): its word on the check goes with it.
      _state.update { it.copy(movedChecks = it.movedChecks - tafId) }
      loadVersions(tafId)
      return true
    } finally {
      kiff.setupSigner = null
      endTrialWork(tafId)
    }
  }

  // MARK: Halt

  /** tafs cloud's id for a taf, "" for the account; null for a taf tafs cloud doesn't run. */
  private fun haltKey(tafId: String?): String? = if (tafId == null) "" else _state.value.taf(tafId)?.cloudId

  /**
   * Halts a taf, or with none every taf: one tap, no confirmation, since it only takes authority away. tafs
   * cloud halts it in kiff/agents and KIFF at once; it reads halted only once kiff/agents, KIFF's gateway and
   * planque all hold it, and halting until then.
   */
  suspend fun halt(tafId: String?) {
    val key = haltKey(tafId)
    if (_state.value.mode != Mode.kiff || key == null) return
    val generation = accountGeneration
    _state.update { it.copy(haltError = null) }
    val halt = try {
      cloud.halt(key.ifEmpty { null })
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) haltFailed(if (tafId == null) Words.Taf.Halt.notHaltedAll(why = ErrorWords.of(e)) else Words.Taf.Halt.notHalted(why = ErrorWords.of(e)))
      return
    }
    if (generation != accountGeneration) return
    _state.update { it.copy(halts = it.halts + ((tafId.orEmpty()) to halt)) }
    // The list reads it halted at once, not at its next read; the halt sheet doesn't wait for the whole list to show its own.
    scope.launch { refresh() }
  }

  /**
   * A page of a mission's log (Missions v2.1 §6), read only; null when it can't be read now. Signed in, tafs cloud's; on the sample
   * with its brief shown (the store's screenshots), the sample's own log, one page; else none.
   */
  suspend fun missionLog(mission: String, before: String? = null): bot.tafs.app.kiff.MissionLogPage? = when {
    _state.value.mode == Mode.kiff -> attempt { cloud.missionLog(mission, before) }
    _state.value.mode == Mode.sample && sampleBrief && _state.value.brief != null && before == null -> bot.tafs.app.model.SampleBrief.log()
    else -> null
  }

  /**
   * "Report this payment" (docs/record.md): tafs cloud reports it to KIFF, which keeps the receipt and halts [tafId], as the halt
   * button does. True when it took it; the taf reads as KIFF and tafs cloud say from then on.
   */
  suspend fun reportPayment(tafId: String, traceId: String): Boolean {
    if (_state.value.mode != Mode.kiff) return false
    val generation = accountGeneration
    val report = try {
      cloud.reportPayment(traceId)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      return false
    }
    if (generation != accountGeneration) return false
    _state.update { it.copy(halts = it.halts + (tafId to report.halt)) }
    scope.launch { refresh() }
    return true
  }

  /** Reads where a halt stands; the account's, with Halt all's words beside it. */
  suspend fun refreshHalt(tafId: String?) {
    val key = haltKey(tafId)
    if (_state.value.mode != Mode.kiff || key == null) return
    val generation = accountGeneration
    if (key.isEmpty()) {
      val read = attempt { cloud.haltedRead(null) } ?: return
      if (generation != accountGeneration) return
      _haltWords.value = bot.tafs.app.kiff.HaltAllWords.of(read)
      _state.update { it.copy(halts = it.halts + ("" to read.halt), haltError = null) }
      return
    }
    val halt = attempt { cloud.halted(key) } ?: return
    if (generation == accountGeneration) _state.update { it.copy(halts = it.halts + (tafId.orEmpty() to halt), haltError = null) }
  }

  /** A Halt or Resume that didn't go through says why where it was asked, the Halt screen, not behind it. */
  private fun haltFailed(words: String) = _state.update { it.copy(haltError = words) }

  /**
   * Resumes a halted taf, or with none every taf, behind the owner's confirmation: KIFF first, signed by this
   * phone, since it gives authority back; then tafs cloud, which lets kiff/agents run it only once KIFF says it is
   * resumed. What it was doing before the halt doesn't come back.
   */
  // MARK: The account's time zone

  /**
   * The account as KIFF says it: every time the app shows is in its time zone (docs/accounts.md). When this device's zone
   * differs, it is offered once: "Not now" is remembered for that zone and account, and a new zone asks again.
   */
  private fun showAccount(account: Account) {
    AccountTime.use(account.timeZone ?: "UTC")
    val device = java.time.ZoneId.systemDefault().id
    val offer = device.takeIf { !sameTime(it, account.timeZone ?: "UTC") && secrets.load(declinedZoneKey()) != it }
    // KIFF says how this session approves (`approval_mode`): a view-only one is shown as such from the start, not only once
    // registering the approval key is refused. Only KIFF's word sets it; a new sign-in that approves clears it.
    val viewOnly = account.viewOnly
    // Read once per account read: a fingerprint added since makes the phone hold one at its next sign-in.
    val noApprovalKey = runCatching { signer.approvalPublicKeyDER.isEmpty() }.getOrDefault(false)
    _state.update {
      it.copy(
        kiffAccount = account, timeZoneOffer = offer,
        approvalViewOnly = it.approvalViewOnly || viewOnly, approvalKeyLost = it.approvalKeyLost || viewOnly,
        noApprovalKeyHere = noApprovalKey,
      )
    }
    // An account read that says view-only, on a session that held its key, takes talks-first's free start away too.
    showTalksFirst()
  }

  /**
   * Whether two zones keep the same time always: the same name, or names for one fixed offset ("GMT", "UTC", "Etc/UTC", "Z"). A
   * phone on GMT is never asked to move an account on UTC (K5, 21 Nov). Zones that differ in any season (Europe/London and GMT)
   * still differ.
   */
  internal fun sameTime(a: String, b: String): Boolean {
    if (a == b) return true
    val za = runCatching { java.time.ZoneId.of(a).normalized() }.getOrNull() ?: return false
    val zb = runCatching { java.time.ZoneId.of(b).normalized() }.getOrNull() ?: return false
    return za == zb
  }

  private fun declinedZoneKey(): String = "tafs.timeZone.declined|${kiffTenant.orEmpty()}"

  /**
   * The owner's answer to the time zone offer: yes sets it (one confirmation), no is remembered for that zone. The offer is
   * cleared first, so the alert that asked closes, and the coroutine it launched the answer in closes with it: the yes is
   * finished regardless (its confirmation and KIFF's call), else the prompt was cancelled as it opened and nothing was set (the
   * owner's K5 pass, 22 Nov).
   */
  suspend fun answerTimeZoneOffer(use: Boolean) {
    val zone = _state.value.timeZoneOffer ?: return
    _state.update { it.copy(timeZoneOffer = null) }
    if (use) withContext(NonCancellable) { useThisDevicesTimeZone() } else secrets.save(zone, declinedZoneKey())
  }

  /** Sets the account's time zone to this device's, so a Card's day ends at the owner's midnight: a signed call, which KIFF takes from the owner or an admin. */
  suspend fun useThisDevicesTimeZone() = setAccountTimeZone(java.time.ZoneId.systemDefault().id)

  suspend fun setAccountTimeZone(zone: String) {
    val tenant = kiffTenant
    if (_state.value.mode != Mode.kiff || tenant == null) return
    val generation = accountGeneration
    _state.update { it.copy(timeZoneError = null) }
    try {
      signer.sign("tafs.time-zone.v1|$tenant|$zone".toByteArray(), Words.Settings.TimeZone.prompt(zone = zone))
    } catch (_: SignerException) {
      return
    }
    if (generation != accountGeneration) return
    val signer = signer
    kiff.tenant = tenant
    kiff.setupSigner = { signer.signConfirmed(it) }
    try {
      kiff.setTimeZone(zone)
      if (generation != accountGeneration) return
      attempt { kiff.me() }?.let { account -> if (generation == accountGeneration) showAccount(account) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(timeZoneError = Words.Settings.TimeZone.notChanged(why = ErrorWords.of(e))) }
      return
    } finally {
      kiff.setupSigner = null
    }
    applyAccountTimeZone()
  }

  /**
   * KIFF has the new zone: tafs cloud moves the schedules to it, then every time on screen is read again in it. Pages and
   * Setups already read are dropped, since their times were written in the old zone.
   */
  suspend fun applyAccountTimeZone() {
    val generation = accountGeneration
    try {
      cloud.applyAccountTimeZone()
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(timeZoneError = ErrorWords.of(e)) }
    }
    if (generation != accountGeneration) return
    val knobs = _state.value.knobs.keys
    presentationGeneration++
    _state.update { it.copy(activityPages = emptyMap(), runPages = emptyMap(), tafSetups = emptyMap(), works = emptyMap()) }
    refresh()
    knobs.forEach { attempt { loadKnob(it) } }
  }

  // MARK: People, groups and sharing

  /** Reads the account's groups, its people and this person's access to each taf. */
  suspend fun refreshPeople() {
    if (_state.value.mode != Mode.kiff) {
      _state.update { it.copy(groups = emptyList(), people = emptyList()) }
      return
    }
    val generation = accountGeneration
    try {
      val (groups, people, access) = coroutineScope {
        val g = async { kiff.groups() }
        val p = async { kiff.people() }
        val a = async { kiff.myAccess() }
        Triple(g.await(), p.await(), a.await())
      }
      if (generation != accountGeneration) return
      _state.update {
        it.copy(
          groups = groups.sortedWith(compareBy({ g -> if (g.everyone == true) 0 else 1 }, { g -> g.name.lowercase() })),
          people = people.filter { p -> p.active }.sortedBy { p -> p.label.lowercase() },
          access = access,
          peopleError = null,
        )
      }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(peopleError = Words.People.notRead(why = ErrorWords.of(e))) }
    }
  }

  /**
   * Makes one change to groups or sharing, behind one confirmation as KIFF asks of a phone, then reads them again. [what] is
   * said at the prompt. A change that [grants] use of a taf asks for a fingerprint for each share it adds instead, as the
   * approval key signs each. False when it didn't go through.
   */
  suspend fun changePeople(what: String, grants: Boolean = false, change: suspend (KiffClient) -> Unit): Boolean {
    val tenant = kiffTenant
    if (_state.value.mode != Mode.kiff || tenant == null) return false
    val generation = accountGeneration
    _state.update { it.copy(peopleError = null) }
    try {
      if (grants) confirmGrant("tafs.people.v1|$tenant|$what", what) else signer.sign("tafs.people.v1|$tenant|$what".toByteArray(), what)
    } catch (e: SignerException) {
      notSigned(e, "").takeIf { it.isNotEmpty() }?.let { words -> _state.update { it.copy(peopleError = words) } }
      return false
    }
    if (generation != accountGeneration) return false
    val signer = signer
    kiff.tenant = tenant
    kiff.setupSigner = { signer.signConfirmed(it) }
    try {
      change(kiff)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation != accountGeneration) return false
      // Read again first: a read that works clears the error, and this one must stay on screen.
      refreshPeople()
      val words = if (e is SignerException) notSigned(e, Words.Common.didntGoThroughUnconfirmed(what = what)) else Words.Common.didntGoThrough(what = what, why = ErrorWords.of(e))
      if (generation == accountGeneration) _state.update { it.copy(peopleError = words) }
      return false
    } finally {
      kiff.setupSigner = null
    }
    refreshPeople()
    return true
  }

  /** Who a taf's KIFF agent is shared with; null when KIFF couldn't say. */
  suspend fun shares(agent: String): List<Share>? {
    if (_state.value.mode != Mode.kiff) return null
    kiff.tenant = kiffTenant
    return try {
      kiff.shares(agent)
    } catch (e: CancellationException) {
      throw e
    } catch (_: Exception) {
      null
    }
  }

  /** Shares a taf with [add] and stops sharing it with [remove], behind one confirmation for all of it. */
  suspend fun setShares(agent: String, name: String, add: Set<Share>, remove: Set<Share>): Boolean =
    changePeople(Words.People.Share.title(taf = name), grants = add.isNotEmpty()) { kiff ->
      add.forEach { kiff.share(agent, it) }
      remove.forEach { kiff.unshare(agent, it) }
    }

  // MARK: Devices

  /** Reads the devices signed in as this person on the account. */
  suspend fun refreshDevices() {
    val tenant = kiffTenant
    if (_state.value.mode != Mode.kiff || tenant == null) {
      _state.update { it.copy(devices = emptyList()) }
      return
    }
    val generation = accountGeneration
    kiff.tenant = tenant
    try {
      val list = kiff.devices()
      if (generation == accountGeneration) _state.update { it.copy(devices = list, devicesError = null) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(devicesError = Words.Settings.Devices.notLoaded(why = ErrorWords.of(e))) }
    }
  }

  /**
   * Signs another device out of the account, behind one fingerprint that names it. This device signs out with Sign out instead.
   * Removing a device that holds an approval key takes an approval at KIFF (its pairing contract), so the approval key signs it,
   * its fingerprint the confirmation; a session KIFF holds no approval key for confirms here, and KIFF decides. False when it
   * didn't go through.
   */
  suspend fun removeDevice(device: Device): Boolean {
    val tenant = kiffTenant
    if (_state.value.mode != Mode.kiff || tenant == null || device.thisDevice || !_state.value.sessionHasKey) return false
    val generation = accountGeneration
    val what = Words.Settings.Devices.signOutPrompt(device = device.shown ?: Words.Settings.Devices.thisDevice)
    kiff.tenant = tenant
    val signer = signer
    try {
      if (!sessionHasApprovalKey) signer.sign("tafs.devices.v1|$tenant|${device.id}".toByteArray(), what)
      if (generation != accountGeneration) return false
      approvalReason = what
      kiff.setupSigner = { signer.signConfirmed(it) }
      kiff.removeDevice(device.id)
    } catch (e: SignerException) {
      // Signed out of nothing: a closed prompt says so ("Cancelled. Nothing changed."), a finger not recognized says try again.
      if (generation == accountGeneration) _state.update { it.copy(devicesError = notSigned(e, Words.Common.didntGoThroughUnconfirmed(what = what))) }
      return false
    } catch (_: KiffError.ApprovalKeyRequired) {
      if (generation == accountGeneration) _state.update { it.copy(devicesError = KiffClient.APPROVAL_KEY_LOST) }
      return false
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      // A view-only session approves nothing, signing another device out included: the line every app shares, which says which
      // device can do it. KIFF's refusal carries only a developer's message, in English.
      val said = if (e is KiffError.Server && e.refused("view_only")) {
        Words.Settings.Devices.signoutNeedsApprover
      } else {
        Words.Common.didntGoThrough(what = what, why = ErrorWords.of(e))
      }
      if (generation == accountGeneration) _state.update { it.copy(devicesError = said) }
      return false
    } finally {
      kiff.setupSigner = null
      approvalReason = Words.Approval.Prompt.approveOnKiff
    }
    refreshDevices()
    return true
  }

  /**
   * Lets a computer whose asks KIFF paused ask this phone again ("Let this computer ask again", only on a row KIFF marks
   * `ask_paused`): one fingerprint, its reason the button's words, then KIFF's lift, signed by the approval key. Whether it
   * stands is KIFF's (only the phone the computer asks through lifts it): Devices is read again either way, so the row says
   * what KIFF now holds. False when it didn't go through, why in [AppState.devicesError].
   */
  suspend fun liftAskPause(device: Device): Boolean {
    val tenant = kiffTenant
    if (_state.value.mode != Mode.kiff || tenant == null || device.thisDevice || !device.askPaused || !_state.value.sessionHasKey) return false
    // One at a time for a device: a second call while one is on its way asks for no second fingerprint and sends nothing.
    if (!liftingAskPause.add(device.id)) return false
    try {
      return liftAskPauseOnce(device, tenant)
    } finally {
      liftingAskPause.remove(device.id)
    }
  }

  /** The devices whose asks are being let back now ([liftAskPause]). */
  private val liftingAskPause = mutableSetOf<String>()

  private suspend fun liftAskPauseOnce(device: Device, tenant: String): Boolean {
    val generation = accountGeneration
    val what = Words.Approval.letAskAgain
    kiff.tenant = tenant
    val signer = signer
    try {
      approvalReason = what
      kiff.setupSigner = { signer.signConfirmed(it) }
      kiff.liftAskPause(device.id)
    } catch (e: SignerException) {
      if (generation == accountGeneration) _state.update { it.copy(devicesError = notSigned(e, Words.Common.didntGoThroughUnconfirmed(what = what))) }
      return false
    } catch (_: KiffError.ApprovalKeyRequired) {
      if (generation == accountGeneration) _state.update { it.copy(devicesError = KiffClient.APPROVAL_KEY_LOST) }
      return false
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      // KIFF's refusal (another phone's computer, one gone) carries only a developer's message: the line every app shares.
      if (generation == accountGeneration) {
        // Read first, then say it: a fresh read clears the list's line, and this one must stay.
        refreshDevices()
        _state.update { it.copy(devicesError = Words.Common.didntGoThrough(what = what, why = ErrorWords.of(e))) }
      }
      return false
    } finally {
      kiff.setupSigner = null
      approvalReason = Words.Approval.Prompt.approveOnKiff
    }
    refreshDevices()
    return true
  }

  /**
   * Pairs the computer whose QR the person scanned and whose check code they said matches (KIFF's pairing contract):
   * the QR's fields, signed by the approval key behind its fingerprint, which names the computer. Whether it's paired is KIFF's:
   * the phone shows KIFF's answer, the computer then listed in Devices with Sign out. Null when it didn't go through, why in
   * [AppState.devicesError]; also null, with nothing to say, when the person put the fingerprint away.
   */
  suspend fun pairComputer(qr: PairQr): Pairing? {
    val tenant = kiffTenant
    if (_state.value.mode != Mode.kiff || tenant == null) return null
    // Only an approval device grants approval authority: a session KIFF holds no approval key for can't pair one.
    if (!_state.value.sessionHasKey || !sessionHasApprovalKey || _state.value.approvalKeyLost) {
      _state.update { it.copy(devicesError = KiffClient.APPROVAL_KEY_LOST) }
      return null
    }
    val generation = accountGeneration
    val what = Words.Settings.Devices.pairPrompt(device = qr.name)
    approvalReason = what
    kiff.tenant = tenant
    val signer = signer
    kiff.setupSigner = { signer.signConfirmed(it) }
    _state.update { it.copy(devicesError = null) }
    val pairing = try {
      kiff.pair(qr)
    } catch (_: SignerException) {
      return null
    } catch (_: KiffError.ApprovalKeyRequired) {
      if (generation == accountGeneration) _state.update { it.copy(devicesError = KiffClient.APPROVAL_KEY_LOST) }
      return null
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(devicesError = Words.Common.didntGoThrough(what = Words.Settings.Devices.pair, why = pairingWhy(e))) }
      return null
    } finally {
      kiff.setupSigner = null
      approvalReason = Words.Approval.Prompt.approveOnKiff
    }
    if (generation != accountGeneration) return null
    refreshDevices()
    return pairing
  }

  /**
   * Add a device: [scan] reads a QR (Google's scanner, in its own screen), then the QR is asked about ([AppState.pairAsking]), or
   * the line says it isn't a pairing. In the model's scope, so the sheet torn down and rebuilt while the scanner is in front
   * changes nothing. A scan already under way, or a pairing, starts nothing more.
   */
  fun addDevice(scan: suspend () -> String?) {
    if (_state.value.pairBusy) return
    _state.update { it.copy(pairLine = null, pairAsking = null, pairBusy = true) }
    scope.launch {
      try {
        val text = try {
          scan()
        } catch (e: CancellationException) {
          throw e
        } catch (e: Exception) {
          _state.update { it.copy(pairLine = Words.Settings.Devices.pairScannerFailed(why = ErrorWords.of(e))) }
          return@launch
        } ?: return@launch
        val qr = PairQr.read(text)
        _state.update { it.copy(pairAsking = qr, pairLine = if (qr == null) Words.Settings.Devices.pairNotAPairing else null) }
      } finally {
        _state.update { it.copy(pairBusy = false) }
      }
    }
  }

  /** Yes to the device being asked about: it's paired ([pairComputer]), and the line says what came of it. */
  fun confirmPairing() {
    val qr = _state.value.pairAsking ?: return
    _state.update { it.copy(pairAsking = null, pairBusy = true) }
    val before = _state.value.devices.map { it.id }.toSet()
    scope.launch {
      var paired = false
      var already = false
      try {
        pairComputer(qr)?.let { p ->
          paired = true
          already = p.alreadyPaired
          _state.update { it.copy(pairLine = bot.tafs.app.kiff.pairedLine(qr, p)) }
        }
      } finally {
        _state.update { it.copy(pairBusy = false) }
      }
      // An already-paired computer adds no device: nothing to follow.
      if (paired && !already) followPairedDevice(before)
    }
  }

  /**
   * After a pairing, Devices is read again until KIFF lists a device it didn't before: the computer finishes its own half after
   * the phone's yes, so the read right after it can come too soon. Every [PAIR_FOLLOW_MS], at most [PAIR_FOLLOW_TRIES] times,
   * for this account only. Whether the device is there is KIFF's list's to say; the phone only reads it again.
   */
  private suspend fun followPairedDevice(before: Set<String>) {
    val generation = accountGeneration
    repeat(PAIR_FOLLOW_TRIES) {
      if (generation != accountGeneration || _state.value.devices.any { it.id !in before }) return
      delay(PAIR_FOLLOW_MS)
      refreshDevices()
    }
  }

  /** Cancel on the device being asked about: nothing is signed. */
  fun cancelPairing() {
    _state.update { it.copy(pairAsking = null) }
  }

  /** Devices closed: what came of the last pairing, or the last passkey, goes with it. */
  fun clearPairLine() {
    _state.update { it.copy(pairLine = null, pairAsking = null, passkeyLine = null) }
  }

  /** Reads the account's passkeys for Devices, a computer's own among them. KIFF lists them; the phone decides nothing of them. */
  suspend fun refreshPasskeys() {
    val tenant = kiffTenant
    if (_state.value.mode != Mode.kiff || tenant == null) return
    val generation = accountGeneration
    kiff.tenant = tenant
    val read = ++passkeysRead
    try {
      val list = kiff.passkeys()
      // A read that started before a removal, or before a later read, is dropped: the removed passkey never comes back, and
      // the last-passkey warning counts what's really left.
      if (generation == accountGeneration && read == passkeysRead) _state.update { it.copy(passkeys = list, passkeysError = null) }
      // Whether to offer Add a passkey: KIFF takes one from owners and admins only.
      val role = runCatching { kiff.people().firstOrNull { it.you == true }?.role }.getOrNull()
      if (generation == accountGeneration && role != null) _state.update { it.copy(passkeyMayAdd = PasskeyRegistration.mayAdd(role)) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(passkeysError = Words.Settings.Devices.passkeysNotLoaded(why = ErrorWords.of(e))) }
    }
  }

  /**
   * Adds a kiff.dev passkey on this phone to the account (KIFF's passkey registration, with proof of possession): [make] has
   * Android make it from the creation's options ([PasskeyRegistration.createOptions], null when the person put Android's sheet
   * away), then the approval key, behind its fingerprint, signs the registration, never inside an approval window. A session
   * that holds no approval key can't add one: a stolen session would add its own. Whether it's registered is KIFF's, which
   * takes it only from an owner or an admin, and only from a build Play signed. False when it didn't go through, why in
   * [AppState.passkeyLine].
   */
  suspend fun addPasskey(model: String?, make: suspend (String) -> String?): Boolean {
    val tenant = kiffTenant
    if (_state.value.mode != Mode.kiff || tenant == null || _state.value.passkeyBusy) return false
    if (!_state.value.sessionHasKey || !sessionHasApprovalKey || _state.value.approvalKeyLost) {
      _state.update { it.copy(passkeyLine = Words.Settings.Devices.passkeyNeedsApprover) }
      return false
    }
    val generation = accountGeneration
    kiff.tenant = tenant
    _state.update { it.copy(passkeyBusy = true, passkeyLine = null) }
    val signer = signer
    var made = false
    try {
      // The person, as KIFF lists them: the subject the challenge names and the email the passkey is shown with.
      val me = kiff.people().firstOrNull { it.you == true }
      val email = me?.email ?: _state.value.kiffAccount?.email
      // Before Android is asked for anything: a member's passkey would be made on the phone and then refused by KIFF.
      if (me == null || email.isNullOrEmpty() || !PasskeyRegistration.mayAdd(me.role)) {
        _state.update { it.copy(passkeyLine = Words.Settings.Devices.passkeyAdminsOnly, passkeyMayAdd = me?.let { p -> PasskeyRegistration.mayAdd(p.role) }) }
        return false
      }
      val issuedAt = PasskeyRegistration.issuedAt(clock())
      val options = PasskeyRegistration.createOptions(tenant, me.subject, email, issuedAt)
      val response = try {
        make(options.toString())
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        if (generation == accountGeneration) _state.update { it.copy(passkeyLine = Words.Settings.Devices.passkeyNotMade(why = ErrorWords.of(e))) }
        return false
      } ?: return false
      // From here, the passkey is on the phone: if it isn't added, the person is told so, and where to remove it.
      made = true
      if (generation != accountGeneration) return false
      val body = PasskeyRegistration.registerBody(PasskeyRegistration.name(model), issuedAt, response)
      approvalReason = Words.Settings.Devices.passkeyPrompt
      kiff.setupSigner = { signer.signConfirmed(it) }
      try {
        kiff.registerPasskey(body)
      } catch (e: KiffError.Server) {
        // The same passkey registered already (an answer lost on the way, then tried again): it's there, so it's done.
        if (e.status != 409 || !e.refused("passkey_registered")) throw e
      }
    } catch (_: SignerException) {
      // The fingerprint put away after Android made the passkey: it's on the phone, not on the account.
      if (made && generation == accountGeneration) _state.update { it.copy(passkeyLine = Words.Settings.Devices.passkeyNotRegistered) }
      return false
    } catch (_: KiffError.ApprovalKeyRequired) {
      if (generation == accountGeneration) _state.update { it.copy(passkeyLine = KiffClient.APPROVAL_KEY_LOST) }
      return false
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      val said = when {
        e is KiffError.Server && e.refused("admins_only") -> Words.Settings.Devices.passkeyAdminsOnly
        e is KiffError.Server && e.refused("view_only") -> Words.Settings.Devices.passkeyNeedsApprover
        // KIFF takes the challenge's time within 10 minutes: past it, a new passkey from a new challenge.
        e is KiffError.Server && e.refused("issued_at") -> Words.Settings.Devices.passkeyTooSlow
        // Made, then refused (a debug build's origin among them): it's on the phone, not on the account.
        made -> Words.Settings.Devices.passkeyNotRegistered
        else -> Words.Common.didntGoThrough(what = Words.Settings.Devices.passkeyAdd, why = ErrorWords.of(e))
      }
      if (generation == accountGeneration) _state.update { it.copy(passkeyLine = said) }
      return false
    } finally {
      kiff.setupSigner = null
      approvalReason = Words.Approval.Prompt.approveOnKiff
      _state.update { it.copy(passkeyBusy = false) }
    }
    if (generation != accountGeneration) return false
    _state.update { it.copy(passkeyLine = Words.Settings.Devices.passkeyAdded) }
    refreshPasskeys()
    return true
  }

  /** Each read of the passkeys, and each removal, takes the next number: only the latest read's answer is kept. */
  private var passkeysRead = 0

  /**
   * Removes one of the account's passkeys, behind one fingerprint that names it, signed by the approval key as a device's
   * removal is. A computer's own passkey has no id and goes with its computer: it's never removed here. False when it didn't go.
   */
  suspend fun removePasskey(passkey: bot.tafs.app.kiff.Passkey): Boolean {
    val tenant = kiffTenant
    val id = passkey.id
    if (_state.value.mode != Mode.kiff || tenant == null || id == null || !passkey.removable) return false
    if (!_state.value.sessionHasKey || !sessionHasApprovalKey || _state.value.approvalKeyLost) {
      _state.update { it.copy(passkeyLine = Words.Settings.Devices.passkeyNeedsApprover) }
      return false
    }
    val generation = accountGeneration
    kiff.tenant = tenant
    val signer = signer
    try {
      approvalReason = Words.Settings.Devices.passkeyRemovePrompt(name = passkey.name)
      kiff.setupSigner = { signer.signConfirmed(it) }
      kiff.removePasskey(id)
    } catch (e: SignerException) {
      // Nothing removed: a closed prompt says so ("Cancelled. Nothing changed."), a finger not recognized says try again.
      val what = Words.Settings.Devices.passkeyRemovePrompt(name = passkey.name)
      if (generation == accountGeneration) _state.update { it.copy(passkeyLine = notSigned(e, Words.Common.didntGoThroughUnconfirmed(what = what))) }
      return false
    } catch (_: KiffError.ApprovalKeyRequired) {
      if (generation == accountGeneration) _state.update { it.copy(passkeyLine = KiffClient.APPROVAL_KEY_LOST) }
      return false
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      val what = Words.Settings.Devices.passkeyRemovePrompt(name = passkey.name)
      if (generation == accountGeneration) _state.update { it.copy(passkeyLine = Words.Common.didntGoThrough(what = what, why = ErrorWords.of(e))) }
      return false
    } finally {
      kiff.setupSigner = null
      approvalReason = Words.Approval.Prompt.approveOnKiff
    }
    // Removed: any read already under way is from before it, so it's dropped when it ends.
    passkeysRead++
    if (generation == accountGeneration) _state.update { s -> s.copy(passkeys = s.passkeys.filter { it.id != id }) }
    refreshPasskeys()
    return true
  }

  /**
   * Why a pairing didn't go through: KIFF's own words where it sends them; for its codes (§5.3), the app's words until KIFF
   * words them; else the usual.
   */
  internal fun pairingWhy(e: Throwable): String {
    if (e is KiffError.Server) {
      e.words?.takeIf { it.isNotBlank() }?.let { return it }
      when {
        e.refused("pairing_expired") -> return Words.Settings.Devices.pairExpired
        e.refused("pairing_used") -> return Words.Settings.Devices.pairUsed
        e.refused("key_registered") -> return Words.Settings.Devices.pairKeyRegistered
        e.refused("invalid_pairing") -> return Words.Settings.Devices.pairInvalid
      }
    }
    return ErrorWords.of(e)
  }

  // MARK: Deleting the account

  /** Clears why deleting the account stopped, as its sheet opens. */
  fun clearDeleteAccountError() {
    _state.update { it.copy(deleteAccountError = null) }
  }

  /**
   * Deletes the account everywhere, behind one confirmation (kiff/tafs#185): tafs cloud erases every taf and what it and
   * kiff/agents keep; then planque forgets the account's connections; then KIFF, last, since it ends this phone's session.
   * Then the app signs out. Every step can be asked again, so when one fails the owner tries again and it goes on from
   * there. True once the account is deleted.
   */
  suspend fun deleteAccount(): Boolean {
    _state.update { it.copy(deleteAccountError = null) }
    if (_state.value.mode != Mode.kiff || _state.value.deletingAccount) return false
    val tenant = kiffTenant
    if (!_state.value.sessionHasKey || tenant == null) {
      _state.update { it.copy(deleteAccountError = Words.SignIn.againToSignDevice(bot.tafs.app.model.ThisDevice.word)) }
      return false
    }
    val generation = accountGeneration
    // One fingerprint: where a window can open, it's opened now as the person's yes (the approval key's), and planque's erase
    // goes in it below; anywhere else the step asks as it did, and the erase signs as `routineInWindow` can.
    try {
      kiff.tenant = tenant
      windowAsked = false
      val windowed = routineOpensWindow() && try {
        holdWindow(Words.Settings.DeleteAccount.prompt)
      } catch (e: SignerException) {
        throw e
      } catch (_: Exception) {
        false
      }
      // A KIFF without windows answered after its fingerprint (`windowAsked`): that was the person's yes, asked once.
      if (!windowed && !windowAsked) signer.sign("tafs.delete-account.v1|$tenant".toByteArray(), Words.Settings.DeleteAccount.prompt)
    } catch (_: SignerException) {
      return false
    }
    if (generation != accountGeneration) return false
    fun stopped(why: String): Boolean {
      if (generation == accountGeneration) _state.update { it.copy(deleteAccountError = why) }
      return false
    }
    _state.update { it.copy(deletingAccount = true) }
    try {
      try {
        if (!cloud.deleteAccount().done) return stopped(Words.Settings.DeleteAccount.notErasedYet)
      } catch (e: CancellationException) {
        throw e
      } catch (e: CloudError) {
        return stopped(if (e.status == 403) Words.Settings.DeleteAccount.ownerOnly else Words.Settings.DeleteAccount.notErased(why = ErrorWords.of(e)))
      } catch (e: Exception) {
        return stopped(Words.Settings.DeleteAccount.notErased(why = ErrorWords.of(e)))
      }
      if (generation != accountGeneration) return false
      val signer = signer
      planque.tenant = tenant
      planque.deviceLoader = { kiff.thisDeviceId() }
      planque.signer = { signer.signConfirmed(it) }
      kiff.tenant = tenant
      kiff.setupSigner = { signer.signConfirmed(it) }
      try {
        try {
          // Routine at planque, after the step's own fingerprint: in a window, or under the approval key (`routineInWindow`).
          routineInWindow(Words.Settings.DeleteAccount.prompt) { planque.eraseAccount() }
        } catch (e: CancellationException) {
          throw e
        } catch (e: Exception) {
          return stopped(Words.Settings.DeleteAccount.connectionsLeft(why = ErrorWords.of(e)))
        }
        try {
          kiff.deleteAccount()
        } catch (e: CancellationException) {
          throw e
        } catch (e: Exception) {
          return stopped(Words.Settings.DeleteAccount.kiffNotDeleted(why = ErrorWords.of(e)))
        }
      } finally {
        kiff.setupSigner = null
        planque.signer = null
      }
    } finally {
      if (generation == accountGeneration) _state.update { it.copy(deletingAccount = false) }
    }
    // KIFF ended this session with the account: nothing is left to tell it.
    signOut(tellKiff = false)
    return true
  }

  suspend fun resumeHalt(tafId: String?): Boolean {
    val key = haltKey(tafId)
    if (_state.value.mode != Mode.kiff || key == null) return false
    val tenant = kiffTenant
    if (!_state.value.sessionHasKey || tenant == null) {
      haltFailed(Words.SignIn.againToSignDevice(bot.tafs.app.model.ThisDevice.word))
      return false
    }
    if (_state.value.approvalKeyLost) {
      haltFailed(KiffClient.APPROVAL_KEY_LOST)
      return false
    }
    val name = tafId?.let { _state.value.taf(it)?.name }
    val generation = accountGeneration
    _state.update { it.copy(haltError = null) }
    try {
      // What the phone asks before its prompt (the page about the yes) is asked first, with no clock on it: the 10 seconds below
      // are the prompt's, and reading that page never runs them out.
      signer.beforePrompt()
      if (generation != accountGeneration) return false
      // Resuming gives authority back: the approval key signs KIFF's request, behind its own fingerprint. A confirmation still
      // unanswered after 10 seconds is cancelled, the prompt with it, so a late answer sends nothing (#464 item 18).
      kotlinx.coroutines.withTimeoutOrNull(RESUME_CONFIRM_MS) {
        confirmGrant("tafs.resume.v1|$tenant|${tafId ?: "*"}", name?.let { Words.Taf.Halt.resumePrompt(taf = it) } ?: Words.Taf.Halt.resumeAllPrompt)
      } ?: throw bot.tafs.app.signing.ConfirmationTimedOut()
      if (generation != accountGeneration) return false
      kiff.tenant = tenant
      val signer = signer
      kiff.setupSigner = { signer.signConfirmed(it) }
      // With the approval key, its fingerprint is asked as KIFF's request is signed: the same 10 seconds bound it.
      val confirm = kiff.approvalSigner
      val bounded: (suspend (() -> ByteArray) -> String)? = confirm?.let { c ->
        { built -> kotlinx.coroutines.withTimeoutOrNull(RESUME_CONFIRM_MS) { c(built) } ?: throw bot.tafs.app.signing.ConfirmationTimedOut() }
      }
      kiff.approvalSigner = bounded
      try {
        kiff.resume(tafId)
      } finally {
        // Put back only if nothing changed it meanwhile (a sign-out clears it).
        if (kiff.approvalSigner === bounded) kiff.approvalSigner = confirm
      }
    } catch (e: SignerException) {
      if (generation == accountGeneration) haltFailed(notSigned(e, Words.Taf.Halt.notResumedUnconfirmed))
      return false
    } catch (_: KiffError.ApprovalKeyRequired) {
      haltFailed(KiffClient.APPROVAL_KEY_LOST)
      return false
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) haltFailed(name?.let { Words.Taf.Halt.kiffNotResumed(taf = it, why = ErrorWords.of(e)) } ?: Words.Taf.Halt.kiffNotResumedAll(why = ErrorWords.of(e)))
      return false
    } finally {
      kiff.setupSigner = null
    }
    if (generation != accountGeneration) return false
    val halt = try {
      cloud.releaseHalt(key.ifEmpty { null })
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) haltFailed(name?.let { Words.Taf.Halt.cloudNotResumed(taf = it, why = ErrorWords.of(e)) } ?: Words.Taf.Halt.cloudNotResumedAll(why = ErrorWords.of(e)))
      return false
    }
    if (generation != accountGeneration) return false
    _state.update { it.copy(halts = it.halts + (tafId.orEmpty() to halt)) }
    // Resuming the whole account: a taf read as halted while the account was is read again from tafs cloud, so it isn't
    // still drawn halted after a resume every service took (the Play review account, 16 Dec).
    if (tafId == null) {
      _state.value.halts.filter { (id, h) -> id.isNotEmpty() && !h.running }.keys.forEach { refreshHalt(it) }
    }
    refresh()
    return true
  }

  // MARK: Usage

  /** Reads the period's usage: from KIFF signed in, a made-up month in the sample. */
  // MARK: Buying through Google Play

  private var purchasesListening: Job? = null

  /**
   * Once signed in, with Play Billing in this build: each purchase goes to KIFF for this account, and is finished only after
   * KIFF has recorded it. What Play reports while the app runs is sent as it comes, and what wasn't finished is sent again now.
   */
  private suspend fun startPurchases() {
    if (!playBilling || _state.value.mode != Mode.kiff) return
    _state.update { it.copy(playBilling = true) }
    purchases.record = { product, token, request -> kiff.recordGooglePurchase(product, token, request) }
    purchases.recorded = { refreshUsage(); refresh() }
    if (purchasesListening?.isActive != true) {
      purchasesListening = scope.launch { purchases.updates.collect { purchases.deliver(it, null) } }
    }
    attempt { purchases.sendUnfinished() }
  }

  /** Reads Play's names and prices for what KIFF sells, when buying is offered here. */
  suspend fun loadStore() {
    if (!_state.value.offersPurchases) return
    // KIFF's usage names the store's products today; its offering (app 1.2) names the plans' and packs' too.
    val ids = (_state.value.usage?.store?.googleProducts.orEmpty() + _planAndReady.value.offering?.items.orEmpty().mapNotNull { it.product }).distinct()
    if (ids.isEmpty()) return
    purchases.load(ids)
    val unfinished = purchases.anyUnfinished()
    _state.update {
      it.copy(
        storeProducts = purchases.products.value, storeLoaded = purchases.loaded.value, storeFailed = purchases.loadFailed.value,
        restoreShown = unfinished != false || it.purchaseNote?.offersRestore == true,
      )
    }
  }

  // MARK: Asking an admin for tasks

  /** Asks the account's admins for a pack. False, saying why, when KIFF didn't take it. */
  suspend fun askForPack(pack: String?, reason: String): Boolean {
    _state.update { it.copy(tasksMessage = null) }
    if (_state.value.mode != Mode.kiff) return false
    return try {
      kiff.askForPack(pack, reason.trim())
      refreshUsage()
      true
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      _state.update { it.copy(tasksMessage = Words.Billing.Request.notSent(why = ErrorWords.of(e))) }
      false
    }
  }

  /** Takes back this person's request. */
  suspend fun withdrawRequest(id: String) {
    _state.update { it.copy(tasksMessage = null) }
    if (_state.value.mode != Mode.kiff) return
    try {
      kiff.withdrawRequest(id)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      _state.update { it.copy(tasksMessage = Words.Billing.Request.notWithdrawn(why = ErrorWords.of(e))) }
    }
    refreshUsage()
  }

  /** Declines a member's request, with a note they'll read: the admin's answer, behind one confirmation, signed. */
  suspend fun declineRequest(id: String, note: String): Boolean {
    _state.update { it.copy(tasksMessage = null) }
    val tenant = kiffTenant
    if (_state.value.mode != Mode.kiff || tenant == null) return false
    if (!_state.value.sessionHasKey) {
      _state.update { it.copy(tasksMessage = Words.SignIn.againToSignDevice(bot.tafs.app.model.ThisDevice.word)) }
      return false
    }
    val generation = accountGeneration
    try {
      signer.sign("tafs.decline-request.v1|$tenant|$id".toByteArray(), Words.Billing.Request.declinePrompt)
    } catch (_: SignerException) {
      return false
    }
    if (generation != accountGeneration) return false
    val signer = signer
    kiff.tenant = tenant
    kiff.setupSigner = { signer.signConfirmed(it) }
    try {
      kiff.declineRequest(id, note.trim())
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation != accountGeneration) return false
      _state.update { it.copy(tasksMessage = Words.Billing.Request.notDeclined(why = ErrorWords.of(e))) }
      refreshUsage()
      return false
    } finally {
      kiff.setupSigner = null
    }
    refreshUsage()
    return true
  }

  /**
   * Buys Solo or a pack for the account, answering a member's request when there is one. How it went is said under what was
   * tapped; a request's, on the request. Play's offers are read again after, whatever the outcome.
   */
  suspend fun buy(product: String, requestId: String? = null) {
    _state.update { it.copy(tasksMessage = null, purchaseNote = null) }
    val token = _state.value.usage?.store?.appAccountToken
    if (!_state.value.offersPurchases || token == null) {
      _state.update { it.copy(tasksMessage = Words.Billing.adminAddsTasks) }
      return
    }
    _state.update { it.copy(buying = product) }
    val outcome = purchases.buy(product, token, requestId)
    val words = buyWords(outcome)
    // Solo is on only once KIFF reads it so: the balance, read again once KIFF recorded the purchase, offers packs and no longer
    // Solo (KIFF offers packs only on Solo). Then its own line says so, as iOS's does (the owner's gap 1); pending, not recorded
    // or cancelled keep their own words.
    val soloOn = outcome == PurchaseOutcome.Done && product == _state.value.usage?.store?.googleSoloProduct &&
      _state.value.balance?.balance?.let { it.offers("packs") && !it.offers("solo") } == true
    _state.update {
      if (requestId != null) it.copy(buying = null, tasksMessage = words ?: it.tasksMessage)
      else if (soloOn) it.copy(buying = null, purchaseNote = PurchaseNote(PurchaseNote.SOLO_ON, Words.Billing.soloOn))
      else it.copy(buying = null, purchaseNote = words?.let { w -> PurchaseNote(product, w, offersRestore = outcome.offersRestore) })
    }
    loadStore()
  }

  /**
   * Buys one of KIFF's Solo plans (docs/accounts.md, Solo Plus and Solo Max), by its id on a row KIFF lists, through Google Play:
   * with no plan, a first purchase; on a plan Google Play bills, a change from it, replacing the current subscription in the mode
   * KIFF sent (`google_replacement`, one to one, or no change at all). Only for whoever manages billing, while the balance offers
   * the tiers (`buy.tiers`), one flow at a time. The product is always the row's own `google_product`; the old token is the one
   * Play lists for this account's current plan. KIFF records it, as Solo; `current` stays KIFF's, read again afterwards.
   */
  suspend fun buyPlan(planId: String) {
    val s = _state.value
    if (s.mode != Mode.kiff || s.buying != null || !s.offersPurchases || !s.managesBilling) return
    if (s.balance?.balance?.offers("tiers") != true) return
    val usage = s.usage ?: return
    val store = usage.store ?: return
    val token = store.appAccountToken ?: return
    val rows = store.tiers.ifEmpty { store.choices }
    val plan = rows.firstOrNull { it.id == planId } ?: return
    // The rows' own rule: never the current plan, Solo from no plan, another store's plan, or a mode this app doesn't know.
    if (!bot.tafs.app.kiff.planBuyable(plan, usage, s.managesBilling, offersTiers = true, listed = s.storeProducts.keys)) return
    val product = plan.googleProduct ?: return
    val current = rows.firstOrNull { it.current }
    val change = if (current == null) null else {
      // A change here replaces Play's own subscription, in KIFF's mode only.
      val mode = bot.tafs.app.billing.Replacement.mode(plan.googleReplacement) ?: return
      val old = current.googleProduct ?: return
      val oldToken = purchases.currentSubscription(old, token)
      if (oldToken == null) {
        _state.update { it.copy(purchaseNote = PurchaseNote(product, Words.Billing.playCouldntRead)) }
        return
      }
      bot.tafs.app.billing.PlanChange(oldToken, mode)
    }
    _state.update { it.copy(tasksMessage = null, purchaseNote = null, buying = product) }
    val outcome = purchases.buy(product, token, change = change)
    // A downgrade Play makes at the renewal: KIFF's own line for it says when.
    val words = if (outcome == PurchaseOutcome.Scheduled) plan.changeNote else buyWords(outcome)
    _state.update { it.copy(buying = null, purchaseNote = words?.let { w -> PurchaseNote(product, w, offersRestore = outcome.offersRestore) }) }
    loadStore()
  }

  /**
   * Buys what a plan card or a pack offers (app 1.2), as KIFF's offering says: only an item KIFF marks `buy`, that Play lists now,
   * for whoever manages billing. A change from the plan this account is on replaces Play's own subscription in KIFF's mode
   * ([bot.tafs.app.kiff.OfferItem.googleReplacement]); a mode this app doesn't know buys nothing. KIFF hears of it from Play.
   */
  suspend fun buyOffered(itemId: String) {
    val s = _state.value
    if (s.mode != Mode.kiff || s.buying != null || !s.offersPurchases || !s.managesBilling) return
    val offering = _planAndReady.value.offering ?: return
    val item = offering.items.firstOrNull { it.id == itemId } ?: return
    val product = item.product ?: return
    if (!offering.buyable(item) || product !in s.storeProducts) return
    val token = s.usage?.store?.appAccountToken ?: return
    val current = offering.plans.firstOrNull { it.current }
    val refused = { _state.update { it.copy(purchaseNote = PurchaseNote(product, Words.Billing.playCouldntRead)) } }
    // A plan bought where the account already has one replaces Play's subscription, never starts a second one beside it. KIFF
    // says so by naming what changing to it does ([OfferItem.change]), by billing the plan on Google Play, or by marking a plan
    // current. Then the current plan's product, Play's token for it on this account, and KIFF's replacement mode are all needed:
    // without any of them nothing is bought (KIFF can leave the current plan out of what's on sale; qa 3 Dec).
    val change = if (!offering.replaces(item)) null else {
      val mode = bot.tafs.app.billing.Replacement.mode(item.googleReplacement)
      val old = current?.product
      val oldToken = old?.let { purchases.currentSubscription(it, token) }
      if (mode == null || oldToken == null) {
        refused()
        return
      }
      bot.tafs.app.billing.PlanChange(oldToken, mode)
    }
    _state.update { it.copy(tasksMessage = null, purchaseNote = null, buying = product) }
    val generation = accountGeneration
    val outcome = purchases.buy(product, token, change = change)
    // Signed out or another account while Play's sheet was open: what Play answered is no longer this screen's to say.
    if (generation != accountGeneration) return
    refreshUsage()
    if (generation != accountGeneration) return
    // Solo bought from its card: "Solo is on" once KIFF reads it so, as Solo's own button says it (the owner's gap 1). A downgrade
    // Play makes at the renewal: KIFF's own line for it says when. Anything else, the purchase's own words.
    val soloOn = outcome == PurchaseOutcome.Done && product == _state.value.usage?.store?.googleSoloProduct &&
      _state.value.balance?.balance?.let { it.offers("packs") && !it.offers("solo") } == true
    val words = if (outcome == PurchaseOutcome.Scheduled) item.changeNote else buyWords(outcome)
    // A plan Play took (done, held, or changing at the renewal with KIFF's line for it): Choose a plan closes and the confirmation
    // sheet says so, in place of a note on the list. Done waits for KIFF to read the plan as the account's; held and scheduled keep
    // their own words. Anything else (not recorded, not added, cancelled, failed, a change at the renewal KIFF has no line for) keeps
    // today's lines, with Choose a plan open.
    val confirms = outcome == PurchaseOutcome.Done || outcome == PurchaseOutcome.Pending || (outcome == PurchaseOutcome.Scheduled && words != null)
    if (item.kind == bot.tafs.app.kiff.OfferItem.PLAN && confirms) {
      _state.update { it.copy(buying = null, purchaseNote = null) }
      confirmReads = 0
      _purchaseConfirm.value = PurchaseConfirm(item.id, waiting = true, words = if (outcome == PurchaseOutcome.Done) null else words)
      settleConfirm()
      return
    }
    _state.update {
      if (soloOn) it.copy(buying = null, purchaseNote = PurchaseNote(PurchaseNote.SOLO_ON, Words.Billing.soloOn))
      else it.copy(buying = null, purchaseNote = words?.let { w -> PurchaseNote(product, w, offersRestore = outcome.offersRestore) })
    }
  }

  /** Whether KIFF's offering, as last read, marks this plan as the account's. */
  private fun planCurrent(item: String): Boolean = _planAndReady.value.offering?.items?.any { it.id == item && it.current } == true

  /** How many of [CONFIRM_WAITS_MS]'s reads the confirmation shown has had: a wait started again goes on from there. */
  private var confirmReads = 0

  /**
   * While the confirmation waits on KIFF (frame 3): reads only KIFF's offering, after each of [CONFIRM_WAITS_MS] in turn (backing
   * off, under a minute in all), since its `current` is all the wait looks at. Once KIFF marks the bought plan current, or when the
   * reads run out, Plan & usage is read once in full, and [settleConfirm] turns the sheet into frame 2 if KIFF has the plan. Run by
   * the sheet, so it stops when the sheet goes; a wait started again goes on with the reads left. A sign-out or another account
   * stops it, and a sheet held in Play's own words is never read again.
   */
  suspend fun awaitPurchaseConfirmed() {
    val generation = accountGeneration
    val item = _purchaseConfirm.value?.item ?: return
    while (confirmReads < CONFIRM_WAITS_MS.size) {
      val shown = _purchaseConfirm.value ?: return
      if (!shown.waiting || shown.words != null || shown.notAdded) return
      kotlinx.coroutines.delay(CONFIRM_WAITS_MS[confirmReads])
      confirmReads++
      val offering = readOfferingQuietly()
      if (generation != accountGeneration || _purchaseConfirm.value?.item != shown.item) return
      if (offering != null) _planAndReady.update { it.copy(offering = offering, offeringError = null) }
      if (planCurrent(shown.item) || confirmReads == CONFIRM_WAITS_MS.size) {
        refreshUsage()
        break
      }
    }
    // The reads ran out and KIFF still doesn't read the plan as the account's: the sheet says so, with Try again, never a wait
    // with no end. KIFF has the purchase (the sheet waits only on Done), so Restore, which sends only what Play holds
    // unacknowledged, isn't offered. Only for the sheet and the account this wait began with: the full read above can outlast
    // either (a sheet replaced or an account changed during one of the loop's reads is caught right after that read).
    if (generation != accountGeneration) return
    val shown = _purchaseConfirm.value ?: return
    if (shown.item == item && shown.waiting && shown.words == null && !shown.notAdded && !planCurrent(item)) {
      _purchaseConfirm.value = shown.copy(notAdded = true)
    }
  }

  /** Try again on a sheet whose reads ran out: the reads start over, and frame 2 follows if KIFF has added the plan by then. */
  fun checkPurchaseAgain() {
    val shown = _purchaseConfirm.value ?: return
    if (!shown.notAdded) return
    confirmReads = 0
    _purchaseConfirm.value = shown.copy(notAdded = false)
  }

  /**
   * KIFF's offering for the wait. A failed read counts as one and says nothing: Choose a plan keeps the plans and the state its own
   * reads left, never "couldn't be read" from a read it didn't make.
   */
  private suspend fun readOfferingQuietly(): bot.tafs.app.kiff.Offering? = try {
    kiff.offering(purchases.country())
  } catch (e: CancellationException) {
    throw e
  } catch (e: Exception) {
    null
  }

  /**
   * After every read of Plan & usage while a confirmation waits: once KIFF's offering marks the bought plan current, the sheet is
   * frame 2. Solo then keeps "Solo is on" on the buy panel, set here and not on Done, so a sheet closed early loses nothing, and only
   * when KIFF's balance says Solo is on (it offers packs and no longer Solo), as before.
   */
  private fun settleConfirm() {
    val shown = _purchaseConfirm.value ?: return
    if (shown.words != null || !planCurrent(shown.item)) return
    if (shown.waiting) _purchaseConfirm.value = shown.copy(waiting = false)
    val product = _planAndReady.value.offering?.items?.firstOrNull { it.id == shown.item }?.product
    val s = _state.value
    val soloOn = product != null && product == s.usage?.store?.googleSoloProduct &&
      s.balance?.balance?.let { it.offers("packs") && !it.offers("solo") } == true
    if (soloOn) _state.update { it.copy(purchaseNote = PurchaseNote(PurchaseNote.SOLO_ON, Words.Billing.soloOn)) }
  }

  /** Done, or Plan & usage closed: the sheet closes and opens nothing else ("Solo is on" was set when KIFF read the plan). */
  fun dismissPurchaseConfirm() {
    _purchaseConfirm.value = null
  }


  /** Brings back this Google account's purchases not finished yet, and sends each to KIFF. */
  suspend fun restorePurchases() {
    _state.update { it.copy(tasksMessage = null, purchaseNote = null) }
    if (!_state.value.offersPurchases) return
    _state.update { it.copy(buying = PurchaseNote.RESTORE) }
    val outcome = purchases.restore()
    val words = when (val o = outcome) {
      PurchaseOutcome.Done -> Words.Billing.restored
      // Never "restored" when nothing came back.
      PurchaseOutcome.NothingToRestore -> Words.Billing.nothingToRestore
      is PurchaseOutcome.NotRecorded -> Words.Billing.restoredNotRecorded
      is PurchaseOutcome.NotAdded -> o.why
      is PurchaseOutcome.NeedsSupport -> o.why
      is PurchaseOutcome.Failed -> Words.Billing.notRestored(why = o.why)
      else -> null
    }
    _state.update { it.copy(buying = null, purchaseNote = words?.let { PurchaseNote(PurchaseNote.RESTORE, it, offersRestore = outcome.offersRestore) }) }
    loadStore()
  }

  private fun buyWords(o: PurchaseOutcome): String? = when (o) {
    PurchaseOutcome.Done, PurchaseOutcome.Cancelled, PurchaseOutcome.NothingToRestore, PurchaseOutcome.Scheduled -> null
    PurchaseOutcome.Pending -> Words.Billing.pendingCredits
    PurchaseOutcome.NotConfirmed -> Words.Billing.playDidntConfirm
    is PurchaseOutcome.NotRecorded -> Words.Billing.boughtNotRecorded
    is PurchaseOutcome.NotAdded -> o.why
    is PurchaseOutcome.NeedsSupport -> o.why
    // Play unreachable is said on its own, with what to do: nothing was bought.
    is PurchaseOutcome.Failed -> if (o.why == bot.tafs.app.billing.Purchases.PLAY_UNREACHABLE) o.why else Words.Billing.notBought(why = o.why)
  }

  /**
   * Raise the limit (docs/accounts.md#the-balance): one step more on the spend limit, for the person the balance offers it to
   * (`raise`). KIFF's `PUT /v1/me/usage/limit`, signed by the device key once the person confirms, as KIFF takes it (a phone-signed
   * route, not the approval key's); KIFF refuses a replayed signature, so one tap is one step. Then the balance is read again.
   */
  suspend fun raiseLimit(): Boolean {
    if (_state.value.mode != Mode.kiff || _state.value.raising || _state.value.balanceStale) return false
    // The raise names the limit it raises from, and only one the screen showed: none read or none drawn, nothing signed.
    val from = _state.value.balance?.balance?.raise?.signedFrom ?: return false
    val tenant = kiffTenant
    if (!_state.value.sessionHasKey || tenant == null) {
      _state.update { it.copy(raiseError = Words.SignIn.againToSignDevice(bot.tafs.app.model.ThisDevice.word)) }
      return false
    }
    val generation = accountGeneration
    _state.update { it.copy(raising = true, raiseError = null) }
    // Busy until the balance is read after KIFF took it: never a second tap against the limit from before.
    var sent = false
    try {
      signer.sign("tafs.raise-limit.v1|$tenant|$from".toByteArray(), Words.Usage.RaiseLimit.prompt)
      if (generation != accountGeneration) return false
      kiff.tenant = tenant
      val signer = signer
      kiff.setupSigner = { signer.signConfirmed(it) }
      kiff.raiseLimit(from)
      sent = true
    } catch (e: SignerException) {
      if (generation == accountGeneration) _state.update { it.copy(raiseError = notSigned(e, Words.Common.notDoneUnconfirmed)) }
      return false
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation != accountGeneration) return false
      val server = e as? KiffError.Server
      if (server?.status == 409 && server.refused("limit_changed")) {
        // Someone else raised it, or the screen was from before: read it again, and the raise is offered from the new limit.
        readBalanceNow(generation)
        // The app's own words, as iPhone's: KIFF's say to read it again, which the app has just done.
        _state.update { it.copy(raiseError = bot.tafs.app.model.UsageWords.LIMIT_CHANGED) }
      } else if (server?.status == 409 && server.refused("limit_ceiling")) {
        // KIFF's words say to contact it; the app's, the same as iPhone's, where it sends none.
        _state.update { it.copy(raiseError = server.words ?: bot.tafs.app.model.UsageWords.LIMIT_CEILING) }
      } else {
        _state.update { it.copy(raiseError = server?.words ?: Words.Usage.RaiseLimit.notRaised(why = ErrorWords.of(e))) }
      }
      return false
    } finally {
      kiff.setupSigner = null
      if (!sent && generation == accountGeneration) _state.update { it.copy(raising = false) }
    }
    if (generation != accountGeneration) return false
    // KIFF has it: read again, so the balance says the new limit. A read that fails marks what's shown stale.
    val read = try {
      attempt { cloud.balance() }
    } finally {
      if (generation == accountGeneration) _state.update { it.copy(raising = false) }
    }
    if (generation == accountGeneration) _state.update { if (read != null) it.copy(balance = read, balanceStale = false, balanceError = null) else it.copy(balanceStale = true) }
    return true
  }

  /** Read it again, after a raise whose read failed: reads the balance and nothing else. Signs nothing. */
  suspend fun readBalance() {
    if (_state.value.mode != Mode.kiff || _state.value.readingBalance) return
    val generation = accountGeneration
    _state.update { it.copy(readingBalance = true) }
    val read = try { attempt { cloud.balance() } } finally { if (generation == accountGeneration) _state.update { it.copy(readingBalance = false) } }
    if (generation == accountGeneration && read != null) _state.update { it.copy(balance = read, balanceStale = false, balanceError = null) }
  }

  suspend fun refreshUsage() {
    when (_state.value.mode) {
      Mode.signedOut -> _state.update {
        it.copy(usage = null, balance = null, balanceError = null, balanceStale = false, credits = null, creditsError = null, tafCredits = null)
      }
      // The sample is the demo: a balance and credits, as tafs cloud words them.
      Mode.sample -> _state.update { it.copy(usage = null, usageError = null, balance = bot.tafs.app.model.SampleCredits.balance, credits = bot.tafs.app.model.SampleCredits.credits(it.creditsPrevious)) }
      Mode.kiff -> {
        val generation = accountGeneration
        // The balance first: what Plan & usage opens on.
        readBalanceNow(generation)
        // KIFF's usage read, for the store, who bills the plan and requests; the balance doesn't wait on it.
        try {
          val read = kiff.usage()
          if (generation != accountGeneration) return
          _state.update { it.copy(usage = read, usageError = null) }
          // What KIFF sells here, with Play's billing country for KIFF's words only; a KIFF without it leaves Plan & usage as today.
          if (_state.value.offersPurchases) {
            try {
              val offering = kiff.offering(purchases.country())
              if (generation == accountGeneration) _planAndReady.update { it.copy(offering = offering, offeringError = null) }
            } catch (e: CancellationException) {
              throw e
            } catch (e: Exception) {
              // A read that failed keeps the plans already read; the plans screen says why, with Read again (as iOS).
              if (generation == accountGeneration) _planAndReady.update { it.copy(offeringError = Words.Billing.plansCouldNotRead(why = ErrorWords.of(e))) }
            }
          }
          loadStore()
        } catch (e: CancellationException) {
          throw e
        } catch (e: Exception) {
          if (generation == accountGeneration) _state.update { it.copy(usageError = Words.Usage.notRead(why = ErrorWords.of(e))) }
        }
        readCredits(_state.value.creditsPrevious)
        if (generation == accountGeneration) settleConfirm()
      }
    }
  }

  /**
   * The balance as a refresh reads it: a 404 (a tafs cloud from before it) shows none, and a failure keeps what was read and says
   * why, in tafs cloud's words where it sends some. After a raise whose read failed, a read that works clears the stale mark.
   */
  private suspend fun readBalanceNow(generation: Int) {
    try {
      val read = cloud.balance()
      if (generation == accountGeneration) _state.update { it.copy(balance = read, balanceError = null, balanceStale = if (read != null) false else it.balanceStale) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(balanceError = (e as? CloudError)?.words ?: Words.Usage.balanceNotRead(why = ErrorWords.of(e))) }
    }
  }

  /** Shows this period's credits, or the period before's with [previous]. */
  suspend fun showCreditsPeriod(previous: Boolean) {
    when (_state.value.mode) {
      Mode.sample -> _state.update { it.copy(credits = bot.tafs.app.model.SampleCredits.credits(previous), creditsPrevious = previous) }
      Mode.kiff -> readCredits(previous)
      Mode.signedOut -> {}
    }
  }

  /**
   * Plan & usage's export (tafs#2793, `GET /v1/usage/credits.csv`): the period's file, asked for with this person's session.
   * tafs cloud decides who gets it (`billing.manage`) and offers the rows only to them; any refusal comes back in its words.
   * Nothing is kept: the file goes to the share sheet. A file for an account signed out of meanwhile is dropped.
   */
  suspend fun exportCredits(period: String): bot.tafs.app.kiff.CreditsFileResult {
    if (_state.value.mode != Mode.kiff || period !in bot.tafs.app.kiff.CreditsExport.PERIODS) return bot.tafs.app.kiff.CreditsFileResult.Refused(Words.Error.signInFirst)
    val generation = accountGeneration
    return try {
      val file = cloud.creditsCsv(period)
      if (generation == accountGeneration) file else bot.tafs.app.kiff.CreditsFileResult.Refused(Words.Error.signInFirst)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      bot.tafs.app.kiff.CreditsFileResult.Refused(ErrorWords.of(e))
    }
  }

  private suspend fun readCredits(previous: Boolean) {
    val generation = accountGeneration
    _state.update { it.copy(readingCredits = true) }
    try {
      val read = cloud.credits(previous)
      if (generation == accountGeneration) _state.update { it.copy(credits = read, creditsPrevious = previous, creditsError = null) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      // tafs cloud's words when it can't read KIFF (503); what was shown stays, said as not read now.
      if (generation == accountGeneration) _state.update { it.copy(creditsError = (e as? CloudError)?.words ?: Words.Usage.creditsNotRead(why = ErrorWords.of(e))) }
    } finally {
      if (generation == accountGeneration) _state.update { it.copy(readingCredits = false) }
    }
  }

  /**
   * Opens one taf's runs in the period shown, from its Credits row or its page's Usage row ([taf] is tafs cloud's id for it). With
   * no sheet open yet, a read that fails says why in the "Not done" alert; one from before credits (404) opens nothing.
   */
  suspend fun openTafCredits(taf: String) {
    if (_state.value.mode != Mode.kiff) return
    val generation = accountGeneration
    _state.update { it.copy(tafCreditsError = null, requestError = null) }
    try {
      val read = cloud.tafCredits(taf, _state.value.creditsPrevious) ?: return
      if (generation == accountGeneration) _state.update { it.copy(tafCredits = read) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation != accountGeneration) return
      val words = (e as? CloudError)?.words ?: Words.Usage.tafRunsNotRead(why = ErrorWords.of(e))
      if (_state.value.tafCredits == null) fail(words) else _state.update { it.copy(tafCreditsError = words) }
    }
  }

  /** The next page of the open taf's runs, after the last one read. */
  suspend fun moreTafCredits() {
    val open = _state.value.tafCredits ?: return
    val after = open.next ?: return
    if (_state.value.readingCredits) return
    val generation = accountGeneration
    _state.update { it.copy(readingCredits = true, tafCreditsError = null) }
    try {
      val page = cloud.tafCredits(open.taf, !open.period.current, after) ?: return
      if (generation == accountGeneration) _state.update {
        // Only onto the list it follows: one closed or opened again since keeps its own.
        if (it.tafCredits?.taf != open.taf || it.tafCredits.next != after) it
        else it.copy(tafCredits = page.copy(items = it.tafCredits.items + page.items.filter { r -> it.tafCredits.items.none { o -> o.run == r.run } }))
      }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (generation == accountGeneration) _state.update { it.copy(tafCreditsError = (e as? CloudError)?.words ?: Words.Usage.moreRunsNotRead(why = ErrorWords.of(e))) }
    } finally {
      if (generation == accountGeneration) _state.update { it.copy(readingCredits = false) }
    }
  }

  fun closeTafCredits() = _state.update { it.copy(tafCredits = null, tafCreditsError = null) }

  /** Opens a run's request from its Credits row, on the taf tafs cloud names by its own id. */
  suspend fun openCreditsRun(taf: String, run: String) {
    val tafId = _state.value.tafs.firstOrNull { it.cloudId == taf }?.id
    if (tafId == null) {
      _state.update { it.copy(requestError = Words.NeedsYou.requestTafMissing) }
      return
    }
    openRequest(tafId, run)
  }

  /** The plan, for Settings' Plan card and Home's line: tafs cloud's balance, as each refresh reads it. */
  private suspend fun refreshPlan(generation: Int) = readBalanceNow(generation)

  private fun fail(words: String) = _state.update { it.copy(lastError = words) }

  /** The "Not done" alert was read. */
  fun dismissError() = _state.update { it.copy(lastError = null) }

  private fun resolve(call: HeldCall) = _state.update { s -> s.copy(held = s.held.filterNot { it.id == call.id }) }

  private fun update(taf: Taf) = _state.update { s -> s.copy(tafs = s.tafs.map { if (it.id == taf.id) taf else it }) }

  private fun amountLine(p: ProposedAction, withAmount: (String) -> String, alone: String): String =
    p.amount?.let { withAmount(it.formatted) } ?: alone

  private fun entry(tafId: String, kind: RecordEntry.Kind, title: String, detail: String, proposed: ProposedAction? = null, signature: String? = null) =
    RecordEntry(tafId = tafId, kind = kind, title = title, detail = detail, at = clock(), signature = signature,
      ownerApproved = if (kind == RecordEntry.Kind.approved) true else null, amountText = proposed?.amount?.formatted,
      // The sample's calls with an amount are refunds and payments: they move money.
      moneyMoved = if (proposed?.amount != null) true else null)

  private fun log(tafId: String, kind: RecordEntry.Kind, title: String, detail: String, proposed: ProposedAction? = null) =
    _state.update { it.copy(record = listOf(entry(tafId, kind, title, detail, proposed)) + it.record) }

  /**
   * Records the owner's answer where the call was held, under the id KIFF's record gives it (its proposal's), so it
   * folds the card in place, a refresh doesn't lose it, and once KIFF records the outcome the two are one line
   * (kiff/tafs#138, item 51).
   */
  private fun decide(call: HeldCall, kind: RecordEntry.Kind, title: String, detail: String, signature: String?) {
    val key = call.proposalId ?: call.kiffId
    val id = key?.let(KiffMapping::recordId) ?: newId()
    val line = entry(call.tafId, kind, title, detail, call.proposed, signature).copy(id = id, at = call.heldAt, byYou = true)
    _state.update { s -> s.copy(record = listOf(line) + s.record.filterNot { it.id == id }) }
    if (call.kiffId != null) decided[id] = line
  }

  private fun save() {
    val s = _state.value
    // Only the sample is kept on the phone; a KIFF account's data is KIFF's.
    if (s.mode != Mode.sample) return
    store?.save(SampleStore.Snapshot(s.tafs, s.held, s.record, s.scriptPosition, s.templateOf))
  }

  /** The held call's page in KIFF, where it can be answered today; null for the sample's. */
  fun answerPage(call: HeldCall): String? = call.kiffId?.let { kiff.answerPage(it) }

  class Factory(
    private val store: SampleStore?,
    private val signer: ApprovalSigning,
    private val kiff: KiffClient,
    private val cloud: TafsCloud,
    private val secrets: SecretStore,
    private val deviceName: String,
    private val push: PushPlatform = NoPush,
    private val planque: PlanqueClient = PlanqueClient(bot.tafs.app.kiff.UrlConnectionTransport()),
    private val vendorSignIn: VendorSignIn = NoVendorSignIn,
    private val appSignInTab: VendorSignIn = NoVendorSignIn,
    private val purchases: Purchases = Purchases(NoPlayStore),
    private val playBilling: Boolean = false,
    private val openedFiles: java.io.File? = null,
  ) : ViewModelProvider.Factory {
    @Suppress("UNCHECKED_CAST")
    override fun <T : ViewModel> create(modelClass: Class<T>): T =
      AppModel(
        store, signer, kiff, cloud, secrets, deviceName = deviceName, push = push, planque = planque, vendorSignIn = vendorSignIn,
        appSignInTab = appSignInTab, purchases = purchases, playBilling = playBilling, openedFiles = openedFiles ?: java.io.File(System.getProperty("java.io.tmpdir"), "attachments"),
      ) as T
  }

  companion object {
    /** How often an open phone looks for a computer's ask by itself, while tafs is in front. */
    const val ASKS_LOOK_MS = 30_000L

    /**
     * The grant planque answered for an ask's [digest], only where this phone worked that same digest out again over the words
     * that came ([Grant.digestMatches]): never one whose words it couldn't check, nor another digest than the ask's. As the iPhone's.
     */
    internal fun askedGrant(read: Grant?, digest: String): Grant? = read?.takeIf { it.digestMatches && it.digest == digest }

    /** The log tag of this phone's asks reads: their outcome and status, never their content. */
    const val ASKS_LOG = "tafs.asks"
    /** A refresh's read that failed, by which and how long it took, numbers only ([timedRead]). */
    const val REFRESH_LOG = "tafs.refresh"

    /** How often a held approval window is renewed by use, at most ([usedApp]). */
    val WINDOW_RENEW_EVERY: java.time.Duration = java.time.Duration.ofSeconds(30)

    /**
     * The chat an approval goes back to: only the held call's own taf's chat ([heldBy], its id in tafs cloud), or Coach's. Another
     * taf's chat is never opened, whatever tafs cloud named; none named, none.
     */
    fun backTo(chat: bot.tafs.app.kiff.AskingChat?, heldBy: String): bot.tafs.app.kiff.AskingChat? =
      chat?.takeIf { it.taf == heldBy || it.taf == COACH_AGENT }

    /** The purchase confirmation's waits before each read of KIFF's offering, backing off: 6 reads in 52 s. The buy has just read it. */
    val CONFIRM_WAITS_MS = longArrayOf(2_000, 3_000, 5_000, 8_000, 13_000, 21_000)
    /** The change a held-call push names for an open app: Needs you and the chat read KIFF's held calls again. */
    const val HELD_CHANGE = "held"
    /** tafs cloud's codes for a run that waits on credits. */
    val CREDITS_WAIT = setOf("credits_used_up", "limit_reached", NO_PLAN)
    /** Where the keys of the `not_sent` messages Retry or Edit took are kept, and how many: iOS keeps the same 500. */
    const val NOT_SENT_TAKEN = "tafs.chat.not-sent-taken"
    const val NOT_SENT_KEPT = 500

    /** tafs cloud's refusal of a message when as much as one message can be already waits for the taf (docs/chat.md). */
    const val HELD_FULL = "held_full"

    /** Why a message can't go to a taf that tafs cloud doesn't run. */
    val NOT_ON_CLOUD get() = Words.Chat.notOnCloud

    /**
     * The message this card's approval may sign, rebuilt from what the phone holds: its own account, the card's grant and the
     * digest the person was shown for the connect step; the card's draft and the version the person was shown for the Cards
     * step. Null for an ask that names another grant, draft, digest or version, or a step this app doesn't know, and when
     * nothing was shown: the phone signs nothing it can't rebuild itself from what the person read.
     */
    fun expectedApprovalMessage(
      asked: bot.tafs.app.kiff.ApprovalAsk, c: SetupComponent, tenant: String, shownDigest: String?, shownDraft: String?,
      /** The digests of KIFF's words for the connection's profile as the card showed them (`ProfileWords.approval`); none shown, none. */
      shownProfile: kotlinx.serialization.json.JsonObject? = null,
    ): String? {
      return when (asked.step) {
        "connect" -> {
          val p = asked.planque ?: return null
          val digest = runCatching { p.body.jsonObject["digest"]?.jsonPrimitive?.content }.getOrNull() ?: return null
          // The digest is what the person saw, never the ask's: terms they never read are never signed.
          if (p.grant != c.grant || shownDigest == null || digest != shownDigest) return null
          // The whole approve body is the one the phone builds from what was shown: the digest, and KIFF's profile words' digests
          // when words were shown. tafs cloud's body is signed only when it's that, so another profile, other words, words left
          // out or a field added are never approved as the owner's.
          if (p.body != shownConnectBody(shownDigest, shownProfile)) return null
          "tafs.connect.v1|$tenant|${c.grant}|$digest"
        }
        "cards" -> {
          val k = asked.kiff ?: return null
          val draft = c.draft ?: return null
          if (k.draft != draft || shownDraft == null || k.version != shownDraft) null else "tafs.cards.v1|$tenant|$draft|${k.version}"
        }
        // The key and its Card under one signature the phone builds itself (`kiff.requests.v1`): no message from tafs cloud,
        // and the card's grant at the digest shown, and its draft at the version shown, as for each step alone.
        "key_and_cards", "tools_and_cards" -> {
          val p = asked.planque ?: return null
          val k = asked.kiff ?: return null
          val digest = runCatching { p.body.jsonObject["digest"]?.jsonPrimitive?.content }.getOrNull() ?: return null
          val draft = c.draft ?: return null
          when {
            asked.scheme != "kiff.requests.v1" -> null
            p.grant != c.grant || shownDigest == null || digest != shownDigest -> null
            k.draft != draft || shownDraft == null || k.version != shownDraft -> null
            else -> ""
          }
        }
        else -> null
      }
    }

    /** planque's approve body for what the card showed: the digest, and `kiff_profile` only when KIFF's words were shown. */
    fun shownConnectBody(shownDigest: String, shownProfile: kotlinx.serialization.json.JsonObject?): kotlinx.serialization.json.JsonObject =
      kotlinx.serialization.json.JsonObject(
        buildMap {
          put("digest", kotlinx.serialization.json.JsonPrimitive(shownDigest))
          shownProfile?.let { put("kiff_profile", it) }
        },
      )

    /** How often a thread is read again while a run is at work in it, and how many times at most. */
    const val CHAT_POLL_MS = 2_500L
    const val CHAT_POLL_BUDGET = 150

    /**
     * Whether an ask's step is what the card drew (`signs`): a card that showed its Card as signed takes only a step that signs
     * it (`cards`, `key_and_cards`, `tools_and_cards`); one that showed it as next, any other step. No mark: any step, as before.
     */
    /** A taf with no app's approval card (docs/chat.md): KIFF's draft and no grant. */
    fun isNoAppCard(c: SetupComponent): Boolean = c.type == "approval" && c.grant.isNullOrBlank() && !c.draft.isNullOrBlank()

    /**
     * A no-app card tafs cloud has read and marked as nothing this fingerprint can sign: `signs` sent, `card` false, and no checked
     * words ([noAppWords]). It can't be drawn as it is, so the card says so at once rather than "Reading…"; reading Coach's chat again
     * still draws it, if tafs cloud names its grant or its words later.
     */
    fun unsignableNoAppCard(c: SetupComponent): Boolean = isNoAppCard(c) && c.signs?.card == false && noAppWords(c) == null

    /**
     * Why an open approval card can't be drawn yet, for the diagnostics line (no ids, no words): a no-app card tafs cloud marked
     * unsignable, one still without its words, a card whose grant planque doesn't list, or one that names no grant or draft.
     */
    fun notDrawnWhy(c: SetupComponent, grants: List<Grant>): String = when {
      unsignableNoAppCard(c) -> "no-app card marked unsignable (draft, no grant, signs.card false)"
      isNoAppCard(c) -> "no-app card without its words yet"
      c.grant.isNullOrBlank() -> "card names no grant and no draft"
      grants.none { it.id == c.grant } -> "card's grant not in planque's list (${grants.size} listed)"
      else -> "drawable"
    }

    /**
     * What a taf with no app's approval says it approves, as tafs cloud checked it: its `title` ("Set up ...") and `text`, only on
     * its mark that this fingerprint signs the draft (`signs.card`) and with the draft's version it read (`draft_version`). tafs
     * cloud drops any other words such a card came with, and the phone draws only these, with no direction character. None, and
     * the card offers no Approve: no words drawn, no signature. As the iPhone's `SetupComponent.noAppWords`.
     */
    fun noAppWords(c: SetupComponent): NoAppWords? {
      if (!isNoAppCard(c) || c.signs?.card != true || c.signs?.nothingToSign == true) return null
      // Words that show nothing once drawn (blank, or only characters that draw nothing) are none: no Approve under them.
      fun line(s: String?): String? = s?.takeIf(bot.tafs.app.kiff.KiffMapping::shows)?.let { bot.tafs.app.kiff.KiffMapping.visible(it).trim() }
      // No text of its own when KIFF's lines say what it sets up (a phone line's card): those are drawn instead, never nothing.
      // A text that's sent and draws nothing is no words at all, as a title or version that draws nothing is.
      val text = c.text?.let { line(it) ?: return null }
      return NoAppWords(line(c.title) ?: return null, text, line(c.draftVersion) ?: return null)
    }

    /**
     * What a no-app card is approved under, or none: both checks, neither alone. tafs cloud's checked words ([noAppWords]), and
     * KIFF's draft as this phone read it, the card's own, unsigned and at the words' version, holding no Card, or Cards whose lines
     * KIFF sent whole and this phone draws ([noAppDraft]). Read, never unknown. A card with no text of its own needs those lines:
     * with no Card and no text, nothing would say what it sets up. So what the fingerprint approves is never vouched for by the
     * words' writer only. As the iPhone's `noAppApprovable`.
     */
    fun noAppApprovable(c: SetupComponent, draft: bot.tafs.app.kiff.AgentDraft?): NoAppWords? {
      val words = noAppWords(c) ?: return null
      if (!noAppDraft(draft, c.draft, words.draftVersion)) return null
      // tafs cloud's text is what it says of a draft with no Card; beside Cards it isn't so, and nobody signs over it.
      return words.takeIf { if (draft?.cards.isNullOrEmpty()) it.text != null else it.text == null }
    }

    /**
     * The draft half of a taf with no app's approval, alone: KIFF's draft [id] as this phone read it, unsigned, at [version],
     * holding no Card, or Cards whose lines KIFF sent (`category_lines`), every one placed, so the card draws them as any other
     * Card's ([bot.tafs.app.kiff.DraftLines]: one line it can't place, and there are none). Read, never unknown: Cards null or absent
     * is false, and so are Cards with terms and no words of KIFF's ([bot.tafs.app.kiff.AgentDraft.opensUnworded]). The phone's own no-app card ([noAppApprovable]) and a computer's ask to
     * confirm such a draft (`AskFrame.NoApp`) both stand on it, so the rule is written once.
     */
    fun noAppDraft(draft: bot.tafs.app.kiff.AgentDraft?, id: String?, version: String): Boolean {
      if (draft == null || id.isNullOrBlank() || draft.id != id) return false
      if (draft.signed || draft.version.isBlank() || draft.version != version) return false
      val cards = draft.cards ?: return false
      if (cards.isEmpty()) return true
      // Cards: drawn only from KIFF's own lines, read whole, never from the Cards' terms.
      return draft.lines != null && !draft.opensUnworded
    }

    /**
     * Why a no-app card that has tafs cloud's words isn't approvable on [draft], for the diagnostics line: the same checks as
     * [noAppApprovable], named. None when it is approvable, or when there are no words yet (that card is logged as not drawn).
     */
    fun noAppRefused(c: SetupComponent, draft: bot.tafs.app.kiff.AgentDraft?): String? {
      val words = noAppWords(c) ?: return null
      return when {
        draft == null || draft.id != c.draft -> "draft_not_read"
        draft.signed -> "signed"
        draft.version.isBlank() || draft.version != words.draftVersion -> "version"
        draft.cards == null -> "cards_not_read"
        draft.cards.isEmpty() -> if (words.text == null) "no_text_no_card" else null
        words.text != null -> "text_beside_cards"
        draft.lines == null -> "lines_not_read"
        draft.opensUnworded -> "card_words_missing"
        else -> null
      }
    }

    /** What `connecting` holds while a no-app card's approval is under way: never a grant id, so no grant's card reads as busy. */
    fun noAppConnecting(c: SetupComponent): String = "draft:" + c.draft

    fun stepMatchesMark(signsCard: Boolean?, step: String): Boolean =
      signsCard == null || signsCard == (step in setOf("cards", "key_and_cards", "tools_and_cards"))
    /** How long a live answer stands before a read saying nothing is at work clears it as ended. */
    const val STALE_LIVE_MS = 15_000L
    /** How often the thread is read while a stream is open, for a run that ended without the stream saying so. */
    const val STREAM_CHECK_MS = 30_000L
    /**
     * How long the welcome waits for tafs cloud's answer after the session is taken, before going on without the sheet: the
     * celebration comes within 2 s of signing in, or not at all.
     */
    const val WELCOME_WAIT_MS = 1_500L
    /** How long Sign in again waits for Connect apps' list to hold the sign-in's entry, before leaving Connect apps as it is. */
    const val SIGN_IN_AGAIN_WAIT_MS = 15_000L
    /** After the fast reads, one every [CHAT_SLOW_POLL_MS] while the run still works: about 25 minutes more. */
    const val CHAT_SLOW_POLL_MS = 15_000L
    const val CHAT_SLOW_POLL_BUDGET = 100

    /** How long a run is followed by reads in all, waits counted: as long as before (about 31 minutes). */
    const val CHAT_FOLLOW_MS = CHAT_POLL_MS * CHAT_POLL_BUDGET + CHAT_SLOW_POLL_MS * CHAT_SLOW_POLL_BUDGET

    /**
     * The wait before a chat's next read, [waited] ms into following it, as docs/scale.md asks of every client (back off, with
     * jitter): every [CHAT_POLL_MS] for the first minute, when a reply most often comes; then 5 s to the third minute, 10 s to the
     * sixth, and [CHAT_SLOW_POLL_MS] after. [jitter] in [-1, 0] takes up to a fifth off, so phones don't read in step; never more
     * than the step, so a reply is never later than before.
     */
    fun chatFollowDelay(waited: Long, jitter: Double): Long {
      val step = when {
        waited < 60_000L -> CHAT_POLL_MS
        waited < 180_000L -> 5_000L
        waited < 360_000L -> 10_000L
        else -> CHAT_SLOW_POLL_MS
      }
      return (step * (1.0 + 0.2 * jitter.coerceIn(-1.0, 0.0))).toLong()
    }

    /**
     * Whether the run still waits on its person after this live line: `waiting_for_you` (a card that waits on them, or a held
     * call) says it does; `done`, the last line, keeps what came before; any other says it went on.
     */
    fun stillWaitsOnYou(before: Boolean, state: String): Boolean = when (state) {
      "waiting_for_you" -> true
      "done" -> before
      else -> false
    }

    /** How many times, and how far apart, the list is read for a taf tafs cloud said it set up, until the list has it. */
    const val SET_UP_READS = 3
    const val SET_UP_READ_MS = 3_000L

    /** How long Open again waits for the approval it gave up to stop, before its new one starts; past it, none starts. */
    const val REPLACE_WAIT_MS = 10_000L

    /**
     * How long before each read of planque's grants while a card waits on its grant: 3 s apart for the first minute, when a
     * grant is most likely to be listed, then 10 s apart, ten minutes in all, counted on this phone (never against the card's
     * time, which is tafs cloud's clock). 74 signed reads at most, where 3 s throughout took 200.
     */
    val CARD_GRANT_READ_DELAYS: List<Long> = List(20) { 3_000L } + List(54) { 10_000L }

    /** How often a card that still waits is read once [CARD_GRANT_READ_DELAYS] are over: every two minutes, as on the iPhone. */
    const val CARD_WAITING_READ_MS = 120_000L

    /** A waiting card's reads: [CARD_GRANT_READ_DELAYS], then every [CARD_WAITING_READ_MS] for as long as it waits. */
    fun cardWaitingReads(): Sequence<Long> = CARD_GRANT_READ_DELAYS.asSequence() + generateSequence { CARD_WAITING_READ_MS }

    /** How long a card whose lines changed while it was shown holds its Approve and says so ([draftsChanged]). */
    const val CARD_CHANGED_HOLD_MS = 3_000L

    /**
     * Whether an approval card's Approve waits: for KIFF's words, where its connection has a profile; for a re-ask, until its Card is
     * read; otherwise for the draft the card names, whatever tafs cloud marks it (`signs`), until it's read, and for a moment after
     * its lines changed under the person's eyes. A yes is given only to lines that stand on the screen.
     */
    fun approveWaits(
      c: SetupComponent, draftRead: Boolean, profiled: Boolean, wordsRead: Boolean,
      reask: Boolean = false, reaskRead: Boolean = false, changed: Boolean = false,
    ): Boolean =
      (profiled && !wordsRead) || (if (reask) !reaskRead else c.draft != null && (!draftRead || changed))

    /** How long an open card may wait before it says it couldn't be read, with Try again: the first minute's reads. */
    const val CARD_NOT_READ_MS = 60_000L

    /**
     * The open approval and sign-in cards, by component id, that can't be drawn yet: the card names no grant, or planque doesn't
     * list the one it names. While one does, Coach's thread is read again ([AppModel.readApprovals]).
     */
    fun cardsWaiting(components: List<ShownComponent>, grants: List<Grant>): Set<String> =
      components.asSequence()
        .filter { it.answer == null && (it.component.type == "approval" || it.component.type == "sign_in") }
        // A taf with no app's card names no grant and waits on none, once tafs cloud gave it its words: without them it's read
        // again, and a minute on it says it couldn't be read, as any card does.
        .filter { !isNoAppCard(it.component) || noAppWords(it.component) == null }
        .filter { c -> c.component.grant.let { g -> g == null || grants.none { it.id == g } } }
        .map { it.component.id }
        .toSet()

    /**
     * The drafts that an unanswered approval card in the thread waits on: KIFF hasn't given them to this phone yet ([read] holds
     * the ones it has). While one does, it's read again.
     */
    fun draftsCardsWaitOn(components: List<ShownComponent>, read: Set<String>): Set<String> =
      components.asSequence()
        .filter { it.answer == null && it.component.type == "approval" }
        .mapNotNull { it.component.draft?.takeIf { d -> d.isNotEmpty() } }
        .filter { it !in read }
        .toSet()

    /**
     * The grants whose KIFF words an unanswered approval card waits on ([AppState.profileWordsFor]): its connection has a profile,
     * its words aren't read, and no reason was given for that ([AppState.profileWordsErrors], said on the card). Read again while so.
     */
    fun profilesCardsWaitOn(s: AppState): Set<String> =
      s.coachComponents.asSequence()
        .filter { it.answer == null && it.component.type == "approval" }
        .mapNotNull { it.component.grant }
        .filter { id ->
          s.profileWordsErrors[id] == null &&
            s.grants.firstOrNull { it.id == id }?.let { g -> g.request.profile != null && s.profileWordsFor(g) == null } == true
        }
        .toSet()

    /** The stops of the run's own: it ends with no words for it. */
    val CAP_STOPS = setOf("cost_cap", "turn_cap", "max_token", "refused")

    /** What the chat says when its latest run stopped at a cap, never "…". */
    fun capWords(stop: String, taf: String): String? = when (stop) {
      "cost_cap" -> Words.Chat.Cap.cost(taf = taf)
      "turn_cap" -> Words.Chat.Cap.turns(taf = taf)
      // A reply cut off at its length limit, and the AI declining to go on (docs/chat.md).
      "max_token" -> Words.Chat.Stopped.outOfRoom(taf = taf)
      "refused" -> Words.Chat.Stopped.declined(taf = taf)
      else -> null
    }

    /**
     * A run that failed part-way, with what went through before it stopped, from the run's own record, never its words; each
     * call with the amount KIFF recorded for it once its Record line is read ([amountOf], by the call's key), as iOS's.
     */
    fun failedWords(taf: String, done: List<bot.tafs.app.kiff.DoneCall>, words: String? = null, amountOf: (bot.tafs.app.kiff.DoneCall) -> String? = { null }): String {
      val calls = done.joinToString("; ") { c ->
        val on = KiffMapping.toolWords(c.tool).let { tool -> c.resource?.let { Words.Chat.callOn(tool = tool, resource = it) } ?: tool }
        amountOf(c)?.takeIf { it.isNotBlank() }?.let { "$on, $it" } ?: on
      }
      // tafs cloud's words say why, as they are; what went through still follows, from the run's own record.
      if (words != null) return if (done.isEmpty()) words else Words.Chat.Failed.withWords(words = words.trim(), calls = calls)
      if (done.isEmpty()) return Words.Chat.Failed.nothing(taf = taf)
      return Words.Chat.Failed.after(taf = taf, calls = calls)
    }

    /** Waits between tries of a doors read that failed. */
    val DOORS_RETRY_MS = listOf(1_000L, 3_000L)

    /** The platform KIFF records for this device's key. */
    const val PLATFORM = "android"
    /** KIFF's refusal of a sign-in's terms (409): the box is unticked, and the code is kept for the new tick. */
    const val TERMS_OUTDATED = "terms_outdated"
    /** How long a code kept after `terms_outdated` is sent again: 50 seconds of KIFF's 60, as iOS. */
    val APP_CODE_KEPT: java.time.Duration = java.time.Duration.ofSeconds(50)

    // What the session is kept under, as iOS's Keychain accounts.
    const val TOKEN = "kiff.session"
    /** Where an older version kept a device-code sign-in's code: no longer written, and deleted at [restore]. */
    const val PENDING_SIGN_IN = "kiff.sign-in-pending"
    const val TENANT = "kiff.tenant"
    const val KEYED = "kiff.session-keyed"
    const val APPROVAL_KEYED = "kiff.session-approval-keyed"
    /** The watch's account mark for this sign-in ([watchMark]). */
    const val WATCH_MARK = "tafs.watch-mark"
    /** The tenant whose sign-in the watch has used tafs in ([watchUsed]); cleared at sign-out. */
    const val WATCH_SERVED = "tafs.watch-served"
    /** The token this phone registered for background pushes only ([syncBackgroundPush]), so sign-out takes it back. */
    const val BACKGROUND_PUSH = "tafs.background-push"
    /** "Your watch is using tafs" was shown on this phone: once per phone, never again. */
    const val WATCH_ALERTS_OFFERED = "tafs.watch-alerts-offered"

    /** A new account mark: 16 random bytes, base64url, never derived from the account. */
    fun newWatchMark(): String {
      val bytes = ByteArray(16).also { java.security.SecureRandom().nextBytes(it) }
      return java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
    }

    /** What the fingerprint prompt says when Approve again proves this phone holds its new key. */
    val RELINK_REASON get() = Words.SignIn.Relink.prompt

    /** How long an approval window is asked for: KIFF takes five minutes at most, and restarts it with each approval in it. */
    const val WINDOW_SECONDS = 300L

    /** How often, and how many times, Devices is read again after a pairing until the new device is listed: 30 seconds in all. */
    const val PAIR_FOLLOW_MS = 3_000L
    const val PAIR_FOLLOW_TRIES = 10


    /** KIFF answered, but holds another key, or this one was turned off while the browser waited. */
    val RELINK_DIDNT_TAKE get() = Words.SignIn.Relink.didntTake

    val RELINK_FAILED get() = Words.SignIn.Relink.failed

    // What alerts keep on this phone: a target's secret not yet handed to tafs cloud, whether alerts were turned on, and the sound.
    const val HANDOFF = "kiff.alert-handoff"
    const val ALERTS_ON = "kiff.alerts-on"
    /** Alerts were offered on a new taf's card for an account (the key ends with the account's id): shown once. */
    const val ALERTS_OFFERED_PREFIX = "kiff.alerts-offered#"
    const val READY_HIDDEN_PREFIX = "tafs.ready-hidden#"
    /** How long Resume waits for its confirmation before cancelling it. */
    const val RESUME_CONFIRM_MS = 10_000L
    /** The account whose alerts were on when this phone last signed out of it, so signing in to it again brings them back. */
    const val ALERTS_WERE_ON = "kiff.alerts-were-on"
    const val ALERT_SOUND = "kiff.alert-sound"
    const val ALERT_KINDS = "kiff.alert-kinds"

    /** The waits between a failed refresh's tries, then none until the person comes back or pulls (kiff/tafs#318). */
    val REFRESH_RETRY_SECONDS = listOf(2L, 10L, 30L, 60L, 120L)

    /** How long a sign-out waits before asking KIFF again to end the session, the last one again and again until it has. */
    val SIGN_OUT_RETRY_SECONDS = listOf(2L, 10L, 30L, 60L, 120L)

    /** A sign-out KIFF hasn't confirmed: the phone stays signed in, and says so, and keeps trying. */
    val NOT_SIGNED_OUT get() = Words.SignIn.notSignedOut
  }
}

/**
 * The tafs that use a connection: a live Card rule, or a tool, on one of the actions it connects. KIFF's tools are the
 * account's, so a taf can draw on a connection another taf asked for; [except] leaves out the one being removed.
 */
fun AppState.tafsUsing(grant: bot.tafs.app.kiff.Grant, except: String? = null): List<Taf> {
  val actions = (grant.tools ?: grant.request.tools.filter { it.tafs }.map { it.action }).toSet()
  if (actions.isEmpty()) return emptyList()
  return tafs.filter { t ->
    // A taf that never had a Card (`issued: false`) uses nothing, as before Home said `issued`: it was read as revoked then.
    t.id != except && t.state != TafState.revoked && !t.card.revoked && t.card.issued &&
      (t.card.rules.any { it.action in actions } || t.tools.any { it in actions })
  }
}

/** A receipts export: the files to offer, or why it couldn't be made. */
sealed interface ReceiptsResult {
  data class Ready(val export: bot.tafs.app.kiff.ReceiptsExport) : ReceiptsResult
  data class NotExported(val why: String) : ReceiptsResult
}

/** The receipt on the secure sheet: which grant got its key, and the pasted key's last 4 characters, never kept after it closes. */
data class KeyReceipt(val grant: String, val last4: String)

/** The key sheet opened from Coach's approval card: the card, answered once the key went, and the draft version it showed. */
data class KeyForCard(val card: SetupComponent, val draft: String?)

/** "Allow this from now on", open on [call]: tafs cloud's answer, KIFF's draft as this phone read it, and whether it's what was offered. */
/** App 1.2's reads, kept together so [AppState] stays under the JVM's 255 constructor slots. */
data class PlanAndReady(
  /** What KIFF sells this account on Google Play (`GET /v1/offering`), once read; null before, or from a KIFF without it. */
  val offering: bot.tafs.app.kiff.Offering? = null,
  /** Why the last read of KIFF's offering failed, or null: the plans screen says it, with Read again. */
  val offeringError: String? = null,
  /** tafs cloud's "Get tafs ready" steps (`GET /v1/ready`), once read; null before, or from a tafs cloud without them. */
  val readySteps: bot.tafs.app.kiff.Ready? = null,
  /** This phone hid "Get tafs ready" for this account. True until the session says otherwise, so it never flashes. */
  val readyHidden: Boolean = true,
)

/**
 * After a plan bought in Choose a plan (design/purchase-confirm-mockup): [item], KIFF's offered plan by its id. [waiting] until
 * KIFF's offering marks it `current` (frame 3), then frame 2. [words]: a purchase Play still holds, or a change at the renewal
 * in KIFF's own line for it; that sheet stays frame 3 and isn't read again. [notAdded]: the reads ran out with KIFF not reading the
 * plan as the account's; frame 3 says so, with Try again. The sheet confirms and opens nothing else.
 */
data class PurchaseConfirm(val item: String, val waiting: Boolean, val words: String? = null, val notAdded: Boolean = false)

data class AllowSheetState(
  val call: HeldCall,
  val answer: bot.tafs.app.kiff.AllowAnswer? = null,
  val draft: AgentDraft? = null,
  val matches: Boolean = false,
  val busy: Boolean = false,
  val error: String? = null,
  val sendHeld: Boolean = true,
  /** The rounded figure was asked for: the offer no longer offers to round. */
  val rounded: Boolean = false,
)

/**
 * A door's address on tafs cloud ([base]), whole. Only ever on tafs cloud's own host, over HTTPS (as iOS, Windows and Linux): a
 * whole address is kept only when it's https on that host with no port or user; anything else, another host or a scheme with
 * no host of its own, is its path on tafs cloud, checked again, so the example that sends the developer's key never names
 * another host. A query or fragment never travels, and its path is kept only when it's plain ([PLAIN_PATH]: letters, digits
 * and `/ _ . ~ -`, as tafs cloud's `/v1/doors/api/api-…/requests`); anything else gives tafs cloud's own address alone, so the
 * example a developer copies into a shell holds nothing the shell would read.
 */
internal fun endpointOn(base: String, address: String): String {
  val cloud = runCatching { java.net.URI(base.trim()) }.getOrNull()?.takeIf { it.scheme.equals("https", true) && !it.host.isNullOrEmpty() }
    ?: return base
  val alone = "https://${cloud.host}/"
  val a = address.trim()
  val u = runCatching { java.net.URI(a) }.getOrNull()
  if (u != null && u.scheme.equals("https", true) && u.host.equals(cloud.host, true) && u.port == -1 && u.rawUserInfo == null) {
    val path = u.rawPath.orEmpty().ifEmpty { "/" }
    if (!PLAIN_PATH.matches(path)) return alone
    // Rebuilt on tafs cloud's own host as it writes it, so every app shows the same address.
    return runCatching { java.net.URI("https", cloud.host, path, null) }.getOrNull()?.toASCIIString() ?: alone
  }
  // The path alone, set on tafs cloud's own address: whatever it holds stays in the path, never the host.
  val path = when {
    u == null -> a
    u.isOpaque -> u.schemeSpecificPart.orEmpty()
    else -> u.path.orEmpty()
  }.trimStart('/', '\\')
  if (!PLAIN_PATH.matches("/$path")) return alone
  return runCatching { java.net.URI("https", cloud.host, "/$path", null) }.getOrNull()
    ?.takeIf { it.host.equals(cloud.host, true) && it.port == -1 && it.rawUserInfo == null }?.toASCIIString()
    ?: alone
}

/** A path an endpoint may keep: unreserved characters only, so nothing in it means anything to a shell. */
private val PLAIN_PATH = Regex("^/[A-Za-z0-9/_.~-]*$")

/** A taf with no app's approval, in tafs cloud's checked words ([AppModel.noAppWords]): what its one fingerprint approves. */
data class NoAppWords(val title: String, val text: String?, val draftVersion: String)

/** tafs cloud's code for a Go back whose version is live already (install line B). */

/**
 * The conversation on screen got its session (its first message was answered, or the newest one was picked at launch): it's the
 * same conversation, so what's in its box, words and files, follows it from the key it had to the session's, unless that one
 * holds some already. Opening another conversation never moves anything.
 */
internal fun AppState.boxFollows(before: AppState): AppState = moveBox(before.chatKey(COACH_CHAT), chatKey(COACH_CHAT))

/** What's in one box, words and files, moved to another key, unless that one holds some already. */
internal fun AppState.moveBox(old: String, new: String): AppState {
  if (old == new) return this
  var s = this
  s.drafts[old]?.let { words -> if (s.drafts[new].isNullOrEmpty()) s = s.copy(drafts = s.drafts - old + (new to words)) }
  s.chatFiles[old]?.let { files -> if (s.chatFiles[new].isNullOrEmpty()) s = s.copy(chatFiles = s.chatFiles - old + (new to files)) }
  // Its messages that weren't sent follow it too, after any the new key holds: none is ever left behind under the old one.
  s.chatUnsent[old]?.let { rows -> s = s.copy(chatUnsent = s.chatUnsent - old + (new to s.chatUnsent[new].orEmpty() + rows)) }
  return s
}

/**
 * What "This wasn't me" did: declined, and the computer signed out ([stillIn] false), or declined with the computer still signed
 * in, which its person ends in Devices ([stillIn] true). KIFF's `signed_out` says which; the app adds nothing to it.
 */
data class AskOutcome(val words: String, val stillIn: Boolean)
