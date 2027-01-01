package bot.tafs.app

import bot.tafs.app.kiff.displayName
import bot.tafs.app.design.tapping
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import bot.tafs.app.model.Words
import bot.tafs.app.drive.DriveAlert
import bot.tafs.app.drive.confirms
import android.Manifest
import android.content.Intent
import android.os.Bundle
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.DisposableEffect
import bot.tafs.app.push.AlertNotifier
import bot.tafs.app.push.AlertPayload
import kotlinx.coroutines.CompletableDeferred
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import bot.tafs.app.model.ThemePreference
import bot.tafs.app.model.AppRoute
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.imePadding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import bot.tafs.app.design.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import androidx.fragment.app.FragmentActivity
import bot.tafs.app.app.AppModel
import bot.tafs.app.app.Mode
import bot.tafs.app.design.LocalBiometry
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.signing.Biometry
import bot.tafs.app.views.AccountActions
import bot.tafs.app.views.BriefActions
import bot.tafs.app.views.BriefTab
import bot.tafs.app.views.RunWatchActions
import bot.tafs.app.views.Beside
import bot.tafs.app.views.TabletSidebar
import bot.tafs.app.views.CoachActions
import bot.tafs.app.views.CoachChatActions
import bot.tafs.app.views.ConnectionActions
import bot.tafs.app.views.FileActions
import bot.tafs.app.views.CoachScreen
import bot.tafs.app.views.DeleteAccountSheet
import bot.tafs.app.views.DevicesSheet
import bot.tafs.app.views.PeopleActions
import bot.tafs.app.views.PeopleGroupsSheet
import bot.tafs.app.views.DoorActions
import bot.tafs.app.views.HaltSheet
import bot.tafs.app.views.HomeView
import bot.tafs.app.views.TrialScreen
import bot.tafs.app.views.VersionActions
import bot.tafs.app.views.VersionsSheet
import bot.tafs.app.views.CreditsRunsSheet
import bot.tafs.app.views.UsageSheet
import bot.tafs.app.views.shareCreditsFile
import bot.tafs.app.views.CoachInstalls
import bot.tafs.app.views.LocalAnswerPage
import bot.tafs.app.views.LocalImproveInCoach
import bot.tafs.app.views.LocalSignInAgain
import bot.tafs.app.views.ApproveAgain
import bot.tafs.app.views.LocalApproveAgain
import bot.tafs.app.views.LocalReceipt
import bot.tafs.app.views.LocalReportPayment
import bot.tafs.app.views.CalendarView
import bot.tafs.app.views.OverviewView
import bot.tafs.app.views.LocalCoachInstalls
import bot.tafs.app.views.NeedsYouView
import bot.tafs.app.views.OnboardingView
import bot.tafs.app.views.RecordView
import bot.tafs.app.views.SettingsSheet
import bot.tafs.app.views.SignInSheet
import bot.tafs.app.views.TafActions
import bot.tafs.app.views.TafDetailView
import java.io.File
import kotlinx.coroutines.launch
import androidx.compose.ui.Alignment
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.heightIn
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.toArgb
import bot.tafs.app.drive.driveStopZone

/** A FragmentActivity: the system's biometric prompt shows on one. */
class MainActivity : FragmentActivity() {
  private val app get() = application as TafsApplication

  /** The answer to the notification permission prompt, while it is up. */
  private var permissionAnswer: CompletableDeferred<Boolean>? = null
  private val notificationPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted -> permissionAnswer?.complete(granted) }

  /** This activity in the drive's list of the app's windows. */
  private var driveEntry: bot.tafs.app.drive.DriveInput.Entry? = null

  /** The taf whose screen is open now, for what a driven step touched. */
  @Volatile
  var drivenTaf: String? = null

  /** Where a tapped alert asked to go, until the model has it. */
  private var openFromAlert by mutableStateOf<String?>(null)

  /** A tapped Go back button's way back (install line B), handed to the model with [openFromAlert]. */

  /** Play's flexible in-app update; null where Play isn't there to ask. */
  private val updates: bot.tafs.app.push.PlayUpdates? by lazy { runCatching { bot.tafs.app.push.PlayUpdates(this) }.getOrNull() }

  // The language picked in Account › Language, on Android 11 and 12 (AppLocale): this screen's resources are in it.
  override fun attachBaseContext(newBase: android.content.Context) {
    super.attachBaseContext(bot.tafs.app.design.AppLocale.wrap(newBase))
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    // A computer's ask is looked for by itself while this screen is in front, and never in the background.
    lifecycleScope.launch {
      repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.RESUMED) { app.model.lookForAsksWhileInFront() }
    }
    // The words in this screen's language, which follows the app's own when the person picked one: a language changed while
    // the app was away recreates the screen, and with it this (docs/languages.md).
    words = bot.tafs.app.model.ServedSource.over(bot.tafs.app.design.AndroidWords.of(this))
    bot.tafs.app.model.Res.install(words)
    // tafs cloud's served words made ready since the last screen are shown from this one, before it draws (servedWordsOpened).
    bot.tafs.app.model.ServedSource.apply(words.lines)
    // tafs cloud's lines come in the language a request names: after a change, they're read again in this one.
    app.model.screenLanguage(bot.tafs.app.model.Res.language)
    // The app's taps, behind Haptics in Settings: on this window (docs/android-app.md, "Haptics").
    bot.tafs.app.design.Haptics.load(this)
    bot.tafs.app.design.Haptics.performer = bot.tafs.app.design.Haptics.on(window.decorView)
    // The bars follow the app's own Light/Dark/System choice from the first frame, not only the phone's setting; TafsTheme
    // keeps them in step when the choice changes.
    // Edge to edge without the window's deprecated bar colours (docs/android-app.md): the theme makes the bars transparent
    // below Android 15, which draws edge to edge on its own; here the app draws behind them and picks their icons' shade.
    val systemDark = (resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES
    val light = !ThemePreference.from(getSharedPreferences("tafs.display", MODE_PRIVATE).getString("theme", null)).dark(systemDark)
    androidx.core.view.WindowCompat.setDecorFitsSystemWindows(window, false)
    androidx.core.view.WindowCompat.getInsetsController(window, window.decorView).run {
      isAppearanceLightStatusBars = light; isAppearanceLightNavigationBars = light
    }
    // The taf list kept for the watch follows the screen's changes too (a taf added or halted here), once the watch uses tafs.
    app.watchTafs
    app.watchNeedsYou
    // The prompt for approving shows on this activity while it is on screen.
    app.authenticator.attach(this)
    // So does Google Play's purchase sheet, where buying is on.
    app.playStore?.attach(this)
    // So does the one asking to show notifications.
    app.push.askPermission = {
      val answer = CompletableDeferred<Boolean>()
      permissionAnswer = answer
      notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
      answer.await()
    }
    openFromAlert = intent?.getStringExtra(AlertNotifier.EXTRA_OPEN) ?: bot.tafs.app.push.AlertPayload.openedFromWatch(intent?.dataString)
    deliverSignIn(intent)
    // While Coach drives, the person's input on this window is caught before any view has it (docs/drive.md), and Coach's back
    // is the activity's own: never past the first screen, which would leave the app.
    bot.tafs.app.drive.DriveInput.guard(window)
    driveEntry = bot.tafs.app.drive.DriveInput.Entry(window.decorView, window) {
      onBackPressedDispatcher.hasEnabledCallbacks().also { if (it) onBackPressedDispatcher.onBackPressed() }
    }.also { bot.tafs.app.drive.DriveInput.windows.add(0, it) }
    setContent {
      TafsTheme {
        // The process's one model, which the watch's relay reads too (docs/watch-wear.md): it outlives this activity.
        val model: AppModel = app.model
        // Read again each time the app comes back: a fingerprint enrolled in Settings meanwhile is named at once.
        var biometry by remember { mutableStateOf(Biometry.of(this@MainActivity)) }
        androidx.lifecycle.compose.LifecycleEventEffect(androidx.lifecycle.Lifecycle.Event.ON_RESUME) { biometry = Biometry.of(this@MainActivity) }
        // The store's screenshots, from a debug build opened with `--ez screenshots true`: the sample shows the Coach button.
        val shooting = remember { (applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0 && intent?.getBooleanExtra("screenshots", false) == true }
        LaunchedEffect(model, shooting) {
          if (shooting) model.showForScreenshots()
          // `--ez brief true` (with `--es briefLabel money`, `--ez briefUrgent true`): Your brief over the sample's own brief.
          if (shooting && intent?.getBooleanExtra("brief", false) == true) {
            model.showBriefForScreenshots(intent?.getStringExtra("briefLabel"), intent?.getBooleanExtra("briefUrgent", false) == true)
          }
        }
        // Firebase gave the phone a new token: the model tells tafs cloud.
        DisposableEffect(model) {
          app.tokenListener = model::tokenArrived
          app.changeListener = { model.changed(it.change, it.tafId) }
          onDispose {
            app.tokenListener = null
            app.changeListener = null
          }
        }
        // The fingerprint session (KIFF's approval window) ends when the screen turns off, or by KIFF's idle clock: never on leaving the app.
        androidx.lifecycle.compose.LifecycleEventEffect(androidx.lifecycle.Lifecycle.Event.ON_STOP) { model.wentToBackground() }
        androidx.lifecycle.compose.LifecycleEventEffect(androidx.lifecycle.Lifecycle.Event.ON_START) { model.cameToForeground() }
        DisposableEffect(model) {
          val screenOff = object : android.content.BroadcastReceiver() {
            override fun onReceive(context: android.content.Context, intent: Intent) {
              model.stopDrive("locked")
              model.screenLocked()
            }
          }
          registerReceiver(screenOff, android.content.IntentFilter(Intent.ACTION_SCREEN_OFF))
          onDispose { unregisterReceiver(screenOff) }
        }
        // Coach drives the app (docs/drive.md): this activity's windows are the drive's, while it's on screen.
        DisposableEffect(model) {
          val overlay = bot.tafs.app.drive.DriveOverlay(this@MainActivity, Theme.amber.toArgb(), stop = { model.stopDrive("stopped") }, resume = { model.resumeDrive() })
          val host = bot.tafs.app.drive.AndroidDriveHost(this@MainActivity, overlay) { drivenTaf }
          model.driveHost.current = host
          val input = bot.tafs.app.drive.DriveInput
          input.personsInput = { why -> model.stopDrive(why) }
          // The person's touch pauses the drive and is theirs (docs/drive.md, "When the person touches the app").
          input.personsTouch = { model.drive.pause() }
          input.personsTap = { onControl -> model.drive.personsTap(onControl) }
          input.isControlAt = host::controlAt
          input.isPaused = { model.drive.paused }
          // Their back, once it has ended the drive, goes back as theirs: the topmost sheet or dialog, else the screen, else out.
          input.personsBack = {
            val top = input.windows.lastOrNull { it.root.isAttachedToWindow && it.root.isShown }
            if (top == null || top === driveEntry || !top.back()) onBackPressedDispatcher.onBackPressed()
          }
          input.coachStep = { model.drive.stepInFlight }
          onDispose {
            model.driveHost.current = null
            overlay.show(bot.tafs.app.drive.DriveState.Off)
            input.personsInput = {}
            input.personsTouch = {}
            input.personsTap = {}
            input.isControlAt = { _, _ -> false }
            input.isPaused = { false }
            input.personsBack = {}
          }
        }
        // The app leaving the screen ends a drive at once: a Custom Tab, a system dialog, the share sheet, Recents and Home all
        // pause this activity, and a translucent one never stops it. Its own dialogs and sheets don't pause it.
        androidx.lifecycle.compose.LifecycleEventEffect(androidx.lifecycle.Lifecycle.Event.ON_PAUSE) { model.stopDrive("left_app") }
        LaunchedEffect(openFromAlert, model) {
          model.requestOpen(openFromAlert)
          openFromAlert = null
        }
        val logos = remember(model) { bot.tafs.app.design.LogoStore(java.io.File(cacheDir, "logos"), model::logo) }
        val stage = updates?.stage?.collectAsState()?.value ?: bot.tafs.app.push.UpdateStage.None
        val updateRow = bot.tafs.app.push.AppUpdateRow(stage, update = { updates?.start(this@MainActivity) }, restart = { updates?.restart() })
        CompositionLocalProvider(LocalBiometry provides biometry, bot.tafs.app.design.LocalLogos provides logos, bot.tafs.app.push.LocalAppUpdate provides updateRow, bot.tafs.app.design.LocalMascotMotion provides model.mascotMotion.collectAsState().value) { RootView(model) }
      }
    }
  }

  // A vendor's sign-in waits while its tab is in front; the app back with no link from it means the tab was closed.
  override fun onStart() {
    super.onStart()
    app.vendorSignIn.attach(this) { tab -> vendorTab.launch(tab) }
    app.appSignInTab.attach(this) { tab -> kiffTab.launch(tab) }
    // Opened or back: tafs cloud's served words kept for this screen's language are shown, and asked for again when due.
    app.servedWordsOpened(words)
  }

  /** The words this screen installed ([onCreate]): its language, and the build's own lines a served one is checked against. */
  private lateinit var words: bot.tafs.app.model.ServedSource

  /** KIFF's sign-in tab (docs/onboarding.md, off), opened for a result the same way: gone with no link, it's left (Open again, Cancel). */
  private val kiffTab = registerForActivityResult(androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult()) {
    app.appSignInTab.closed(lifecycleScope)
  }

  /** The vendor's tab, opened for a result: it answers once the tab is gone, which marks the sign-in left (Open again, Cancel). */
  private val vendorTab = registerForActivityResult(androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult()) {
    app.vendorSignIn.closed(lifecycleScope)
  }

  /**
   * Every touch and key reaches here before the app takes it, and nothing is taken from it: the person is using the app, so a held
   * approval window is renewed (paced and signed by [AppModel.usedApp]).
   */
  override fun onUserInteraction() {
    super.onUserInteraction()
    app.model.usedApp()
  }

  override fun onPause() {
    super.onPause()
    app.vendorSignIn.paused()
    app.appSignInTab.paused()
  }

  override fun onResume() {
    super.onResume()
    // The clock setting may have changed while tafs was away.
    bot.tafs.app.model.AccountTime.is24Hour = android.text.format.DateFormat.is24HourFormat(this)
    // Back from Android's notification settings, where a dialog sent the person: alerts turn on if they're allowed now.
    lifecycleScope.launch { app.model.recheckAlerts() }
    app.vendorSignIn.resumed(lifecycleScope)
    app.appSignInTab.resumed(lifecycleScope)
    // A newer tafs on the track is offered on Home; Play answers "none" for a build it didn't install.
    runCatching { updates?.check() }
  }

  /** An alert was tapped while the app was up. */
  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    openFromAlert = intent.getStringExtra(AlertNotifier.EXTRA_OPEN) ?: bot.tafs.app.push.AlertPayload.openedFromWatch(intent.dataString)
    deliverSignIn(intent)
  }

  /**
   * A vendor's sign-in came back (`tafs://planque/signed-in?...`), or KIFF's (`dev.kiff.tafs:/oauth?...`): the step waiting on it
   * goes on. KIFF's link is handed over as it came; `AppSignIn.answer` takes it only if it's exactly ours, with the attempt's state.
   */
  private fun deliverSignIn(intent: Intent?) {
    val link = intent?.data ?: return
    if (link.scheme == "tafs" && link.host == "planque") app.vendorSignIn.deliver(link.toString())
    if (link.scheme == "dev.kiff.tafs") app.appSignInTab.deliver(link.toString())
  }

  override fun onDestroy() {
    driveEntry?.let { bot.tafs.app.drive.DriveInput.windows.remove(it) }
    bot.tafs.app.drive.DriveInput.unguard(window)
    app.authenticator.detach(this)
    app.vendorSignIn.detach(this)
    app.appSignInTab.detach(this)
    app.push.askPermission = null
    runCatching { updates?.close() }
    super.onDestroy()
  }
}

