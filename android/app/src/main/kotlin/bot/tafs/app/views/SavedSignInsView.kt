package bot.tafs.app.views

import android.app.Activity
import android.view.WindowManager
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import bot.tafs.app.design.Panel
import bot.tafs.app.design.Text
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.design.tapping
import bot.tafs.app.drive.DriveSheet
import bot.tafs.app.drive.confirms
import bot.tafs.app.kiff.SavedOrigin
import bot.tafs.app.kiff.SavedSignIns
import bot.tafs.app.model.Words
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

const val SAVED_SIGNINS_SHEET = "saved-signins-sheet"
const val SAVED_SIGNINS_ADD = "saved-signins-add"
const val SAVED_SIGNINS_SITE = "saved-signins-site"
const val SAVED_SIGNINS_USERNAME = "saved-signins-username"
const val SAVED_SIGNINS_PASSWORD = "saved-signins-password"
const val SAVED_SIGNINS_SAVE = "saved-signins-save"
const val SAVED_SIGNINS_CLEARED = "saved-signins-cleared"
const val SAVED_SIGNINS_REMOVE = "saved-signins-remove-"
const val SAVED_SIGNINS_REMOVE_CONFIRM = "saved-signins-remove-confirm"

/**
 * Account › Saved sign-ins (design/saved-signins-mockup, docs/chrome.md "Sealed fill"): the sign-ins this phone keeps for
 * sealed fill, by site and the day each was saved, never a username or a password. Adding one asks for a strong fingerprint
 * or face in the app's own prompt ([askToSave], for that site), then [SavedSignIns.save] seals it; removing one asks first
 * and takes no touch, since it only takes away. As it opens, a key made invalid since (a new fingerprint or face, the screen
 * lock changed) clears them all, and the screen says so once. The store decides all of that: this screen only draws it.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SavedSignInsSheet(
  store: SavedSignIns,
  askToSave: suspend (site: String) -> Boolean,
  onClose: () -> Unit,
  dateOf: (Long) -> String = ::savedDate,
) {
  val scope = rememberCoroutineScope()
  var entries by remember { mutableStateOf<List<SavedSignIns.Entry>>(emptyList()) }
  var cleared by remember { mutableStateOf(false) }
  var adding by remember { mutableStateOf(false) }
  var site by remember { mutableStateOf("") }
  var username by remember { mutableStateOf("") }
  var password by remember { mutableStateOf("") }
  var line by remember { mutableStateOf<String?>(null) }
  var busy by remember { mutableStateOf(false) }
  var removing by remember { mutableStateOf<SavedSignIns.Entry?>(null) }
  suspend fun reload() {
    entries = withContext(Dispatchers.IO) { store.list() }
  }
  LaunchedEffect(Unit) {
    cleared = withContext(Dispatchers.IO) { store.clearIfKeyGone() }
    reload()
  }
  // A password being typed stays off screenshots, the recents screen and a screen shared out.
  val activity = LocalContext.current as? Activity
  DisposableEffect(adding) {
    if (adding) activity?.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    onDispose { activity?.window?.clearFlags(WindowManager.LayoutParams.FLAG_SECURE) }
  }
  val close = {
    password = ""
    onClose()
  }
  DriveSheet(onDismissRequest = close, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = Theme.background, secure = adding) {
    Column(Modifier.fillMaxSize().navigationBarsPadding().testTag(SAVED_SIGNINS_SHEET)) {
      Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Text(Words.Settings.SavedSignins.title, style = scaled(28, FontWeight.Bold, Theme.ink, display = true))
        Text(Words.Common.done, style = scaled(17, FontWeight.SemiBold, Theme.amber), modifier = Modifier.heightIn(min = 44.dp).tapping(onClick = close).padding(top = 8.dp))
      }
      Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        // Frame 6: the key went with a change to the screen lock, fingerprints or face, so every saved sign-in went with it.
        if (cleared) Panel { Text(Words.Settings.SavedSignins.cleared, style = scaled(14, FontWeight.SemiBold, Theme.amberText), modifier = Modifier.testTag(SAVED_SIGNINS_CLEARED)) }
        line?.let { Panel { Text(it, style = scaled(14, color = Theme.no)) } }
        if (adding) {
          val exact = SavedOrigin.typed(site)
          val replaces = exact != null && entries.any { it.origin == exact }
          Panel {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
              OutlinedTextField(
                site, bot.tafs.app.drive.driveTyped({ site = it.trim() }), Modifier.fillMaxWidth().testTag(SAVED_SIGNINS_SITE),
                label = { Text(Words.Settings.SavedSignins.site) }, singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
              )
              when {
                site.isBlank() -> Unit
                exact == null -> Text(Words.Settings.SavedSignins.siteInvalid, style = scaled(13, color = Theme.no))
                else -> Text(Words.Settings.SavedSignins.siteHint(origin = exact, parent = parentOf(exact)), style = scaled(13, color = Theme.dim))
              }
              if (replaces) Text(Words.Settings.SavedSignins.siteReplaces(origin = exact!!), style = scaled(13, FontWeight.SemiBold, Theme.amberText))
              OutlinedTextField(
                username, bot.tafs.app.drive.driveTyped({ username = it }), Modifier.fillMaxWidth().testTag(SAVED_SIGNINS_USERNAME),
                label = { Text(Words.Settings.SavedSignins.username) }, singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
              )
              OutlinedTextField(
                password, bot.tafs.app.drive.driveTyped({ password = it }), Modifier.fillMaxWidth().testTag(SAVED_SIGNINS_PASSWORD),
                label = { Text(Words.Settings.SavedSignins.password) }, singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false),
              )
              Text(Words.Settings.SavedSignins.passwordHint, style = scaled(13, color = Theme.dim))
              val ready = exact != null && username.isNotEmpty() && password.isNotEmpty() && !busy
              Text(
                Words.Settings.SavedSignins.save,
                style = scaled(17, FontWeight.SemiBold, if (ready) Theme.amber else Theme.dim),
                modifier = Modifier.heightIn(min = 48.dp).testTag(SAVED_SIGNINS_SAVE).tapping(enabled = ready) {
                  val origin = exact ?: return@tapping
                  busy = true
                  line = null
                  scope.launch {
                    try {
                      // The values' key opens for 5 s after a strong biometric: the prompt first, then the seal, in that window.
                      val touched = runCatching { askToSave(origin) }.getOrDefault(false)
                      if (!touched) return@launch
                      val saved = withContext(Dispatchers.IO) {
                        store.save(origin, username.toByteArray(Charsets.UTF_8), password.toByteArray(Charsets.UTF_8))
                      }
                      if (saved == null) {
                        line = Words.Settings.SavedSignins.siteInvalid.takeIf { SavedOrigin.exact(origin) == null } ?: Words.Common.tryAgain
                        cleared = withContext(Dispatchers.IO) { store.clearIfKeyGone() } || cleared
                        reload()
                        return@launch
                      }
                      password = ""
                      username = ""
                      site = ""
                      adding = false
                      reload()
                    } finally {
                      busy = false
                    }
                  }
                }.padding(vertical = 12.dp),
              )
            }
          }
        } else {
          Panel {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
              Text(if (entries.isEmpty()) Words.Settings.SavedSignins.lead else Words.Settings.SavedSignins.leadShort, style = scaled(14, color = Theme.ink))
              if (entries.isEmpty()) {
                Text(Words.Settings.SavedSignins.leadFill, style = scaled(14, color = Theme.dim))
                Text(Words.Settings.SavedSignins.none, style = scaled(14, FontWeight.SemiBold, Theme.ink))
              }
            }
          }
          if (entries.isNotEmpty()) {
            Text(Words.Settings.SavedSignins.savedCount(count = entries.size), style = scaled(13, FontWeight.SemiBold, Theme.dim), modifier = Modifier.padding(horizontal = 4.dp))
            entries.forEach { entry ->
              Panel {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                  Column(Modifier.weight(1f)) {
                    Text(entry.origin.removePrefix("https://"), style = scaled(16, FontWeight.SemiBold, Theme.ink))
                    if (entry.saved > 0) Text(Words.Settings.SavedSignins.savedOn(date = dateOf(entry.saved)), style = scaled(13, color = Theme.dim))
                  }
                  Text(
                    Words.Settings.SavedSignins.remove,
                    style = scaled(15, FontWeight.Medium, Theme.no),
                    modifier = Modifier.heightIn(min = 44.dp).testTag(SAVED_SIGNINS_REMOVE + entry.id).confirms().tapping { removing = entry }.padding(start = 8.dp, top = 12.dp, bottom = 12.dp),
                  )
                }
              }
            }
          }
          Text(
            Words.Settings.SavedSignins.add,
            style = scaled(17, FontWeight.SemiBold, Theme.amber),
            modifier = Modifier.heightIn(min = 48.dp).testTag(SAVED_SIGNINS_ADD).tapping { adding = true; line = null }.padding(horizontal = 4.dp, vertical = 12.dp),
          )
        }
      }
    }
  }
  removing?.let { entry ->
    val site = entry.origin.removePrefix("https://")
    bot.tafs.app.drive.DriveAlert(
      onDismissRequest = { removing = null },
      title = { Text(Words.Settings.SavedSignins.removeTitle(site = site)) },
      text = { Text(Words.Settings.SavedSignins.removeBody) },
      confirmButton = {
        TextButton({
          removing = null
          scope.launch {
            withContext(Dispatchers.IO) { store.remove(entry.id) }
            reload()
          }
        }, Modifier.testTag(SAVED_SIGNINS_REMOVE_CONFIRM).confirms()) { Text(Words.Settings.SavedSignins.remove, color = Theme.no) }
      },
      dismissButton = { TextButton({ removing = null }) { Text(Words.Common.cancel, color = Theme.soft) } },
      containerColor = Theme.panel,
    )
  }
}

/**
 * The address the site hint says isn't included, for the person's eye only (the store matches origins exactly and decides
 * nothing by this): the host one label up when it has more than two, so `https://www.decathlon.fr` names `decathlon.fr`;
 * otherwise the host itself, as its other addresses (`www.`, other ports) are the ones left out.
 */
internal fun parentOf(exact: String): String {
  val host = exact.removePrefix("https://").substringBefore(':')
  val labels = host.split('.')
  return if (labels.size > 2) labels.drop(1).joinToString(".") else host
}

/** The day a sign-in was saved, in the phone's own short date. */
internal fun savedDate(epochMs: Long): String =
  java.text.DateFormat.getDateInstance(java.text.DateFormat.MEDIUM).format(java.util.Date(epochMs))
