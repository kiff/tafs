package bot.tafs.app.views

import bot.tafs.app.design.forward
import bot.tafs.app.design.tapping
import bot.tafs.app.design.tappingWhileSettling
import bot.tafs.app.model.Words
import bot.tafs.app.drive.driveTyped
import bot.tafs.app.drive.DriveSheet
import bot.tafs.app.drive.DriveAlert
import bot.tafs.app.drive.confirms
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.res.painterResource
import androidx.compose.material3.Icon
import androidx.compose.material3.TextButton
import bot.tafs.app.R
import bot.tafs.app.model.ThemePreference
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.ModalBottomSheet
import bot.tafs.app.design.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import bot.tafs.app.model.AlertWords
import bot.tafs.app.model.UsageWords
import bot.tafs.app.model.AppRoute
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInParent
import kotlinx.coroutines.launch

/** Settings: the account, how this phone is signed in, and what the app is. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsSheet(
  state: AppState,
  onSignIn: () -> Unit,
  /** Ends the session at KIFF, then signs out here; false when KIFF didn't, and nothing changed. */
  onSignOut: suspend () -> Boolean,
  onSignInAgain: suspend () -> Boolean = { false },
  onUsage: () -> Unit,
  onTurnOnAlerts: () -> Unit,
  onAlertSound: (Boolean) -> Unit,
  onDevices: () -> Unit,
  onConnectApps: () -> Unit = {},
  onPeople: () -> Unit,
  onUseDeviceZone: () -> Unit,
  onDeleteAccount: () -> Unit,
  /** The person's own chats, for their own copy: offered as two files through the share sheet. */
  onExport: suspend () -> bot.tafs.app.model.ExportResult = { bot.tafs.app.model.ExportResult.NotExported("") },
  /** Download my data, as tafs cloud says it: null while unread or when tafs cloud offers none, and Export my chats stays. */
  dataExport: bot.tafs.app.kiff.DataExportStatus? = null,
  onReadDataExport: suspend () -> bot.tafs.app.kiff.DataExportStatus? = { null },
  onStartDataExport: suspend () -> String? = { null },
  onClose: () -> Unit,
  onToggleAlerts: (Boolean) -> Unit = { if (it) onTurnOnAlerts() },
  onAlertKind: (String, Boolean) -> Unit = { _, _ -> },
  onLoadAlerts: () -> Unit = {},
  onLoadTimeZones: (String) -> Unit = {},
  onPickTimeZone: (String) -> Unit = {},
  onOpenAlertTaf: (String) -> Unit = {},
  onLoadSuggestions: () -> Unit = {},
  onShowSuggestions: (Boolean) -> Unit = {},
  /** The person's AI-data consent, in tafs cloud's words: read, allowed, withdrawn (docs/accounts.md). */
  onLoadAIConsent: () -> Unit = {},
  onAllowAI: () -> Unit = {},
  onWithdrawAI: () -> Unit = {},
  /** Talking to your tafs (docs/voice.md): Account's Voice switch, shown where tafs cloud turned calls on. */
  voice: bot.tafs.app.app.VoiceCalls? = null,
  /** The section a route asked for (AppModel.open), scrolled to once; then [onFocused]. */
  focus: AppRoute? = null,
  onFocused: () -> Unit = {},
  /** Files, where it's on (`LocalFiles`): its row opens the account's files. */
  onFiles: () -> Unit = {},
  /** Account › Chrome: shown only once planque lists Chromes (`AppState.chromes`), read when Account opens. */
  onChromes: () -> Unit = {},
  /**
   * Account › Saved sign-ins: how many this phone keeps (never which sites), or null for no row, which is while sealed fill
   * is off or planque offers no Chromes (design/saved-signins-mockup frame 1).
   */
  savedSignIns: Int? = null,
  onSavedSignIns: () -> Unit = {},
  onLoadChromes: () -> Unit = {},
  /** Account › Sign-in: read when Account opens and when the app comes back (from KIFF's page), and turned off from here. */
  onLoadCodeSignIn: () -> Unit = {},
  onCodeSignInOff: () -> Unit = {},
  /** KIFF's page where code sign-in is turned on (it asks for a recent sign-in, which a device session never passes). */
  codeSignInPage: String = "",
  /** Whether the new onboarding is on: Legal then opens How tafs works too (docs/onboarding.md). */
  onboarding: Boolean = bot.tafs.app.model.ONBOARDING_ON,
  /** Account › Brand: its row shows once tafs cloud's read gives a title (`AppState.brand`), read when Account opens. */
  onBrand: () -> Unit = {},
  onLoadBrand: () -> Unit = {},
) {
  val scope = rememberCoroutineScope()
  val uri = LocalUriHandler.current
  var howItWorks by rememberSaveable { mutableStateOf(false) }
  if (howItWorks) HowTafsWorksSheet(onClose = { howItWorks = false })
  val context = LocalContext.current
  val scroll = rememberScrollState()
  var confirming by remember { mutableStateOf<SignOut?>(null) }
  var zonePicker by remember { mutableStateOf(false) }
  var languagePicker by remember { mutableStateOf(false) }
  var zoneQuery by remember { mutableStateOf("") }
  var answeringTafs by remember { mutableStateOf(false) }
  val version = remember(context) { runCatching { context.packageManager.getPackageInfo(context.packageName, 0).let { versionWords(androidx.core.content.pm.PackageInfoCompat.getLongVersionCode(it), it.versionName) } }.getOrNull() ?: "–" }
  LaunchedEffect(state.mode) { if (state.mode == Mode.kiff) { onLoadAlerts(); onLoadSuggestions(); onLoadAIConsent(); onLoadChromes(); onLoadBrand(); voice?.load() } }
  val voiceUi = voice?.ui?.collectAsState()?.value
  val voiceScope = rememberCoroutineScope()
  // Read when Account opens, and again back from KIFF's page (turning code sign-in on happens there).
  androidx.lifecycle.compose.LifecycleEventEffect(androidx.lifecycle.Lifecycle.Event.ON_RESUME) { if (state.mode == Mode.kiff) onLoadCodeSignIn() }
  if (zonePicker) LaunchedEffect(zoneQuery) { kotlinx.coroutines.delay(250); onLoadTimeZones(zoneQuery) }
  var focusAt by remember { mutableStateOf<Int?>(null) }
  LaunchedEffect(focusAt) { focusAt?.let { scroll.animateScrollTo(it); onFocused(); focusAt = null } }
  fun at(route: AppRoute): Modifier = if (focus == route) Modifier.onGloballyPositioned { focusAt = it.positionInParent().y.toInt() } else Modifier

  DriveSheet(onDismissRequest = onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = Theme.background) {
    Column(Modifier.fillMaxWidth().fillMaxHeight(0.92f).navigationBarsPadding()) {
      Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Text(Words.Settings.title, style = scaled(28, FontWeight.Bold, Theme.ink, display = true))
        if (!bot.tafs.app.drive.LocalDrawnBeside.current) TextButton(onClose) { Text(Words.Common.done, color = Theme.amberText) }
      }
      Box(Modifier.weight(1f)) {
        Column(Modifier.fillMaxWidth().verticalScroll(scroll).padding(horizontal = 12.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
          Section(Words.Settings.yourAccount) {
            Value(Words.Settings.mode, when (state.mode) { Mode.kiff -> Words.Settings.modeKiff; Mode.sample -> Words.Settings.modeSample; Mode.signedOut -> Words.Settings.modeSignedOut })
            if (state.mode == Mode.kiff) state.kiffAccount?.let { account ->
              // The email once: a personal account is named after it. Its raw id isn't shown; a named account's id is.
              Value(Words.Settings.kiffAccount, account.name)
              if (!account.personal) Value(Words.Settings.accountId, account.slug)
              account.signedInAs?.let { Value(Words.Settings.signedInAs, it) }
              // Account › Brand: the signed brand kit, in tafs cloud's words; shown once its read gives a title.
              BrandAccountRow(state.brand, onBrand)
            }
            if (state.mode == Mode.sample) Action(Words.SignIn.withKiff, Theme.ink, onSignIn)
            if (state.approvalKeyLost) AccountApprovalLine(state.noApprovalKeyHere) { confirming = SignOut.SignInAgain }
          }
          if (state.mode == Mode.kiff) Section(Words.Settings.peopleApps) {
            Action(Words.People.title, Theme.ink, onPeople)
            Action(Words.Settings.Devices.title, Theme.ink, onDevices)
            // planque's switch decides: no row while it doesn't offer Chromes. A list it couldn't read keeps the row, where the why
            // shows and the list is read again.
            if (state.chromes != null || state.chromesError != null) Action(Words.Chrome.title, Theme.ink, onChromes)
            savedSignIns?.let { n ->
              val title = Words.Settings.SavedSignins.title
              Action(if (n > 0) "$title · ${Words.Settings.SavedSignins.count(count = n)}" else title, Theme.ink, onSavedSignIns)
            }
            Action(ConnectAppsWords.TITLE, Theme.ink, onConnectApps)
            // Files, behind its switch: nothing here while it's off.
            FilesAccountRow(onFiles)
          }
          // Sign in with a code sent by email: KIFF's setting, off for everyone until they turn it on. On opens KIFF's own page; off
          // goes from here. No code screen in the app: the code is typed on KIFF's page.
          if (state.mode == Mode.kiff) state.codeSignIn?.let { setting ->
            Section(Words.Settings.SignInCode.title) {
              Value(Words.Settings.SignInCode.label, if (setting.emailCode) Words.Settings.SignInCode.on else Words.Settings.SignInCode.off)
              Text(Words.Settings.SignInCode.help, style = scaled(13, color = Theme.dim), modifier = Modifier.padding(12.dp))
              when {
                setting.emailCode -> if (!state.codeSignInBusy) Action(Words.Settings.SignInCode.turnOff, Theme.no, onCodeSignInOff)
                setting.available -> {
                  Action(Words.Settings.SignInCode.turnOn, Theme.amberText) { if (codeSignInPage.isNotEmpty()) runCatching { uri.openUri(codeSignInPage) } }
                  Text(Words.Settings.SignInCode.turnOnInBrowser, style = scaled(13, color = Theme.dim), modifier = Modifier.padding(12.dp))
                }
                else -> Text(Words.Settings.SignInCode.notAvailable, style = scaled(13, color = Theme.dim), modifier = Modifier.padding(12.dp))
              }
              state.codeSignInError?.let { Text(it, style = scaled(13, color = Theme.no), modifier = Modifier.padding(12.dp)) }
            }
          }
          // Not read, and not because KIFF has no such route (that clears the error too): the section says why, as iOS's row does.
          if (state.mode == Mode.kiff && state.codeSignIn == null) state.codeSignInError?.let { why ->
            Section(Words.Settings.SignInCode.title) {
              Text(why, style = scaled(13, color = Theme.no), modifier = Modifier.padding(12.dp))
            }
          }
          if (state.mode == Mode.kiff) Section(Words.Settings.plan) { PlanRow(state, onUsage) }
          if (state.mode == Mode.sample) Section(Words.Usage.label) { Action(UsageWords.TITLE, Theme.ink, onUsage) }
          if (state.mode == Mode.kiff) {
            Section(Words.Settings.alerts, at(AppRoute.AccountAlerts)) {
              LockScreenExample(AlertWords.WITH_SOUND, AlertWords.LOUD_EXAMPLE)
              LockScreenExample(AlertWords.SILENT, AlertWords.SILENT_EXAMPLE)
              val on = state.phoneAlerts?.enabled ?: state.alertsReady
              AccountSwitch(AlertWords.ON_THIS_PHONE, "", on, state.alertsAvailable && !state.phoneAlertsBusy && !state.turningOnAlerts, onToggleAlerts)
              AccountSwitch(AlertWords.SOUND, AlertWords.SOUND_WORDS, state.alertSound, on && !state.phoneAlertsBusy, onAlertSound)
              AlertWords.foot(state.alertsAvailable, state.canAnswerHolds)?.let { Text(it, style = scaled(13, color = Theme.dim), modifier = Modifier.padding(12.dp)) }
              state.phoneAlertsError?.let { Text(it, style = scaled(13, color = Theme.no), modifier = Modifier.padding(12.dp)) }
            }
            Section(AlertWords.WHAT_ALERTS) {
              val preferences = state.phoneAlerts
              if (preferences == null) Action(Words.Settings.readAlerts, Theme.amberText, onLoadAlerts)
              preferences?.kinds?.forEach { choice ->
                AccountSwitch(choice.title, choice.words, choice.enabled, preferences.enabled && !state.phoneAlertsBusy) { onAlertKind(choice.id, it) }
                if (choice.id == "answered" && preferences.answering.tafs.isNotEmpty()) Action(preferences.answering.title + " " + forward(), Theme.amberText) { answeringTafs = true }
              }
            }
          }
          // What a new Coach conversation offers, as tafs cloud keeps it: its words say what the switch does now.
          if (state.mode == Mode.kiff && state.mayUseCoach) state.suggestions?.let { s ->
            Section(Words.Coach.title) {
              val manages = state.kiffAccount?.capabilities?.contains("cards.manage") == true
              AccountSwitch(Words.Settings.showSuggestions, s.words, s.show, manages && !state.suggestionsBusy, onShowSuggestions)
              state.suggestionsError?.let { Text(it, style = scaled(13, color = Theme.no), modifier = Modifier.padding(12.dp)) }
            }
          }
          // Your data and the AI, in tafs cloud's words: whether the person allowed it, and the way to withdraw or allow it.
          if (state.mode == Mode.kiff) state.aiConsent?.takeIf { it.drawable }?.let { consent ->
            Section(consent.words.title) {
              if (consent.given) {
                Text(consent.words.given, style = scaled(16, color = Theme.ink), modifier = Modifier.padding(horizontal = 12.dp, vertical = 12.dp))
                HorizontalDivider(color = Theme.line, modifier = Modifier.padding(start = 12.dp))
                if (!state.aiConsentBusy) Action(consent.words.withdraw, Theme.no, onWithdrawAI)
              } else {
                consent.words.lines.forEach { Text(it, style = scaled(13, color = Theme.dim), modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp)) }
                if (!state.aiConsentBusy) Action(consent.words.allow, Theme.amberText, onAllowAI)
              }
              state.aiConsentError?.let { Text(it, style = scaled(13, color = Theme.no), modifier = Modifier.padding(12.dp)) }
            }
          }
          // Voice: on while consent A is given; off withdraws it at tafs cloud, which ends a call at once (docs/voice.md).
          if (state.mode == Mode.kiff && voice != null && voiceUi?.talkable == true) {
            // Opened from a watch's "Open on phone" (account/voice): consent A's sheet is asked once, as soon as its read is here
            // (the focus goes once the section is scrolled to, which can be before the read arrives).
            var askVoice by remember { mutableStateOf(false) }
            LaunchedEffect(focus) { if (focus == AppRoute.AccountVoice) askVoice = true }
            val voiceRead = voiceUi.read
            LaunchedEffect(askVoice, voiceRead) {
              if (askVoice && voiceRead != null) {
                if (!voiceRead.given) voice.askFromAccount()
                askVoice = false
              }
            }
            Section(Words.Account.Voice.title, at(AppRoute.AccountVoice)) {
              AccountSwitch(Words.Account.Voice.switch, Words.Account.Voice.about, voiceUi.read?.given == true, !voiceUi.busy) { on ->
                if (on) voice.askFromAccount() else voiceScope.launch { voice.withdraw() }
              }
              voiceUi.error?.takeIf { voiceUi.errorFor == bot.tafs.app.app.VoiceCalls.ACCOUNT && voiceUi.asking == null }?.let { Text(it, style = scaled(13, color = Theme.no), modifier = Modifier.padding(12.dp)) }
            }
            voiceUi.read?.takeIf { voiceUi.asking == bot.tafs.app.app.VoiceCalls.ACCOUNT }?.let { read ->
              VoiceConsentSheet(read, voiceUi.busy, voiceUi.error, onAllow = { voiceScope.launch { voice.allow() } }, onNotNow = voice::notNow)
            }
          }
          // The app's taps, on this phone: on until turned off here (docs/android-app.md, "Haptics").
          Section(Words.Alert.haptics) {
            var haptics by remember { mutableStateOf(bot.tafs.app.design.Haptics.enabled) }
            AccountSwitch(Words.Alert.haptics, Words.Settings.lightTapsWhenYouSend, haptics, true) { on ->
              bot.tafs.app.design.Haptics.set(context, on)
              haptics = on
            }
          }
          Section(Words.Settings.themeTitle, at(AppRoute.AccountTheme)) {
            Row(Modifier.fillMaxWidth().padding(8.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
              ThemePreference.entries.forEach { choice ->
                Row(Modifier.weight(1f).clip(RoundedCornerShape(12.dp)).background(if (Theme.preference == choice) Theme.ink else Theme.raised)
                  .tapping(role = androidx.compose.ui.semantics.Role.RadioButton) { if (Theme.preference != choice) bot.tafs.app.design.Haptics.step(); Theme.choose(context, choice) }
                  .semantics { selected = Theme.preference == choice }.padding(horizontal = 8.dp, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(5.dp), verticalAlignment = Alignment.CenterVertically) {
                  val color = if (Theme.preference == choice) Theme.background else Theme.ink
                  if (choice != ThemePreference.System) Icon(painterResource(if (choice == ThemePreference.Light) R.drawable.ic_sun else R.drawable.ic_moon), null, tint = color, modifier = Modifier.size(16.dp))
                  Text(choice.title, style = scaled(14, FontWeight.Medium, color))
                }
              }
            }
          }
          // The language tafs's lines are in, as the resources resolved them, and the app's own picker to change it: the phone's
          // language or one of the 8, applied at once (AppLocale: Android 13+'s per-app language, else kept by the app).
          Section(Words.Settings.languageTitle, at(AppRoute.AccountLanguage)) {
            Value(Words.Settings.languageTitle, bot.tafs.app.model.AppLanguage.name())
            Action(Words.Settings.changeLanguage, Theme.amberText) { languagePicker = true }
          }
          if (state.mode == Mode.kiff) Section(Words.Settings.timeZoneTitle, at(AppRoute.AccountTimeZone)) {
            val deviceZone = java.time.ZoneId.systemDefault().id
            Value(Words.Settings.timeZoneTitle, state.kiffAccount?.timeZone ?: "UTC")
            Action(Words.Settings.chooseTimeZone, Theme.amberText) { zonePicker = true }
            // Offered only where it would change something, as on the iPad: the account's zone isn't already this phone's.
            if (offersDeviceZone(state.kiffAccount?.timeZone, deviceZone)) {
              Action(Words.Settings.useDeviceZone(bot.tafs.app.model.ThisDevice.word, deviceZone), Theme.amberText, onUseDeviceZone)
            }
            state.timeZoneError?.let { Text(it, style = scaled(13, color = Theme.no), modifier = Modifier.padding(12.dp)) }
            // What the zone is for, under it, as the iPad's footer says it.
            Text(Words.Settings.TimeZone.usesThis, style = scaled(13, color = Theme.dim), modifier = Modifier.padding(12.dp))
          }
          if (state.mode == Mode.kiff) {
            // Read once as Settings opens: tafs cloud says whether it offers Download my data, and how the last one stands.
            LaunchedEffect(Unit) { onReadDataExport() }
            Section(Words.Settings.yourChats) {
              dataExport?.let { DataExportRow(it, onReadDataExport, onStartDataExport) } ?: ExportChatsRow(onExport)
            }
          }
          Section(Words.Settings.legal) {
            // How tafs works (docs/onboarding.md, off): the three cards again, and KIFF's and tafs's pages.
            if (onboarding && state.mode == Mode.kiff) Action(Words.Onboarding.howItWorks, Theme.amberText) { howItWorks = true }
            Action(bot.tafs.app.model.Legal.label(Words.Settings.terms), Theme.amberText) { uri.openUri(bot.tafs.app.model.Legal.terms()) }
            Action(bot.tafs.app.model.Legal.label(Words.Settings.privacyPolicy), Theme.amberText) { uri.openUri(bot.tafs.app.model.Legal.privacy()) }
          }
          Section(Words.Settings.about) { Value(Words.Settings.version, version); Text(Words.Home.tagline, style = scaled(15, color = Theme.dim), modifier = Modifier.padding(12.dp)) }
          if (state.canDeleteAccount) Section(Words.Settings.DeleteAccount.title) { Action(Words.Settings.DeleteAccount.row, Theme.no, asksFirst = true, onClick = onDeleteAccount) }
          Section(Words.Settings.accountActions) {
            // One account per phone: another account is signing out, then signing in with it.
            // Sign out asks first, so its tap counts even while the list settles; clearing the sample acts at once, so it doesn't.
            Action(if (state.mode == Mode.kiff) Words.Settings.signOut else Words.Settings.clearSample, Theme.no, asksFirst = state.mode == Mode.kiff, onClick = {
              if (state.mode == Mode.kiff) confirming = SignOut.SignOut else scope.launch { if (onSignOut()) onClose() }
            })
            state.signOutError?.let { Text(it, style = scaled(13, color = Theme.no), modifier = Modifier.padding(12.dp)) }
          }
        }
        if (scroll.canScrollForward) Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(24.dp).background(Brush.verticalGradient(listOf(Color.Transparent, Theme.background))))
      }
    }
  }
  if (zonePicker) DriveAlert(
    onDismissRequest = { zonePicker = false }, title = { Text(Words.Settings.timeZoneTitle) }, containerColor = Theme.panel,
    text = { Column {
      androidx.compose.material3.OutlinedTextField(zoneQuery, driveTyped({ zoneQuery = it }), label = { Text(Words.Settings.searchTimeZones) }, singleLine = true, modifier = Modifier.fillMaxWidth())
      LazyColumn(Modifier.heightIn(max = 320.dp)) { items(state.timeZones, key = { it.id }) { zone ->
        TextButton({ zonePicker = false; onPickTimeZone(zone.id) }, Modifier.fillMaxWidth()) { Text(zone.title, color = Theme.ink, modifier = Modifier.fillMaxWidth()) }
      } }
    } }, confirmButton = { TextButton({ zonePicker = false }) { Text(Words.Common.done, color = Theme.amberText) } },
  )
  if (languagePicker) {
    val chosen = remember { bot.tafs.app.design.AppLocale.current(context) }
    DriveAlert(
      onDismissRequest = { languagePicker = false }, title = { Text(Words.Settings.languageTitle) }, containerColor = Theme.panel,
      text = { Column(Modifier.testTag("language-picker").verticalScroll(rememberScrollState())) { bot.tafs.app.design.AppLocale.choices().forEach { choice ->
        LanguageRow(choice.title, choice.tag == chosen) {
          languagePicker = false
          context.activity()?.let { bot.tafs.app.design.AppLocale.choose(it, choice.tag) }
        }
      } } },
      confirmButton = { TextButton({ languagePicker = false }) { Text(Words.Common.done, color = Theme.amberText) } },
    )
  }
  if (answeringTafs) DriveAlert(onDismissRequest = { answeringTafs = false }, title = { Text(AlertWords.ANSWERED) }, containerColor = Theme.panel,
    text = { Column { state.phoneAlerts?.answering?.tafs?.forEach { taf -> TextButton({ answeringTafs = false; onClose(); onOpenAlertTaf(taf.id) }) { Text(taf.name, color = Theme.amberText) } } } },
    confirmButton = { TextButton({ answeringTafs = false }) { Text(Words.Common.done, color = Theme.amberText) } })
  confirming?.let { way -> ConfirmSignOut(way, { confirming = null }) {
    confirming = null
    scope.launch { when (way) {
      SignOut.SignOut -> if (onSignOut()) onClose()
      SignOut.SignInAgain -> if (onSignInAgain()) onClose()
    } }
  } }
}