enum class Tab(private val named: () -> String, val icon: Int) {
  Tafs({ Words.Home.title }, R.drawable.ic_stack),
  NeedsYou({ Words.NeedsYou.title }, R.drawable.ic_bell),
  Record({ Words.Record.title }, R.drawable.ic_list);

  /** Read each time, in the app's language now. */
  val title: String get() = named()
}

/** Test tags for the tap install's Install and Cancel. */
internal const val TAP_INSTALL = "tap-install"
internal const val TAP_INSTALL_CANCEL = "tap-install-cancel"

@Composable
fun RootView(model: AppModel) {
  val state by model.state.collectAsState()
  // Where the owner left off: signed in to KIFF, the saved sample, or the first screen.
  // Once for the process, whoever asks first: this screen, or the watch's relay with the app closed (TafsApplication).
  val app = androidx.compose.ui.platform.LocalContext.current.applicationContext as bot.tafs.app.TafsApplication
  LaunchedEffect(model) { if (app.model === model) app.restoredModel(onScreen = true) else model.restore() }
  // Signed in inside tafs (docs/onboarding.md): the same celebration as the sign-in sheet's, once.
  var celebrating by rememberSaveable { mutableStateOf(false) }
  // A tablet's "Sign in with your phone" under the welcome's Continue: the sign-in sheet, which pairs with the ticked version.
  var signingInWithPhone by rememberSaveable { mutableStateOf(false) }
  // The terms version the welcome's tick agreed to, which the pairing claim carries, and the welcome's way to ask again.
  var phoneTerms by rememberSaveable { mutableStateOf<String?>(null) }
  // How many times KIFF said the terms changed on the phone way: saved, so a rotation keeps it (the welcome unticks for each new one).
  var phoneTermsChanged by rememberSaveable { mutableStateOf(0) }
  val rootScope = rememberCoroutineScope()
  val alertsStillOn by model.alertsStillOn.collectAsState()
  // The approval-key line's Sign in again asks first, as Settings' ways out of KIFF do.
  var confirmingSignInAgain by rememberSaveable { mutableStateOf(false) }
  // Whether this phone can approve, read again each time the app comes back (a fingerprint added in settings, say).
  val context = androidx.compose.ui.platform.LocalContext.current
  var readiness by remember { mutableStateOf(bot.tafs.app.views.approvalReadiness(context)) }
  // And a fingerprint added since sign-in registers this phone's approval key now (model.approvalsRechecked).
  val recheck = {
    readiness = bot.tafs.app.views.approvalReadiness(context)
    model.approvalsRechecked()
  }
  androidx.lifecycle.compose.LifecycleEventEffect(androidx.lifecycle.Lifecycle.Event.ON_RESUME) { recheck() }
  // Approvals are set up at Coach's Start, not before sign-in (docs/android-app.md): signing in never waits on a fingerprint.

  // No internet: every approval is off until it's back (design/no-internet-mockup).
  val offline by model.offline.collectAsState()
  bot.tafs.app.views.ProvideApprovalReadiness(state.mode, readiness, recheck, offline) {
  Box(Modifier.fillMaxSize().background(Theme.background)) {
    when {
      // Nothing draws until it is known, so the first screen never flashes up for someone signed in.
      !state.ready -> Unit
      !state.signedIn -> OnboardingView(
        onSample = model::startSample,
        // The onboarding (docs/onboarding.md): Continue signs in inside tafs, then the celebration.
        // Celebrating from the start, so the sheet comes as soon as the session is taken (state.signedIn), not after the account's
        // whole load, which signInInApp waits for; a sign-in that fails ends it.
        signInInApp = { shown, stillTicked ->
          celebrating = true
          try { model.signInInApp(shown ?: model.appTermsVersion(), stillTicked) } catch (e: Throwable) { if (!model.state.value.signedIn) celebrating = false; throw e }
        },
        termsVersion = model::appTermsVersion,
        onSignInWithPhone = if (bot.tafs.app.views.offersPairSignIn(bot.tafs.app.model.ThisDevice.tablet)) ({ version ->
          phoneTerms = version
          signingInWithPhone = true
        }) else null,
        phoneTermsChanged = phoneTermsChanged,
        signInLeft = model.appSignInLeft.collectAsState().value,
        endSignIn = model::endAppSignIn,
      )
      else -> CompositionLocalProvider(
        LocalAnswerPage provides model::answerPage,
        LocalImproveInCoach provides (if (state.mayUseCoach) model::improveInCoach else null),
        LocalSignInAgain provides { confirmingSignInAgain = true },
        bot.tafs.app.views.LocalViewOnly provides state.approvalViewOnly,
        bot.tafs.app.views.LocalNoApprovalKeyHere provides state.noApprovalKeyHere,
        // Approve again in the browser, signed in to a KIFF that can re-link the phone; else the line offers Sign in again.
        LocalApproveAgain provides (
          // A view-only session can't be re-linked either: KIFF refuses it, so the line offers Sign in again alone.
          if (state.mode == Mode.kiff && !state.relinkUnavailable && !state.approvalViewOnly) {
            ApproveAgain(state.relink, state.relinkProblem, model::startRelink, model::cancelRelink, model::nudgeSignIn)
          } else {
            null
          }
        ),
        // KIFF's receipt for a Record line, signed in: the sample has none.
        LocalReceipt provides (if (state.mode == Mode.kiff) model::receipt else null),
        bot.tafs.app.views.LocalPurchaseReceipt provides (if (state.mode == Mode.kiff) model::purchaseReceipt else null),
        LocalReportPayment provides (if (state.mode == Mode.kiff) model::reportPayment else null),
        // The pictures kept before a Record line's Chrome steps, signed in: the sample has none.
        bot.tafs.app.views.LocalChromeShots provides remember(model, state.mode) {
          if (state.mode == Mode.kiff) bot.tafs.app.views.ChromeShots(list = model::chromeShots, load = model::chromeScreenshot) else null
        },
        bot.tafs.app.views.LocalCardUnitActions provides remember(model) {
          bot.tafs.app.views.CardUnitActions(discuss = model::discussCardUnit, dismiss = model::dismissCardUnit)
        },
        bot.tafs.app.views.LocalYourStepActions provides remember(model) { bot.tafs.app.views.YourStepActions(answer = model::answerYourStep) },
        bot.tafs.app.views.LocalDataExportWhy provides model.dataExportWhy.collectAsState().value,
        bot.tafs.app.views.LocalHandling provides bot.tafs.app.views.HandlingDraw(
          counts = model.handlingCounts.collectAsState().value,
          pages = model.handlingPages.collectAsState().value,
          cloudId = { id -> state.taf(id)?.cloudId },
          open = model::openHandlingPage,
          more = model::moreHandling,
          close = model::closeHandlingPage,
          // Launched here, above the page and the chat, so leaving either can't cancel the read.
          openCase = { t, c -> rootScope.launch { model.openCase(t, c) } },
          openRun = { t, r -> rootScope.launch { model.openRequest(t, r) } },
        ),
        bot.tafs.app.views.LocalRunEnded provides model.runEnded.collectAsState().value,
        bot.tafs.app.views.LocalKindPicking provides bot.tafs.app.model.KindPicking(model.kindPicks.collectAsState().value, model.kindPreviews.collectAsState().value, model::pickKind, model.reaskCards.collectAsState().value, model::loadReask),
        bot.tafs.app.views.LocalAllowHold provides (if (state.mode == Mode.kiff && state.canManageCards) model::openAllow else null),
        bot.tafs.app.views.LocalApprovePurchase provides (if (state.mode == Mode.kiff) ({ call, shown -> model.answer(call, bot.tafs.app.model.Answer.ApproveOnce, shownPurchase = shown) }) else null),
        LocalCoachInstalls provides remember(model) {
          CoachInstalls(
            begin = model::beginCoachInstall,
            use = { ready, shown -> model.useVersion(ready.version, ready.tafId, shown, approving = ready.call) },
            card = { version, taf -> model.versionCard(version, taf) },
            cancel = model::cancelSwitch,
          )
        },
      ) {
        // The sample's "Sign in with KIFF" goes back to the welcome, where the tick is: the one way to sign in.
        SignedInView(model, onSignIn = { rootScope.launch { model.signInFromSample() } }, celebrating = celebrating)
      }
    }
  }
  // However the sheet closes, the ticked version goes with it. With no ticked version there's no sheet: no claim without one.
  val ticked = phoneTerms
  if (signingInWithPhone && ticked != null) SignInSheet(
    model, onClose = { signingInWithPhone = false; phoneTerms = null },
    termsVersion = ticked, onTermsChanged = { phoneTermsChanged += 1 },
  )
  // Signed in inside tafs: the celebration only when tafs cloud says it's this person's first (docs/onboarding.md).
  val welcome by model.welcome.collectAsState()
  LaunchedEffect(celebrating, state.signedIn, welcome) { if (celebrating && state.signedIn && welcome == AppModel.Welcome.Unread) model.loadWelcome() }
  LaunchedEffect(celebrating, welcome) { if (celebrating && welcome == AppModel.Welcome.Skip) celebrating = false }
  if (celebrating && state.signedIn && welcome == AppModel.Welcome.Show) {
    // The first pages, as the shared flow has them (contracts/flows/welcome.json, bundled): leaving them is kept once, and
    // their way to Coach opens Coach's own box. With the flow unreadable, the one page that was there before stands in.
    val context = androidx.compose.ui.platform.LocalContext.current
    val flow = remember(context) { bot.tafs.app.model.WelcomeFlow.read(context) }
    val done: (Boolean) -> Unit = { coach -> model.welcomeSeen(); celebrating = false; if (coach) model.openCoachEmpty() }
    if (flow != null) bot.tafs.app.views.WelcomePages(flow, onDone = done)
    else bot.tafs.app.views.InAppSignedIn(onGo = { done(false) })
  }
  // The page about the yes, before a fingerprint this person hasn't read about (docs/onboarding.md), or opened by "Why?": the
  // shared flow's page, in this phone's words. With no page this app can say, the fingerprint is asked as before.
  val firstYes by model.firstYes.collectAsState()
  firstYes?.let { ask ->
    val context = androidx.compose.ui.platform.LocalContext.current
    val yesPage = remember(context) { bot.tafs.app.model.WelcomeFlow.read(context)?.firstYes?.takeIf(bot.tafs.app.model.FlowWords::canSay) }
    if (yesPage != null) bot.tafs.app.views.FirstYesPage(yesPage, why = ask.why, onAnswer = model::answerFirstYes)
    else LaunchedEffect(ask) { model.firstYesUnsaid() }
  }
  // The first Card's page, at the first approval of a taf's Card (docs/onboarding.md): its Card, from KIFF's draft. With no page
  // this app can say, Approve goes on as before.
  val firstCard by model.firstCard.collectAsState()
  firstCard?.let { ask ->
    val context = androidx.compose.ui.platform.LocalContext.current
    val cardPage = remember(context) { bot.tafs.app.model.WelcomeFlow.read(context)?.firstCard?.takeIf(bot.tafs.app.model.FlowWords::canSay) }
    val draft = ask.card.draft?.let { state.setupDrafts[it] }
    if (cardPage != null && draft != null) bot.tafs.app.views.FirstCardPage(cardPage, draft, onAnswer = model::answerFirstCard)
    else LaunchedEffect(ask) { model.answerFirstCard(bot.tafs.app.app.APPROVE_PAGE) }
  }
  // A version a plain tap installs (tafs cloud's `change`): what it changes and its note, with Install and Cancel, no fingerprint.
  // Dismissed any other way, it's Cancel, and the switch it began is dropped.
  val tapInstall by model.tapInstall.collectAsState()
  tapInstall?.let { ask ->
    DriveAlert(
      onDismissRequest = { model.answerTapInstall(false) },
      title = { Text(Words.Version.installTitle(version = ask.n.toString())) },
      text = { Text(ask.message) },
      confirmButton = { TextButton({ model.answerTapInstall(true) }, Modifier.testTag(TAP_INSTALL).confirms()) { Text(Words.Version.install, color = Theme.amber) } },
      dismissButton = { TextButton({ model.answerTapInstall(false) }, Modifier.testTag(TAP_INSTALL_CANCEL)) { Text(Words.Common.cancel, color = Theme.soft) } },
      containerColor = Theme.panel,
    )
  }
  // Alerts were on for this account before this phone signed out, and didn't come back on: said once, with the way back.
  if (state.alertsOffSinceSignOut && state.lastError == null) {
    DriveAlert(
      onDismissRequest = model::dismissAlertsOff,
      title = { Text(Words.Settings.AlertsOff.titleDevice(bot.tafs.app.model.ThisDevice.word)) },
      text = { Text(Words.Settings.AlertsOff.text) },
      confirmButton = { TextButton({ model.dismissAlertsOff(); rootScope.launch { model.turnOnAlerts() } }) { Text(Words.Settings.AlertsOff.turnOn, color = Theme.amber) } },
      dismissButton = { TextButton(model::dismissAlertsOff) { Text(Words.Common.notNow, color = Theme.soft) } },
      containerColor = Theme.panel,
    )
  }
  // Alerts asked for, but Android no longer asks for notifications: why it matters, and the way straight to tafs's switch.
  if (state.alertsBlocked && state.lastError == null) {
    DriveAlert(
      onDismissRequest = model::dismissAlertsBlocked,
      title = { Text(Words.Alert.Blocked.title) },
      text = { Text(Words.Alert.Blocked.bodyAndroid) },
      confirmButton = {
        TextButton({ model.leftForNotificationSettings(); openNotificationSettings(context) }) { Text(Words.Alert.openNotificationSettings, color = Theme.amber) }
      },
      dismissButton = { TextButton(model::dismissAlertsBlocked) { Text(Words.Common.notNow, color = Theme.soft) } },
      containerColor = Theme.panel,
    )
  }
  // The first time the watch uses tafs on a phone whose notifications are off: once per phone, with the same way to the switch.
  if (state.watchAlertsOffer && !state.alertsBlocked && state.lastError == null) {
    DriveAlert(
      onDismissRequest = model::dismissWatchAlertsOffer,
      title = { Text(Words.Alert.WatchFirst.title) },
      text = { Text(Words.Alert.WatchFirst.body) },
      confirmButton = {
        TextButton({ model.leftForNotificationSettings(); openNotificationSettings(context) }) { Text(Words.Alert.openNotificationSettings, color = Theme.amber) }
      },
      dismissButton = { TextButton(model::dismissWatchAlertsOffer) { Text(Words.Common.notNow, color = Theme.soft) } },
      containerColor = Theme.panel,
    )
  }
  // A watch signed out on itself asks to be signed in again (row 18): this phone's person allows it or not, here, behind the lock.
  if (state.watchSignInAsk != null && state.signedIn) {
    DriveAlert(
      onDismissRequest = {},
      title = { Text(Words.Watch.signInWatchQ) },
      confirmButton = { TextButton({ model.answerWatchSignIn(true) }) { Text(Words.Watch.signInAllow, color = Theme.amber) } },
      dismissButton = { TextButton({ model.answerWatchSignIn(false) }) { Text(Words.Watch.signInDeny, color = Theme.soft) } },
      containerColor = Theme.panel,
    )
  }
  // Back from Settings: alerts on now, or still off, said once.
  state.alertsRecheckLine?.let { line ->
    DriveAlert(
      onDismissRequest = model::dismissAlertsRecheckLine,
      text = { Text(line) },
      confirmButton = { TextButton(model::dismissAlertsRecheckLine) { Text(Words.Common.ok, color = Theme.amber) } },
      containerColor = Theme.panel,
    )
  }
  if (confirmingSignInAgain) {
    bot.tafs.app.views.ConfirmSignOut(
      bot.tafs.app.views.SignOut.SignInAgain, onDismiss = { confirmingSignInAgain = false },
      messagesWaiting = model.waiting.collectAsState().value.isNotEmpty(),
    ) {
      confirmingSignInAgain = false
      rootScope.launch { model.signOutAtKiff() }
    }
  }
  // Sign-out stopped before KIFF: this phone's alerts couldn't be taken back. Whichever way it was asked (Settings, Sign in
  // again), the person chooses here (contracts/flows/sign-out.json).
  alertsStillOn?.let { why ->
    bot.tafs.app.views.AlertsStillOnAfterSignOut(
      why,
      onTryAgain = { rootScope.launch { model.signOutAtKiff() } },
      onAnyway = { rootScope.launch { model.signOutAtKiff(anyway = true) } },
      onCancel = model::keepSignedIn,
    )
  }

  // Why something wasn't done, in words, until it is read.
  state.lastError?.let { error ->
    DriveAlert(
      onDismissRequest = model::dismissError,
      title = { Text(Words.Common.notDone) },
      text = { Text(error) },
      confirmButton = { TextButton(model::dismissError) { Text("OK", color = Theme.amber) } },
      containerColor = Theme.panel,
    )
  }
  // This device's time zone, asked once when the account's differs.
  val offer = state.timeZoneOffer
  // Never over the celebration of a sign-in inside the app: asked once it's gone, so its answer isn't tapped through (K5, 21 Nov).
  if (offer != null && state.lastError == null && state.signedIn && !celebrating) {
    val zoneScope = rememberCoroutineScope()
    DriveAlert(
      onDismissRequest = {},
      title = { Text(Words.Settings.TimeZoneOffer.title(zone = offer)) },
      text = { Text(Words.Settings.TimeZoneOffer.textDevice(device = bot.tafs.app.model.ThisDevice.word, zone = state.kiffAccount?.timeZone ?: "UTC")) },
      confirmButton = { TextButton({ zoneScope.launch { model.answerTimeZoneOffer(use = true) } }) { Text(Words.Settings.TimeZoneOffer.use(zone = offer), color = Theme.amber) } },
      dismissButton = { TextButton({ zoneScope.launch { model.answerTimeZoneOffer(use = false) } }) { Text(Words.Common.notNow, color = Theme.soft) } },
      containerColor = Theme.panel,
    )
  }
}
}

