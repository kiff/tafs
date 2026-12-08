package bot.tafs.app.views

import bot.tafs.app.design.tapping
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.HorizontalDivider
import bot.tafs.app.design.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.model.ChatExport
import bot.tafs.app.model.ExportResult
import bot.tafs.app.model.ExportWords
import java.io.File
import kotlinx.coroutines.launch
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.platform.testTag
import bot.tafs.app.kiff.DataExportStatus
import bot.tafs.app.model.Words
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

/**
 * Settings → Account → Export my chats (docs/data.md, Your own copy): tafs cloud's export, offered as two files through the
 * system's share sheet, where the person saves or sends them. "Preparing your chats…" while it comes; if it doesn't, why, and
 * Try again. [share] hands the files to the sheet; a test passes its own.
 */
@Composable
fun ExportChatsRow(onExport: suspend () -> ExportResult, share: ((ChatExport) -> Unit)? = null) {
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  var preparing by remember { mutableStateOf(false) }
  var error by remember { mutableStateOf<String?>(null) }
  val offer = share ?: { export -> shareExport(context, export) }

  fun export() {
    if (preparing) return
    preparing = true
    error = null
    scope.launch {
      try {
        when (val r = onExport()) {
          // Writing the files or opening the sheet can fail too (a full disk, no app to share to): said the same way, to try again.
          is ExportResult.Ready -> try {
            offer(r.export)
          } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
          } catch (_: Exception) {
            error = ExportWords.notExported(ExportWords.NOT_OFFERED)
          }
          is ExportResult.NotExported -> error = ExportWords.notExported(r.why)
        }
      } finally {
        preparing = false
      }
    }
  }

  Column {
    Text(
      if (preparing) ExportWords.PREPARING else ExportWords.ROW,
      style = scaled(16, color = if (preparing) Theme.dim else Theme.ink),
      modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).tapping(enabled = !preparing) { export() }.padding(horizontal = 12.dp, vertical = 12.dp),
    )
    error?.let {
      Text(it, style = scaled(13, color = Theme.no), modifier = Modifier.padding(horizontal = 12.dp))
      Text(
        ExportWords.TRY_AGAIN,
        style = scaled(15, color = Theme.amberText),
        modifier = Modifier.fillMaxWidth().heightIn(min = 44.dp).tapping(enabled = !preparing) { export() }.padding(horizontal = 12.dp, vertical = 10.dp),
      )
    }
    HorizontalDivider(color = Theme.line, modifier = Modifier.padding(start = 12.dp))
  }
}

/**
 * Writes the two files to the app's own cache and offers them through the share sheet, where Files, Drive or mail can take
 * them. They're replaced at each export and never leave the cache any other way.
 */
fun shareExport(context: Context, export: ChatExport) {
  val dir = File(context.cacheDir, "exports").apply { mkdirs() }
  val json = File(dir, ExportWords.JSON_FILE).apply { writeText(export.json) }
  val text = File(dir, ExportWords.TEXT_FILE).apply { writeText(export.text) }
  val uris = ArrayList<Uri>(listOf(json, text).map { FileProvider.getUriForFile(context, "${context.packageName}.files", it) })
  val send = Intent(Intent.ACTION_SEND_MULTIPLE)
    .setType("*/*")
    .putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris)
    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
  // The grant reaches the app the person picks only through the clip.
  send.clipData = ClipData.newRawUri(ExportWords.JSON_FILE, uris[0]).apply { addItem(ClipData.Item(uris[1])) }
  context.startActivity(Intent.createChooser(send, ExportWords.ROW).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
}

internal const val DATA_EXPORT_ROW = "data-export-row"
internal const val DATA_EXPORT_SAVE = "data-export-save"
internal const val DATA_EXPORT_SHARE = "data-export-share"

/** How often the row reads tafs cloud's status again while the download is prepared and the row is on screen. */
internal const val DATA_EXPORT_POLL_MS = 5_000L