/** A language in the picker, marked when it's the one chosen, as the app's other single choices are. */
@Composable
private fun LanguageRow(title: String, chosen: Boolean, onClick: () -> Unit) {
  Row(
    Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(10.dp))
      .tapping(role = androidx.compose.ui.semantics.Role.RadioButton, onClick = onClick)
      .semantics { selected = chosen }
      .padding(horizontal = 8.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(12.dp),
  ) {
    Box(Modifier.size(18.dp).clip(CircleShape).border(BorderStroke(2.dp, if (chosen) Theme.amber else Theme.dim), CircleShape), contentAlignment = Alignment.Center) {
      if (chosen) Box(Modifier.size(8.dp).clip(CircleShape).background(Theme.amber))
    }
    Text(title, style = scaled(16, if (chosen) FontWeight.SemiBold else FontWeight.Normal, Theme.ink))
  }
}

/** The activity a composable's context belongs to: a sheet's or a dialog's context wraps it. */
private fun android.content.Context.activity(): android.app.Activity? {
  var c: android.content.Context? = this
  while (c is android.content.ContextWrapper) {
    if (c is android.app.Activity) return c
    c = c.baseContext
  }
  return null
}

@Composable
private fun AccountSwitch(title: String, words: String, checked: Boolean, enabled: Boolean, onChange: (Boolean) -> Unit) {
  Row(Modifier.fillMaxWidth().heightIn(min = 52.dp).padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
    Column(Modifier.weight(1f)) { Text(title, style = scaled(16, color = Theme.ink)); if (words.isNotBlank()) Text(words, style = scaled(13, color = Theme.dim)) }
    Switch(checked, onChange, enabled = enabled, colors = SwitchDefaults.colors(checkedTrackColor = Theme.ok), modifier = Modifier.semantics { contentDescription = title })
  }
}