/** Whose tafs are on screen: the sample's, or a KIFF account's, by its tenant. */
internal fun accountShown(state: bot.tafs.app.app.AppState): String = "${state.mode}/${state.kiffAccount?.tenantId.orEmpty()}"

@Composable
internal fun SignedInView(model: AppModel, onSignIn: () -> Unit, celebrating: Boolean = false) {
  val state by model.state.collectAsState()
  // App 1.2's reads (KIFF's offering, "Get tafs ready"), a flow beside the state's.
  val planAndReady by model.planAndReady.collectAsState()
  val purchaseConfirm by model.purchaseConfirm.collectAsState()
  // A new sign-in that brings back other connections: the list it moves, read before its fingerprint (AppModel.freshAsk).
  val freshAsk by model.freshAsk.collectAsState()
  // A sign-in planque holds after the vendor's page: the account it landed on, read before its fingerprint (AppModel.landedAsk).
  val landedAsk by model.landedAsk.collectAsState()
  val scope = rememberCoroutineScope()
  var tab by rememberSaveable { mutableStateOf(Tab.Tafs) }
  val heldUnread by model.heldUnread.collectAsState()
  val setAsideErrors by model.setAsideErrors.collectAsState()
  // Needs you is read again each time it opens, so a call KIFF held since the last read shows there (docs/approvals.md).
  LaunchedEffect(tab) { if (tab == Tab.NeedsYou && model.state.value.mode == Mode.kiff) model.refresh() }
  // The page the bell tab opened on (bot.tafs.app.views.bellPage), kept while it's open so only the person moves it; the tab's
  // name follows it. Leaving the tab, or tapping it again, lets it choose anew.
  var bellKept by remember { mutableStateOf<bot.tafs.app.views.BellPage?>(null) }
  LaunchedEffect(tab) { if (tab != Tab.NeedsYou) bellKept = null }
  val briefRead by model.briefRead.collectAsState()
  val needsYouOrder by model.needsYouOrder.collectAsState()
  // The taf open on the Tafs tab: the screens inside a tab keep its bar, as a navigation stack does.
  var openTaf by rememberSaveable { mutableStateOf<String?>(null) }
  // On a tablet with nothing picked, the taf being removed: the pane beside the list stays on it, rather than following the list's
  // first taf, which changes under the person's finger once it's gone.
  var removingBeside by rememberSaveable { mutableStateOf<String?>(null) }
  LaunchedEffect(openTaf) { if (openTaf != null) removingBeside = null }
  // The taf a door's knock alert opened, to show on Activity once, where its knocks are answered.
  var openOnActivity by rememberSaveable { mutableStateOf<String?>(null) }
  var openOnSetup by rememberSaveable { mutableStateOf<String?>(null) }
  // A taf opened from a question in Needs you lands on Chat, where the question waits.
  var openOnChat by rememberSaveable { mutableStateOf<String?>(null) }
  var showingSettings by rememberSaveable { mutableStateOf(false) }
  var deletingAccount by rememberSaveable { mutableStateOf(false) }
  var showingDevices by rememberSaveable { mutableStateOf(false) }
  var showingChromes by rememberSaveable { mutableStateOf(false) }
  var showingBrand by rememberSaveable { mutableStateOf(false) }
  // Files (docs/android-app.md, Files), over tafs cloud's routes.
  val files = remember { bot.tafs.app.files.FilesModel(model.filesStore, bot.tafs.app.model.ErrorWords::of) }
  val filesShowing = files.state.collectAsState().value.showing
  // From your watch (docs/android-app.md), in Coach's earlier-conversations sheet.
  val watchDays = remember { model.watchDaysStore }
  var filesFromAccount by rememberSaveable { mutableStateOf(false) }
  var showingConnectApps by rememberSaveable { mutableStateOf(false) }
  var showingPeople by rememberSaveable { mutableStateOf(false) }
  // The Halt screen, of one taf or (with none) of every taf; and Usage, the account's or one taf's.
  var haltOpen by rememberSaveable { mutableStateOf(false) }
  var haltTaf by rememberSaveable { mutableStateOf<String?>(null) }
  var usageOpen by rememberSaveable { mutableStateOf(false) }
  // Plan & usage opened on the plans themselves: a "Choose a plan" from Coach, a chat or Get tafs ready.
  var usageOnPlans by rememberSaveable { mutableStateOf(false) }
  // Where a credits warning's button opened Plan & usage: its packs or its spend limit (AlertPayload.usageAt).
  var usageAt by rememberSaveable { mutableStateOf<String?>(null) }
  // The alerts screen before Android's prompt (app 1.2), from "Get tafs ready".
  var alertsIntroOpen by rememberSaveable { mutableStateOf(false) }
  // A recipe's sheet, opened from Home with no taf.
  var recipeOpen by rememberSaveable { mutableStateOf<String?>(null) }
  var galleryOpen by rememberSaveable { mutableStateOf(false) }
  // Explore jobs and See all jobs: the same gallery, to browse, with nothing created.
  var galleryBrowsing by rememberSaveable { mutableStateOf(false) }
  var versionsTaf by rememberSaveable { mutableStateOf<String?>(null) }
  val versionActions = remember(model) {
    VersionActions(
      load = model::loadVersions,
      prepare = { version, taf, redraft, stop -> model.prepareSwitch(version, taf, redraft, stop) },
      card = { version, taf -> model.versionCard(version, taf) },
      use = { version, taf, shown -> model.useVersion(version, taf, shown) },
      cancel = model::cancelSwitch,
      loadTrial = model::loadTrial,
      trialCard = { version, taf -> model.trialCard(version, taf) },
      cardlessTry = { taf, n -> model.cardlessTry(taf, n) },
      startTrying = { version, taf, shown -> model.startTrying(version, taf, shown) },
      installTrial = model::installTrial,
      trialDraft = model::trialDraft,
      goBack = model::goBackFromTrial,
      moveCheck = model::moveCheck,
    )
  }
  // The taf whose open trial is on screen: its chat, in place of the taf's page.
  var trialTaf by rememberSaveable { mutableStateOf<String?>(null) }
  val account = remember(model) {
    AccountActions(
      halt = model::halt,
      refreshHalt = model::refreshHalt,
      resumeHalt = model::resumeHalt,
      refreshUsage = model::refreshUsage,
      buy = { model.buy(it) },
      restorePurchases = model::restorePurchases,
      buyPlan = model::buyPlan,
      buyOffered = model::buyOffered,
      awaitPurchaseConfirmed = model::awaitPurchaseConfirmed,
      dismissPurchaseConfirm = model::dismissPurchaseConfirm,
      checkPurchaseAgain = model::checkPurchaseAgain,
      askForPack = model::askForPack,
      withdrawRequest = model::withdrawRequest,
      approveRequest = { product, request -> model.buy(product, request) },
      declineRequest = model::declineRequest,
      raiseLimit = model::raiseLimit,
      readBalance = model::readBalance,
      showCreditsPeriod = model::showCreditsPeriod,
      exportCredits = model::exportCredits,
      shareCreditsFile = ::shareCreditsFile,
      openTafCredits = model::openTafCredits,
      moreTafCredits = model::moreTafCredits,
      openCreditsRun = model::openCreditsRun,
    )
  }
  val people = remember(model) {
    PeopleActions(
      refresh = model::refreshPeople,
      createGroup = { name -> model.changePeople(Words.People.createGroup(name = name)) { it.createGroup(name) } },
      renameGroup = { group, name -> model.changePeople(Words.People.renameGroup(group = group.name, name = name)) { it.renameGroup(group.id, name) } },
      deleteGroup = { group -> model.changePeople(Words.People.deleteGroup(group = group.name)) { it.deleteGroup(group.id) } },
      setMember = { group, subject, role ->
        val who = model.state.value.person(subject)?.label ?: subject
        val what = if (group.members.any { it.subject == subject }) (if (role == "manager") Words.People.makeRoleManager(who = who, group = group.name) else Words.People.makeRoleMember(who = who, group = group.name)) else Words.People.addToGroup(who = who, group = group.name)
        model.changePeople(what) { it.setGroupMember(group.id, subject, role) }
      },
      removeMember = { group, subject ->
        val who = model.state.value.person(subject)?.label ?: subject
        model.changePeople(Words.People.removeFromGroup(who = who, group = group.name)) { it.removeGroupMember(group.id, subject) }
      },
      shares = model::shares,
      setShares = { agent, name, add, remove -> model.setShares(agent, name, add, remove) },
    )
  }
  val context = androidx.compose.ui.platform.LocalContext.current
  val doorActions = remember(model) {
    DoorActions(
      load = model::loadDoors,
      add = { taf, app -> model.addDoor(taf, app) },
      loadSlackChannels = model::loadSlackChannels,
      addSlack = { taf, app, grant, channel -> model.addSlackDoor(taf, app, grant, channel) },
      addBot = { taf, app, grant -> model.addBotDoor(taf, app, grant) },
      setOpen = { taf, door, open -> model.setDoorOpen(taf, door, open) },
      remove = { taf, door -> model.removeDoor(taf, door) },
      draftChecks = model.draftChecks,
      api = bot.tafs.app.views.ApiDoorActions(
        newKey = { taf, door, name, reason -> model.newApiKey(taf, door, name, reason) },
        revoke = model::revokeApiKey,
        reopen = model::reopenApiDoor,
        pause = { taf, door -> model.setDoorOpen(taf, door, false) },
        remove = model::removeApiDoor,
        keyShown = model::apiKeyShown,
        endpoint = model::apiEndpoint,
      ),
      pair = { taf, door, sender, name -> model.pairDoor(taf, door, sender, name) },
      unpair = { taf, door, key -> model.unpairDoor(taf, door, key) },
      answer = { taf, knock, action, say -> model.answerKnock(taf, knock, action, say) },
      sendReply = model::sendHeldReply,
      discardReply = model::discardHeldReply,
      openCase = model::openCase,
      closeCase = model::closeCase,
      actOnCase = model::actOnCase,
      answerUnanswered = model::answerUnanswered,
      ignoreUnanswered = model::ignoreUnanswered,
      // Connect an app, for a writer the taf couldn't answer because an app isn't connected: the account's Connect apps.
      connectApp = { showingConnectApps = true },
      // Add to the setup, for a writer the taf couldn't answer because it needs a folder or a sheet: Improve, pre-filled.
      addToSetup = model::askCoachAbout,
      giveDoorTools = model::giveDoorTools,
      givePhoneStep = model::givePhoneStep,
      setAnswers = { taf, door, replies, proven, reason -> model.setDoorAnswers(taf, door, replies, proven, reason) },
      setGreeting = { taf, door, opening, language, reason -> model.setDoorGreeting(taf, door, opening, language, reason) },
      clearGreeting = { taf, door -> model.clearDoorGreeting(taf, door) },
      dismissError = model::dismissDoorsError,
      loadKnob = model::loadKnob,
      runNow = { taf -> model.runNow(taf); model.loadKnob(taf) },
      approveOnce = { call -> model.answer(call, bot.tafs.app.model.Answer.ApproveOnce) },
      changeKnobSize = { taf, setting -> model.changeKnobSize(taf, setting) },
      confirmKnobChange = { taf -> model.confirmKnobChange(taf) },
      setPaused = model::setPaused,
      askCoach = model::improveInCoach,
      approveEvent = model::approveKnobEvent,
      openRimRequest = model::openRimRequest,
      removeFollowUp = model::removeFollowUp,
    )
  }
  // Coach: the account's Setup, in place of the list. Closing never ends a conversation.
  var coachOpen by rememberSaveable { mutableStateOf(false) }
  // Overview, on a tablet: beside the list, until a taf is picked.
  var overviewOpen by rememberSaveable { mutableStateOf(false) }
  // The calendar of the tafs' scheduled work (kiff/tafs#534): from the Overview on a tablet, from the home's header on a phone.
  var calendarOpen by rememberSaveable { mutableStateOf(false) }
  // The three cards (docs/onboarding.md, off): once after the first sign-in on this device, and again from How tafs works.
  val cardsPrefs = androidx.compose.ui.platform.LocalContext.current.getSharedPreferences(ONBOARDING_FILE, android.content.Context.MODE_PRIVATE)
  var howItWorksOpen by rememberSaveable { mutableStateOf(false) }
  var cardsOpen by rememberSaveable {
    mutableStateOf(
      // The cards follow the celebration once per device, after the first sign-in here (docs/onboarding.md).
      if (state.mode == Mode.kiff && !cardsPrefs.getBoolean(bot.tafs.app.model.CARDS_SEEN_KEY, false))
        bot.tafs.app.model.OnboardingPage.Tafs else null,
    )
  }
  // A mission's log, open over the tafs list (Missions v2.1): its label's mission, found again by id.
  var missionOpen by rememberSaveable { mutableStateOf<String?>(null) }
  // Another account (signed in from the sample, or switched): the Tafs tab opens on its list, nothing of the last one left open.
  val whose = accountShown(state)
  var shownAccount by rememberSaveable { mutableStateOf(whose) }
  LaunchedEffect(whose) {
    if (whose == shownAccount) return@LaunchedEffect
    shownAccount = whose
    openTaf = null; trialTaf = null; versionsTaf = null; haltTaf = null; overviewOpen = false; calendarOpen = false; coachOpen = false
  }
  // Coach drives the app (docs/drive.md): its chat minimizes into the Coach button while it drives, and opens again at the end
  // with what it did. Each screen the person would see is Coach's `screen_shown`.
  val driving by model.drive.state.collectAsState()
  LaunchedEffect(driving::class) {
    when (driving) {
      is bot.tafs.app.drive.DriveState.On -> coachOpen = false
      is bot.tafs.app.drive.DriveState.Over -> { tab = Tab.Tafs; trialTaf = null; coachOpen = true }
      bot.tafs.app.drive.DriveState.Off -> Unit
    }
  }
  val drivingActivity = androidx.compose.ui.platform.LocalContext.current as? MainActivity
  LaunchedEffect(openTaf, state.tafs) { drivingActivity?.drivenTaf = state.tafs.firstOrNull { it.id == openTaf }?.name }
  LaunchedEffect(tab, openTaf, coachOpen, showingSettings, overviewOpen, calendarOpen) { bot.tafs.app.drive.DriveSignals.emit("screen_shown") }
  val detailState = androidx.compose.runtime.saveable.rememberSaveableStateHolder()
  val coachVisibility = remember { androidx.compose.animation.core.MutableTransitionState(false) }
  LaunchedEffect(coachOpen) { coachVisibility.targetState = coachOpen }
  val recordActions = remember(model) {
    bot.tafs.app.views.RecordActions(
      loadHint = model::loadRecordHint,
      search = { q, more -> model.searchRecord(q, more) },
      openCase = model::openRecordCase,
      closeCase = model::closeRecordCase,
      export = model::exportReceipts,
    )
  }
  val actions = remember(model) {
    TafActions(
      voice = model.voice,
      runWatch = RunWatchActions(start = model::startRunWatch, frame = model::runWatchFrame),
      answer = { call, answer -> model.answer(call, answer) },
      togglePause = model::togglePause,
      revoke = model::revoke,
      loadMemory = model::loadMemory,
      forget = model::forget,
      loadChat = model::loadChat,
      lookAgain = model::lookAgain,
      loadVersions = model::loadVersions,
      sendChat = { text, tafId, withFiles, onNotSent -> model.sendChat(text, tafId, withFiles, onNotSent) },
      issuer = model.issuer,
      doors = doorActions,
      connections = ConnectionActions(disconnect = model::disconnect, disconnectUnused = model::disconnectUnused, reconnect = model::startReconnect, reconnectId = model::startReconnectId, replaceKey = model::openReplaceKey, siteSignIn = model::openSiteSignIn),
      stopChat = model::stopChat,
      connectAgain = model::startConnectAgain,
      retryUnsent = model::retryUnsent,
      retryFailed = model::retryFailed,
      editUnsent = model::editUnsent,
      deleteUnsent = model::deleteUnsent,
      resumeHalt = model::resumeHalt,
      files = FileActions(
        attach = model::attach, refuse = model::refuseFile, remove = model::removeFile, open = model::openFile,
        retry = model::retryFile, canRetry = model::canRetryFile,
      ),
      runNow = { model.runNow(it) },
      routeTaken = model::routeTaken,
      routeLeft = model::routeLeft,
      ranOut = model.ranOut,
      ranOutErrors = model.ranOutErrors,
      pressRanOut = model::pressRanOut,
      offline = model.offline,
      waiting = model.waiting,
      dontSend = model::dontSend,
      loadReport = model::loadReport,
      loadWork = model::loadWork,
      loadCardInForce = model::loadCardInForce,
      loadItems = model::loadItems,
      setDraft = model::setDraft,
      sendAgain = model::sendAgain,
      askCoachAbout = model::askCoachAbout,
      openPlan = { usageOnPlans = true; usageOpen = true },
      dismissPlanPrompt = model::dismissPlanPrompt,
      setPromise = model::setPromise,
      openRequest = model::openRequest,
      setPaused = model::setPaused,
      remove = model::removeTaf,
      removalWords = model::removalWords,
      report = model::reportAnswer,
      setResults = model::setResults,
      loadSetup = model::loadTafSetup,
      loadActivity = model::loadActivityPage,
      // Activity's record reads tafs cloud's sections; where it serves none yet (404), the case list is the record.
      loadSection = model::loadActivitySection,
      loadRuns = model::loadRunPage,
      loadAllMemory = model::loadAllMemory,
      answerCard = model::answerTafCard,
      coach = CoachActions(
        answer = model::answerCoach,
        agree = model::agreeCoach,
        approve = model::startApproval,
        openKeySheet = model::openCardKeySheet,
        cancelSignIn = { model.cancelConnecting() },
        reopenSignIn = { model.reopenSignIn() },
        signInAgain = model::startSignInAgain,
        improve = model::improveTaf,
        // A card's route, as tafs cloud names it (a proposed phone line's doors step): Coach closes only once it opened.
        openRoute = { if (model.open(it)) coachOpen = false },
        openTaf = { coachOpen = false; openTaf = it },
        // Coach's card naming the taf that does a job: that taf's own chat, with the words ready, and nothing sent.
        openTafChat = { cloudId, words -> model.openTafChatWith(cloudId, words)?.let { id -> coachOpen = false; openTaf = id; openOnChat = id } },
        openVersions = { coachOpen = false; openTaf = it; versionsTaf = it },
        loadProfileWords = { model.readProfileWords(it) },
        loadDraft = model::loadDraft,
        draftsChanged = model.draftsChanged,
        retryCards = model::retryCards,
        rereadThread = model::retryCards,
        loadKnob = model::loadKnob,
        readTafsFor = model::readTafsFor,
        tafsMissing = model.tafsMissing,
        readTafsAgain = model::readTafsAgain,
        knobUnread = model.knobUnread,
        confirmKnob = model::confirmKnobChange,
        approveEvent = model::approveKnobEvent,
        approveDrive = model::approveDrive,
        turnOnAlerts = { scope.launch { model.turnOnAlertsFromOffer() } },
        notNowAlerts = model::notNowAlertsOffer,
        openPlan = { coachOpen = false; usageOnPlans = true; usageOpen = true },
        doorDraft = model::doorDraft,
        approveDoorDraft = model::approveDoorDraft,
        endpoint = model::apiEndpoint,
      ),
    )
  }
  val briefActions = remember(model, state.mayUseCoach) {
    BriefActions(
      filter = model::filterBrief,
      answer = model::answerBrief,
      later = model::laterBrief,
      startNextMove = model::startNextMove,
      dismissNextMove = model::dismissNextMove,
      openNeedsYou = model::openNeedsYouFromBrief,
      close = model::closeBriefOpen,
      missionLog = model::missionLog,
      askCoach = if (state.mode == Mode.kiff && state.mayUseCoach) model::askCoachAboutMission else null,
      refresh = { model.refresh() },
    )
  }
  // A tapped alert goes where it said: a held call to Needs you, a request for tasks to Usage, a door's alert to its taf.
  LaunchedEffect(state.requestedOpen, state.tafs) {
    val open = state.requestedOpen ?: return@LaunchedEffect
    val cloudId = AlertPayload.tafOf(open)
    when {
      // A held call's alert opens Needs you's own list, over the brief when there is one; the brief's alert, the brief itself.
      // With no brief read yet, the list is kept as the tab's page, so a brief read after it never covers it.
      open == AlertPayload.NEEDS_YOU -> { tab = Tab.NeedsYou; showingSettings = false; if (state.brief != null) model.openNeedsYouFromBrief() else bellKept = bot.tafs.app.views.BellPage.NeedsYou }
      open == AlertPayload.BRIEF -> { tab = Tab.NeedsYou; showingSettings = false; model.closeBriefOpen(); bellKept = null }
      AlertPayload.opensUsage(open) -> { usageAt = AlertPayload.usageAt(open); usageOpen = true }
      cloudId != null -> {
        // The list may not be read yet: the taf opens once it's there, and an alert for a taf no longer listed opens the list.
        // By its id in tafs cloud (an alert's), or the phone's own (the watch's Open on phone for a taf's chat).
        val taf = state.tafs.firstOrNull { it.cloudId == cloudId } ?: state.tafs.firstOrNull { it.id == cloudId }
        if (taf == null && state.tafs.isEmpty()) return@LaunchedEffect
        tab = Tab.Tafs; showingSettings = false; coachOpen = false; openTaf = taf?.id
        // A door's knock: the taf's doors, in Setup's Starts when, where it's answered (Setup itself if that can't open).
        if (AlertPayload.opensDoor(open)) taf?.id?.let { id -> if (!model.open(AppRoute.TafSetupStartsWhen, mapOf("taf" to id))) openOnSetup = id }
        // Back to the chat that asked, after an approval on Needs you: the taf's page on its chat.
        if (AlertPayload.opensChat(open)) { openOnActivity = null; openOnChat = taf?.id }
      }
    }
    model.openRequestTaken()
  }
  // A screen asked for by its route (AppModel.open): the root opens its own; a taf's page goes to its section, and a sheet on
  // it opens itself and takes the request.
  var settingsFocus by rememberSaveable { mutableStateOf<AppRoute?>(null) }
  LaunchedEffect(state.requestedRoute) {
    val (route, values) = state.requestedRoute ?: return@LaunchedEffect
    val tafId = values["taf"]
    val toTaf = { tab = Tab.Tafs; showingSettings = false; coachOpen = false; trialTaf = null; calendarOpen = false; overviewOpen = false; openTaf = tafId }
    when (route) {
      AppRoute.Tafs -> { tab = Tab.Tafs; showingSettings = false; openTaf = null; trialTaf = null; calendarOpen = false; overviewOpen = false; coachOpen = false }
      AppRoute.NeedsYou -> { tab = Tab.NeedsYou; showingSettings = false }
      AppRoute.Record -> { tab = Tab.Record; showingSettings = false }
      AppRoute.Calendar -> { tab = Tab.Tafs; showingSettings = false; openTaf = null; trialTaf = null; coachOpen = false; overviewOpen = false; calendarOpen = true }
      AppRoute.Coach -> { tab = Tab.Tafs; showingSettings = false; trialTaf = null; coachOpen = true }
      AppRoute.HaltAll -> { haltTaf = null; haltOpen = true }
      AppRoute.Account -> showingSettings = true
      AppRoute.AccountPeople -> { showingSettings = false; showingPeople = true }
      AppRoute.AccountDevices -> { showingSettings = false; showingDevices = true }
      AppRoute.AccountApps -> { showingSettings = false; showingConnectApps = true }
      // Requests are a part of Plan & usage, for the account whose plan asks.
      AppRoute.AccountUsage, AppRoute.AccountUsageRequests -> { showingSettings = false; usageOpen = true }
      AppRoute.AccountAlerts, AppRoute.AccountTimeZone, AppRoute.AccountLanguage, AppRoute.AccountTheme, AppRoute.AccountVoice -> { settingsFocus = route; showingSettings = true }
      AppRoute.AccountDelete -> { showingSettings = false; deletingAccount = true }
      AppRoute.Taf, AppRoute.TafActivity, AppRoute.TafCard, AppRoute.TafSetup, AppRoute.TafSetupStartsWhen, AppRoute.TafSetupResultsGoTo,
      AppRoute.TafWorkflow, AppRoute.TafMemory, AppRoute.TafShare -> toTaf()
      AppRoute.TafSetupVersions -> { toTaf(); versionsTaf = tafId }
      AppRoute.TafHalt -> { toTaf(); haltTaf = tafId; haltOpen = true }
    }
    // A taf's page takes its own, unless the taf is gone by now.
    if (tafId == null || state.taf(tafId) == null) model.routeTaken()
  }
  // Back in the app, KIFF is read again: a hold made meanwhile shows, and a failed refresh's tries start over. The first
  // resume is the launch, which reads already.
  var resumedOnce by remember { mutableStateOf(false) }
  androidx.lifecycle.compose.LifecycleEventEffect(androidx.lifecycle.Lifecycle.Event.ON_RESUME) {
    if (resumedOnce) scope.launch { model.refresh() } else resumedOnce = true
  }
  // Back closes the open taf before it leaves the app.
  BackHandler(enabled = tab == Tab.Tafs && openTaf != null && !coachOpen) { openTaf = null }
  BackHandler(enabled = tab == Tab.Tafs && calendarOpen && openTaf == null && !coachOpen) { calendarOpen = false }
  BackHandler(enabled = tab == Tab.Tafs && missionOpen != null && openTaf == null && !coachOpen) { missionOpen = null }
  BackHandler(enabled = tab == Tab.Tafs && trialTaf != null) { trialTaf = null }
  BackHandler(enabled = tab == Tab.Tafs && coachOpen) { coachOpen = false }
  // Whether Coach is on screen, for the badge: its own chat waiting on the person isn't counted while it's open.
  LaunchedEffect(coachOpen) { model.coachShown(coachOpen) }
  // Coach asked for from another screen (a hold's "Change the limit in Coach mode"): it opens here, on the Tafs tab.
  // Home again after a checklist step's screen (the plan, an app, Coach, Needs you, Chrome, the computer, the watch): tafs cloud's
  // steps are read again, so a step done there is ticked at once, as Windows and Linux read them each time Home is shown. Only on the
  // way back to Home, and only while the checklist has a step to do.
  val homeShown = tab == Tab.Tafs && !(usageOpen || showingConnectApps || coachOpen || state.coachRequested || showingChromes ||
    showingDevices || showingSettings || galleryOpen)
  var homeWasLeft by remember { mutableStateOf(false) }
  LaunchedEffect(homeShown) {
    if (!homeShown) {
      homeWasLeft = true
    } else {
      val read = bot.tafs.app.views.readsReadyOnReturn(homeWasLeft, planAndReady.readySteps, planAndReady.readyHidden)
      homeWasLeft = false
      if (read) model.reloadReady()
    }
  }
  LaunchedEffect(state.coachRequested) {
    if (state.coachRequested) {
      tab = Tab.Tafs
      coachOpen = true
      model.coachOpened()
    }
  }

  // The keyboard pushes the screen up, and the tab bar leaves while it is up, as iOS's does.
  val keyboardUp = WindowInsets.ime.getBottom(LocalDensity.current) > 0
  // While Coach drives, the keyboard stays down: Coach types through the field itself, and an open keyboard could commit text
  // after a step ended, which would read as the person's (docs/drive.md, "Typing").
  val keyboard = androidx.compose.ui.platform.LocalSoftwareKeyboardController.current
  LaunchedEffect(keyboardUp, bot.tafs.app.drive.DriveInput.driving) { if (keyboardUp && bot.tafs.app.drive.DriveInput.driving) keyboard?.hide() }
  // A tablet, either way up, or a large phone on its side: the list and what's open side by side.
  val wide = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp >= WIDE_DP
  // The list beside what's open, folded away by the owner: kept across rotation.
  var listFolded by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf(false) }

  // The bar's two places that open rather than switch: Account (today's Settings) and Coach, for whoever may use it.
  val openAccount = { showingSettings = true }
  val openCoach: (() -> Unit)? = if (state.mayUseCoach) ({
    model.openCoachOn(if (tab == Tab.Tafs) openTaf else null); tab = Tab.Tafs; trialTaf = null; coachOpen = true
  }) else null
  // A tab tapped again goes back to its start, as a phone's tab bar does: Tafs, from a taf's screen, is the list again.
  val onTab: (Tab) -> Unit = { t ->
    if (tappedAgainGoesToStart(tab, t)) {
      openTaf = null; trialTaf = null; calendarOpen = false; overviewOpen = false; coachOpen = false
    }
    // Your brief's tab tapped again goes back to the brief from what an answer opened, and its page is chosen anew.
    if (tab == Tab.NeedsYou && t == Tab.NeedsYou) { model.closeBriefOpen(); bellKept = null }
    tab = t
  }
  val coachChats = remember(model) { CoachChatActions(
    newChat = model::newCoachChat, open = model::openCoachChat, load = model::loadCoachChats,
    loadArchived = model::loadArchivedCoachChats, archive = model::archiveCoachChat, unarchive = model::unarchiveCoachChat, delete = model::deleteCoachChat,
    giveTools = model::giveCoachTools, notNowTools = model::notNowCoachTools, draftCheck = model.coachDraftCheck,
  ) }
  // What's open beside a tablet's sidebar, highlighted in it.
  val beside = when {
    showingSettings || (filesShowing && filesFromAccount) -> Beside.Account
    usageOpen -> Beside.Usage
    showingConnectApps -> Beside.ConnectApps
    haltOpen && haltTaf == null -> Beside.HaltAll
    tab == Tab.NeedsYou -> Beside.NeedsYou
    tab == Tab.Record -> Beside.Record
    // Coach on a tablet is a panel over what stays open beside the sidebar, which keeps its highlight.
    (coachOpen && !wide) || trialTaf != null || missionOpen != null -> Beside.Other
    openTaf != null -> Beside.Taf(openTaf!!)
    calendarOpen -> Beside.Calendar
    removingBeside != null -> Beside.Taf(removingBeside!!)
    else -> Beside.Overview
  }
  // What the sidebar opened beside it, closed when it opens something else: one screen beside it at a time, as the iPad's.
  fun closeBeside() { showingSettings = false; usageOpen = false; usageOnPlans = false; showingConnectApps = false; if (haltTaf == null) haltOpen = false; files.close() }
  // From a file to the chat it came from: its taf, by tafs cloud's id, on its page.
  val filesSeeInChat: (bot.tafs.app.files.KeptFile) -> Unit = { f ->
    state.tafs.firstOrNull { it.cloudId != null && it.cloudId == f.tafId }?.let { taf ->
      files.close(); filesFromAccount = false; closeBeside(); tab = Tab.Tafs; coachOpen = false; trialTaf = null; openTaf = taf.id
    }
  }
  // A taf opened from the sidebar: on the Tafs tab, with nothing else over it.
  val openFromSidebar: (String) -> Unit = { id ->
    closeBeside(); tab = Tab.Tafs; coachOpen = false; trialTaf = null; overviewOpen = false; calendarOpen = false; missionOpen = null; openTaf = id
  }
  // Files reaches Account, a taf's page and a taf's chat through LocalFiles: null, and nothing of it drawn, with its switch off.
  // The watch's days reach Coach's earlier conversations the same way, through LocalWatchDays.
  // A taf's run result cards reach its chat through LocalChatResults, and the phone's own voice reads them through LocalReadAloud.
  val chatResults by model.chatResults.collectAsState()
  // A taf's items reach its Activity through LocalTafItems.
  val tafItems by model.tafItems.collectAsState()
  val cardsInForce by model.cardsInForce.collectAsState()
  val dataExport by model.dataExport.collectAsState()
  val refusals by model.refusals.collectAsState()
  val phoneLines by model.phoneLines.collectAsState()
  val reconnects by model.reconnects.collectAsState()
  val repliesWaiting by model.repliesWaiting.collectAsState()
  val asks by model.asks.collectAsState()
  val askFrames by model.askFrames.collectAsState()
  val askUnchecked by model.askUnchecked.collectAsState()
  val askWhy by model.askWhy.collectAsState()
  val askError by model.askError.collectAsState()
  val askOutcome by model.askOutcome.collectAsState()
  val asksUnread by model.asksUnread.collectAsState()
  val readAloud = bot.tafs.app.views.rememberReadAloud(bot.tafs.app.model.Res.locale)
  androidx.compose.runtime.CompositionLocalProvider(
    bot.tafs.app.views.LocalFiles provides files, bot.tafs.app.views.LocalWatchDays provides watchDays,
    bot.tafs.app.views.LocalChatResults provides chatResults, bot.tafs.app.views.LocalReadAloud provides readAloud,
    bot.tafs.app.views.LocalTafItems provides tafItems,
    bot.tafs.app.views.LocalCardsInForce provides cardsInForce,
    bot.tafs.app.views.LocalItemPicture provides { src: String -> model.itemPicture(src) },
  ) {
  Box(Modifier.fillMaxSize()) {
  Row(Modifier.fillMaxSize().background(Theme.background).imePadding()) {
    // Landscape and tablets: one sidebar for the whole app, as the iPad's (docs/android-app.md, Tablets); folded away, the
    // handle that brings it back.
    if (wide) {
      if (!listFolded) {
        TabletSidebar(
          state, beside,
          onOverview = { closeBeside(); tab = Tab.Tafs; coachOpen = false; trialTaf = null; openTaf = null; calendarOpen = false; missionOpen = null; removingBeside = null; overviewOpen = true },
          onNeedsYou = { closeBeside(); onTab(Tab.NeedsYou) },
          onRecord = { closeBeside(); onTab(Tab.Record) },
          onCalendar = if (state.mode == Mode.kiff && state.tafs.isNotEmpty()) ({
            closeBeside(); tab = Tab.Tafs; coachOpen = false; trialTaf = null; openTaf = null; missionOpen = null; removingBeside = null; calendarOpen = true
          }) else null,
          onUsage = if (state.mode == Mode.kiff) ({ closeBeside(); usageOpen = true }) else null,
          onConnectApps = if (state.mode == Mode.kiff) ({ closeBeside(); showingConnectApps = true }) else null,
          onHaltAll = { closeBeside(); haltTaf = null; haltOpen = true },
          onOpenTaf = openFromSidebar,
          onFinishSetup = if (state.mode == Mode.kiff) ({ f -> scope.launch { model.finishSetup(f) } }) else null,
          onDiscardSetup = if (state.mode == Mode.kiff) ({ agent -> scope.launch { model.discardSetup(agent) } }) else null,
          onExplore = if (state.mode == Mode.kiff && state.gallery != null) ({ galleryBrowsing = true; galleryOpen = true }) else null,
          // A new taf: every job a taf can take where tafs cloud sends the gallery, else Coach, empty. The sample has none.
          onNewTaf = if (state.mode == Mode.kiff && state.mayUseCoach) ({
            if (state.gallery != null) { galleryBrowsing = false; galleryOpen = true } else model.openCoachEmpty()
          }) else null,
          onPlayNext = if (state.mode == Mode.sample) ({ scope.launch { model.playNextDemoActions() } }) else null,
          onCoach = openCoach,
          onAccount = { closeBeside(); openAccount() },
          onFold = { listFolded = true },
        )
      } else {
        FoldHandle(folded = true) { listFolded = false }
      }
      Box(Modifier.width(1.dp).fillMaxHeight().background(Theme.line))
    }
  Column(Modifier.weight(1f).fillMaxHeight()) {
    Box(Modifier.weight(1f)) {
      when (tab) {
        Tab.Tafs -> {
          val trying = trialTaf
          val home: @Composable () -> Unit = {
            HomeView(
              state,
              onNeedsYou = { tab = Tab.NeedsYou },
              askWaiting = if (state.mode == Mode.kiff) asks.firstOrNull()?.let { bot.tafs.app.views.askComputer(it) }?.takeIf { it.isNotBlank() } else null,
              // The sample plays its next round; signed in, KIFF is read again.
              onPlayNext = { if (state.mode == Mode.sample) model.playNextDemoActions() else model.refresh() },
              onOpenTaf = { coachOpen = false; trialTaf = null; overviewOpen = false; calendarOpen = false; openTaf = it },
              onCalendar = if (state.mode == Mode.kiff && state.tafs.isNotEmpty() && !wide) ({ coachOpen = false; trialTaf = null; calendarOpen = true }) else null,
              onHaltAll = { haltTaf = null; haltOpen = true },
              // A halted taf's chip: the account's Halt when the account is halted (that's what resumes it), else the taf's.
              onHalted = { id -> haltTaf = if (!state.haltOf(null).running) null else id; haltOpen = true },
              onUsage = { usageOpen = true },
              onRecipe = { recipeOpen = it.id },
              onNewTaf = if (state.mode == Mode.kiff && state.gallery != null) ({ galleryBrowsing = false; galleryOpen = true }) else null,
              onExplore = if (state.mode == Mode.kiff && state.gallery != null) ({ galleryBrowsing = true; galleryOpen = true }) else null,
              onOwnWords = if (state.mode == Mode.kiff) model::openCoachEmpty else null,
              onFirstTaf = if (state.mode == Mode.kiff) model::handFirstTafToCoach else null,
              onMissionLog = if (state.mode == Mode.kiff) ({ m -> coachOpen = false; trialTaf = null; missionOpen = m.id }) else null,
              onFinishSetup = if (state.mode == Mode.kiff) ({ f -> scope.launch { model.finishSetup(f) } }) else null,
              onDiscardSetup = if (state.mode == Mode.kiff) ({ agent -> scope.launch { model.discardSetup(agent) } }) else null,
              onHowItWorks = if (state.mode == Mode.kiff) ({ howItWorksOpen = true }) else null,
              ready = planAndReady.readySteps?.takeIf { bot.tafs.app.views.showsReady(it, planAndReady.readyHidden) },
              onReadyStep = { step ->
                when (step) {
                  "plan" -> { usageOnPlans = true; usageOpen = true }
                  // Android asks once; the alerts screen says why first, unless notifications are already allowed. Then no screen
                  // shows, so the step works in place and the phone says "Alerts are on." once tafs cloud's steps are read again.
                  "alerts" -> if (model.alertsEnabledNow()) scope.launch { model.turnOnAlertsFromReady() } else alertsIntroOpen = true
                  "app" -> showingConnectApps = true
                  "job" -> model.openCoachEmpty()
                  "card" -> tab = Tab.NeedsYou
                  "chrome" -> showingChromes = true
                  "computer" -> showingDevices = true
                  "watch" -> showingSettings = true
                }
              },
              onReadyHide = model::hideReady,
              readyWorking = if (state.turningOnAlerts) "alerts" else null,
            )
          }
          // A running-list row opens on the taf's Activity: the case there, or the run's own steps over it. A run waiting on
          // the person opens Needs you, where its answer is.
          val handling = bot.tafs.app.views.LocalHandling.current
          val handlingHere = handling.copy(
            openCase = { t, c -> openOnActivity = t; handling.openCase(t, c) },
            openRun = { t, r -> openOnActivity = t; handling.openRun(t, r) },
            openNeedsYou = { _, _ -> onTab(Tab.NeedsYou) },
          )
          val detail: @Composable (String) -> Unit = { id ->
            detailState.SaveableStateProvider(id) { androidx.compose.runtime.CompositionLocalProvider(bot.tafs.app.views.LocalHandling provides handlingHere) { TafDetailView(
              id, state, actions, onBack = { openTaf = null },
              onHalt = { haltTaf = it; haltOpen = true },
              // A taf's Usage row opens its own credits this period: its runs, over its page.
              onUsage = { id -> state.taf(id)?.cloudId?.let { cloudId -> scope.launch { model.openTafCredits(cloudId) } } },
              onVersions = { versionsTaf = it },
              people = people,
              onConnectApps = { showingConnectApps = true },
              showBack = !wide,
              openActivity = openOnActivity == id,
              onActivityOpened = { if (openOnActivity == id) openOnActivity = null },
              openSetup = openOnSetup == id,
              onSetupOpened = { if (openOnSetup == id) openOnSetup = null },
              openChat = openOnChat == id,
              onChatOpened = { if (openOnChat == id) openOnChat = null },
              onRemoving = { if (openTaf == null) removingBeside = it },
            ) } }
          }
          val calendar: @Composable (Boolean) -> Unit = { phone ->
            CalendarView(
              state, onShow = model::showCalendar, load = model::loadCalendar, tafIdForCloud = model::tafIdForCloud,
              onOpenTaf = { calendarOpen = false; overviewOpen = false; openTaf = it },
              onBack = if (phone) ({ calendarOpen = false }) else null,
            )
          }
          val open: (@Composable () -> Unit)? = when {
            // Files on a tablet: beside the sidebar, over what was open there (a phone has it as a sheet, below).
            wide && filesShowing -> ({ bot.tafs.app.views.FilesPane(files, onClose = { files.close(); if (filesFromAccount) showingSettings = true; filesFromAccount = false }, seeInChat = filesSeeInChat) })
            trying != null -> ({ TrialScreen(trying, state, versionActions, actions, onBack = { trialTaf = null }) })
            calendarOpen && openTaf == null && !coachOpen && !wide -> ({ calendar(true) })
            missionOpen != null && openTaf == null && !coachOpen -> state.labels.firstNotNullOfOrNull { it.mission?.takeIf { m -> m.id == missionOpen } }?.let { m ->
              ({ bot.tafs.app.views.MissionLogView(m, load = model::missionLog, onBack = { missionOpen = null }, askCoach = if (state.mayUseCoach) model::askCoachAboutMission else null) })
            }
            // On a tablet, Coach is its own panel over the whole app (CoachPanel, below), not part of what's beside the sidebar.
            openTaf != null || (!wide && (coachOpen || coachVisibility.currentState || !coachVisibility.isIdle)) -> ({
              Box(Modifier.fillMaxSize()) {
                openTaf?.let { detail(it) }
                // From the end edge, as a pushed screen comes: the left, in right to left.
                val rtl = androidx.compose.ui.platform.LocalLayoutDirection.current == androidx.compose.ui.unit.LayoutDirection.Rtl
                if (!wide) androidx.compose.animation.AnimatedVisibility(
                  visibleState = coachVisibility,
                  enter = androidx.compose.animation.slideInHorizontally { bot.tafs.app.design.Directions.offEndX(it, rtl) },
                  exit = androidx.compose.animation.slideOutHorizontally { bot.tafs.app.design.Directions.offEndX(it, rtl) },
                ) {
                  Box(Modifier.fillMaxSize().background(Theme.background)) {
                    CoachScreen(state, actions, loadCoach = model::loadCoach, onBack = { coachOpen = false }, chats = coachChats, talksFirst = model.coachTalksFirst.collectAsState().value)
                  }
                }
              }
            })
            else -> null
          }
          if (wide) {
            // A tablet (as the iPad's HomeSplitView): what the sidebar chose, beside it. It opens on the Overview, today across the
            // tafs, as the iPad's whole-app sidebar does; with no taf yet, Home's jobs and its line (docs/android-app.md, Tablets).
            Box(Modifier.fillMaxSize()) {
              when {
                open != null -> open()
                calendarOpen -> calendar(false)
                removingBeside != null -> detail(removingBeside!!)
                state.tafs.isNotEmpty() -> OverviewView(
                  state, loadReport = model::loadReport, onOpenCalendar = null,
                  onMissionLog = if (state.mode == Mode.kiff) ({ m -> coachOpen = false; trialTaf = null; missionOpen = m.id }) else null,
                  onNeedsYou = { onTab(Tab.NeedsYou) },
                  people = people,
                ) { overviewOpen = false; openTaf = it }
                else -> home()
              }
            }
          } else {
            (open ?: home)()
          }
        }
        // "Your brief" in Needs you's place once tafs cloud sends one (Missions design v2.1); Needs you, as today, otherwise.
        // Approved on Needs you: back to the chat that asked (back = true), once tafs cloud names it.
        // A computer's open asks stand first on the tab whatever it shows, the brief or Needs you, drawn once above it.
        Tab.NeedsYou -> bot.tafs.app.views.ComputerAsks(
          state, asks, model::askAct, askFrame = { askFrames[it.id] }, askUnchecked = { it.id in askUnchecked }, askWhy = { askWhy[it.id] }, askError = askError, askOutcome = askOutcome,
          // A computer's ask: Approve sends its stored request behind the fingerprint; Decline is signed too.
          onAsk = if (state.mode == Mode.kiff) ({ ask, approve, reason -> scope.launch { if (approve) model.approveAsk(ask, reason) else model.declineAsk(ask, reason) } }) else null,
          // "This wasn't me" on an ask from a computer no phone paired: the decline that signs it out, signed too.
          onNotMe = if (state.mode == Mode.kiff) ({ ask -> scope.launch { model.declineAsk(ask, Words.Approval.Unpaired.notMe, notMe = true) } }) else null,
          // A read of the asks that failed is said, with Try again: never drawn as nothing asked.
          asksUnread = asksUnread, onRetryAsks = { scope.launch { model.loadAsks() } },
        ) { first -> BriefTab(state, briefActions, onAnswerHold = { call, answer -> model.answer(call, answer, back = true) }, first = first, briefRead = briefRead || state.mode != Mode.kiff, kept = bellKept, onKept = { bellKept = it }) {
          NeedsYouView(state, onAnswer = { call, answer -> model.answer(call, answer, back = true) }, onRefresh = { model.refresh() }, heldUnread = heldUnread, onAnswerUnsure = { call, happened -> model.answerDidThisHappen(call, happened) }, onCheckUnsure = { model.checkDidThisHappen(it) }, onOpenCoach = if (state.mode == Mode.kiff && state.mayUseCoach) ({ w -> scope.launch { model.openWaitingCoach(w) } }) else null, onSetAside = if (state.mode == Mode.kiff) model::startSetAsideCoach else null,
            // A taf with knocks opens on Activity, where they're answered, as a knock's alert opens it.
            onOpenKnocks = if (state.mode == Mode.kiff) ({ id -> tab = Tab.Tafs; showingSettings = false; coachOpen = false; openTaf = id; if (!model.open(AppRoute.TafSetupStartsWhen, mapOf("taf" to id))) openOnSetup = id }) else null,
            onSetAsideReply = if (state.mode == Mode.kiff) ({ id -> scope.launch { model.setAsideHeldReply(id) } }) else null,
            setAsideErrors = setAsideErrors,
            onYourTurn = if (state.mode == Mode.kiff) ({ turn, open -> scope.launch { if (open) model.openYourTurn(turn) else model.declineYourTurn(turn) } }) else null,
            // A cloud browser sign-in that needs the owner: planque's live view to sign in again, Later, or Skip this run.
            onSignIn = if (state.mode == Mode.kiff) ({ item, answer ->
              scope.launch {
                when (answer) {
                  bot.tafs.app.views.SignInAnswer.SignIn -> model.openSiteSignIn(item.grant)
                  bot.tafs.app.views.SignInAnswer.Later -> model.signInLater(item)
                  bot.tafs.app.views.SignInAnswer.Skip -> model.skipHeldRun(item)
                }
              }
            }) else null,
            // Closed on its Card: Coach opens with tafs cloud's ask written in, for the owner to send; the owner signs the change there.
            refusals = refusals,
            phoneLines = phoneLines,
            onOpenRoute = { model.open(it) },
            reconnects = reconnects,
            onSignInAgain = if (state.mode == Mode.kiff) ({ item -> model.signInAgainOnConnectApps(item.entry, item.taf?.id, item.grant) }) else null,
            // A taf's question: the row opens the taf on its chat, where the question waits and a reply typed answers it.
            repliesWaiting = repliesWaiting,
            first = first,
            // What waits, in tafs cloud's one order (needs_you_order).
            order = needsYouOrder,
            onReplyWaiting = if (state.mode == Mode.kiff) ({ item ->
              state.tafs.firstOrNull { it.cloudId == item.taf.id }?.let { taf ->
                tab = Tab.Tafs; showingSettings = false; coachOpen = false; trialTaf = null; calendarOpen = false; overviewOpen = false
                openOnActivity = null; openOnChat = taf.id; openTaf = taf.id
              }
            }) else null,
            onRefusal = if (state.mode == Mode.kiff && state.mayUseCoach) ({ item -> model.askCoachAbout(item.ask.taf, item.ask.message) }) else null)
        } }
        Tab.Record -> RecordView(
          state,
          record = recordActions,
          tafActions = actions,
          onConnectApps = { showingConnectApps = true },
        )
      }
      // Back in the chat that asked after an approval: "{n} more need you" at its top, once. A tap opens Needs you.
      val more = model.moreNeedYou.collectAsState().value
      if (more != null && tab == Tab.Tafs && (openTaf != null || coachOpen)) {
        bot.tafs.app.views.MoreNeedYouPill(
          more,
          onOpen = { model.moreNeedYouSeen(); coachOpen = false; tab = Tab.NeedsYou; showingSettings = false },
          modifier = Modifier.align(Alignment.TopCenter).padding(top = 8.dp),
        )
      }
    }
    // The pill goes when its chat closes.
    LaunchedEffect(openTaf, coachOpen) { if (openTaf == null && !coachOpen) model.moreNeedYouSeen() }
    androidx.compose.runtime.CompositionLocalProvider(bot.tafs.app.drive.LocalSheetBeside provides (wide)) {
    if (showingSettings) {
      SettingsSheet(
        state,
        onSignIn = { showingSettings = false; onSignIn() },
        onSignOut = { model.signOutAtKiff() },
        onSignInAgain = { model.signOutAtKiff() },
        messagesWaiting = model.waiting.collectAsState().value.isNotEmpty(),
        onUsage = { usageOpen = true },
        onTurnOnAlerts = { scope.launch { model.turnOnAlerts() } },
        onAlertSound = model::setAlertSound,
        onToggleAlerts = { on -> scope.launch { if (on) { model.turnOnAlerts(); model.loadPhoneAlerts() } else model.turnOffAlerts() } },
        onAlertKind = { kind, on -> scope.launch { model.setAlertKind(kind, on) } },
        onLoadAlerts = { scope.launch { model.loadPhoneAlerts() } },
        onLoadTimeZones = { query -> scope.launch { model.loadTimeZones(query) } },
        onPickTimeZone = { zone -> scope.launch { model.setAccountTimeZone(zone) } },
        onLoadSuggestions = { scope.launch { model.loadSuggestions() } },
        onShowSuggestions = { show -> scope.launch { model.setSuggestions(show) } },
        onLoadAIConsent = { scope.launch { model.loadAIConsent() } },
        onAllowAI = { scope.launch { model.allowAI() } },
        onWithdrawAI = { scope.launch { model.withdrawAI() } },
        voice = model.voice,
        onOpenAlertTaf = { cloudId ->
          state.tafs.firstOrNull { it.cloudId == cloudId }?.let {
            showingSettings = false; tab = Tab.Tafs; coachOpen = false; openTaf = it.id
          }
        },
        onDevices = { showingSettings = false; showingDevices = true },
        onConnectApps = { showingSettings = false; showingConnectApps = true },
        onPeople = { showingSettings = false; showingPeople = true },
        onUseDeviceZone = { scope.launch { model.useThisDevicesTimeZone() } },
        onDeleteAccount = { showingSettings = false; deletingAccount = true },
        onExport = model::exportChats,
        dataExport = dataExport,
        onReadDataExport = model::readDataExport,
        onStartDataExport = model::startDataExport,
        account = { model.accountTurn },
        onClose = { showingSettings = false },
        focus = settingsFocus,
        onFocused = { settingsFocus = null },
        onFiles = { showingSettings = false; filesFromAccount = true; files.show() },
        onChromes = { showingSettings = false; showingChromes = true },
        onBrand = { showingSettings = false; showingBrand = true },
        onLoadBrand = { scope.launch { model.loadBrand() } },
        onLoadChromes = { scope.launch { model.refreshChromes() } },
        onLoadCodeSignIn = { scope.launch { model.loadCodeSignIn() } },
        onCodeSignInOff = { scope.launch { model.turnCodeSignInOff() } },
        codeSignInPage = model.codeSignInPage,
      )
    }
    }
    if (showingPeople) PeopleGroupsSheet(state, people, onClose = { showingPeople = false })
    if (!wide && filesShowing) {
      bot.tafs.app.views.FilesSheet(files, onClose = { files.close(); if (filesFromAccount) showingSettings = true; filesFromAccount = false }, seeInChat = filesSeeInChat)
    }
    if (showingBrand) {
      bot.tafs.app.views.BrandSheet(
        state.brand, canManage = state.canManageCards, load = { model.loadBrand() }, check = model::checkBrand, upload = model::uploadBrandLogo,
        logo = model::brandLogo, sign = model::signBrand, onClose = { showingBrand = false; showingSettings = true }, preview = model::previewBrand,
      )
    }
    if (alertsIntroOpen) {
      bot.tafs.app.views.AlertsIntroSheet(
        busy = state.turningOnAlerts,
        onTurnOn = { alertsIntroOpen = false; scope.launch { model.turnOnAlerts() } },
        onNotNow = { alertsIntroOpen = false },
      )
    }
    if (showingChromes) {
      bot.tafs.app.views.ChromesSheet(
        // The connections are read too: a re-pairing shows which of them move (docs/chrome.md "Your Chrome" 1).
        state, refresh = { model.refreshChromes(); model.refreshConnections() }, open = model::openChromePairing, step = model::chromePairingStep,
        confirm = model::confirmChrome, moves = model::chromeMoves, remove = model::removeChrome, onClose = { showingChromes = false; showingSettings = true },
        // Pairing by QR: Google's scanner, as for a computer's QR, so the app asks for no camera permission.
        claimQr = model::claimChromeQr, cancelQr = model::cancelChromeQr, abandonQr = model::abandonChromeQr,
        scan = drivingActivity?.let { activity -> { bot.tafs.app.app.scanPairingQr(activity) } },
      )
    }
    if (showingDevices) {
      DevicesSheet(
        state, refresh = { model.refreshDevices(); model.refreshPasskeys() }, remove = model::removeDevice, onClose = { model.clearPairLine(); showingDevices = false; showingSettings = true },
        // Adding a device gives it approval authority: offered only on a KIFF account. The scan and what follows run in the model.
        addDevice = drivingActivity?.takeIf { state.mode == bot.tafs.app.app.Mode.kiff }?.let { activity ->
          { model.addDevice { bot.tafs.app.app.scanPairingQr(activity) } }
        },
        confirmPair = model::confirmPairing,
        cancelPair = model::cancelPairing,
        // A passkey on this phone, made by Android's Credential Manager and registered by the approval key: KIFF accounts only.
        addPasskey = drivingActivity?.takeIf { state.mode == bot.tafs.app.app.Mode.kiff }?.let { activity ->
          { scope.launch { model.addPasskey(android.os.Build.MODEL) { json -> bot.tafs.app.app.makePasskey(activity, json) } } }
        },
        removePasskey = model::removePasskey,
        // Only where it can run, as Add a device: a KIFF account, and a session holding this phone's key. Elsewhere, no button.
        liftAskPause = model::liftAskPause.takeIf { state.mode == bot.tafs.app.app.Mode.kiff && state.sessionHasKey },
      )
    }
    androidx.compose.runtime.CompositionLocalProvider(bot.tafs.app.drive.LocalSheetBeside provides (wide)) {
    // However Connect apps closes, a Sign in again still waiting for its list ends with it.
    LaunchedEffect(showingConnectApps) { if (!showingConnectApps) model.endConnectAppsSignIn() }
    if (showingConnectApps) {
      // Connect is for whoever manages the account's Cards; anyone else sees what's connected.
      bot.tafs.app.views.ConnectAppsSheet(
        state, load = model::loadConnectApps, loadMore = model::loadMoreConnectApps,
        onReadConnections = model::refreshConnections,
        onConnect = if (state.canManageCards) ({ app, taf, login -> scope.launch { model.startConnectApp(app, taf, login) } }) else null,
        // A new conversation: asking Coach from Connect apps is a new job, never the last chat (an audit found it reopening one
        // that ended).
        onAskCoach = { app -> showingConnectApps = false; model.askCoachToConnect(app?.displayName); coachOpen = true },
        onClose = { showingConnectApps = false; model.closeListApproval() },
        // The taf it's signed in for, by its grant: that taf's Coach chooses its actions.
        onChooseActions = { app ->
          showingConnectApps = false
          state.grants.firstOrNull { it.id == app.grant }?.request?.agent?.let(model::improveInCoach) ?: run { coachOpen = true }
        },
        // One connection disconnected (the fingerprint asked first), then the list read again with the account's connections.
        onDisconnect = if (state.canManageCards) ({ id -> scope.launch { if (model.disconnect(id)) model.loadConnectApps(null) } }) else null,
        // Removed tafs' connections, cleared at once (one fingerprint), then the list read again.
        onClearRemoved = if (state.canManageCards) ({ ids -> scope.launch { model.clearRemovedConnections(ids); model.loadConnectApps(null) } }) else null,
        // Gap 13: a new key on the key sheet over the list, or a sign-in again, each behind the fingerprint.
        onReplaceKey = if (state.canManageCards) model::openReplaceKey else null,
        // A saved sign-in in the cloud browser that needs the owner: planque's live sign-in view for it.
        onSiteSignIn = if (state.mode == Mode.kiff) ({ grant -> scope.launch { model.openSiteSignIn(grant) } }) else null,
        onSignInAgain = if (state.canManageCards) model::startReconnect else null,
        // A connection that reaches only picked files: which files, changed behind two fingerprints with planque's page between.
        onChangePicked = if (state.canManageCards) model::changePicked else null,
        pickedFiles = model.pickedFiles.collectAsState().value,
        // "Your Chrome" 2: planque's action moves a connection to another paired Chrome, behind the fingerprint.
        onUseAnotherChrome = if (state.canManageCards) ({ g, c -> model.switchChrome(g, c) }) else null,
        onConnectedNow = { grant -> model.dismissConnectedNow(); showingConnectApps = false; model.improveInCoach(grant.request.agent) },
        dismissConnectedNow = model::dismissConnectedNow,
        // No Chrome paired: Account › Chrome, to pair one.
        onPairChrome = { showingConnectApps = false; showingChromes = true },
        // A Sign in again that named an app and not which of its connections: that app's connections open, signed-out ones first.
        connectionsToOpen = model.connectionsToOpen.collectAsState().value,
        onConnectionsOpened = model::connectionsOpened,
      )
    }
    }
    // Its approval, over Connect apps' list, or a new key over a taf's own connection (gap 13): KIFF's words, the signature,
    // then the vendor's page or planque's one read with the key.
    state.listApproval?.let { grantId ->
      bot.tafs.app.views.ConnectApprovalSheet(
        state, state.grants.firstOrNull { it.id == grantId },
        loadWords = { model.readProfileWords(it) },
        onApprove = { grant -> model.startListApproval(grant.id, grant.digest) },
        onClose = model::closeListApproval,
        needsKey = state.listApprovalNeedsKey,
        onGiveKey = { grant, key -> model.startGiveKey(grant.id, grant.digest, key) },
        loadSecure = model::loadSecureSheet,
        onDisconnect = model::disconnectFromReceipt,
        onReopen = model::reopenSignIn,
        onRetry = model::retryListApproval,
      )
    }
    // Your data and the AI: after sign-in until answered, and when tafs cloud refuses a model turn for it (docs/accounts.md).
    // Never under the celebration of a sign-in inside the app: it opens once that's gone, in order (K5, 21 Nov).
    // A yes tafs cloud still counts, at an earlier version, shows what's new once, the same way.
    state.aiConsent?.takeIf { !celebrating && state.aiConsentAsked && ((!it.given && it.drawable) || it.upgradeDrawable) }?.let { consent ->
      bot.tafs.app.views.AIConsentSheet(
        consent, busy = state.aiConsentBusy, error = state.aiConsentError,
        onAllow = { scope.launch { model.allowAI() } }, onNotNow = model::notNowAI,
      )
    }
    // "Allow this from now on", over whatever screen the held call was on.
    state.allow?.let { open ->
      bot.tafs.app.views.AllowSheet(
        open,
        bot.tafs.app.views.AllowActions(round = model::roundAllow, sendHeld = model::setAllowSendHeld, confirm = model::startConfirmAllow, close = model::closeAllow),
      )
    }
    // A browser connection's live sign-in view, as planque serves it.
    state.siteSignIn?.let { view -> bot.tafs.app.views.SiteSignInScreen(view, onClose = model::closeSiteSignIn) }
    // A request from the dial's rim or Activity, step by step.
    state.openRequest?.let { (tafId, detail) ->
      // "Try the reply now" is the door reply's; a place of the taf's own goes again from its work.
      val canSend = state.manages(tafId) && detail.deliveries.any { it.sendAgain && it.place == "door_reply" }
      bot.tafs.app.views.RequestSheet(
        detail,
        sending = detail.id in state.sendingAgain,
        onTryReply = if (canSend) ({ scope.launch { model.sendAgain(tafId, detail.id); model.openRequest(tafId, detail.id) } }) else null,
        onAskCoach = if (state.mayAskCoachAbout(tafId)) ({ model.closeRequest(); model.improveInCoach(tafId) }) else null,
        onClose = model::closeRequest,
      )
    }
    if (deletingAccount) {
      DeleteAccountSheet(
        state, delete = model::deleteAccount, clearError = model::clearDeleteAccountError, onClose = { deletingAccount = false },
        yourCopy = if (state.mode == Mode.kiff) {
          { bot.tafs.app.views.YourCopyFirst(dataExport, model::readDataExport, model::startDataExport, model::exportChats, account = { model.accountTurn }) }
        } else null,
      )
    }
    // Halt all beside a tablet's sidebar, as the iPad's; a taf's own Halt stays a sheet over its page.
    androidx.compose.runtime.CompositionLocalProvider(bot.tafs.app.drive.LocalSheetBeside provides (wide && haltTaf == null)) {
      if (haltOpen) HaltSheet(haltTaf, state, account, model.haltWords.collectAsState().value, onClose = { haltOpen = false })
    }
    versionsTaf?.let { taf ->
      VersionsSheet(taf, state, versionActions, onOpenTrial = { versionsTaf = null; trialTaf = taf; tab = Tab.Tafs; openTaf = taf }, onClose = { versionsTaf = null })
    }
    if (galleryOpen) state.gallery?.let { gallery ->
      bot.tafs.app.views.GallerySheet(
        gallery, canUseCoach = state.mayUseCoach,
        onOpen = { recipeOpen = it.id },
        onOwnWords = { galleryOpen = false; model.openCoachEmpty() },
        onClose = { galleryOpen = false; galleryBrowsing = false },
        browsing = galleryBrowsing,
      )
    }
    recipeOpen?.let { id ->
      // From Home with no taf, the gallery, or the strip: the same sheet, with tafs cloud's words for it.
      val recipes = state.recipes
      val recipe = recipes?.recipes?.firstOrNull { it.id == id } ?: state.gallery?.recipes?.firstOrNull { it.id == id }
      val labels = recipes?.labels ?: state.gallery?.labels
      // A recipe no longer listed (the account has a taf now, or the list was read again) shows no sheet.
      if (recipe != null && labels != null) {
        bot.tafs.app.views.RecipeSheet(
          recipe, labels, canHand = state.mayUseCoach,
          onHand = { recipeOpen = null; galleryOpen = false; galleryBrowsing = false; model.handRecipeToCoach(recipe) },
          onClose = { recipeOpen = null },
          tryWords = if (galleryOpen && galleryBrowsing) bot.tafs.app.model.HomeWords.tryIt(state.gallery) else null,
          sampleLabel = bot.tafs.app.model.HomeWords.sampleLabel(state.gallery),
          galleryWords = state.gallery?.words,
        )
      }
    }
    androidx.compose.runtime.CompositionLocalProvider(bot.tafs.app.drive.LocalSheetBeside provides wide) {
      freshAsk?.let { ask -> bot.tafs.app.views.FreshSignInSheet(ask.moves) { yes -> model.answerFreshAsk(yes) } }
      landedAsk?.let { ask -> bot.tafs.app.views.LandedAccountSheet(ask.grant.vendor, ask.view) { yes -> model.answerLandedAsk(yes) } }
      if (usageOpen) UsageSheet(state, account, planAndReady = planAndReady, confirm = purchaseConfirm, startOnPlans = usageOnPlans, at = usageAt, onClose = { usageOpen = false; usageOnPlans = false; usageAt = null; model.closeTafCredits(); model.dismissPurchaseConfirm() })
    }
    // A taf's runs: over Plan & usage from its Credits row, or over its page from its Usage row.
    state.tafCredits?.let { CreditsRunsSheet(it, state, account, onClose = model::closeTafCredits) }
    if (!keyboardUp && !wide) {
      HorizontalDivider(color = Theme.line)
      TabBar(tab, state, onTab = onTab, onAccount = openAccount, onCoach = openCoach, bell = bellKept)
    }
  }
  }
  // Coach on a tablet: a panel from the trailing edge over the whole app, as the iPad's (docs/android-app.md, Tablets).
  if (wide) bot.tafs.app.views.CoachPanel(open = coachOpen, onClose = { coachOpen = false }) { full, toggleFull ->
    Box(Modifier.fillMaxSize().imePadding()) {
      CoachScreen(state, actions, loadCoach = model::loadCoach, onBack = { coachOpen = false }, chats = coachChats, full = full, onToggleFull = toggleFull, talksFirst = model.coachTalksFirst.collectAsState().value)
    }
  }
  // The three cards over the whole app, full screen; Skip and Get started end them, seen on this device from then on.
  if (howItWorksOpen) {
    // Its Chrome and emailed-code sections show only what this account can use: planque offering Chromes, KIFF able to send a code.
    // Read here, not left to Account: opened from Home first, it still knows both.
    LaunchedEffect(Unit) { model.refreshChromes(); model.loadCodeSignIn() }
    bot.tafs.app.views.HowTafsWorksSheet(
      chrome = state.chromes != null,
      code = state.codeSignIn?.available == true,
      onClose = { howItWorksOpen = false },
    )
  }
  // Back is Skip.
  cardsOpen?.let { start ->
    val finish = {
      cardsPrefs.edit().putBoolean(bot.tafs.app.model.CARDS_SEEN_KEY, true).apply()
      cardsOpen = null
    }
    bot.tafs.app.drive.DriveDialog(
      onDismissRequest = finish,
      properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false, dismissOnClickOutside = false),
    ) {
      bot.tafs.app.views.OnboardingCards(start, done = finish)
    }
  }
  }
  }
}

