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
import bot.tafs.app.R
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.Alignment
import androidx.compose.material3.Icon
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.border
import androidx.compose.foundation.background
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
          // Writing the files or opening the sheet can fail too (a full disk, no app to share to): this device couldn't save them.
          is ExportResult.Ready -> try {
            offer(r.export)
          } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
          } catch (_: Exception) {
            error = ExportWords.chatsNotSaved()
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
  fetch: suspend (String, File) -> Fetched = ::fetchToFile,
  share: ((File) -> Unit)? = null,
  /** The line under the title: what the download carries, or in Delete account, that it can't be had once the account goes. */
  about: String = Words.Export.downloadAbout,
  /** Which account is signed in, in turn ([bot.tafs.app.app.AppModel.accountTurn]): read at the tap and again once the zip is here. */
  account: () -> Int = { 0 },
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
      if (!copied) error = ExportWords.dataNotSaved()
    }
  }

  // Why the status can't be read now (a session tafs cloud refused): said under the row, and the poll stops until it's read again.
  val refused = LocalDataExportWhy.current
  val refusedNow by rememberUpdatedState(refused)
  LaunchedEffect(status.preparing, refused) {
    while (current.preparing && refusedNow == null) {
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
        val tapped = account()
        val read = onRead()
        val fresh = freshZip(read)
        val url = fresh?.url
        if (fresh == null || url == null) {
          // A download no longer kept says so; one preparing or failed shows on the row; only a read that failed is on our side.
          error = zipMissingWords(read)
          return@launch
        }
        val dir = File(context.cacheDir, "exports").apply { mkdirs() }
        // One download on the phone at a time: an earlier one, or a stream that stopped halfway, goes first.
        clearDownloads(dir)
        val file = File(dir, ExportWords.zipName(fresh.at))
        val fetched = fetch(url, file)
        // Signed out or another account while it came: it's deleted, and never saved or shared under the next account (as the iPhone).
        if (account() != tapped) {
          clearDownloads(dir)
          error = Words.Export.downloadFailed
          return@launch
        }
        if (fetched != Fetched.Saved) {
          clearDownloads(dir)
          // A download that stopped (no network, a timeout, a link run out) says so; only a write that failed asks for space.
          error = if (fetched == Fetched.Stopped) Words.Export.downloadStopped else ExportWords.dataNotSaved()
          return@launch
        }
        try {
          then(file)
        } catch (e: kotlinx.coroutines.CancellationException) {
          throw e
        } catch (_: Exception) {
          error = ExportWords.dataNotSaved()
        }
      } finally {
        busy = false
      }
    }
  }

  Column(Modifier.testTag(DATA_EXPORT_ROW).padding(horizontal = 12.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
    // As design/download-my-data-mockup frame 1: the title and its line stay; the state is a chip under them.
    val offered = !status.preparing && !status.ready
    Text(
      Words.Export.downloadRow,
      style = scaled(16, FontWeight.SemiBold, if (offered && busy) Theme.dim else Theme.ink),
      modifier = Modifier.fillMaxWidth().heightIn(min = 32.dp).tapping(enabled = offered && !busy) { start() },
    )
    Text(about, style = scaled(14, color = Theme.soft))
    when {
      status.preparing -> {
        Chip(Theme.amber.copy(alpha = 0.16f)) {
          CircularProgressIndicator(Modifier.size(12.dp), color = Theme.amberText, strokeWidth = 2.dp)
          Text(Words.Export.downloadPreparing, style = scaled(14, color = Theme.ink))
        }
        Text(Words.Export.downloadLeave, style = scaled(13, color = Theme.dim))
      }
      status.ready -> {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
          Chip(Theme.ok.copy(alpha = 0.14f)) {
            Icon(painterResource(R.drawable.ic_item_check), contentDescription = null, tint = Theme.ok, modifier = Modifier.size(14.dp))
            Text(
              status.size?.let { Words.Export.downloadReady(android.text.format.Formatter.formatShortFileSize(context, it)) } ?: readyWithNoSize(),
              style = scaled(14, FontWeight.SemiBold, Theme.ok),
            )
          }
          Pill(Words.Common.save, DATA_EXPORT_SAVE, enabled = !busy) { withZip { file -> saving = file; saveTo.launch(file.name) } }
          Pill(Words.Files.share, DATA_EXPORT_SHARE, enabled = !busy) { withZip(offer) }
        }
        Text(Words.Export.downloadKept, style = scaled(13, color = Theme.dim))
      }
    }
    // tafs cloud says the last one failed: said as that, and the tap starts a new one.
    val shown = error ?: refused ?: if (status.failed && !busy) Words.Export.downloadFailed else null
    shown?.let {
      Text(it, style = scaled(13, color = Theme.no))
      if (!status.preparing) Pill(ExportWords.TRY_AGAIN, null, enabled = !busy) { if (status.ready) withZip(offer) else start() }
    }
  }
  HorizontalDivider(color = Theme.line, modifier = Modifier.padding(start = 12.dp))
}

/** Why Download my data's status can't be read now (AppModel.dataExportWhy), from the app's root; null when it can. */
val LocalDataExportWhy = androidx.compose.runtime.compositionLocalOf<String?> { null }

/** A state under the row's title and line, as the frame draws it: a soft rounded tint, its words beside a mark. */
@Composable
private fun Chip(tint: androidx.compose.ui.graphics.Color, content: @Composable () -> Unit) {
  Row(
    Modifier.background(tint, RoundedCornerShape(10.dp)).padding(horizontal = 10.dp, vertical = 6.dp),
    horizontalArrangement = Arrangement.spacedBy(6.dp),
    verticalAlignment = Alignment.CenterVertically,
  ) { content() }
}