/** The ways out of KIFF this phone offers, each confirmed first. */
/** Account rows whose tap opens a confirm (Delete account…, Sign out). */
internal const val ASKS_FIRST = "settings.asks-first"

enum class SignOut {
  SignOut, SignInAgain;

  val title: String get() = when (this) { SignOut -> Words.Settings.SignOutOfKiff.title; SignInAgain -> Words.Settings.SignInAgainConfirm.title }
  val text: String get() = when (this) { SignOut -> Words.Settings.SignOutOfKiff.bodyDevice(bot.tafs.app.model.ThisDevice.word); SignInAgain -> Words.Settings.SignInAgainConfirm.bodyDevice(bot.tafs.app.model.ThisDevice.word) }
  val confirm: String get() = when (this) { SignOut -> Words.Settings.signOut; SignInAgain -> Words.Settings.SignInAgainConfirm.confirm }
}

/** Asks before this phone signs out of KIFF, so a stray tap never ends the session. Cancel leaves everything as it is. */
@Composable
fun ConfirmSignOut(way: SignOut, onDismiss: () -> Unit, onConfirm: () -> Unit) {
  DriveAlert(
    onDismissRequest = onDismiss,
    title = { Text(way.title) },
    text = { Text(way.text) },
    confirmButton = { androidx.compose.material3.TextButton(onConfirm) { Text(way.confirm, color = Theme.no) } },
    dismissButton = { androidx.compose.material3.TextButton(onDismiss) { Text(Words.Common.cancel, color = Theme.soft) } },
    containerColor = Theme.panel,
  )
}