/** Where the new onboarding keeps what this device has seen (docs/onboarding.md): the three cards, once. */
internal const val ONBOARDING_FILE = "tafs.onboarding"

/** The bar under every screen: Account, the three tabs, and Coach. 56 dp, above the system's gesture bar, as iOS's tab bar. */
@Composable
internal fun TabBar(tab: Tab, state: bot.tafs.app.app.AppState, onTab: (Tab) -> Unit, onAccount: () -> Unit, onCoach: (() -> Unit)?, bell: bot.tafs.app.views.BellPage? = null) {
  NavigationBar(
    Modifier.navigationBarsPadding().height(56.dp),
    containerColor = Theme.background,
    tonalElevation = 0.dp,
    windowInsets = WindowInsets(0),
  ) {
    NavigationBarItem(
      selected = false,
      onClick = { bot.tafs.app.design.Haptics.tap(); onAccount() },
      icon = { Icon(painterResource(R.drawable.ic_person), contentDescription = null, modifier = Modifier.size(20.dp)) },
      label = { Text(ACCOUNT, style = scaled(11), maxLines = 1, softWrap = false) },
      colors = barColors(),
    )
    Tab.entries.forEach { t ->
      NavigationBarItem(
        selected = tab == t,
        onClick = { bot.tafs.app.design.Haptics.tap(); onTab(t) },
        icon = { TabIcon(t, state) },
        label = { Text(tabTitle(t, state, bell), style = scaled(11), maxLines = 1, softWrap = false) },
        colors = barColors(),
      )
    }
    onCoach?.let { open -> Box(Modifier.weight(1f).fillMaxHeight(), contentAlignment = Alignment.Center) { CoachButton(open) } }
  }
}