/**
 * Settings → Download my data (docs/data.md): one tap, and tafs cloud builds the person's .zip. The row says what tafs cloud
 * says: offered, "Preparing your data…" (the person can leave; the row reads the status again every few seconds while it's on
 * screen), or ready with its size, Save and Share. Save and Share read a fresh link first (each lasts a minute), stream the .zip
 * to the app's cache, then hand it to the system's save dialog or share sheet. [fetch] and [share] are a test's seams.
 */
@Composable
fun DataExportRow(
  status: DataExportStatus,
  onRead: suspend () -> DataExportStatus?,
  onStart: suspend () -> String?,
  fetch: suspend (String, File) -> Boolean = ::fetchToFile,
  share: ((File) -> Unit)? = null,
) {
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  var busy by remember { mutableStateOf(false) }
  var error by remember { mutableStateOf<String?>(null) }
  val current by rememberUpdatedState(status)
  val offer = share ?: { file -> shareZip(context, file) }
  var saving by remember { mutableStateOf<File?>(null) }
  val saveTo = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument(ExportWords.ZIP_TYPE)) { uri ->
    val file = saving
    saving = null
    if (uri != null && file != null) scope.launch {
      val copied = withContext(Dispatchers.IO) {
        runCatching { context.contentResolver.openOutputStream(uri)?.use { out -> file.inputStream().use { it.copyTo(out) } } != null }.getOrDefault(false)
      }
      // Saved where the person picked: the phone's own copy goes, so their whole data isn't left in the cache.
      withContext(Dispatchers.IO) { file.delete() }
      if (!copied) error = ExportWords.NOT_OFFERED
    }
  }

  LaunchedEffect(status.preparing) {
    while (current.preparing) {
      delay(DATA_EXPORT_POLL_MS)
      onRead()
    }
  }

  fun start() {
    if (busy) return
    busy = true
    error = null
    scope.launch {
      try {
        error = onStart()
      } finally {
        busy = false
      }
    }
  }

  /** A fresh link, the .zip in the cache, then [then]; said once and plainly when any step fails. */
  fun withZip(then: (File) -> Unit) {
    if (busy) return
    busy = true
    error = null
    scope.launch {
      try {
        val fresh = onRead()
        val url = fresh?.url?.takeIf { fresh.ready }
        if (url == null) {
          error = Words.Error.onOurSide
          return@launch
        }
        val dir = File(context.cacheDir, "exports").apply { mkdirs() }
        // One download on the phone at a time: an earlier one, or a stream that stopped half way, goes first.
        clearDownloads(dir)
        val file = File(dir, ExportWords.zipName(fresh.at))
        if (!fetch(url, file)) {
          clearDownloads(dir)
          error = ExportWords.NOT_OFFERED
          return@launch
        }
        try {
          then(file)
        } catch (e: kotlinx.coroutines.CancellationException) {
          throw e
        } catch (_: Exception) {
          error = ExportWords.NOT_OFFERED
        }
      } finally {
        busy = false
      }
    }
  }

  Column(Modifier.testTag(DATA_EXPORT_ROW)) {
    when {
      status.preparing -> {
        Text(Words.Export.downloadPreparing, style = scaled(16, color = Theme.dim), modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(horizontal = 12.dp, vertical = 12.dp))
        Text(Words.Export.downloadLeave, style = scaled(13, color = Theme.dim), modifier = Modifier.padding(horizontal = 12.dp))
      }
      status.ready -> {
        Text(
          status.size?.let { Words.Export.downloadReady(android.text.format.Formatter.formatShortFileSize(context, it)) } ?: Words.Export.downloadRow,
          style = scaled(16, color = Theme.ink),
          modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(horizontal = 12.dp, vertical = 12.dp),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp), modifier = Modifier.padding(horizontal = 12.dp)) {
          Text(
            Words.Common.save,
            style = scaled(15, color = Theme.amberText),
            modifier = Modifier.testTag(DATA_EXPORT_SAVE).heightIn(min = 44.dp).tapping(enabled = !busy) {
              withZip { file -> saving = file; saveTo.launch(file.name) }
            }.padding(vertical = 10.dp),
          )
          Text(
            Words.Files.share,
            style = scaled(15, color = Theme.amberText),
            modifier = Modifier.testTag(DATA_EXPORT_SHARE).heightIn(min = 44.dp).tapping(enabled = !busy) { withZip(offer) }.padding(vertical = 10.dp),
          )
        }
      }
      else -> Text(
        Words.Export.downloadRow,
        style = scaled(16, color = if (busy) Theme.dim else Theme.ink),
        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).tapping(enabled = !busy) { start() }.padding(horizontal = 12.dp, vertical = 12.dp),
      )
    }
    Text(Words.Export.downloadAbout, style = scaled(13, color = Theme.dim), modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp))
    if (status.ready) Text(Words.Export.downloadKept, style = scaled(13, color = Theme.dim), modifier = Modifier.padding(start = 12.dp, end = 12.dp, bottom = 10.dp))
    // tafs cloud says the last one failed: said as that, and the tap starts a new one.
    val shown = error ?: if (status.failed && !busy) Words.Export.downloadFailed else null
    shown?.let {
      Text(it, style = scaled(13, color = Theme.no), modifier = Modifier.padding(horizontal = 12.dp))
      if (!status.preparing) Text(
        ExportWords.TRY_AGAIN,
        style = scaled(15, color = Theme.amberText),
        modifier = Modifier.fillMaxWidth().heightIn(min = 44.dp).tapping(enabled = !busy) { if (status.ready) withZip(offer) else start() }.padding(horizontal = 12.dp, vertical = 10.dp),
      )
    }
    HorizontalDivider(color = Theme.line, modifier = Modifier.padding(start = 12.dp))
  }
}