internal const val ALERTS_STILL_ON_TRY_AGAIN = "alerts-still-on-try-again"
internal const val ALERTS_STILL_ON_ANYWAY = "alerts-still-on-anyway"
internal const val ALERTS_STILL_ON_CANCEL = "alerts-still-on-cancel"

/**
 * Sign-out stopped before KIFF because this phone's alerts couldn't be taken back ([why], `AppModel.alertsStillOn`): it says so,
 * as iPhone and iPad do, with Try again, Sign out anyway (asks KIFF whatever the alerts) and Cancel, which leaves the person
 * signed in (contracts/flows/sign-out.json).
 */
@Composable
fun AlertsStillOnAfterSignOut(why: String, onTryAgain: () -> Unit, onAnyway: () -> Unit, onCancel: () -> Unit) {
  DriveAlert(
    onDismissRequest = onCancel,
    title = { Text(Words.Alert.StillOnAfterSignOut.title(bot.tafs.app.model.ThisDevice.word)) },
    text = {
      Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(Words.Alert.StillOnAfterSignOut.body(why))
        androidx.compose.material3.TextButton(onTryAgain, Modifier.testTag(ALERTS_STILL_ON_TRY_AGAIN).confirms()) { Text(Words.Common.tryAgain, color = Theme.amberText) }
      }
    },
    confirmButton = { androidx.compose.material3.TextButton(onAnyway, Modifier.testTag(ALERTS_STILL_ON_ANYWAY).confirms()) { Text(Words.Alert.signOutAnyway, color = Theme.no) } },
    dismissButton = { androidx.compose.material3.TextButton(onCancel, Modifier.testTag(ALERTS_STILL_ON_CANCEL)) { Text(Words.Common.cancel, color = Theme.soft) } },
    containerColor = Theme.panel,
  )
}