/** The line between the list and what's open, with the control that folds the list away or brings it back. */
@Composable
private fun FoldHandle(folded: Boolean, onToggle: () -> Unit) {
  Box(Modifier.width(24.dp).fillMaxHeight()) {
    Box(Modifier.align(Alignment.Center).width(1.dp).fillMaxHeight().background(Theme.line))
    bot.tafs.app.design.Caret(
      // Folded, it points the way the list comes back out; open, back towards the start it folds to.
      (androidx.compose.ui.platform.LocalLayoutDirection.current == androidx.compose.ui.unit.LayoutDirection.Rtl).let { rtl ->
        if (folded) bot.tafs.app.design.Directions.forward(rtl) else bot.tafs.app.design.Directions.back(rtl)
      },
      style = scaled(18, androidx.compose.ui.text.font.FontWeight.SemiBold, Theme.dim),
      // Below the status bar: drawn edge to edge, a control in its band can't be tapped (the status bar takes the touch).
      modifier = Modifier.align(Alignment.TopCenter).statusBarsPadding().padding(top = 12.dp).size(24.dp, 44.dp)
        .clip(androidx.compose.foundation.shape.RoundedCornerShape(6.dp)).background(Theme.panel)
        .tapping(onClickLabel = if (folded) Words.Common.showTheList else Words.Common.hideTheList, onClick = onToggle)
        .semantics { role = androidx.compose.ui.semantics.Role.Button; contentDescription = if (folded) Words.Common.showTheList else Words.Common.hideTheList }
        .wrapContentSize(Alignment.Center),
    )
  }
}