/** An outlined button beside the chip (Save, Share, Try again). */
@Composable
private fun Pill(words: String, tag: String?, enabled: Boolean, onClick: () -> Unit) {
  Text(
    words,
    style = scaled(14, FontWeight.SemiBold, if (enabled) Theme.ink else Theme.dim),
    modifier = (tag?.let { Modifier.testTag(it) } ?: Modifier)
      .minimumInteractiveComponentSize()
      .border(1.dp, Theme.line, RoundedCornerShape(10.dp))
      .heightIn(min = 36.dp)
      .tapping(enabled = enabled, onClick = onClick)
      .padding(horizontal = 12.dp, vertical = 8.dp),
  )
}

/** How a download of the person's data ended: [Saved] whole, [Stopped] before it was read whole, or [NotSaved] on this device. */
enum class Fetched { Saved, Stopped, NotSaved }

/**
 * Streams the .zip at [url] (a minute's link signed for that one object) to [to], with no token of the person's and over https
 * only, so a large download never sits in the phone's memory. [Fetched.Stopped] when the answer isn't 2xx or the stream can't
 * be read whole; [Fetched.NotSaved] when the file can't be written or put in place.
 */
suspend fun fetchToFile(url: String, to: File): Fetched {
  if (!url.startsWith("https://")) return Fetched.Stopped
  return fetchVia(url, to) { it.openConnection() as javax.net.ssl.HttpsURLConnection }
}

/**
 * [fetchToFile]'s download, through the connection [open] makes: no redirect followed (a link that moves the zip elsewhere is a
 * stop, never a fetch from a second host), no session or cookie sent (the link carries its own signature), and only a 2xx read.
 */
internal suspend fun fetchVia(url: String, to: File, open: (java.net.URL) -> java.net.HttpURLConnection): Fetched = withContext(Dispatchers.IO) {
  val connection = runCatching { open(java.net.URL(url)) }.getOrNull() ?: return@withContext Fetched.Stopped
  connection.instanceFollowRedirects = false
  connection.useCaches = false
  connection.connectTimeout = 15_000
  connection.readTimeout = 60_000
  try {
    val ok = runCatching { connection.responseCode in 200..299 }.getOrDefault(false)
    if (!ok) return@withContext Fetched.Stopped
    val input = runCatching { connection.inputStream }.getOrNull() ?: return@withContext Fetched.Stopped
    input.use { copyToFile(it, to) }
  } finally {
    connection.disconnect()
  }
}

/**
 * Copies [input] to [to] through a `.part` file: a read that fails is [Fetched.Stopped], a write or the final rename that fails
 * is [Fetched.NotSaved]. A partial file never stays.
 */
internal fun copyToFile(input: java.io.InputStream, to: File): Fetched {
  val part = File(to.parentFile, to.name + ".part")
  val out = runCatching { part.outputStream() }.getOrNull() ?: return Fetched.NotSaved
  val buffer = ByteArray(64 * 1024)
  var ended: Fetched? = null
  out.use {
    while (ended == null) {
      val n = try { input.read(buffer) } catch (_: java.io.IOException) { -2 }
      ended = when {
        n == -2 -> Fetched.Stopped
        n < 0 -> Fetched.Saved
        else -> try { it.write(buffer, 0, n); null } catch (_: java.io.IOException) { Fetched.NotSaved }
      }
    }
  }
  if (ended != Fetched.Saved) {
    part.delete()
    return ended ?: Fetched.Stopped
  }
  to.delete()
  if (!part.renameTo(to)) {
    part.delete()
    return Fetched.NotSaved
  }
  return Fetched.Saved
}

/**
 * The zip Save and Share download, as read anew at the tap (its link and its date), never the one the row was drawn with, since tafs cloud presigns each
 * link for a minute and a row can stay on screen far longer. Null when the read fails or the zip isn't ready any more, and then
 * nothing is downloaded: the row's old link is never tried.
 */
internal fun freshZip(read: bot.tafs.app.kiff.DataExportStatus?): bot.tafs.app.kiff.DataExportStatus? =
  read?.takeIf { it.ready }

/** [freshZip] of a read made now, at the tap. */
internal suspend fun freshZip(onRead: suspend () -> bot.tafs.app.kiff.DataExportStatus?): bot.tafs.app.kiff.DataExportStatus? =
  freshZip(onRead())

/**
 * What the row says when there's no zip to download at the tap. A download no longer kept (`none`: its 24 hours are over, or a
 * new one replaced it) says so, so the person can start a new one. One preparing or failed says nothing more: the fresh read is
 * already on the row, which shows it in its own words. A read that failed (null) is on our side.
 */
internal fun zipMissingWords(read: bot.tafs.app.kiff.DataExportStatus?): String? = when {
  read == null -> Words.Error.onOurSide
  read.preparing || read.failed -> null
  else -> Words.Export.downloadGone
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
  account: () -> Int = { 0 },
) {
  LaunchedEffect(Unit) { onRead() }
  Column(Modifier.testTag(YOUR_COPY_FIRST)) {
    if (dataExport != null) {
      DataExportRow(dataExport, onRead, onStart, about = Words.Settings.DeleteAccount.downloadFirst, account = account)
    } else {
      Text(Words.Settings.DeleteAccount.exportFirst, style = scaled(14, color = Theme.soft), modifier = Modifier.padding(bottom = 4.dp))
      ExportChatsRow(onExport)
    }
  }
}

internal const val YOUR_COPY_FIRST = "your-copy-first"

/**
 * The ready line when tafs cloud sends no usable size: "Ready · {size}" with the size left out and its separator trimmed, so it
 * reads "Ready" as on Linux and Windows, never the row's own name.
 */
internal fun readyWithNoSize(): String = Words.Export.downloadReady("").trim(' ', '\u00A0', '·')