@Composable
private fun Section(title: String, modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
  Column(modifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
    Text(title.uppercase(), style = scaled(12, color = Theme.dim, mono = true), modifier = Modifier.padding(horizontal = 4.dp))
    val shape = RoundedCornerShape(14.dp)
    Column(Modifier.fillMaxWidth().clip(shape).background(Theme.panel).border(BorderStroke(1.dp, Theme.line), shape)) {
      content()
    }
  }
}

/** The plan's line as tafs cloud words it (`plan_line`), in its tone, and Plan & usage under it; just the title until it's read. */
@Composable
private fun PlanRow(state: AppState, onUsage: () -> Unit) {
  val balance = state.balance
  Column(
    Modifier.fillMaxWidth().heightIn(min = 56.dp).tapping(onClick = onUsage).padding(horizontal = 12.dp, vertical = 10.dp),
    verticalArrangement = Arrangement.spacedBy(2.dp),
  ) {
    if (balance != null) {
      Text(balance.planLine, style = scaled(16, FontWeight.SemiBold, planColor(balance.planTone, calm = Theme.ink)))
      Text(UsageWords.TITLE, style = scaled(13, color = Theme.amberText))
    } else {
      Text(UsageWords.TITLE, style = scaled(16, color = Theme.ink))
    }
  }
}