/**
 * Streams the .zip at [url] (a minute's link signed for that one object) to [to], with no token of the person's and over https
 * only, so a large download never sits in the phone's memory. False when it can't be read whole.
 */
suspend fun fetchToFile(url: String, to: File): Boolean = withContext(Dispatchers.IO) {
  if (!url.startsWith("https://")) return@withContext false
  runCatching {
    val connection = java.net.URL(url).openConnection() as javax.net.ssl.HttpsURLConnection
    connection.instanceFollowRedirects = false
    connection.connectTimeout = 15_000
    connection.readTimeout = 60_000
    try {
      if (connection.responseCode !in 200..299) return@runCatching false
      val part = File(to.parentFile, to.name + ".part")
      connection.inputStream.use { input -> part.outputStream().use { input.copyTo(it) } }
      to.delete()
      part.renameTo(to)
    } finally {
      connection.disconnect()
    }
  }.getOrDefault(false)
}

/** Removes every download of the person's data from [dir], whole or partial; Export my chats' two files stay. */
internal fun clearDownloads(dir: File) {
  dir.listFiles()?.filter { it.name.startsWith(ExportWords.ZIP_PREFIX) }?.forEach { it.delete() }
}

/** Offers the .zip through the share sheet, where Files, Drive or mail can take it. */
fun shareZip(context: Context, file: File) {
  val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", file)
  val send = Intent(Intent.ACTION_SEND).setType(ExportWords.ZIP_TYPE).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
  send.clipData = ClipData.newRawUri(file.name, uri)
  context.startActivity(Intent.createChooser(send, Words.Export.downloadRow).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
}

/**
 * Delete account's first panel: the person's own copy before anything goes. Download my data where tafs cloud offers it, with
 * "Your data can't be downloaded once the account is deleted…"; else Export my chats, with "Your chats and notes can't be
 * exported once the account is deleted."
 */
@Composable
fun YourCopyFirst(
  dataExport: DataExportStatus?,
  onRead: suspend () -> DataExportStatus?,
  onStart: suspend () -> String?,
  onExport: suspend () -> ExportResult,
) {
  LaunchedEffect(Unit) { onRead() }
  Column(Modifier.testTag(YOUR_COPY_FIRST)) {
    Text(
      if (dataExport != null) Words.Settings.DeleteAccount.downloadFirst else Words.Settings.DeleteAccount.exportFirst,
      style = scaled(14, color = Theme.soft),
      modifier = Modifier.padding(bottom = 4.dp),
    )
    dataExport?.let { DataExportRow(it, onRead, onStart) } ?: ExportChatsRow(onExport)
  }
}

internal const val YOUR_COPY_FIRST = "your-copy-first"
