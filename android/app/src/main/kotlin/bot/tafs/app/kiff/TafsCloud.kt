package bot.tafs.app.kiff

import bot.tafs.app.model.Words
import bot.tafs.app.model.AttachmentRef
import bot.tafs.app.model.ChatMessage
import bot.tafs.app.model.ChatExport
import bot.tafs.app.model.CoachWords
import bot.tafs.app.model.DoorMark
import bot.tafs.app.model.InstantAsString
import bot.tafs.app.model.MemoryNote
import java.time.Instant
import bot.tafs.app.model.Refused
import bot.tafs.app.model.Work
import bot.tafs.app.model.WorkStep
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

/** tafs cloud's answer to a version's `ready`: [draft] is what its yes signs, absent where the Cards in force stay. */
@kotlinx.serialization.Serializable
data class VersionReady(val together: Boolean = false, val draft: String? = null, val version: String? = null)

/** tafs cloud's refusal: its words. */
/** [words]: tafs cloud's own words for what's in the way, where it sends them (a switch a run blocks). */
class CloudError(
  val status: Int,
  message: String,
  val blocking: List<BlockingRun> = emptyList(),
  val words: String? = null,
  /** tafs cloud's `code` for the refusal, where it names one ("held_full"). */
  val code: String? = null,
  /** For `code: "halted"`: what is halted, `account` or `taf` (docs/approvals.md). */
  val halted: String? = null,
  /** For `code: "cards_in_force"`: the Cards still in force that tafs cloud names (a Discard, docs/api.md). */
  val cards: List<String> = emptyList(),
  /** The refusal's body as tafs cloud sent it, for a route's own words (Delete conversation's 409 `error`). */
  val raw: ByteArray = ByteArray(0),
) : Exception(message) {
  /** One of the refusal's own string fields, or null when it has none. */
  fun field(name: String): String? = runCatching {
    (KiffClient.json.parseToJsonElement(String(raw)).jsonObject[name] as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotBlank() }
  }.getOrNull()
}

/**
 * tafs cloud: the calls that start, follow, chat with and remove tafs, which run on kiff/agents; the
 * phone never holds a taf's key. It keeps no accounts: every call carries the person's KIFF session,
 * and tafs cloud asks KIFF who that is.
 */