/** A tab's icon; Needs you with its count. */
@Composable
private fun TabIcon(t: Tab, state: bot.tafs.app.app.AppState) {
  val icon = @Composable { Icon(painterResource(t.icon), contentDescription = null, modifier = Modifier.size(20.dp)) }
  val waiting = state.needsYouBadge
  if (t == Tab.NeedsYou && waiting > 0) {
    BadgedBox(badge = { Badge(containerColor = Theme.no, contentColor = Theme.panel) { Text("$waiting") } }) { icon() }
  } else {
    icon()
  }
}

/** Coach, at the bar's end: filled, ink with a white label, so it reads as the one place to make or change a taf. */
@Composable
private fun CoachButton(onClick: () -> Unit, modifier: Modifier = Modifier, compact: Boolean = false) {
  // While Coach drives, the button shows it's acting, and the person's touch on it stops the drive (`stopped`).
  val acting = bot.tafs.app.drive.DriveInput.driving
  Text(
    COACH,
    style = scaled(if (compact) 11 else 13, androidx.compose.ui.text.font.FontWeight.SemiBold, Theme.background),
    maxLines = 1,
    softWrap = false,
    modifier = modifier.heightIn(min = 40.dp).then(Modifier.driveStopZone()).clip(androidx.compose.foundation.shape.CircleShape)
      .background(if (acting) Theme.amber else Theme.ink)
      .tapping { onClick() }.semantics { role = androidx.compose.ui.semantics.Role.Button }
      .padding(horizontal = if (compact) 8.dp else 14.dp, vertical = 10.dp),
  )
}