/** A lock-screen alert, as an example: how it comes, and its words. */
@Composable
private fun LockScreenExample(how: String, words: String) {
  Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp).clip(RoundedCornerShape(12.dp)).background(Theme.raised).padding(10.dp)) {
    // An example of what an alert looks like, never one of the account's: said so, so no one looks for that taf.
    Text("${Words.Alert.example.uppercase()} · ${Words.App.name} · ${how.lowercase()}", style = scaled(11, color = Theme.dim, mono = true))
    Text(words, style = scaled(14, color = Theme.soft))
  }
}

@Composable
private fun Value(label: String, value: String) {
  Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(horizontal = 12.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
    // The label wraps, never the value: a short value ("Off", "متوقف") stays whole on its line beside a long label.
    Text(label, style = scaled(16, color = Theme.ink), modifier = Modifier.weight(1f, fill = false))
    Text(value, style = scaled(16, color = Theme.dim), maxLines = 1, softWrap = false, modifier = Modifier.padding(start = 8.dp))
  }
  HorizontalDivider(color = Theme.line, modifier = Modifier.padding(start = 12.dp))
}

@Composable
private fun Action(label: String, color: Color, onClick: () -> Unit) = Action(label, color, asksFirst = false, onClick = onClick)

/** A row of Account; [asksFirst] for one whose tap opens a confirm, which then counts even while the list settles. */
@Composable
private fun Action(label: String, color: Color, asksFirst: Boolean, onClick: () -> Unit) {
  Text(
    label,
    // In the screen's direction: a row that is a Latin name alone ("Chrome") still starts at the start of a right-to-left list.
    style = scaled(16, color = color),
    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)
      .then(if (asksFirst) Modifier.tappingWhileSettling(onClick).testTag(ASKS_FIRST) else Modifier.tapping(onClick = onClick))
      .padding(horizontal = 12.dp, vertical = 8.dp),
  )
  HorizontalDivider(color = Theme.line, modifier = Modifier.padding(start = 12.dp))
}

/**
 * Account's line where this phone can't approve: with no fingerprint here, the way to add one and Check again (a new sign-in
 * would make no key either); else why, and Sign in again ([onSignInAgain] asks first).
 */
@Composable
internal fun AccountApprovalLine(noKey: Boolean, onSignInAgain: () -> Unit) {
  Text(if (noKey) Words.Approval.noFingerprint else Words.Settings.signInAgainWhy, style = scaled(13, color = Theme.amberText), modifier = Modifier.padding(12.dp))
  if (noKey) AddFingerprintActions(Modifier.padding(horizontal = 12.dp))
  else Action(Words.Connect.signInAgain, Theme.amberText, onSignInAgain)
}

/** The build, as Account shows it: "1.0 (26)", the version and then the build number. */
internal fun versionWords(build: Long, version: String?): String = "${version ?: "–"} ($build)"

/**
 * Whether Account offers "Use this phone's time zone": only when the account's zone (UTC when KIFF names none, as the row shows
 * it) isn't the phone's already, so the button never sends a change that changes nothing.
 */
internal fun offersDeviceZone(accountZone: String?, deviceZone: String): Boolean = (accountZone ?: "UTC") != deviceZone