class TafsCloud(
  private val transport: Transport,
  val baseUrl: String = DEFAULT_URL,
  var token: String? = null,
  private val signingTime: SigningTime = SigningTime(),
  /**
   * This app as tafs cloud reads it, `X-Tafs-App: android/<versionCode>` on every signed-in request: what lets tafs cloud
   * offer Talk from its minimum build and serve the voice's own turns only to a build that draws them (docs/voice.md).
   */
  val app: String = "android/${bot.tafs.app.BuildConfig.VERSION_CODE}",
) : bot.tafs.app.drive.DriveApi {
  /**
   * The home list: the account's tafs, its other agents with Cards, and the removals still to finish,
   * made by tafs cloud from its tafs and KIFF's Cards and held calls.
   */
  suspend fun home(): Home = get("/v1/home?can=$HOME_CAN")

  /** A question that ran out: Do it now (`…/again`, the taf starts again with that one piece of work) or Leave it (`…/leave`). */
  suspend fun ranOutPress(item: RanOut, now: Boolean) { send("POST", item.path(now), "{}".toByteArray()) }

  /**
   * Where the account stands on getting tafs ready ([Ready]): each step's state as tafs cloud reads it from its sources, read
   * step by step ([Ready.read]): a malformed step is left out on its own. An answer with no checklist to read (no `steps`, or
   * `steps` that aren't a list) is a failed read, as vectors/ready-read.json's reference walk has it, so Home keeps what it showed.
   */
  suspend fun ready(): Ready =
    Ready.read(get<kotlinx.serialization.json.JsonElement>("/v1/ready")) ?: throw IllegalStateException("/v1/ready has no steps list")

  /** The scheduled work to come on the dates [from] to [to] (YYYY-MM-DD, in the account's zone): kiff/tafs#534. */
  suspend fun calendar(from: String, to: String): CalendarRead = get("/v1/calendar?from=$from&to=$to")

  /** A taf's thread, oldest first, and the run at work in it now, if any. */
  class Thread(
    val messages: List<ChatMessage>,
    val working: String?,
    val workingRun: String?,
    val capped: WireCapped?,
    /** Coach's cards, folded: the latest version of each id, where it first appeared. */
    val components: List<ShownComponent> = emptyList(),
    /** News of the tasks Coach handed tafs, until Coach reads it on its next turn (kiff/tafs#206). */
    val coachLines: List<CoachLine> = emptyList(),
    /** Each drive's end in Coach's chat, at its time (kiff/tafs#568). */
    val drives: List<bot.tafs.app.drive.DriveRecap> = emptyList(),
    /** What tafs cloud holds of the person's, for the thread's latest chat: what waits, and what a stopped run never read. */
    val steering: WireSteering? = null,
    /** The latest run ended without an answer: tafs cloud's words for it, drawn as the chat's last line. */
    val failed: RunFailed? = null,
    /** Each run's result card, for the runs no person's chat, agent or door started, one per run (docs/api.md, "A run's result"). */
    val results: List<RunResult> = emptyList(),
    /**
     * tafs cloud's word on whether a call to this taf would start (`voice.available`, docs/voice.md): Talk is drawn only where it's
     * true. Null from a tafs cloud that doesn't say yet; a `voice` the app can't read is false, so Talk isn't drawn on a guess.
     */
    val voice: Boolean? = null,
    /** The taf's running list beside its chat, as served; null while tafs cloud serves none (its switch off), so nothing is drawn. */
    val handling: bot.tafs.app.model.Handling? = null,
    /** The running list's one line in the chat, tafs cloud's words; null when nothing is open or none is served. */
    val handlingCount: bot.tafs.app.model.HandlingPage.Count? = null,
    /**
     * The latest chat run ended with no answer while a call wasn't sent or its outcome isn't known (docs/chat.md): tafs cloud's
     * words for it, as Activity says them. Null when it serves none, or one this app can't read.
     */
    val ended: RunEnded? = null,
  )

  /** How a run that said nothing ended: its id, and tafs cloud's words, drawn as they come. */
  data class RunEnded(val run: String, val words: String) {
    companion object {
      /** Read apart: no run, or words that are blank once their direction marks are gone, is none. */
      fun read(e: kotlinx.serialization.json.JsonElement?): RunEnded? {
        val o = e as? kotlinx.serialization.json.JsonObject ?: return null
        fun text(k: String) = (o[k] as? JsonPrimitive)?.takeIf { it.isString }?.content?.let(KiffMapping::visible)?.trim()?.takeIf { it.isNotEmpty() }
        return RunEnded(text("run") ?: return null, text("words") ?: return null)
      }
    }
  }

  /**
   * A run that ended without an answer, in tafs cloud's words (never the agent's). [retry]: tafs cloud says sending the run's
   * message again is safe (nothing it did had an effect); [retryLabel], its words for that button. The app decides neither.
   */
  data class RunFailed(val run: String, val words: String, val code: String? = null, val retry: Boolean = false, val retryLabel: String? = null)

  /** The account's Setup (Coach), or null before it is started. */
  suspend fun setup(): CloudSetup? = readSetup().setup

  /** Coach's tools as KIFF has them, read each time (`GET /v1/setup`'s `tools`): what's still to give, in bodies to sign as they come. */
  suspend fun coachTools(): CoachTools? = readSetup().tools

  /** The account's Coach, its tools and, before Coach exists, its first start under one fingerprint, from one read. */
  suspend fun setupRead(): SetupRead {
    // This phone's zone, so tafs cloud sets a new account's from it once, and the app asks nothing (docs/accounts.md).
    val r = readSetup(mapOf("X-Time-Zone" to java.time.ZoneId.systemDefault().id))
    return SetupRead(r.setup, r.tools, if (r.setup == null) CoachStart.read(r.start) else null, r.timeZone?.takeIf { it.isNotBlank() })
  }

  /**
   * `GET /v1/setup`, saying this app checks the account's item tools ([SETUP_HEADERS]): tafs cloud adds them to the batch and to
   * the step's group only for an app that says so, since [CardStepCheck.batchMatches] holds them to tafs cloud's items server.
   */
  private suspend fun readSetup(extra: Map<String, String> = emptyMap()): SetupResponse =
    KiffClient.json.decodeFromString(SetupResponse.serializer(), String(send("GET", "/v1/setup", extra = SETUP_HEADERS + extra)))

  /** What `GET /v1/setup` answers; [timeZone] once tafs cloud set a new account's zone from this phone's. */
  data class SetupRead(val setup: CloudSetup?, val tools: CoachTools?, val start: CoachStart?, val timeZone: String? = null)

  /** The recipes a new Coach conversation opens to, by category (kiff/tafs#476). */
  suspend fun recipes(): Recipes = get("/v1/recipes")

  /** Every job a taf can take, for + New and the strip under the tafs list (docs/android-app.md). */
  suspend fun gallery(): RecipesGallery = get("/v1/recipes/gallery")

  /**
   * The served words for [lang] (`GET /v1/app/words`, docs/android-app.md, "Served words"): anyone's read, so no session goes with it, before
   * sign-in too. With [etag] (the copy this phone keeps), an unchanged pack is a 304 with no body. The answer is at most
   * [WORDS_MAX] bytes; a longer one fails and the phone's own lines stand.
   */
  suspend fun words(lang: String, etag: String?): HttpResponse {
    val headers = linkedMapOf("Accept" to "application/json")
    etag?.let { headers["If-None-Match"] = it }
    val query = java.net.URLEncoder.encode(lang, "UTF-8")
    return transport.send(HttpRequest("GET", "$baseUrl/v1/app/words?lang=$query", headers, maxBytes = WORDS_MAX))
  }

  /**
   * A logo's image, from tafs cloud only: [path] must be one of its `/v1/logos/{key}` paths, never a URL, so no request ever leaves for
   * a third party. No session goes with it: logos are public. Null for anything else, or when tafs cloud has none.
   */
  suspend fun logo(path: String): ByteArray? {
    if (!isLogoPath(path)) return null
    val response = transport.send(HttpRequest("GET", baseUrl + path, mapOf("Accept" to "image/png")))
    return response.body.takeIf { response.status in 200..299 && it.isNotEmpty() }
  }

  /** The account's "Show suggestions" setting, with tafs cloud's words for it. */
  suspend fun suggestions(): Suggestions = get<SuggestionsAnswer>("/v1/me/suggestions").suggestions

  /** Turns the account's suggestions off for good, or on again: for the people who manage its tafs (403 otherwise). */
  suspend fun setSuggestions(show: Boolean): Suggestions = KiffClient.json.decodeFromString<SuggestionsAnswer>(
    String(sendJson("PUT", "/v1/me/suggestions", kotlinx.serialization.json.JsonObject(mapOf("show" to kotlinx.serialization.json.JsonPrimitive(show))))),
  ).suggestions

  /**
   * Whether to show this person the first-run welcome ("You're connected." and Let's go, docs/onboarding.md): tafs cloud keeps
   * it per person, not per phone, so a later sign-in or a new device doesn't show it again. Null when the answer has no
   * `welcome` (an older tafs cloud): no sheet then.
   */
  suspend fun welcome(): Boolean? = welcomeRead().welcome?.show

  /** The person's first-screens record whole: the welcome, and whether they've read the page about the yes ([WelcomeAnswer.yesRead]). */
  internal suspend fun welcomeRead(): WelcomeAnswer = get<WelcomeAnswer>("/v1/me/welcome")

  /**
   * They read the page about the yes and went on: kept by tafs cloud for this person, on every device (contracts/welcome.json,
   * "they've read what their fingerprint says"). Not kept, the page shows again at their next fingerprint.
   */
  suspend fun yesSeen() {
    send("POST", "/v1/me/welcome", """{"seen":"yes"}""".toByteArray())
  }

  /**
   * The person's first Let's go, kept by tafs cloud for every device they sign in on: a 503 when it couldn't be kept. Sent with
   * `{}` as every app sends it (contracts/flows/welcome.json, `lets_go`).
   */
  suspend fun welcomeSeen() {
    send("POST", "/v1/me/welcome", "{}".toByteArray())
  }

  /** The person's AI-data consent, with the screen's words in their language (docs/accounts.md, "Your data and the AI"). */
  suspend fun aiConsent(): AIConsent = get<AIConsentAnswer>("/v1/me/ai-consent").consent

  /** The person allows AI use for the [version] of the words they read: 409 when those words changed since, with the new ones. */
  suspend fun giveAIConsent(version: String): AIConsent = KiffClient.json.decodeFromString<AIConsentAnswer>(
    String(sendJson("POST", "/v1/me/ai-consent", kotlinx.serialization.json.JsonObject(mapOf("version" to kotlinx.serialization.json.JsonPrimitive(version))))),
  ).consent

  /**
   * Not now on what's new for [version] (the served `upgrade`): tafs cloud keeps it for the person, on every device, and serves
   * no `upgrade` for that version again. The yes stays as it is.
   */
  suspend fun aiConsentUpgradeSeen(version: String) {
    sendJson("POST", "/v1/me/ai-consent/upgrade-seen", kotlinx.serialization.json.JsonObject(mapOf("version" to kotlinx.serialization.json.JsonPrimitive(version))))
  }

  /** The person withdraws it: from then on, nothing they write reaches the model until they allow it again. */
  suspend fun withdrawAIConsent(): AIConsent = KiffClient.json.decodeFromString<AIConsentAnswer>(String(send("DELETE", "/v1/me/ai-consent"))).consent

  /** Voice calls (docs/voice.md, Consent A): whether they're on, consent A as given, and its words in the app's language. */
  suspend fun voiceConsent(): VoiceConsentRead = get("/v1/me/voice")

  /**
   * The person's yes to consent A, naming the [version] and [sha256] of the words they were shown. tafs cloud takes it only for the
   * words in force: any other is 409 `consent_changed`, and the app reads the words again.
   */
  suspend fun giveVoiceConsent(version: String, sha256: String): VoiceConsentRead = KiffClient.json.decodeFromString(
    String(sendJson("POST", "/v1/me/voice/consent", kotlinx.serialization.json.JsonObject(mapOf(
      "version" to kotlinx.serialization.json.JsonPrimitive(version),
      "sha256" to kotlinx.serialization.json.JsonPrimitive(sha256),
    )))),
  )

  /**
   * Ends the person's own open call (`POST /v1/me/voice/end`), whatever the relay heard: a call whose socket went with the app
   * (left with the call on, the network dropped) is ended here, so the next Talk isn't refused `voice_open`. Another's call is
   * never ended. Answers whether one was.
   */
  suspend fun endVoice(call: String? = null): Boolean = KiffClient.json.parseToJsonElement(String(
    // Named by its id (`{call}`), tafs cloud ends only that call, never a newer one the person started elsewhere.
    if (call.isNullOrBlank()) send("POST", "/v1/me/voice/end")
    else sendJson("POST", "/v1/me/voice/end", kotlinx.serialization.json.JsonObject(mapOf("call" to kotlinx.serialization.json.JsonPrimitive(call)))),
  ))
    .let { (it as? kotlinx.serialization.json.JsonObject)?.get("ended")?.let { e -> (e as? kotlinx.serialization.json.JsonPrimitive)?.content == "true" } ?: false }

  /** Withdraws consent A. tafs cloud ends an open call at once. */
  suspend fun withdrawVoiceConsent(): VoiceConsentRead = KiffClient.json.decodeFromString(String(send("DELETE", "/v1/me/voice/consent")))

  /**
   * Starts a call with taf [id] (docs/voice.md, A call), in the BCP 47 [lang] the person speaks. tafs cloud checks the switch,
   * consent A, that the taf is theirs and isn't Coach, the day's minutes and that no call is open; a refusal throws with its code
   * ([VoiceRefusal]).
   */
  suspend fun startVoice(id: String, lang: String): VoiceStart = KiffClient.json.decodeFromString(
    String(sendJson("POST", "/v1/tafs/${escaped(id)}/voice/session", kotlinx.serialization.json.JsonObject(mapOf("lang" to kotlinx.serialization.json.JsonPrimitive(lang))), zone())),
  )

  /**
   * Told when tafs cloud refuses a model turn until the person allows AI use (`ai_consent_required`), with the consent screen it
   * sent, so the app shows it there and then. The refusal still throws, as any other.
   */
  var aiConsentNeeded: ((AIConsent) -> Unit)? = null

  private fun noteRefusal(body: ByteArray) {
    if (field(body, "code") != AI_CONSENT_REQUIRED) return
    val consent = runCatching {
      KiffClient.json.decodeFromJsonElement(AIConsent.serializer(), KiffClient.json.parseToJsonElement(String(body)).jsonObject["consent"]!!)
    }.getOrNull() ?: return
    aiConsentNeeded?.invoke(consent)
  }

  /** Where Coach's tools are, on tafs cloud: KIFF's gateway reaches them there, each call carrying KIFF's permit. */
  val mcpUrl: String get() = "$baseUrl/v1/mcp"

  /** Starts the account's Coach from a confirmed no-tools KIFF draft: tafs cloud claims the agent's key with the claim secret, as for a taf. */
  suspend fun startSetup(draft: String, claimSecret: String): CloudSetup =
    KiffClient.json.decodeFromString<SetupResponse>(String(send("POST", "/v1/setup", jsonBody("draft_id" to draft, "claim_secret" to claimSecret)))).setup
      ?: throw CloudError(502, Words.Error.cloudNoCoach)

  /** [startSetup] for a session that approves nothing: KIFF's `sealed_claim`, sent as it came, which only tafs cloud opens. */
  suspend fun startSetupSealed(draft: String, sealedClaim: String): CloudSetup =
    KiffClient.json.decodeFromString<SetupResponse>(String(send("POST", "/v1/setup", jsonBody("draft_id" to draft, "sealed_claim" to sealedClaim)))).setup
      ?: throw CloudError(502, Words.Error.cloudNoCoach)

  private fun jsonBody(vararg fields: Pair<String, String>): ByteArray =
    KiffClient.json.encodeToString(
      kotlinx.serialization.json.JsonObject.serializer(),
      kotlinx.serialization.json.JsonObject(fields.associate { (k, v) -> k to JsonPrimitive(v) }),
    ).toByteArray()

  /** The taf's thread. A message the app can't read as the owner's or the taf's is left out, never the thread with it. With [session], that one chat only (kiff/tafs#73). */
  suspend fun conversation(id: String, session: String? = null, proof: String? = null, can: List<String> = emptyList()): Thread =
    thread(
      "/v1/tafs/${escaped(id)}/conversation" + (session?.let { "/${escaped(it)}" } ?: "") +
        // A call's turns, as said (docs/voice.md): the person's spoken words and the voice's own lines, which this app draws.
        "?" + (listOf("spoken_turns=1") + (if (can.isEmpty()) emptyList() else listOf("can=" + can.joinToString(",")))).joinToString("&"),
      // Coach's thread, read with this phone's planque read proof and the steps it can sign: tafs cloud then marks each approval
      // card with what its fingerprint covers (`signs`, docs/secure-connection.md). Without them, no mark.
      proof?.let { mapOf("Planque-Device-Signature" to it) } ?: emptyMap(),
    )

  /** The trial's chat, read as a taf's thread is. */
  suspend fun trialConversation(id: String): Thread = thread("/v1/tafs/${escaped(id)}/trial/conversation")

  private suspend fun thread(path: String, extra: Map<String, String> = emptyMap()): Thread {
    val wire = KiffClient.json.decodeFromString<WireThread>(String(send("GET", path, extra = extra)))
    return Thread(
      messages = wire.messages.mapNotNull { m ->
        val from = when (m.from) {
          "owner" -> ChatMessage.From.owner
          "taf" -> ChatMessage.From.taf
          // The call's voice, in a call's turns: drawn as the voice's line. Any other sender is left out, never a failed read.
          "voice" -> ChatMessage.From.voice
          else -> return@mapNotNull null
        }
        ChatMessage(
          at = m.at, from = from, text = m.text, session = m.session, serverId = m.id, answers = m.answers,
          delivered = m.delivered?.trim()?.ifEmpty { null },
          counted = m.counted?.trim()?.ifEmpty { null },
          refused = m.refused?.let { r -> Refused(r.words, r.why?.trim()?.ifEmpty { null }, r.next) }?.takeIf { it.lines.isNotEmpty() },
          kind = when {
            // tafs cloud's own line, drawn as a note, whatever its kind: never as the taf's words.
            m.note == true && from == ChatMessage.From.taf -> ChatMessage.Kind.note
            m.kind == "kickoff" -> ChatMessage.Kind.kickoff
            else -> ChatMessage.Kind.message
          },
          pageTurn = m.pageTurn == true,
          spoken = m.spoken == true,
          // The items the run read, only on the taf's words: one the app can't read is left out.
          readItems = if (from != ChatMessage.From.taf) emptyList()
          else (m.readItems as? kotlinx.serialization.json.JsonArray).orEmpty().mapNotNull { TafItem.read(it) },
          work = m.work?.let { w -> Work(w.ms, w.steps.map { WorkStep(it.tool, it.error == true || it.failed == true, it.notMade == true, it.words?.trim()?.ifEmpty { null }, it.why) }) },
          // A mark the app can't read leaves the message as a plain one.
          door = m.door?.let { mark ->
            runCatching { KiffClient.json.decodeFromJsonElement(WireDoorMark.serializer(), mark) }.getOrNull()
              ?.let { DoorMark(it.app, it.from, it.subject, it.reply, it.why) }
          },
          attachments = (m.attachments as? kotlinx.serialization.json.JsonArray).orEmpty().mapNotNull { file ->
            runCatching { KiffClient.json.decodeFromJsonElement(AttachmentRef.serializer(), file) }.getOrNull()
          },
        )
      },
      working = wire.working?.session,
      workingRun = wire.working?.run,
      capped = wire.stopped ?: wire.capped,
      components = CoachWords.fold(wire.components.orEmpty().mapNotNull { shown(it) }),
      coachLines = wire.coachLines.orEmpty().mapNotNull { runCatching { KiffClient.json.decodeFromJsonElement(CoachLine.serializer(), it) }.getOrNull() },
      // A drive's end the app can't read is left out, never the thread with it.
      drives = wire.items.orEmpty().mapNotNull { item ->
        val o = item as? kotlinx.serialization.json.JsonObject ?: return@mapNotNull null
        if ((o["type"] as? JsonPrimitive)?.contentOrNull != "drive") return@mapNotNull null
        runCatching { KiffClient.json.decodeFromJsonElement(bot.tafs.app.drive.DriveRecap.serializer(), o.getValue("drive")) }.getOrNull()
          ?.takeIf { runCatching { java.time.Instant.parse(it.at) }.isSuccess }
      },
      steering = wire.steering?.let { runCatching { KiffClient.json.decodeFromJsonElement(WireSteering.serializer(), it) }.getOrNull() },
      failed = wire.failed?.let { runCatching { KiffClient.json.decodeFromJsonElement(WireRunFailed.serializer(), it) }.getOrNull() }
        ?.takeIf { it.words.isNotBlank() }
        ?.let { RunFailed(it.run, it.words.trim(), it.code, it.retry, it.retryLabel?.trim()?.takeIf { label -> it.retry && label.isNotEmpty() }) },
      // One per run, the latest by id: tafs cloud replaces a run's card in place as the run goes on.
      results = wire.results.orEmpty().mapNotNull { RunResult.read(it) }.associateBy { it.id }.values.toList(),
      voice = wire.voice?.let { v -> ((v as? kotlinx.serialization.json.JsonObject)?.get("available") as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull ?: false },
      handling = bot.tafs.app.model.Handling.read(wire.handling, wire.more),
      handlingCount = bot.tafs.app.model.HandlingPage.Count.read(wire.handlingCount),
      ended = RunEnded.read(wire.ended),
    )
  }

  /**
   * One card as the conversation lists it; null for one the app can't read. A kind this app doesn't know is kept, so the chat
   * says it's there (open it on another device, or update the app) instead of leaving out what may wait on the person.
   */
  private fun shown(element: kotlinx.serialization.json.JsonElement): ShownComponent? = runCatching {
    val wire = KiffClient.json.decodeFromJsonElement(WireShown.serializer(), element)
    val component = KiffClient.json.decodeFromJsonElement(SetupComponent.serializer(), wire.component)
    val answer = wire.answer?.let { runCatching { KiffClient.json.decodeFromJsonElement(CardAnswer.serializer(), it) }.getOrNull() }
    ShownComponent(wire.at, wire.session, wire.run, component, answer, wire.key)
  }.getOrNull()

  /**
   * Sends the owner's message, with the files they attached (docs/attachments.md): into the taf's live chat, which starts a
   * run; into [session], a chat the owner reopened; or, with [newChat], a new one (kiff/tafs#73).
   */
  /**
   * [answers]: the taf's own question the person read above the box as they wrote ([AppState.openQuestion]), its run and its
   * card's id, sent only on this plain route (the stream refuses it). tafs cloud takes the line as that question's answer only
   * where the question still waits on it; anywhere else it goes to the live chat, with nothing answered.
   */
  suspend fun sendMessage(id: String, text: String, files: List<AttachmentRef> = emptyList(), session: String? = null, newChat: Boolean = false, followsNewChat: Boolean = false, clientMessageId: String? = null, answers: OpenQuestion? = null): Sent =
    KiffClient.json.decodeFromString(String(sendJson("POST", "/v1/tafs/${escaped(id)}/messages", messageBody(text, files, session, newChat, followsNewChat, clientMessageId, answers), zone())))

  /** A taf's question still open, as a line typed under it names it (`answers`): the run that asked it and its card's id. */
  data class OpenQuestion(val run: String, val card: String)

  /** A message's body: its words, its files by id when it has any, and the chat it goes into when it isn't the live one. */
  /**
   * [followsNewChat]: this app follows a new chat tafs cloud starts for a message to a Coach chat that already handed a taf over
   * (docs/api.md): the answer, or the stream's `session` event, names it with `new_session`.
   */
  /**
   * [clientMessageId]: the one id of the message the owner composed (docs/api.md), the same on its stream, its plain send and a
   * Retry, so tafs cloud gives a repeat the run it already started, never a second one.
   */
  internal fun messageBody(text: String, files: List<AttachmentRef>, session: String? = null, newChat: Boolean = false, followsNewChat: Boolean = false, clientMessageId: String? = null, answers: OpenQuestion? = null) = kotlinx.serialization.json.buildJsonObject {
    put("text", text)
    clientMessageId?.let { put("client_message_id", it) }
    answers?.let { put("answers", kotlinx.serialization.json.buildJsonObject { put("run", it.run); put("card", it.card) }) }
    if (files.isNotEmpty()) put("attachments", kotlinx.serialization.json.JsonArray(files.map { JsonPrimitive(it.id) }))
    if (newChat) put("new_chat", true) else session?.let { put("session", it); if (followsNewChat) put("new_chat_after_handover", true) }
  }

  // MARK: Conversations (kiff/tafs#73, #82, #97)

  /** One of a taf's chats, to reopen: named by its first words. */
  @kotlinx.serialization.Serializable
  data class Chat(
    val session: String,
    @kotlinx.serialization.Serializable(with = InstantAsString::class) val started: Instant,
    @kotlinx.serialization.Serializable(with = InstantAsString::class) val updated: Instant,
    val title: String = "",
    /** A Coach chat its person set aside, as tafs cloud says: never opened as the newest. */
    @kotlinx.serialization.SerialName("set_aside") val setAside: Boolean = false,
  )

  /**
   * tafs cloud's words for deleting a chat, sent with a chats-list read (`delete`), so they're on hand when the network isn't.
   * Any it doesn't send is blank, and the app's English stand-ins ([DeleteChatWords]) take its place.
   */
  @kotlinx.serialization.Serializable
  data class DeleteWords(
    @kotlinx.serialization.SerialName("item") val menu: String = "",
    @kotlinx.serialization.SerialName("confirm_title") val title: String = "",
    @kotlinx.serialization.SerialName("confirm_body") val body: String = "",
    @kotlinx.serialization.SerialName("confirm_button") val button: String = "",
    @kotlinx.serialization.SerialName("failed") val failed: String = "",
  )

  /** A chats-list read: the chats, newest first, and the words for deleting one when tafs cloud sends them. */
  @kotlinx.serialization.Serializable
  data class Chats(val chats: List<Chat> = emptyList(), val delete: DeleteWords? = null)

  /** The taf's chats, newest first. */
  suspend fun chats(id: String): List<Chat> = chatsRead(id).chats

  /** The taf's chats with what tafs cloud sends beside them (the words for deleting one). */
  suspend fun chatsRead(id: String): Chats = get<Chats>("/v1/tafs/${escaped(id)}/chats")

  /** A mission's log, newest first, a page at a time (Missions v2.1 §6): [before] is the previous page's `before`. */
  suspend fun missionLog(id: String, before: String? = null): MissionLogPage =
    get("/v1/missions/${escaped(id)}/log" + (before?.let { "?before=" + escaped(it) } ?: ""))

  /** The archived chats with what tafs cloud sends beside them. */
  suspend fun archivedChatsRead(id: String): Chats = get<Chats>("/v1/tafs/${escaped(id)}/chats/archived")

  /** Archives a chat: it leaves the list and the thread, on every device. */
  suspend fun archiveChat(id: String, session: String) {
    send("POST", "/v1/tafs/${escaped(id)}/chats/${escaped(session)}/archive", jsonBody())
  }

  /** Puts an archived chat back in the list. */
  suspend fun unarchiveChat(id: String, session: String) {
    send("POST", "/v1/tafs/${escaped(id)}/chats/${escaped(session)}/unarchive", jsonBody())
  }

  /**
   * Deletes one of the person's own chats for good (docs/api.md): its messages and files, on every device. tafs cloud decides
   * whose it is: 404 for one that isn't theirs or is already gone, 409 while its run works or waits on a card, with its words in
   * the refusal's `error`.
   */
  suspend fun deleteChat(id: String, session: String) {
    send("DELETE", "/v1/tafs/${escaped(id)}/chats/${escaped(session)}")
  }

  /** Opens a new conversation with the account's Coach on this taf (kiff/tafs#107): tafs cloud puts the taf's job, Card and latest calls in front of the owner's words. */
  suspend fun improve(id: String, text: String): Sent = post("/v1/tafs/${escaped(id)}/improve", mapOf("text" to text))

  /** A new conversation with Coach on one "Did this happen?" call, after KIFF took "Not sure": the owner still answers the card. */
  suspend fun checkCall(proposal: String): Sent = post("/v1/setup/check-call", mapOf("proposal" to proposal))

  /** How a task Coach handed a taf went (kiff/tafs#206), shown in Coach's chat until Coach reads it on its next turn. */
  @kotlinx.serialization.Serializable
  data class CoachLine(
    @kotlinx.serialization.Serializable(with = InstantAsString::class) val at: Instant,
    val taf: String,
    val said: String,
    /** Kept while the owner was away (kiff/tafs#210): shown under "While you were away". */
    val away: Boolean? = null,
  )

  // MARK: Photos and files on a message (docs/attachments.md)

  /** Where a file's bytes go: a PUT to [url] with [headers], sent as given, straight to storage, never through tafs cloud. It works for minutes. */
  @kotlinx.serialization.Serializable
  data class Upload(val url: String, val method: String = "PUT", val headers: Map<String, String> = emptyMap())

  @kotlinx.serialization.Serializable
  private data class Attached(val attachment: AttachmentRef, val upload: Upload)

  @kotlinx.serialization.Serializable
  private data class Download(val url: String)

  /**
   * Declares a file the person will attach to a message in their chat with the taf (or Coach): tafs cloud answers where to
   * upload it. A file over its limit is refused here, before any upload, and the refusal says which limit.
   */
  suspend fun attach(id: String, mediaType: String, name: String, size: Long, sha256: String): Pair<AttachmentRef, Upload> {
    val body = kotlinx.serialization.json.buildJsonObject {
      put("media_type", mediaType)
      put("name", name)
      put("size", size)
      put("sha256", sha256)
    }
    val attached = KiffClient.json.decodeFromString<Attached>(String(sendJson("POST", "/v1/tafs/${escaped(id)}/attachments", body)))
    return attached.attachment to attached.upload
  }

  /** Uploads a file's bytes where [attach] said: no KIFF session goes with them. */
  suspend fun upload(data: ByteArray, to: Upload) {
    val response = transport.send(HttpRequest(to.method, to.url, to.headers, data))
    if (response.status !in 200..299) throw bot.tafs.app.model.OwnWords(Words.Error.fileNotUploaded)
  }

  /** A file the person attached, downloaded: only their own; another's is a 404. */
  suspend fun attachment(id: String, file: String): ByteArray {
    val url = get<Download>("/v1/tafs/${escaped(id)}/attachments/${escaped(file)}").url
    val response = transport.send(HttpRequest("GET", url))
    if (response.status !in 200..299) throw bot.tafs.app.model.OwnWords(Words.Error.onOurSide)
    return response.body
  }

  /**
   * Writes to the run at work (kiff/tafs#64): it reads the message at its next step. A run that has ended throws
   * 409, and the message goes as a new one. Returns the run's status: a paused run reads it when it carries on.
   */
  /**
   * The owner's answer to a card that waits for it, as data (docs/chat.md): the run that paused on it goes on with it. [session] is
   * the chat that shows the card. 409 once the card doesn't wait any more. An Agree to a rules notice served with KIFF's rows
   * carries the [rowsDigest] it drew and a fresh planque read [proof] (`Planque-Device-Signature`), from which tafs cloud builds
   * the rows again: it refuses the Agree over other rows (409 `rows_changed`), or with no rows or no proof (409 `rows_none`).
   */
  suspend fun answerCard(id: String, component: String, answer: kotlinx.serialization.json.JsonElement, session: String? = null, rowsDigest: String? = null, proof: String? = null): CardAnswered {
    val body = kotlinx.serialization.json.buildJsonObject {
      put("answer", answer)
      session?.let { put("session", it) }
      rowsDigest?.let { put("rows_digest", it) }
    }
    return KiffClient.json.decodeFromString(String(sendJson("POST", "/v1/tafs/${escaped(id)}/components/${escaped(component)}/answer", body,
      extra = proof?.let { mapOf("Planque-Device-Signature" to it) } ?: emptyMap())))
  }

  /**
   * Approve tapped on an approval card (kiff/tafs#413): tafs cloud reads planque's grant, as this phone (the signed read
   * [proof], forwarded), and KIFF's draft, and decides. `answered`: it told Coach itself, and [ApprovalDecision.note] is for
   * the card. `read_again`: the card is out of date; nothing was told. `sign`: one message for the device's key and the call
   * it goes into, exactly as the phone must make it.
   */
  suspend fun approval(id: String, component: String, body: kotlinx.serialization.json.JsonObject, proof: String?): ApprovalDecision =
    KiffClient.json.decodeFromString(
      String(send("POST", "/v1/tafs/${escaped(id)}/components/${escaped(component)}/approval", KiffClient.json.encodeToString(kotlinx.serialization.json.JsonObject.serializer(), body).toByteArray(),
        proof?.let { mapOf("Planque-Device-Signature" to it) } ?: emptyMap())),
    )

  /**
   * What came of the call made with the signature tafs cloud asked for, signed as a setup call to KIFF (`kiff.request.v1`
   * over this request, in `KIFF-Device-Signature`): KIFF tells tafs cloud this phone signed it, and planque or KIFF what
   * holds. tafs cloud answers Coach, and says what it answered.
   */
  suspend fun approvalReport(id: String, component: String, ask: String, body: kotlinx.serialization.json.JsonObject, proof: String?, tenant: String, sign: (ByteArray) -> String): ApprovalDecision {
    val path = "/v1/tafs/${escaped(id)}/components/${escaped(component)}/approval/${escaped(ask)}"
    val payload = KiffClient.json.encodeToString(kotlinx.serialization.json.JsonObject.serializer(), body).toByteArray()
    val signedAt = signingTime.next()
    val signature = sign(KiffClient.requestMessage(tenant, "POST", path, payload, signedAt))
    val headers = linkedMapOf("KIFF-Device-Signature" to "t=$signedAt,v1=$signature")
    proof?.let { headers["Planque-Device-Signature"] = it }
    return KiffClient.json.decodeFromString(String(send("POST", path, payload, headers)))
  }

  /**
   * Reports an answer Coach or the taf wrote (docs/api.md): by tafs cloud's id for the message, with the chat it's in. tafs cloud
   * finds and keeps the answer itself, never the app's copy. Reporting one again answers the first report, with `new` false.
   */
  suspend fun report(id: String, message: String, reason: String, note: String?, session: String?): AnswerReport {
    val body = kotlinx.serialization.json.buildJsonObject {
      put("reason", reason)
      note?.let { put("note", it) }
      session?.let { put("session", it) }
    }
    return KiffClient.json.decodeFromString<Reported>(String(sendJson("POST", "/v1/tafs/${escaped(id)}/messages/${escaped(message)}/report", body))).report
  }

  /**
   * Writes to the run at work, read at its next step (docs/chat.md). With `hold`, what the run doesn't take is tafs cloud's to keep,
   * in its chat, and to send once the taf is done: 202 with [Steered.sent] when it went at once as the next message, [Steered.held]
   * for what waits, both, or neither when another read already dealt with it. 409 `held_full` when too much waits already. An older
   * tafs cloud answers 409 with no code when the run took nothing, and the message goes as a new one.
   */
  suspend fun steer(id: String, run: String, text: String, clientMessageId: String? = null): Steered = KiffClient.json.decodeFromString(
    String(
      sendJson(
        "POST", "/v1/tafs/${escaped(id)}/steer",
        kotlinx.serialization.json.JsonObject(
          buildMap {
            put("run", JsonPrimitive(run)); put("text", JsonPrimitive(text)); put("hold", JsonPrimitive(true))
            clientMessageId?.let { put("client_message_id", JsonPrimitive(it)) }
          },
        ),
      ),
    ),
  )

  /**
   * The owner just answered one of the taf's held calls in KIFF (kiff/tafs#206): the run that paused on it goes
   * on now, not when KIFF's alert reaches it. tafs cloud asks KIFF for the answer itself, so this only asks
   * sooner. Returns the run's status, or "waiting" while KIFF still holds one of its calls, and the chat that asked
   * (`chat: {taf, session}`), when tafs cloud names this person's own; anything else there is none.
   */
  suspend fun continueHeld(id: String, exception: String): HeldContinued {
    val body = String(send("POST", "/v1/tafs/${escaped(id)}/holds/${escaped(exception)}/continue"))
    val o = runCatching { KiffClient.json.parseToJsonElement(body) }.getOrNull() as? JsonObject
    return HeldContinued(AskingChat.text(o?.get("status")), AskingChat.of(o?.get("chat")))
  }

  /** The balance now, in tafs cloud's words; null from a tafs cloud from before the balance (404). */
  suspend fun balance(): Balance? = orNone { get<Balance>("/v1/usage/balance") }

  /** The period's credits, or the period before with [previous]; null from a tafs cloud from before credits (404). */
  suspend fun credits(previous: Boolean = false): Credits? = orNone {
    get<Credits>("/v1/usage/credits" + if (previous) "?period=previous" else "")
  }

  /** One taf's runs and their credits, a page at a time from [after]; null from a tafs cloud from before credits (404). */
  suspend fun tafCredits(id: String, previous: Boolean = false, after: String? = null): TafCredits? = orNone {
    val query = listOfNotNull("period=previous".takeIf { previous }, after?.let { "after=${escaped(it)}" })
    get<TafCredits>("/v1/usage/credits/tafs/${escaped(id)}" + if (query.isEmpty()) "" else query.joinToString("&", prefix = "?"))
  }

  private inline fun <T> orNone(read: () -> T): T? = try { read() } catch (e: CloudError) { if (e.status == 404) null else throw e }

  // MARK: Your brief (Missions design v2.1 §7)

  /** The brief, filtered to [label] (none is All); null while tafs cloud doesn't serve it (404). Read leniently ([Brief.parse]). */
  suspend fun brief(label: String? = null): Brief? = orNone {
    Brief.parse(String(send("GET", "/v1/brief" + (label?.let { "?label=${escaped(it)}" } ?: ""))))
  }

  /**
   * "Later": the decision moves to the next brief (§7.5). Throws when tafs cloud didn't take it, so the card stays. The id's `:`
   * (`hold:<id>`, `step:<handoff>`) goes as is, as iOS sends it: a path may carry it, and the route reads the id raw.
   */
  suspend fun briefLater(decision: String) {
    send("POST", "/v1/brief/decisions/${escaped(decision).replace("%3A", ":")}/later", "{}".toByteArray())
  }


  // MARK: Halt

  private fun haltPath(id: String?): String = id?.let { "/v1/tafs/${escaped(it)}/halt" } ?: "/v1/halt"

  /** Halts the taf, or with none every taf of the account, in kiff/agents and KIFF at once. */
  suspend fun halt(id: String?): Halt = post<HaltResponse>(haltPath(id), emptyMap()).halt

  /** Where a halt stands: kiff/agents, KIFF and planque each say whether they hold it. */
  suspend fun halted(id: String?): Halt = get<HaltResponse>(haltPath(id)).halt

  /** As [halted], with Halt all's words beside it ([HaltWords]): what the account's halt reads. */
  internal suspend fun haltedRead(id: String?): HaltResponse = get(haltPath(id))

  /**
   * "Report this payment" (docs/record.md): KIFF marks the receipt reported and halts its taf, and tafs cloud halts it in kiff/agents
   * too. No signature, since it only takes authority away. Again, the same answer.
   */
  suspend fun reportPayment(traceId: String): PaymentReport = post("/v1/record/${escaped(traceId)}/report", emptyMap())

  /**
   * Lets kiff/agents run it again, once KIFF has resumed it: the phone resumes it in KIFF first, signed
   * behind the owner's confirmation ([KiffClient.resume]), and tafs cloud checks that.
   */
  suspend fun releaseHalt(id: String?): Halt =
    KiffClient.json.decodeFromString<HaltResponse>(String(send("DELETE", haltPath(id)))).halt

  /**
   * Erases every taf, and what tafs cloud and kiff/agents keep for the account (kiff/tafs#185): done, or the step that
   * failed, which asking again goes on from. Only someone who may delete the account can.
   */
  suspend fun deleteAccount(): AccountDeletion = post("/v1/account/delete", emptyMap())

  // MARK: Alerts

  /** Where KIFF posts the account's held calls, for tafs cloud to push to its phones. */
  val alertsUrl: String get() = "$baseUrl/v1/kiff/alerts"

  /**
   * This phone gets the account's alerts at [deviceToken] (its Firebase token). With [target], also hands over the KIFF target's
   * signing secret, which checks KIFF's deliveries. `sound` false: this phone's alerts arrive quietly. [alerts] false: background
   * pushes only (a taf's chat, a watch request, the watch Inbox), never a visible alert, for a phone that serves a watch with its
   * alerts off; it hands over no target.
   */
  suspend fun registerPush(deviceToken: String, sound: Boolean = true, target: AlertTarget? = null, kinds: Map<String, Boolean>? = null, alerts: Boolean = true): PushStatus {
    val body = kotlinx.serialization.json.buildJsonObject {
      put("device_token", deviceToken)
      put("platform", "android")
      // Firebase has one environment; tafs cloud's field is Apple's.
      put("environment", "production")
      put("sound", sound)
      if (!alerts) put("alerts", false)
      kinds?.let { choices -> put("kinds", kotlinx.serialization.json.buildJsonObject { choices.forEach { (id, on) -> put(id, on) } }) }
      target?.let {
        put("alert_target", kotlinx.serialization.json.buildJsonObject {
          put("id", it.id)
          put("signing_secret", it.signingSecret)
        })
      }
    }
    return KiffClient.json.decodeFromString(String(sendJson("POST", "/v1/push", body)))
  }

  /** Whether tafs cloud holds KIFF's alert secret for the account. */
  suspend fun alertsKept(): Boolean = get<AlertsKept>("/v1/alerts").alerts

  /** Hands over KIFF's alert target for the account, with no phone's alerts: a paused run then hears the owner's answer whether or not a phone turned alerts on. */
  suspend fun keepAlerts(target: AlertTarget) {
    val body = kotlinx.serialization.json.buildJsonObject {
      put("alert_target", kotlinx.serialization.json.buildJsonObject {
        put("id", target.id)
        put("signing_secret", target.signingSecret)
      })
    }
    sendJson("POST", "/v1/alerts", body)
  }

  /** This phone stops getting the account's alerts. */
  suspend fun unregisterPhone(deviceToken: String) {
    sendJson("DELETE", "/v1/push", kotlinx.serialization.json.buildJsonObject {
      put("device_token", deviceToken); put("platform", "android"); put("environment", "production")
    })
  }

  suspend fun unregisterPush(deviceToken: String) {
    send("DELETE", "/v1/push/${escaped(deviceToken)}")
  }

  // MARK: Runs, memory and removing a taf

  /** One of the taf's runs, newest first: the chat it ran in, when, and why it didn't start, if it didn't. */
  @kotlinx.serialization.Serializable
  data class Run(val session: String? = null, @kotlinx.serialization.Serializable(with = InstantAsString::class) val at: Instant, val error: String? = null)

  /** A run's report: "running" while it works, "idle" once it has stopped, and what it wrote. */
  @kotlinx.serialization.Serializable
  data class Report(val status: String, val text: String = "")

  /** Where a taf's schedule stands, as tafs cloud answers a pause or resume. */
  @kotlinx.serialization.Serializable
  data class Schedule(
    val status: String = "active",
    @kotlinx.serialization.SerialName("next_run") @kotlinx.serialization.Serializable(with = InstantAsString::class) val nextRun: Instant? = null,
    val unscheduled: Boolean? = null,
  ) {
    val paused: Boolean get() = status == "paused"
  }

  /** What removing a taf did: done once every part is gone, each in [removed] or [failed]. A second remove finishes what the first left. */
  @kotlinx.serialization.Serializable
  data class Removal(val done: Boolean, val removed: List<String> = emptyList(), val failed: List<String> = emptyList())

  @kotlinx.serialization.Serializable
  private data class RunStarted(val session: String? = null, val outcome: String? = null, val words: String? = null)

  /** What Run now did: the run's [session], or none when its check found nothing new, with tafs cloud's [words] for it. */
  data class RunNow(val session: String?, val words: String? = null)

  @kotlinx.serialization.Serializable
  private data class ScheduleBody(val taf: Schedule)

  @kotlinx.serialization.Serializable
  private data class Runs(val runs: List<Run> = emptyList())

  @kotlinx.serialization.Serializable
  private data class ReportBody(val report: Report)

  @kotlinx.serialization.Serializable
  private data class Note(
    val id: String,
    val path: String,
    val content: String,
    @kotlinx.serialization.SerialName("updated_at") @kotlinx.serialization.Serializable(with = InstantAsString::class) val updatedAt: Instant,
  )

  @kotlinx.serialization.Serializable
  private data class Notes(val notes: List<Note> = emptyList())

  /** Runs the taf now, outside its schedule. Returns the run's session. */
  /**
   * Runs it now, by firing its schedule: the run's session, or null when a taf that checks first found nothing new and started
   * no run, which is no failure (docs/api.md).
   */
  suspend fun runNow(id: String): RunNow = post<RunStarted>("/v1/tafs/${escaped(id)}/run", emptyMap()).let { r ->
    // `outcome: "quiet"` comes with tafs cloud's words, in the person's language; the app makes up none of its own.
    RunNow(r.session, r.words?.takeIf { r.session == null && it.isNotBlank() })
  }

  /** Pauses or resumes its schedule: no run starts while it's paused. Its Cards aren't touched. */
  suspend fun setPaused(id: String, paused: Boolean): Schedule =
    post<ScheduleBody>("/v1/tafs/${escaped(id)}/${if (paused) "pause" else "resume"}", emptyMap()).taf

  /**
   * How long a case of the taf may wait before the phones that answer its holds are told (`PUT …/promise`, `cards.manage`): whole
   * hours, which tafs cloud checks (1 to 168), or null to clear it.
   */
  suspend fun setPromise(id: String, hours: Int?) {
    sendJson(
      "PUT", "/v1/tafs/${escaped(id)}/promise",
      kotlinx.serialization.json.JsonObject(mapOf("hours" to (hours?.let { kotlinx.serialization.json.JsonPrimitive(it) } ?: kotlinx.serialization.json.JsonNull))),
    )
  }

  /**
   * Where its results go, of tafs' own places (`door_reply`, `app`, `owner_email`; `manages`), at once. Answers the places tafs
   * cloud now keeps, from its view of the taf; null when it sends none.
   */
  suspend fun setResults(id: String, places: List<String>): List<String>? {
    val answer = sendJson(
      "PUT", "/v1/tafs/${escaped(id)}/results",
      kotlinx.serialization.json.JsonObject(mapOf("places" to kotlinx.serialization.json.JsonArray(places.map { kotlinx.serialization.json.JsonPrimitive(it) }))),
    )
    return runCatching {
      val taf = KiffClient.json.parseToJsonElement(String(answer)).jsonObjectOrNull()?.get("taf")?.jsonObjectOrNull()
      (taf?.get("results") as? kotlinx.serialization.json.JsonArray)?.map { (it as kotlinx.serialization.json.JsonPrimitive).content }
    }.getOrNull()
  }

  private fun kotlinx.serialization.json.JsonElement.jsonObjectOrNull() = this as? kotlinx.serialization.json.JsonObject

  suspend fun runs(id: String): List<Run> = get<Runs>("/v1/tafs/${escaped(id)}/runs").runs

  /** Where the taf's work stands (docs/reliability.md, "The taf's view"): every line and time in tafs cloud's words. */
  suspend fun work(id: String): TafWork = get<TafWork>("/v1/tafs/${escaped(id)}/work")

  /**
   * A taf's items (contracts/taf-item.json), one page, read leniently ([TafItemPage.read]). Where tafs cloud keeps none (its switch
   * off, an older tafs cloud) the route is 404, read as no items: the taf's Activity draws as before.
   */
  suspend fun items(id: String, after: String? = null): TafItemPage =
    orNone { TafItemPage.read(KiffClient.json.parseToJsonElement(String(send("GET", itemsPathFor(id, after))))) } ?: TafItemPage()

  /**
   * An item's picture ([ItemPicture]): tafs cloud's preview route (`preview.src`) for a short-lived link to the file the taf made,
   * then that link read bare, with no sign-in. Only tafs cloud's own preview route is asked: a `src` naming anything else reads
   * nothing. Null when there's no picture, and the item's words stand for it.
   */
  suspend fun itemPicture(src: String): ByteArray? {
    if (!ItemPicture.isPreviewPath(src)) return null
    val url = try {
      ItemPicture.previewUrl(String(send("GET", src)))
    } catch (e: kotlin.coroutines.cancellation.CancellationException) {
      throw e
    } catch (e: Exception) {
      null
    } ?: return null
    return ItemPicture.fetch(url, transport)
  }

  /** One request, step by step, for the dial's rim and Activity. */
  suspend fun request(id: String, run: String): RequestDetail = get("/v1/tafs/${escaped(id)}/requests/${escaped(run)}")

  /** The dial changed (`PUT …/knob`): the taf's next version, made as an improvement makes one, and its words. */
  suspend fun changeKnob(id: String, setting: kotlinx.serialization.json.JsonObject): KnobWire.Change =
    KiffClient.json.decodeFromString(String(sendJson("PUT", "/v1/tafs/${escaped(id)}/knob", setting)))

  /** Removes a follow-up the taf set itself (`manages`). */
  suspend fun removeFollowUp(id: String, followUp: String) {
    send("DELETE", "/v1/tafs/${escaped(id)}/follow-ups/${escaped(followUp)}")
  }

  /**
   * Records planque's subscription for an app event the owner approved (`manages`): only while [version] is still live with
   * that trigger's same filters, else 409. Answers the dial as it is now.
   */
  suspend fun recordKnobSubscription(id: String, trigger: String, subscription: String, version: Int): KnobWire =
    KiffClient.json.decodeFromString(
      String(
        sendJson(
          "POST", "/v1/tafs/${escaped(id)}/knob/subscriptions",
          kotlinx.serialization.json.buildJsonObject {
            put("trigger", kotlinx.serialization.json.JsonPrimitive(trigger))
            put("subscription", kotlinx.serialization.json.JsonPrimitive(subscription))
            put("version", kotlinx.serialization.json.JsonPrimitive(version))
          },
        ),
      ),
    )

  /** A taf's dial (the knob API). */
  suspend fun knob(id: String, version: Int? = null): KnobWire = get("/v1/tafs/${escaped(id)}/knob" + (version?.let { "?version=$it" } ?: ""))

  /**
   * Starts connecting [entry] for the taf [taf] (its tafs cloud id; `cards.manage`): its grant, waiting for the owner's approval.
   * With [proof], this phone's signed grants read, tafs cloud decides `needed_by` as the list did; a taf not in it is `409 not_needed`.
   */
  suspend fun startConnect(entry: String, taf: String, proof: String? = null, login: String? = null): ConnectStart {
    val body = buildMap<String, kotlinx.serialization.json.JsonElement> {
      put("taf", kotlinx.serialization.json.JsonPrimitive(taf))
      // The owner's login at the vendor, for an app tafs cloud marks `login: true`, as typed: tafs cloud checks it.
      login?.let { put("login", kotlinx.serialization.json.JsonPrimitive(it)) }
    }
    val payload = KiffClient.json.encodeToString(
      kotlinx.serialization.json.JsonObject.serializer(),
      kotlinx.serialization.json.JsonObject(body),
    ).toByteArray()
    return KiffClient.json.decodeFromString(
      String(send("POST", "/v1/connect/apps/${escaped(entry)}", payload, proof?.let { mapOf("Planque-Device-Signature" to it) } ?: emptyMap())),
    )
  }

  /**
   * Connect apps: the catalog, filtered by [q] when given. With [proof], this phone's signed grants read, tafs cloud also lists each
   * removed taf's connections with the live tafs whose Cards still use them (`removed_tafs[].grants`).
   */
  suspend fun connectApps(q: String? = null, provider: String? = null, cursor: String? = null, proof: String? = null): ConnectApps {
    val query = listOfNotNull(
      q?.takeIf { it.isNotBlank() }?.let { "q=" + escaped(it) },
      provider?.let { "provider=" + escaped(it) },
      cursor?.let { "cursor=" + escaped(it) },
    )
    val path = "/v1/connect/apps" + if (query.isEmpty()) "" else "?" + query.joinToString("&")
    return KiffClient.json.decodeFromString(String(send("GET", path, extra = proof?.let { mapOf("Planque-Device-Signature" to it) } ?: emptyMap())))
  }

  /**
   * Send again: the door reply of [run], given up on after its tries, sent once more. It does no work and signs nothing.
   * Returns the delivery's state: sent, not_sent or waiting.
   */
  suspend fun sendAgain(id: String, run: String, place: String = "door_reply"): String =
    post<SentAgain>("/v1/tafs/${escaped(id)}/requests/${escaped(run)}/deliveries/${escaped(place)}/send", emptyMap()).state

  @kotlinx.serialization.Serializable
  private data class SentAgain(val state: String = "")

  suspend fun report(id: String, session: String): Report = get<ReportBody>("/v1/tafs/${escaped(id)}/runs/${escaped(session)}").report

  /** What the taf's calls through KIFF acted on (kiff/tafs#167): KIFF's key for the call, and the value of the argument its Card scopes on, kept 30 days. */
  @kotlinx.serialization.Serializable
  data class CallRef(val invocation: String, val value: String)

  @kotlinx.serialization.Serializable
  private data class CallRefs(val calls: List<CallRef> = emptyList())

  suspend fun calls(id: String): List<CallRef> = get<CallRefs>("/v1/tafs/${escaped(id)}/calls").calls

  /** What the taf remembers, newest first. */
  suspend fun memory(id: String, all: Boolean = false): List<MemoryNote> =
    get<Notes>("/v1/tafs/${escaped(id)}/memory" + if (all) "?all=true" else "").notes.map { MemoryNote(it.id, it.path, it.content, it.updatedAt) }

  /** Forgets one note: the taf won't see it on its next run or chat. */
  suspend fun forget(id: String, note: String) {
    send("DELETE", "/v1/tafs/${escaped(id)}/memory/${escaped(note)}")
  }

  /**
   * The person's confirmation of a removal, made before anything is undone: `kiff.request.v1` over `DELETE /v1/tafs/{id}` and its
   * empty body, as `KIFF-Device-Signature` carries it. [sign] asks for the fingerprint and builds the message only then, so the
   * signed time is when the person confirmed. tafs cloud asks KIFF whether this phone's approval key signed it; KIFF takes it once.
   */
  suspend fun removalSignature(id: String, tenant: String, sign: suspend (() -> ByteArray) -> String): String {
    var signedAt = ""
    val signature = sign {
      signedAt = signingTime.next()
      KiffClient.requestMessage(tenant, "DELETE", "/v1/tafs/${escaped(id)}", ByteArray(0), signedAt)
    }
    return "t=$signedAt,v1=$signature"
  }

  /**
   * Removes the taf for good: stops it, deletes its runs, chats, memory and key, and frees its name. Its Cards are KIFF's: the phone
   * revokes them first. [signature] is the person's confirmation from [removalSignature]; only finishing a removal tafs cloud lists
   * as begun goes without one.
   */
  suspend fun remove(id: String, signature: String?): Removal =
    KiffClient.json.decodeFromString(String(send("DELETE", "/v1/tafs/${escaped(id)}", extra = signature?.let { mapOf("KIFF-Device-Signature" to it) } ?: emptyMap())))

  /**
   * Ask tafs, from the Wear OS watch (docs/watch-wear.md): the words, as text, for tafs cloud to hand to the one taf that can do
   * them. Signed with this phone's device key ([sign], `kiff.request.v1` over the request) so tafs cloud asks KIFF that this
   * phone sent it; tafs cloud alone marks it as the watch's. [clientId] is the watch's own id for the ask: the same id again
   * gets the same ask back, and nothing is started twice.
   */
  suspend fun watchAsk(clientId: String, text: String, replyTo: String?, tenant: String, tafId: String? = null, sign: (ByteArray) -> String): WatchAsk {
    val path = "/v1/watch/asks"
    val payload = KiffClient.json.encodeToString(
      kotlinx.serialization.json.JsonObject.serializer(),
      kotlinx.serialization.json.buildJsonObject {
        put("client_id", clientId)
        put("text", text)
        replyTo?.let { put("reply_to", it) }
        // A taf the person chose: inside the signed bytes, so it can't be changed after.
        tafId?.let { put("taf_id", it) }
      },
    ).toByteArray()
    val signedAt = signingTime.next()
    val signature = sign(KiffClient.requestMessage(tenant, "POST", path, payload, signedAt))
    return KiffClient.json.decodeFromString(WatchAskTaken.serializer(), String(send("POST", path, payload, mapOf("KIFF-Device-Signature" to "t=$signedAt,v1=$signature")))).ask
  }

  /**
   * Read more on a taf's answer from the watch (`GET /v1/watch/asks/{id}?full=1`): the whole answer, tafs cloud's `text`, read
   * only on the tap and kept nowhere. Null when tafs cloud gives none (a run not finished, the taf no longer the person's to use).
   */
  suspend fun watchAskFull(id: String): String? =
    KiffClient.json.decodeFromString(WatchAskFull.serializer(), String(send("GET", "/v1/watch/asks/" + java.net.URLEncoder.encode(id, "UTF-8") + "?full=1"))).text
      ?.takeIf { it.isNotBlank() }

  /** One of the watch's asks, as tafs cloud has it, by its id: what a `watch_ask` push names. */
  suspend fun watchAskById(id: String): WatchAsk =
    KiffClient.json.decodeFromString(WatchAskTaken.serializer(), String(send("GET", "/v1/watch/asks/" + java.net.URLEncoder.encode(id, "UTF-8")))).ask

  /** The watch's asks, as tafs cloud has them: those updated after [since], or in the last day. */
  suspend fun watchAsks(since: String?): List<WatchAsk> = watchAsksRead(since).asks

  /** The watch's asks, as tafs cloud reads them (chatting with a taf from the watch is on for every account). */
  suspend fun watchAsksRead(since: String?): WatchAskList =
    KiffClient.json.decodeFromString(WatchAskList.serializer(), String(send("GET", "/v1/watch/asks" + (since?.let { "?since=" + java.net.URLEncoder.encode(it, "UTF-8") } ?: ""))))

  /**
   * Row 21 (docs/watch-wear.md): the watch Inbox's lines the person read and dismissed, by id alone (`GET /v1/watch/inbox`), so
   * each of their watches shows the same. A held call's KIFF id, or the id of the message an answer is to; never a line's words.
   */
  suspend fun watchInbox(): WatchInboxMarks = watchInboxMarks(send("GET", WATCH_INBOX))

  /**
   * Marks watch Inbox lines read or dismissed (`POST /v1/watch/inbox`, `{read?, dismissed?}`), and answers the marks as they
   * stand. Only ids tafs cloud takes are sent, and an empty list isn't sent at all; a mark with none, or more than 100, is
   * refused here, before tafs cloud is asked.
   */
  suspend fun markWatchInbox(read: List<String>, dismissed: List<String>): WatchInboxMarks {
    val r = bot.tafs.watchlink.InboxMarkIds.checked(read)
    val d = bot.tafs.watchlink.InboxMarkIds.checked(dismissed)
    require(bot.tafs.watchlink.InboxMarkIds.complete(r, d)) { "bad_marks" }
    val body = kotlinx.serialization.json.buildJsonObject {
      if (r.isNotEmpty()) put("read", kotlinx.serialization.json.JsonArray(r.map(::JsonPrimitive)))
      if (d.isNotEmpty()) put("dismissed", kotlinx.serialization.json.JsonArray(d.map(::JsonPrimitive)))
    }
    return watchInboxMarks(sendJson("POST", WATCH_INBOX, body))
  }

  /**
   * From your watch (docs/android-app.md): the days the person asked from their watch, newest first, under the same switch and
   * session as the asks. Null when tafs cloud's switch is off (404 `watch_off`).
   */
  suspend fun watchDays(): WireWatchDays? = orNone { get<WireWatchDays>("/v1/watch/days") }

  /** One of those days, `yyyy-mm-dd`: its turns, oldest first. Null when tafs cloud's switch is off (404). */
  suspend fun watchDay(date: String): WireWatchTurns? = orNone { get<WireWatchTurns>("/v1/watch/days/${escaped(date)}") }

  /** The path that drops a taf being set up (docs/api.md). */
  fun discardPath(agent: String) = "/v1/home/setting-up/${escaped(agent)}/discard"

  /** The person's confirmation of a discard, signed as a removal is: `kiff.request.v1` over `POST`, the path and the empty body. */
  suspend fun discardSignature(agent: String, tenant: String, sign: suspend (() -> ByteArray) -> String): String {
    var signedAt = ""
    val signature = sign {
      signedAt = signingTime.next()
      KiffClient.requestMessage(tenant, "POST", discardPath(agent), ByteArray(0), signedAt)
    }
    return "t=$signedAt,v1=$signature"
  }

  /**
   * Sets one waiting Coach chat aside, or every one with no [session]: "not now", answered by tafs cloud, never an approval.
   * The signed read of this phone's connections ([proof]) lets tafs cloud withdraw a connection the chat asked for.
   */
  suspend fun setAsideCoach(session: String?, proof: String?): SetAside = KiffClient.json.decodeFromString(String(send("POST",
    "/v1/home/coach-waiting/" + (session?.let { "${escaped(it)}/" } ?: "") + "set-aside",
    extra = proof?.let { mapOf("Planque-Device-Signature" to it) } ?: emptyMap())))

  /** Later on a sign-in that needs the owner soon (docs/api.md): hidden for everyone on the account until the next check. */
  suspend fun signInLater(grant: String, site: String) {
    send("POST", "/v1/needs-you/sign-in/${escaped(grant)}/${escaped(site)}/later", jsonBody())
  }

  /** Skip this run, held for a sign-in that stopped (docs/api.md): that run is dropped, and the schedules come back from the next. */
  suspend fun skipHeldRun(id: String) {
    send("POST", "/v1/tafs/${escaped(id)}/held-sign-in/skip", jsonBody())
  }

  /** Drops a taf being set up: tafs cloud ends the Coach chat that drafted it, and Home stops listing it. Its Cards are revoked first. */
  suspend fun discardSettingUp(agent: String, signature: String) {
    send("POST", discardPath(agent), extra = mapOf("KIFF-Device-Signature" to signature))
  }

  // MARK: Account › Brand (docs/api.md, contracts/brand-kit*.json)

  /** The account's brand kit, read leniently ([Brand.read]): the last signed kit, the limits and every word the screen draws. */
  suspend fun brand(): Brand = Brand.read(send("GET", "/v1/brand"))

  /** The fields as drawn, checked and never kept, sent as their exact bytes; none for an answer the phone can't read. */
  suspend fun brandCheck(fields: kotlinx.serialization.json.JsonObject): BrandCheck? =
    BrandCheck.read(send("POST", "/v1/brand/check", Jcs.canonical(fields).toByteArray(Charsets.UTF_8)))

  /** The draft as real mail draws it, never kept: sent as the fields' exact bytes, as the check is. */
  suspend fun brandPreview(fields: kotlinx.serialization.json.JsonObject): BrandPreview =
    BrandPreview.read(send("POST", "/v1/brand/preview", Jcs.canonical(fields).toByteArray(Charsets.UTF_8))) ?: throw CloudError(0, Words.Error.badPath)

  /** `POST /v1/brand/logo`: the picked PNG or JPEG, as base64. Kept a day unless a signed kit names it. */
  suspend fun uploadBrandLogo(bytes: ByteArray): UploadedLogo {
    val answer = KiffClient.json.parseToJsonElement(String(send("POST", "/v1/brand/logo",
      jsonBody("data" to java.util.Base64.getEncoder().encodeToString(bytes))))) as? kotlinx.serialization.json.JsonObject
    val sha = (answer?.get("sha256") as? JsonPrimitive)?.takeIf { it.isString }?.content
    if (sha == null || !Brand.isSha256(sha)) throw CloudError(0, Words.Error.badPath)
    fun int(key: String) = (answer[key] as? JsonPrimitive)?.takeIf { !it.isString }?.content?.toIntOrNull()
    return UploadedLogo(sha, int("width"), int("height"))
  }

  /** A signed logo's bytes, from tafs cloud's own route ([Brand.logoPath]); none for a hash that isn't one, or bytes that aren't its. */
  suspend fun brandLogo(sha256: String): ByteArray? {
    val path = Brand.logoPath(sha256) ?: return null
    val bytes = runCatching { send("GET", path) }.getOrNull() ?: return null
    return bytes.takeIf { Brand.logoMatches(it, sha256) }
  }

  /**
   * `PUT /v1/brand`, signed: only a check that's [BrandCheck.signable], its body built here ([BrandCheck.putBody]), and [sign]
   * makes the `KIFF-Device-Signature` over `PUT`, the path and those exact bytes with the approval key (the fingerprint). A
   * closed prompt sends nothing. Answers the kit as read again afterwards.
   */
  suspend fun putBrand(check: BrandCheck, sign: suspend (method: String, path: String, body: ByteArray) -> String): Brand {
    if (!check.signable) throw CloudError(0, Words.Error.badPath)
    val body = check.putBody()
    val signature = sign("PUT", "/v1/brand", body)
    send("PUT", "/v1/brand", body, mapOf("KIFF-Device-Signature" to signature))
    return brand()
  }

  // MARK: Doors

  /** A taf's doors, the apps a door can open on here, and the knocks waiting for the owner. */
  suspend fun doors(id: String): DoorsRead = get("/v1/tafs/${escaped(id)}/doors")

  /**
   * The person confirms the callers' notice for the taf's proposed phone line (docs/doors.md, "A line proposed, signed and
   * claimed"): kept on the proposal until it lapses. A 404 is a proposal that lapsed (`phone_line_lapsed`).
   */
  suspend fun phoneNotice(id: String) {
    send("POST", "/v1/tafs/${escaped(id)}/phone/notice", jsonBody())
  }

  /**
   * Starts the taf's run that claims the number on its phone Card. KIFF holds the line's month and asks the person for the claim
   * itself, as every call of that Card: nothing is claimed or charged until they approve it. A 409 is a step not given yet.
   */
  suspend fun phoneClaim(id: String) {
    send("POST", "/v1/tafs/${escaped(id)}/phone/claim", jsonBody())
  }

  /** What removing a taf takes with it, in tafs cloud's words, for the confirmation before the fingerprint. Nothing is ended. */
  suspend fun removal(id: String): RemovalPreview = get("/v1/tafs/${escaped(id)}/removal")

  /**
   * Turns a door on. Email needs nothing more; WhatsApp, its signup's code and ids. A Slack door sends this phone's signed grants
   * read as [proof] (`Planque-Device-Signature`), so tafs cloud can check through planque that the grant is the taf's own Slack bot.
   */
  suspend fun addDoor(id: String, app: String, extra: Map<String, String> = emptyMap(), proof: String? = null): Door =
    door(post<DoorResponse>("/v1/tafs/${escaped(id)}/doors", extra + ("app" to app), proof?.let { mapOf("Planque-Device-Signature" to it) } ?: emptyMap()))

  suspend fun setDoorOpen(id: String, door: String, open: Boolean): Door {
    val body = kotlinx.serialization.json.buildJsonObject { put("open", open) }
    return door(KiffClient.json.decodeFromString<DoorResponse>(String(sendJson("PATCH", "/v1/tafs/${escaped(id)}/doors/${escaped(door)}", body))))
  }

  suspend fun removeDoor(id: String, door: String) {
    send("DELETE", "/v1/tafs/${escaped(id)}/doors/${escaped(door)}")
  }

  /** Pairs a sender with a door: they can give the taf work from now on. */
  suspend fun pair(id: String, door: String, sender: String, name: String?): Door =
    door(post<DoorResponse>("/v1/tafs/${escaped(id)}/doors/${escaped(door)}/keys", buildMap {
      put("id", sender)
      if (!name.isNullOrEmpty()) put("name", name)
    }))

  suspend fun unpair(id: String, door: String, sender: String): Door =
    door(KiffClient.json.decodeFromString<DoorResponse>(String(send("DELETE", "/v1/tafs/${escaped(id)}/doors/${escaped(door)}/keys/${escaped(sender)}"))))

  /** The owner's answer to a knock: "do" (with their own words, if they wrote some), "pair" or "ignore". */
  suspend fun answerKnock(id: String, knock: String, action: String, say: String? = null) {
    post<KnockAnswered>("/v1/tafs/${escaped(id)}/doors/knocks/${escaped(knock)}", buildMap {
      put("action", action)
      if (!say.isNullOrEmpty()) put("say", say)
    })
  }

  /**
   * Sets a held reply aside: nothing is sent, the reply is kept, and it leaves Needs you and the door's light. It stays in the doors
   * list to send or answer later (docs/doors.md). No signature: nothing leaves.
   */
  suspend fun setAsideHeldReply(id: String, run: String): HeldReplySetAside = post(heldReplyPath(id, run), mapOf("action" to "set_aside"))

  /** The path a held reply is answered on: what Send's signature covers, with its body. */
  fun heldReplyPath(id: String, run: String) = "/v1/tafs/${escaped(id)}/doors/replies/${escaped(run)}"

  /** Send's body: the action and the hash of the text the owner read, the exact bytes signed and sent. */
  fun sendReplyBody(textSha256: String): ByteArray =
    KiffClient.json.encodeToString(kotlinx.serialization.json.JsonObject.serializer(), kotlinx.serialization.json.buildJsonObject {
      put("action", kotlinx.serialization.json.JsonPrimitive("send"))
      put("text_sha256", kotlinx.serialization.json.JsonPrimitive(textSha256))
    }).toByteArray()

  /**
   * The owner's own answer to a writer the taf couldn't answer: the action, their text exactly as typed, and its hash, the exact
   * bytes signed and sent.
   */
  fun ownReplyBody(text: String, textSha256: String): ByteArray =
    KiffClient.json.encodeToString(kotlinx.serialization.json.JsonObject.serializer(), kotlinx.serialization.json.buildJsonObject {
      put("action", kotlinx.serialization.json.JsonPrimitive("send"))
      put("text", kotlinx.serialization.json.JsonPrimitive(text))
      put("text_sha256", kotlinx.serialization.json.JsonPrimitive(textSha256))
    }).toByteArray()

  /** Sends a held reply: [body] from [sendReplyBody], signed with the approval key ([signature]). 409 `reply_changed` sends nothing. */
  suspend fun sendHeldReply(id: String, run: String, body: ByteArray, signature: String) {
    send("POST", heldReplyPath(id, run), body, mapOf("KIFF-Device-Signature" to signature))
  }

  // MARK: A door's mail threads, one case each (docs/doors.md#cases): read and acted on as tafs cloud offers

  /** The taf's cases for Activity, waiting on the owner first; `{cases: []}` for someone it's only shared with, or while off. */
  suspend fun cases(id: String): CaseList =
    KiffClient.json.decodeFromString(CaseList.serializer(), String(send("GET", "/v1/tafs/${escaped(id)}/cases")))

  /** One case's thread: its messages, the taf's proposal and the actions allowed now. */
  suspend fun case(id: String, case: String): CaseView =
    KiffClient.json.decodeFromString(CaseView.serializer(), String(send("GET", "/v1/tafs/${escaped(id)}/cases/${escaped(case)}")))

  /** The path an action on a case goes to: what a signed action's signature covers, with its body. */
  fun caseActionPath(id: String, case: String) = "/v1/tafs/${escaped(id)}/cases/${escaped(case)}/actions"

  /**
   * Takes one of a case's actions: [body] from [DoorCases.body] or [DoorCases.sendBody], the exact bytes sent. Send and Reply
   * myself carry the approval key's [signature]; the rest go unsigned. 409 `action_not_offered` (the case moved on) and
   * `reply_changed` send nothing.
   */
  suspend fun actOnCase(id: String, case: String, body: ByteArray, signature: String? = null): CaseActed =
    KiffClient.json.decodeFromString(CaseActed.serializer(),
      String(send("POST", caseActionPath(id, case), body, signature?.let { mapOf("KIFF-Device-Signature" to it) } ?: emptyMap())))

  /** Doesn't send a held reply: nothing goes, so nothing is signed. */
  suspend fun discardHeldReply(id: String, run: String) {
    send("POST", heldReplyPath(id, run), KiffClient.json.encodeToString(kotlinx.serialization.json.JsonObject.serializer(),
      kotlinx.serialization.json.buildJsonObject { put("action", kotlinx.serialization.json.JsonPrimitive("discard")) }).toByteArray())
  }

  private fun door(r: DoorResponse): Door = r.door

  // MARK: A door "From another application" (`api`, docs/doors.md): its keys change only signed

  fun doorsPath(id: String) = "/v1/tafs/${escaped(id)}/doors"
  fun doorPath(id: String, door: String) = "/v1/tafs/${escaped(id)}/doors/${escaped(door)}"
  fun doorDraftPath(id: String, draft: String) = doorsPath(id) + "/drafts/" + escaped(draft)

  /** A door Coach drafted, as the owner approves it; null when tafs cloud's answer holds none the app can draw. */
  suspend fun doorDraft(id: String, draft: String): DoorDraft? = DoorDraft.read(String(send("GET", doorDraftPath(id, draft))))

  /** Approves Coach's draft: [signature] is over `POST`, the doors' path and the draft's exact `body`, and those same bytes go. */
  suspend fun approveDoorDraft(id: String, draft: DoorDraft, signature: String): AddedApiDoor =
    KiffClient.json.decodeFromString(AddedApiDoor.serializer(), String(send("POST", doorsPath(id), draft.body, mapOf("KIFF-Device-Signature" to signature))))
  fun doorKeysPath(id: String, door: String) = doorPath(id, door) + "/keys"

  /** KIFF's whole-account export, as this device signs it for the tap on Download my data: `GET`, no body. */
  val kiffExportPath = "/v1/me/export"
  fun doorKeyPath(id: String, door: String, key: String) = doorKeysPath(id, door) + "/" + escaped(key)

  /**
   * The person's confirmation of a change to an `api` door: `kiff.request.v1` over [method], [path] and the exact [body] sent, as
   * `KIFF-Device-Signature` carries it, as a taf's removal is signed. [sign] asks for the fingerprint and builds the message only
   * then, so the signed time is when the person confirmed.
   */
  suspend fun doorSignature(tenant: String, method: String, path: String, body: ByteArray, sign: suspend (() -> ByteArray) -> String): String {
    var signedAt = ""
    val signature = sign {
      signedAt = signingTime.next()
      KiffClient.requestMessage(tenant, method, path, body, signedAt)
    }
    return "t=$signedAt,v1=$signature"
  }

  /** New key: `{id, key, last4, made_at}`, the key in this one answer. A replay of the same signed request is 409, never a second key. */
  suspend fun newApiKey(path: String, body: ByteArray, signature: String): IssuedKey =
    KiffClient.json.decodeFromString(IssuedKey.serializer(), String(send("POST", path, body, mapOf("KIFF-Device-Signature" to signature))))

  /** Revoke: requests it sent that haven't started are cancelled; one running finishes. */
  suspend fun revokeApiKey(path: String, signature: String) {
    send("DELETE", path, extra = mapOf("KIFF-Device-Signature" to signature))
  }

  /**
   * The door's answer settings (`replies`, `proven_senders`): [body] as [doorAnswersBody] built it. Turning either on carries the
   * person's signature over exactly this request ([signature]); turning them off carries none.
   */
  suspend fun setDoorAnswers(path: String, body: ByteArray, signature: String?): Door =
    door(KiffClient.json.decodeFromString<DoorResponse>(String(send("PATCH", path, body, signature?.let { mapOf("KIFF-Device-Signature" to it) } ?: emptyMap()))))

  /** A phone door's greeting: set signed ([doorGreetingBody]), or cleared unsigned ([GREETING_CLEAR_BODY]). Answers the door. */
  suspend fun setDoorGreeting(path: String, body: ByteArray, signature: String?): Door =
    door(KiffClient.json.decodeFromString<DoorResponse>(String(send("PATCH", path, body, signature?.let { mapOf("KIFF-Device-Signature" to it) } ?: emptyMap()))))

  /** Opening a paused `api` door again re-admits its caller, so it's signed, as a new key is. */
  suspend fun reopenApiDoor(path: String, signature: String): Door =
    door(KiffClient.json.decodeFromString<DoorResponse>(String(send("PATCH", path, REOPEN_BODY, mapOf("KIFF-Device-Signature" to signature)))))

  /** Removing an `api` door: all its keys at once, as Revoke. */
  suspend fun removeApiDoor(path: String, signature: String) {
    send("DELETE", path, extra = mapOf("KIFF-Device-Signature" to signature))
  }

  // MARK: Versions

  /** The taf's versions, oldest first, the live one marked, and a switch under way, which tafs cloud settles first. */
  suspend fun versionState(id: String): VersionState = get("/v1/tafs/${escaped(id)}/versions")

  /**
   * One page of a taf's running list (`GET /v1/tafs/{id}/handling`): the head with no [cursor], else the page after
   * it. Null for an answer that isn't a page; a refusal (404 while the list is off) throws, as any read does.
   */
  /**
   * One of Activity's sections, 20 rows a page (`GET /v1/tafs/{id}/activity/sections/{kind}?cursor=`). Null where tafs
   * cloud serves no sections yet (404), so Activity draws its case list instead; any other failure is thrown.
   */
  suspend fun activitySection(id: String, kind: String, cursor: String? = null): ActivitySection? {
    val query = cursor?.let { "?cursor=" + escaped(it) } ?: ""
    val bytes = try {
      send("GET", "/v1/tafs/${escaped(id)}/activity/sections/${escaped(kind)}$query")
    } catch (e: CloudError) {
      if (e.status == 404) return null
      throw e
    }
    return KiffClient.json.decodeFromString(ActivitySection.serializer(), String(bytes))
  }

  suspend fun handlingPage(id: String, cursor: String? = null, limit: Int = 20): bot.tafs.app.model.HandlingPage? {
    val query = "?limit=$limit" + (cursor?.let { "&cursor=" + escaped(it) } ?: "")
    val bytes = send("GET", "/v1/tafs/${escaped(id)}/handling$query")
    return bot.tafs.app.model.HandlingPage.read(runCatching { KiffClient.json.parseToJsonElement(String(bytes)) }.getOrNull())
  }

  /**
   * Begins the switch to version n: from then on nothing of the taf runs until it ends. Refused (409, naming
   * `blocking`) while a run of the taf is going or waiting on the owner. tafs cloud prepares the Card draft it
   * waits for: the version's own, drafted again ([redraft], or once it expired), a restore of the Cards it ran
   * under when going back, or none.
   */
  suspend fun beginSwitch(id: String, version: Int, redraft: Boolean = false, stopBlocking: Boolean = false): SwitchResponse {
    val body = kotlinx.serialization.json.buildJsonObject {
      put("redraft", redraft)
      put("stop_blocking", stopBlocking)
    }
    return KiffClient.json.decodeFromString<SwitchResponse>(String(sendJson("POST", "/v1/tafs/${escaped(id)}/versions/$version/switch", body)))
  }

  /** Drops the switch under way while its Card isn't confirmed; once it is, tafs cloud ends it instead. True when one was dropped. */
  suspend fun cancelSwitch(id: String): CancelledResponse =
    KiffClient.json.decodeFromString<CancelledResponse>(String(send("DELETE", "/v1/tafs/${escaped(id)}/switching")))

  /**
   * Makes version n live. tafs cloud refuses (409) while its Card revision isn't confirmed. [check]: the read the switch said
   * its check moves to, as the owner was shown it, carried back so tafs cloud moves it only to that (none: nothing moves).
   * The answer says whether the check moved, or couldn't after the switch (`check_not_moved`).
   */
  suspend fun makeLive(id: String, version: Int, check: CheckMoved? = null): LiveAnswer =
    makeLive(id, version, check?.let { it.tool to it.grant }, null)

  /**
   * Makes a version with no Card draft live, signed: `kiff.request.v1` over this `POST …/live` and its exact body, as
   * `KIFF-Device-Signature` carries it (docs/api.md, `…/live`). [sign] asks for the screen lock and builds the message only
   * then, so the signed time is when the person confirmed; a prompt backed out of throws, and nothing is sent.
   */
  suspend fun makeLiveSigned(id: String, version: Int, check: CheckMoved?, tenant: String, sign: suspend (() -> ByteArray) -> String): LiveAnswer =
    makeLive(id, version, check?.let { it.tool to it.grant }, tenant to sign)

  /**
   * Move the check (`check_not_moved`'s button): the read it named, sent back to the live version's `…/live`, which runs only
   * the move and switches nothing. 409 `check_changed` when what the check would read changed.
   */
  suspend fun retryCheckMove(id: String, version: Int, notMoved: CheckNotMoved): LiveAnswer =
    makeLive(id, version, notMoved.tool to notMoved.grant, null)

  private suspend fun makeLive(id: String, version: Int, read: Pair<String, String>?, signed: Pair<String, suspend (() -> ByteArray) -> String>?): LiveAnswer {
    val path = livePath(id, version)
    val bytes = liveBody(read, null)
    return liveSent(send("POST", path, bytes, signed?.let { (tenant, sign) -> signedRequest(tenant, "POST", path, bytes, sign) } ?: emptyMap()))
  }

  /**
   * The one app event an install carries (docs/doors.md, "An app event at install"): the version's stop for it on the dial
   * (`trg_event_<n>`), the connection it's heard through, and planque's subscribe body, byte for byte as it's signed.
   */
  class InstallEvent(val trigger: String, val grant: String, val subscribe: ByteArray)

  /** `POST …/live`'s path for version [version] of [id]: what the phone signs and where it sends it. */
  fun livePath(id: String, version: Int): String = "/v1/tafs/${escaped(id)}/versions/$version/live"

  /** `POST …/live`'s body, encoded once so the hash signed is the hash of what's sent: the check it moves, and the event it carries. */
  fun liveBody(check: CheckMoved?, event: InstallEvent?): ByteArray = liveBody(check?.let { it.tool to it.grant }, event)

  private fun liveBody(read: Pair<String, String>?, event: InstallEvent?): ByteArray {
    val body = kotlinx.serialization.json.buildJsonObject {
      if (read != null) put("check", kotlinx.serialization.json.buildJsonObject { put("tool", read.first); put("grant", read.second) })
      if (event != null) put("event", kotlinx.serialization.json.buildJsonObject {
        put("trigger", event.trigger)
        put("grant", event.grant)
        put("subscribe", String(event.subscribe, Charsets.UTF_8))
      })
    }
    return KiffClient.json.encodeToString(kotlinx.serialization.json.JsonObject.serializer(), body).toByteArray()
  }

  /**
   * Makes version n live with its one app event, the two signed together with one fingerprint ([body] from [liveBody], exactly as
   * signed). [headers]: `KIFF-Device-Signature`, planque's `Planque-Subscribe-Signature`, and its read proof `Planque-Device-Signature`.
   * tafs cloud checks the pair before anything is made, and refuses the whole install (400/409 `event_…`) when it doesn't hold.
   */
  suspend fun makeLiveTogether(id: String, version: Int, body: ByteArray, headers: Map<String, String>): LiveAnswer =
    liveSent(send("POST", livePath(id, version), body, headers))

  // A live answer that doesn't read changes nothing: the version is live, and the versions are read again.
  private fun liveSent(sent: ByteArray): LiveAnswer =
    runCatching { KiffClient.json.decodeFromString<LiveResponse>(String(sent)).answer }.getOrDefault(LiveAnswer())

  // MARK: Trying a version (kiff/tafs#173)

  /**
   * The KIFF draft to confirm as version n's trial Card, signed by the phone. This app can open a trial with no Card
   * (`can=cardless`): for a version with no Card draft on a taf with no live Card, the answer is `draft: null, cardless: true`.
   */
  suspend fun trialDraft(id: String, version: Int): TrialDraftResponse =
    KiffClient.json.decodeFromString<TrialDraftResponse>(String(send("POST", "/v1/tafs/${escaped(id)}/versions/$version/try?can=cardless", "{}".toByteArray())))

  /** Opens the trial of version n, once KIFF has [draft] trying (409 before that); with no [draft], a trial with no Card, which tafs cloud checks again. */
  suspend fun openTrial(id: String, version: Int, draft: String?): OpenTrial {
    val body = kotlinx.serialization.json.buildJsonObject {
      put("n", version)
      if (draft != null) put("draft", draft)
    }
    return KiffClient.json.decodeFromString<TrialResponse>(String(sendJson("PUT", "/v1/tafs/${escaped(id)}/trial", body))).trial!!
  }

  /** The taf's open trial; null when it has none. */
  suspend fun openTrial(id: String): OpenTrial? = get<TrialResponse>("/v1/tafs/${escaped(id)}/trial").trial

  /** One message to the trial: a turn of the version being tried, in its own chat. */
  suspend fun trialMessage(id: String, text: String): TrialTurn =
    post("/v1/tafs/${escaped(id)}/trial/messages", mapOf("text" to text))

  /** Install: once the phone confirmed the trial's draft live in KIFF, that version goes live and the trial ends. 409 while KIFF hasn't confirmed it. */
  suspend fun installTrial(id: String, check: CheckMoved? = null): InstalledTrial = installTrial(id, check, null)

  /**
   * Installs a trial with no Card of its own, signed as `…/live` is for a version with no Card draft: `kiff.request.v1` over
   * this `POST …/trial/install` and its exact body, in `KIFF-Device-Signature`. [sign] asks for the screen lock and builds the
   * message only then; a prompt backed out of throws, and nothing is sent.
   */
  suspend fun installTrialSigned(id: String, check: CheckMoved?, tenant: String, sign: suspend (() -> ByteArray) -> String): InstalledTrial =
    installTrial(id, check, tenant to sign)

  private suspend fun installTrial(id: String, check: CheckMoved?, signed: Pair<String, suspend (() -> ByteArray) -> String>?): InstalledTrial {
    val body = kotlinx.serialization.json.buildJsonObject {
      if (check != null) put("check", kotlinx.serialization.json.buildJsonObject { put("tool", check.tool); put("grant", check.grant) })
    }
    val path = "/v1/tafs/${escaped(id)}/trial/install"
    val bytes = KiffClient.json.encodeToString(kotlinx.serialization.json.JsonObject.serializer(), body).toByteArray()
    val sent = send("POST", path, bytes, signed?.let { (tenant, sign) -> signedRequest(tenant, "POST", path, bytes, sign) } ?: emptyMap())
    val r = KiffClient.json.decodeFromString<TrialInstalled>(String(sent))
    return InstalledTrial(r.ended, r.checkNotMoved)
  }

  /**
   * Answers a computer's ask on one of tafs cloud's routes ([path], from [Asks.act]: a version's switch, go-back or live, or a
   * trial's install): the stored request sent by this phone, its [body] byte for byte as KIFF stored it, signed with the
   * approval key over that exact body ([sign], behind the fingerprint), and naming the [ask] (`Kiff-Ask`), which tafs cloud
   * passes to KIFF when it checks the signature.
   */
  suspend fun answerAsk(path: String, body: ByteArray, ask: String, tenant: String, sign: suspend (() -> ByteArray) -> String): ByteArray =
    send("POST", path, body, signedRequest(tenant, "POST", path, body, sign) + (Asks.HEADER to ask))

  /**
   * A computer's ask for a switch answered with its version's Card in one signature (`kiff.requests.v1`, docs/secure-connection.md):
   * the switch as the computer asked it, and KIFF's confirm of [draft] at [version]. Each half names the other's hash; KIFF's half
   * goes beside the switch (`KIFF-Confirm-Signature`), and tafs cloud writes the confirm itself, to the byte as [confirmBody].
   */
  suspend fun answerAskTogether(path: String, body: ByteArray, ask: String, tenant: String, draft: String, version: String, sign: suspend (() -> ByteArray) -> String): ByteArray {
    var signedAt = ""
    var own = ""
    var card = ""
    val signature = sign {
      signedAt = signingTime.next()
      own = KiffClient.messageHash(KiffClient.requestMessage(tenant, "POST", path, body, signedAt))
      card = KiffClient.messageHash(KiffClient.requestMessage(tenant, "POST", confirmPath(draft), confirmBody(version), signedAt))
      KiffClient.requestsMessage(tenant, signedAt, own, card)
    }
    return send("POST", path, body, mapOf(
      "KIFF-Device-Signature" to "t=$signedAt,v3=$signature,with=sha256:$card",
      "KIFF-Confirm-Signature" to "t=$signedAt,v3=$signature,with=sha256:$own",
      Asks.HEADER to ask,
    ))
  }

  /** `KIFF-Device-Signature` over [method] [path] and its exact [body]: [sign] builds the message only once the person confirmed. */
  private suspend fun signedRequest(tenant: String, method: String, path: String, body: ByteArray, sign: suspend (() -> ByteArray) -> String): Map<String, String> {
    var signedAt = ""
    val signature = sign {
      signedAt = signingTime.next()
      KiffClient.requestMessage(tenant, method, path, body, signedAt)
    }
    return mapOf("KIFF-Device-Signature" to "t=$signedAt,v1=$signature")
  }

  /**
   * Version [n] of [id] made ready for its yes, before this phone draws a computer's ask for it (`POST …/versions/{n}/ready`): the
   * draft its yes signs, or none where the Cards in force are the ones it runs under. Asked again and again, it changes nothing.
   */
  suspend fun versionReady(id: String, n: Int): VersionReady =
    KiffClient.json.decodeFromString(String(send("POST", "/v1/tafs/${escaped(id)}/versions/$n/ready", "{}".toByteArray())))

  /** Go back: KIFF ends the trial Cards, the trial's chat is deleted, and the live version stays as it was. */
  suspend fun endTrial(id: String): TrialSummary =
    KiffClient.json.decodeFromString<TrialInstalled>(String(send("DELETE", "/v1/tafs/${escaped(id)}/trial"))).ended

  /** The Record across the person's tafs, searched by [q] (an order, invoice, amount or action); [cursor] continues the same search. */
  suspend fun searchRecord(q: String, cursor: String? = null, limit: Int? = null): RecordSearchPage {
    val query = buildList {
      add("q=${escaped(q)}")
      cursor?.let { add("cursor=${escaped(it)}") }
      limit?.let { add("limit=$it") }
    }.joinToString("&")
    return get("/v1/record?$query")
  }

  /** One case: every call about [about], oldest first. A 404 says no call of the person's is about it. */
  suspend fun recordCase(about: String): RecordCase = get("/v1/record/cases/${escaped(about)}")

  /**
   * The receipts of [from] to [to] (YYYY-MM-DD, at most 92 days), for someone who sees every taf's Record. The JSON file is tafs
   * cloud's answer byte for byte, so KIFF's receipts are exactly as issued, never re-encoded; the CSV is as tafs cloud wrote it.
   */
  suspend fun exportReceipts(from: String, to: String): ReceiptsExport {
    val raw = String(send("GET", "/v1/record/receipts?from=${escaped(from)}&to=${escaped(to)}"))
    val body = KiffClient.json.parseToJsonElement(raw) as kotlinx.serialization.json.JsonObject
    fun text(key: String) = (body[key] as? kotlinx.serialization.json.JsonPrimitive)?.content.orEmpty()
    return ReceiptsExport(from = text("from"), to = text("to"), receiptsJson = raw, csv = text("csv"), missing = text("missing").toIntOrNull() ?: 0)
  }

  /**
   * The person's own chats, trials and notes, for their own copy (docs/data.md): the data as JSON, and `readable`, the same as
   * text. Kept as tafs cloud wrote it: [ChatExport.of] splits it into the two files, and nothing in it is read on the phone.
   */
  suspend fun exportChats(): ChatExport = ChatExport.of(send("GET", "/v1/me/chats/export"))

  /**
   * After KIFF has the account's new time zone: tafs cloud moves every recurring schedule to the zone KIFF reports. A 503 says
   * the account changed but some schedules need another try; trying again moves only those.
   */
  suspend fun applyAccountTimeZone() { sendJson("POST", "/v1/account/time-zone", kotlinx.serialization.json.JsonObject(emptyMap())) }

  // MARK: Files (docs/android-app.md, Files; docs/api.md): the files the account's tafs delivered, for everyone on the account.

  /** `GET /v1/files`, narrowed by taf, run or chat, after the last id of the page before: newest first, 100 a page. */
  suspend fun files(taf: String? = null, run: String? = null, chat: String? = null, after: String? = null): WireFiles {
    val query = listOfNotNull(taf?.let { "taf=${escaped(it)}" }, run?.let { "run=${escaped(it)}" }, chat?.let { "chat=${escaped(it)}" }, after?.let { "after=${escaped(it)}" })
    return get("/v1/files" + if (query.isEmpty()) "" else "?" + query.joinToString("&"))
  }

  /**
   * `GET /v1/me/data-export` (docs/data.md, Download my data): the person's download as tafs cloud says it. Null when tafs cloud
   * offers none (404, `data_export_off` or a tafs cloud from before it), for Settings to keep Export my chats.
   */
  suspend fun dataExport(): DataExportStatus? = try {
    DataExportStatus.read(send("GET", "/v1/me/data-export"))
  } catch (e: CloudError) {
    if (e.status == 404) null else throw e
  }

  /**
   * `POST /v1/me/data-export`, the person's tap: with planque's read proofs ([mine], and [account] for an admin), which tafs
   * cloud passes to planque once each and never keeps, and for an admin [kiff], this device's signature over KIFF's
   * `GET /v1/me/export`, which tafs cloud passes to KIFF as it came (KIFF checks it and uses it once). One already preparing is
   * answered as it is. Null when it's not offered.
   */
  suspend fun startDataExport(mine: String?, account: String?, kiff: String? = null): DataExportStatus? {
    val signatures = buildMap { mine?.let { put("mine", JsonPrimitive(it)) }; account?.let { put("account", JsonPrimitive(it)) } }
    val body = JsonObject(buildMap {
      if (signatures.isNotEmpty()) put("planque_signatures", JsonObject(signatures))
      kiff?.let { put("kiff_signature", JsonPrimitive(it)) }
    })
    return try {
      DataExportStatus.read(sendJson("POST", "/v1/me/data-export", body))
    } catch (e: CloudError) {
      if (e.status == 404) null else throw e
    }
  }

  /** `GET /v1/files/{id}`: one file with its preview as plain text; null when it's gone. */
  suspend fun file(id: String): WireFile? = orNone { get<WireFile>("/v1/files/${escaped(id)}") }

  /** `GET /v1/files/{id}/download`: a link to its bytes for a minute, for this phone to read and never to give out; null when gone. */
  suspend fun fileDownload(id: String): WireFile? = orNone { get<WireFile>("/v1/files/${escaped(id)}/download") }

  /** `DELETE /v1/files/{id}`, Delete now: gone for everyone. One already gone is gone, so it answers true too. */
  suspend fun deleteFile(id: String): Boolean =
    orNone { KiffClient.json.decodeFromString<WireFileDeleted>(String(send("DELETE", "/v1/files/${escaped(id)}"))).deleted } ?: true

  /**
   * A file's bytes, from the short link [fileDownload] gave: read by this phone with no token of the person's (the link is signed
   * for that one object), over HTTPS only. Null when it can't be read, for the screen to say so.
   */
  suspend fun signedBytes(url: String): ByteArray? {
    if (!url.startsWith("https://")) return null
    val response = runCatching { transport.send(HttpRequest("GET", url)) }.getOrNull() ?: return null
    return response.body.takeIf { response.status in 200..299 }
  }

  private suspend fun sendJson(method: String, path: String, body: kotlinx.serialization.json.JsonObject, extra: Map<String, String> = emptyMap()): ByteArray =
    send(method, path, KiffClient.json.encodeToString(kotlinx.serialization.json.JsonObject.serializer(), body).toByteArray(), extra)

  /**
   * This phone's IANA time zone, as tafs cloud reads it (`X-Time-Zone`) to say dates and times in the person's own zone, on a call
   * and in a taf's answer, not in UTC. tafs cloud checks it and falls back to the account's.
   */
  private fun zone(): Map<String, String> = mapOf("X-Time-Zone" to java.time.ZoneId.systemDefault().id)

  private suspend inline fun <reified T> post(path: String, body: Map<String, String>, extra: Map<String, String> = emptyMap()): T {
    val payload = KiffClient.json.encodeToString(
      kotlinx.serialization.json.JsonObject.serializer(),
      kotlinx.serialization.json.JsonObject(body.mapValues { (_, v) -> kotlinx.serialization.json.JsonPrimitive(v) }),
    ).toByteArray()
    return KiffClient.json.decodeFromString(String(send("POST", path, payload, extra)))
  }

  private fun escaped(s: String): String = java.net.URLEncoder.encode(s, "UTF-8").replace("+", "%20")

  /**
   * `POST /v1/tafs/{id}/holds/{exception}/allow` (docs/allow-from-now-on.md), on the owner's tap: tafs cloud makes the draft and asks
   * KIFF for the replay, then answers the offer, or why there's none. [round] asks for the rounded figure the offer named.
   */
  suspend fun allowOffer(id: String, exception: String, round: Boolean = false): AllowAnswer =
    KiffClient.json.decodeFromString(
      String(send("POST", "/v1/tafs/${escaped(id)}/holds/${escaped(exception)}/allow", (if (round) "{\"round\":true}" else "{}").toByteArray())),
    )

  /**
   * The secure connection sheet's words for key grant [grant] (docs/secure-connection.md), read with this phone's signed grants
   * read ([proof]): 403 without it, 404 for a grant this person can't see, 409 for one that takes no key.
   */
  suspend fun connectSheet(grant: String, proof: String?): SecureSheet = KiffClient.json.decodeFromString(
    String(send("GET", "/v1/connect/grants/${escaped(grant)}/sheet", extra = proof?.let { mapOf("Planque-Device-Signature" to it) } ?: emptyMap())),
  )

  private suspend inline fun <reified T> get(path: String): T {
    val bytes = send("GET", path)
    return KiffClient.json.decodeFromString(String(bytes))
  }

  /** Conditional reads keep already-read pages on this phone. A 304 carries no replacement data. */
  internal suspend fun representation(path: String, etag: String? = null, extra: Map<String, String> = emptyMap()): HttpResponse {
    val bearer = token ?: throw CloudError(401, Words.Error.signInFirst)
    require(path.startsWith("/v1/"))
    // The lines tafs cloud words for people come in the app's language (docs/api.md, The person's language).
    val headers = linkedMapOf("Accept" to "application/json", "Authorization" to "Bearer $bearer", "Accept-Language" to KiffClient.screenLanguage(), APP_HEADER to app)
    etag?.let { headers["If-None-Match"] = it }; headers.putAll(extra)
    val response = transport.send(HttpRequest("GET", baseUrl + path, headers))
    if (response.status != 304 && response.status !in 200..299) throw CloudError(response.status, refusal(response.body) ?: Words.Error.cloudAnswered(status = response.status.toString()))
    return response
  }

  internal suspend fun send(method: String, path: String, body: ByteArray? = null, extra: Map<String, String> = emptyMap()): ByteArray =
    exchange(method, path, body, extra).body

  /**
   * `GET /v1/usage/credits.csv?period=` (tafs#2793): the period's credits as tafs cloud's file, for whoever manages billing. The
   * file's name is the one tafs cloud gives (`Content-Disposition`) only when it reads as one (`tafs-credits-<day>.csv`), never a
   * path; otherwise `tafs-credits.csv`. A body that isn't text is refused, never shared.
   */
  suspend fun creditsCsv(period: String): CreditsFileResult.File {
    require(period in CreditsExport.PERIODS)
    val response = exchange("GET", "/v1/usage/credits.csv?period=$period", extra = mapOf("Accept" to "text/csv"))
    val type = response.headers["content-type"].orEmpty().substringBefore(';').trim().lowercase()
    if (type != "text/csv") throw CloudError(502, Words.Error.cloudAnswered(status = response.status.toString()))
    return CreditsFileResult.File(csvName(response.headers["content-disposition"]), response.body)
  }

  internal suspend fun exchange(method: String, path: String, body: ByteArray? = null, extra: Map<String, String> = emptyMap()): HttpResponse {
    val bearer = token ?: throw CloudError(401, Words.Error.signInFirst)
    // The lines tafs cloud words for people come in the app's language (docs/api.md, The person's language).
    val headers = linkedMapOf("Accept" to "application/json", "Authorization" to "Bearer $bearer", "Accept-Language" to KiffClient.screenLanguage(), APP_HEADER to app)
    if (body != null) headers["Content-Type"] = "application/json"
    headers.putAll(extra)
    val response = transport.send(HttpRequest(method, baseUrl + path, headers, body))
    if (response.status !in 200..299) {
      // Kept for Coach's diagnostics by the route's template and status only (docs/drive.md).
      bot.tafs.app.drive.DriveDiagnostics.failed(method, path, response.status)
      noteRefusal(response.body)
      throw CloudError(
        response.status, refusal(response.body) ?: Words.Error.cloudAnswered(status = response.status.toString()), blockingRuns(response.body), field(response.body, "words"),
        field(response.body, "code"), field(response.body, "halted"), namedCards(response.body), response.body,
      )
    }
    return response
  }

  /** The Card ids a refusal names (`cards`), when it names any. */
  private fun namedCards(body: ByteArray): List<String> = runCatching {
    val cards = KiffClient.json.parseToJsonElement(String(body)).jsonObject["cards"] as? kotlinx.serialization.json.JsonArray ?: return emptyList()
    cards.mapNotNull { (it as? kotlinx.serialization.json.JsonPrimitive)?.content?.takeIf(String::isNotBlank) }
  }.getOrDefault(emptyList())

  /** The runs that keep a switch from beginning, when tafs cloud names them (kiff/tafs#206). */
  private fun blockingRuns(body: ByteArray): List<BlockingRun> = runCatching {
    val runs = KiffClient.json.parseToJsonElement(String(body)).jsonObject["blocking"] ?: return emptyList()
    KiffClient.json.decodeFromJsonElement(kotlinx.serialization.builtins.ListSerializer(BlockingRun.serializer()), runs)
  }.getOrDefault(emptyList())

  /** tafs cloud's own words for a refusal: its `error`. */
  private fun refusal(body: ByteArray): String? = field(body, "error")

  private fun field(body: ByteArray, name: String): String? = runCatching {
    (KiffClient.json.parseToJsonElement(String(body)).jsonObject[name] as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotBlank() }
  }.getOrNull()

  // MARK: A chat, live (docs/chat.md)

  /** Where a run's answer streams: straight to the function, as a run streams for minutes, longer than a CDN waits between bytes. */
  private val streamUrl: String get() = if (baseUrl == DEFAULT_URL) DEFAULT_STREAM_URL else baseUrl

  /** Sends the owner's message with its run streamed: once tafs cloud took it, the run's events follow. A refusal throws, as [sendMessage] does. */
  suspend fun streamMessage(id: String, text: String, files: List<AttachmentRef> = emptyList(), session: String? = null, newChat: Boolean = false, followsNewChat: Boolean = false, clientMessageId: String? = null): kotlinx.coroutines.flow.Flow<StreamEvent> =
    events("POST", "/v1/tafs/${escaped(id)}/messages/stream", KiffClient.json.encodeToString(kotlinx.serialization.json.JsonObject.serializer(), messageBody(text, files, session, newChat, followsNewChat, clientMessageId)).toByteArray())

  /** Picks a run of the person's back up: its steps so far after event [after], then the rest as it goes, until it stops. */
  suspend fun resumeRun(id: String, run: String, after: Int = 0): kotlinx.coroutines.flow.Flow<StreamEvent> =
    events("GET", "/v1/tafs/${escaped(id)}/runs/${escaped(run)}/stream?after=${after.coerceAtLeast(0)}", null)

  /** Stops what the taf is doing in [session]: its latest run is cancelled. One already ended stays as it ended. */
  suspend fun stop(id: String, session: String) {
    send("POST", "/v1/tafs/${escaped(id)}/stop", jsonBody("session" to session))
  }

  private suspend fun events(method: String, path: String, body: ByteArray?): kotlinx.coroutines.flow.Flow<StreamEvent> {
    val bearer = token ?: throw CloudError(401, Words.Error.signInFirst)
    val headers = linkedMapOf("Accept" to "text/event-stream", "Authorization" to "Bearer $bearer", "Accept-Language" to KiffClient.screenLanguage(), APP_HEADER to app)
    if (body != null) headers["Content-Type"] = "application/json"
    // A message streamed (the app's usual send) and its resume carry the zone too, as `sendMessage` does.
    headers.putAll(zone())
    val response = transport.stream(HttpRequest(method, streamUrl + path, headers, body))
    if (response.status != 200) noteRefusal(response.refusal)
    if (response.status != 200) throw CloudError(response.status, refusal(response.refusal) ?: Words.Error.cloudAnswered(status = response.status.toString()), blockingRuns(response.refusal), field(response.refusal, "words"), field(response.refusal, "code"), field(response.refusal, "halted"))
    return StreamEvent.parse(response.lines)
  }

  // MARK: Coach drives the app (docs/drive.md)

  /**
   * Starts the person's drive for one request: `POST /v1/coach/drive {session, task, component}`, signed with the approval key
   * as a setup call to KIFF (`kiff.request.v1` over this request, in `KIFF-Device-Signature`). [sign] asks for the fingerprint
   * and signs what it's given only then, so the signed time is when the person approved. tafs cloud starts it only for the
   * approval key, outside any window: 403 (`critical_key_required`) otherwise, and 404 for a card that isn't theirs.
   */
  suspend fun startDrive(session: String, task: String, component: String?, tenant: String, sign: suspend (() -> ByteArray) -> String): bot.tafs.app.drive.DriveInfo {
    val path = "/v1/coach/drive"
    val payload = KiffClient.json.encodeToString(
      kotlinx.serialization.json.JsonObject.serializer(),
      kotlinx.serialization.json.buildJsonObject {
        put("session", session)
        put("task", task)
        component?.let { put("component", it) }
      },
    ).toByteArray()
    var signedAt = ""
    val signature = sign {
      signedAt = signingTime.next()
      KiffClient.requestMessage(tenant, "POST", path, payload, signedAt)
    }
    val headers = mapOf("KIFF-Device-Signature" to "t=$signedAt,v1=$signature")
    return KiffClient.json.decodeFromString(bot.tafs.app.drive.DriveStarted.serializer(), String(send("POST", path, payload, headers))).drive
  }

  /** The drive's requests, on the streaming function's address (a stream lives 14 minutes, longer than a CDN waits). */
  override suspend fun driveStream(drive: String): kotlinx.coroutines.flow.Flow<bot.tafs.app.drive.DriveEvent> {
    val bearer = token ?: throw CloudError(401, Words.Error.signInFirst)
    val headers = linkedMapOf("Accept" to "text/event-stream", "Authorization" to "Bearer $bearer", "Accept-Language" to KiffClient.screenLanguage(), APP_HEADER to app)
    val response = transport.stream(HttpRequest("GET", streamUrl + "/v1/coach/drive/${escaped(drive)}/stream", headers))
    if (response.status != 200) throw CloudError(response.status, refusal(response.refusal) ?: Words.Error.cloudAnswered(status = response.status.toString()))
    return bot.tafs.app.drive.DriveEvent.parse(response.lines)
  }

  override suspend fun driveAnswer(drive: String, request: String, answer: bot.tafs.app.drive.DriveAnswer) {
    sendJson("POST", "/v1/coach/drive/${escaped(drive)}/results/${escaped(request)}", answer.body)
  }

  override suspend fun stopDrive(drive: String, why: String) {
    send("POST", "/v1/coach/drive/stop", jsonBody("drive" to drive, "why" to why))
  }

  override suspend fun pauseDrive(drive: String) {
    send("POST", "/v1/coach/drive/pause", jsonBody("drive" to drive))
  }

  override suspend fun resumeDrive(drive: String): bot.tafs.app.drive.DriveResumed? {
    // A refusal is thrown (a 404 ends the drive); an answer that doesn't read is nothing of use.
    val body = send("POST", "/v1/coach/drive/resume", jsonBody("drive" to drive))
    return runCatching { KiffClient.json.decodeFromString<bot.tafs.app.drive.DriveResumed>(String(body)) }.getOrNull()
  }

  override suspend fun readDrive(): bot.tafs.app.drive.DriveRead = get("/v1/coach/drive")

  companion object {
    /** KIFF's path for a draft's confirm, as tafs cloud writes it beside a switch. */
    fun confirmPath(draft: String): String = "/v1/me/agent-drafts/" + java.net.URLEncoder.encode(draft, "UTF-8").replace("+", "%20") + "/confirm"

    /** The confirm's body, to the byte as tafs cloud writes it: `after_with` has KIFF take it only after the switch's own signature. */
    fun confirmBody(version: String): ByteArray =
      KiffClient.json.encodeToString(kotlinx.serialization.json.JsonObject.serializer(), kotlinx.serialization.json.buildJsonObject {
        put("version", kotlinx.serialization.json.JsonPrimitive(version))
        put("after_with", kotlinx.serialization.json.JsonPrimitive(true))
      }).toByteArray()

    /** tafs cloud's preview route for an item's picture, as `preview.src` names it: nothing else is asked for one. */

    const val DEFAULT_URL = "https://cloud.tafs.kiff.dev"

    /** The most a served words pack may be: one language's lines are 125 to 180 KB today. */
    const val WORDS_MAX = 2_000_000

    /** The header naming this app and its build to tafs cloud ([app]). */
    const val APP_HEADER = "X-Tafs-App"

    /**
     * What every `GET /v1/setup` says: this app checks the account's item tools as tafs cloud connects them (`batchMatches`,
     * `ITEM_TOOLS`), so tafs cloud may add them. Only a build that holds that check sends it.
     */
    val SETUP_HEADERS: Map<String, String> = mapOf("X-Tafs-Item-Tools" to "1")

    /**
     * `GET /v1/tafs/{id}/items`, and with a cursor the page after it: the id as a path part, the cursor as a query value, each
     * escaped as every other path here is ([escaped]).
     */
    fun itemsPathFor(id: String, after: String? = null): String {
      fun part(s: String) = java.net.URLEncoder.encode(s, "UTF-8").replace("+", "%20")
      return "/v1/tafs/${part(id)}/items" + (after?.let { "?cursor=${part(it)}" } ?: "")
    }

    /** A logo's path on tafs cloud, `/v1/logos/` and its 32-hex key, and nothing else: no scheme, host, query or `..`. */
    fun isLogoPath(path: String?): Boolean = path != null && Regex("^/v1/logos/[0-9a-f]{32}$").matches(path)
    /** tafs cloud's streaming function, as the iPhone app reaches it. */
    const val DEFAULT_STREAM_URL = "https://ghjfunc5ppretjo22bl5izlnya0zrocm.lambda-url.eu-west-1.on.aws"
  }
}

/** An ask from the Wear OS watch, as tafs cloud has it (docs/api.md): the phone passes it to the watch as it comes. */
@kotlinx.serialization.Serializable
data class WatchAsk(
  val id: String,
  @kotlinx.serialization.SerialName("client_id") val clientId: String,
  val state: String,
  val taf: WatchAskTaf? = null,
  val line: String? = null,
  val words: String,
  val updated: String,
  /** A taf chat's taf waits on the person, on the phone. */
  val held: Boolean = false,
  /** A taf chat's answer goes on past [line]: the rest is on the phone. */
  val more: Boolean = false,
  /** `taf`: a message to a taf the person chose, not Coach's request. */
  val kind: String? = null,
)

@kotlinx.serialization.Serializable
data class WatchAskTaf(val id: String, val name: String)

@kotlinx.serialization.Serializable
private data class WatchAskTaken(val ask: WatchAsk)

@kotlinx.serialization.Serializable
private data class WatchAskFull(val text: String? = null)

@kotlinx.serialization.Serializable
data class WatchAskList(val asks: List<WatchAsk>)

/** Row 21: the watch Inbox's lines read and dismissed, by id alone, as tafs cloud keeps them. A dismissed id is never also read. */
data class WatchInboxMarks(val read: List<String> = emptyList(), val dismissed: List<String> = emptyList())

internal const val WATCH_INBOX = "/v1/watch/inbox"

/**
 * The marks from tafs cloud's answer, read leniently: only ids the watch can use, each once, and a dismissed line never also
 * read. Anything else in the answer (a newer field, an id it doesn't take) is passed over, never a failed read.
 */
internal fun watchInboxMarks(data: ByteArray): WatchInboxMarks {
  val root = runCatching { KiffClient.json.parseToJsonElement(String(data)) as? kotlinx.serialization.json.JsonObject }.getOrNull()
  fun ids(key: String): List<String> =
    bot.tafs.watchlink.InboxMarkIds.checked(
      (root?.get(key) as? kotlinx.serialization.json.JsonArray).orEmpty().mapNotNull {
        (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.content
      },
    )
  val dismissed = ids("dismissed")
  val gone = dismissed.toSet()
  return WatchInboxMarks(read = ids("read").filterNot(gone::contains), dismissed = dismissed)
}

/** New key's body, exactly as signed and sent. */
fun newApiKeyBody(name: String): ByteArray =
  KiffClient.json.encodeToString(kotlinx.serialization.json.JsonObject.serializer(),
    kotlinx.serialization.json.buildJsonObject { put("name", kotlinx.serialization.json.JsonPrimitive(name)) }).toByteArray()

/** Opening an `api` door again: the body, exactly as signed and sent. */
val REOPEN_BODY: ByteArray = """{"open":true}""".toByteArray()

/** The credits file's name, from tafs cloud's `Content-Disposition`, only when it's `tafs-credits-YYYY-MM-DD.csv`. */
internal fun csvName(disposition: String?): String =
  disposition?.let { Regex("filename=\"?(tafs-credits-\\d{4}-\\d{2}-\\d{2}\\.csv)\"?(;|$)").find(it)?.groupValues?.get(1) } ?: "tafs-credits.csv"

/** What `GET` and `POST /v1/me/welcome` answer: `show` is true only until the person's first Let's go. */
@kotlinx.serialization.Serializable
internal data class WelcomeAnswer(
  val welcome: WelcomeShow? = null,
  val yes: kotlinx.serialization.json.JsonElement? = null,
  @kotlinx.serialization.SerialName("first_card") val firstCard: kotlinx.serialization.json.JsonElement? = null,
) {
  /**
   * Whether the first Card's page shows before this person's first approval of a taf's Card: only `first_card.show` exactly `true`,
   * tafs cloud's own mark of their first yes, kept for every device. Anything else, an older tafs cloud with no `first_card`
   * among them, shows no page: the app never counts approved tafs from its own list.
   */
  val firstCardShows: Boolean get() =
    ((firstCard as? kotlinx.serialization.json.JsonObject)?.get("show") as? kotlinx.serialization.json.JsonPrimitive)?.let { !it.isString && it.content == "true" } == true

  /**
   * Whether this person has read the page about the yes: only `yes.show` exactly `false` says so (contracts/flows/welcome.json,
   * `yes`). Anything else, no `yes`, a `show` that isn't the boolean false, says nothing, and the page shows: a second reading
   * costs nothing, and a fingerprint asked for with no word of what it does is what the page is there to end.
   */
  val yesRead: Boolean get() =
    ((yes as? kotlinx.serialization.json.JsonObject)?.get("show") as? kotlinx.serialization.json.JsonPrimitive)?.let { !it.isString && it.content == "false" } == true
}

@kotlinx.serialization.Serializable
internal data class WelcomeShow(val show: Boolean? = null)

/**
 * What this app draws on Home, as it tells tafs cloud (`can`): a proposed phone line's row (`phone_line`) and a connection to sign
 * in again (`reconnect`), so `needs_you.count` counts one only for an app that draws it.
 */
internal val HOME_CAN = listOf("phone_line", "reconnect", "ran_out").joinToString(",")