@Composable
private fun barColors() = NavigationBarItemDefaults.colors(
  selectedIconColor = Theme.amber,
  selectedTextColor = Theme.amber,
  unselectedIconColor = Theme.dim,
  unselectedTextColor = Theme.dim,
  indicatorColor = Theme.amber.copy(alpha = 0.14f),
)


/** Whether tapping [tapped] while on [current] goes back to its start: Tafs tapped again closes the taf on screen. */
/**
 * A tab's name: Needs you's place says tafs cloud's "Your brief" once there is one, and Needs you while the tab keeps Needs you's list
 * in front ([bell], its kept page): a brief read meanwhile renames it no more than it covers the list.
 */
internal fun tabTitle(t: Tab, state: bot.tafs.app.app.AppState, bell: bot.tafs.app.views.BellPage? = null): String = when {
  t != Tab.NeedsYou -> t.title
  bell == bot.tafs.app.views.BellPage.NeedsYou -> Words.NeedsYou.title
  else -> state.needsYouTabTitle
}

internal fun tappedAgainGoesToStart(current: Tab, tapped: Tab): Boolean = current == tapped && tapped == Tab.Tafs

/** The bar's two places that open: the account (Settings) and Coach. */
val ACCOUNT: String get() = Words.Settings.title
val COACH: String get() = Words.Coach.title

/** From this width the Tafs tab shows the list beside what's open, as iOS on an iPad: a tablet either way up, or a large phone on its side. */
private const val WIDE_DP = 720

/** Android's notification settings for tafs itself, where its switch is: no hunting through Settings. */
internal fun openNotificationSettings(context: android.content.Context) {
  val intent = Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
    .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, context.packageName)
    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
  runCatching { context.startActivity(intent) }.onFailure {
    // A phone without that screen: the app's own details page, which has the Notifications row.
    runCatching {
      context.startActivity(
        Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.fromParts("package", context.packageName, null))
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      )
    }
  }
}
