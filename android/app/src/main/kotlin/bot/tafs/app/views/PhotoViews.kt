package bot.tafs.app.views

import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.os.Environment
import android.provider.MediaStore
import android.widget.Toast
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.gestures.rememberTransformableState
import androidx.compose.foundation.gestures.transformable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onLongClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.FileProvider
import bot.tafs.app.R
import bot.tafs.app.design.Text
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.design.tapping
import bot.tafs.app.drive.DriveDialog
import bot.tafs.app.drive.DriveMenu
import bot.tafs.app.model.AttachmentRef
import bot.tafs.app.model.Words
import java.io.File
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

// Photos in a chat, seen and opened (docs/attachments.md): two across in the thread, each with its name; a
// tap opens it large over the chat, with Zoom, Download, Share and Close at the top right, its name and when it was sent
// under it, and arrows to the next one; a long press offers Share, Save to Photos and Open without opening it.

/** Whether a sent file is drawn as a photo: its media type says it's an image. Any other file stays a row, as before. */
internal fun isPhoto(file: AttachmentRef): Boolean = file.mediaType.startsWith("image/")

/** How far a photo is zoomed in the viewer: to fit the screen, at its own size, or twice that. */
internal enum class PhotoZoom { Fit, Actual, Double }

/** The photos of one message, two across and the same size; one alone at a modest width. A tap opens [PhotoViewer]. */
@Composable
internal fun PhotoGrid(photos: List<AttachmentRef>, tafId: String, actions: FileActions, sentAt: String?) {
  var viewing by remember { mutableStateOf<Int?>(null) }
  val cell = if (photos.size == 1) 200.dp else 132.dp
  Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(6.dp)) {
    photos.chunked(2).forEachIndexed { row, pair ->
      Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        pair.forEachIndexed { col, photo -> PhotoTile(photo, tafId, actions, cell) { viewing = row * 2 + col } }
      }
    }
  }
  viewing?.let { start -> PhotoViewer(photos, start, tafId, actions, sentAt) { viewing = null } }
}

/** One photo in the thread: its picture, rounded, and its name under it; its menu on a long press. */
@Composable
private fun PhotoTile(photo: AttachmentRef, tafId: String, actions: FileActions, size: androidx.compose.ui.unit.Dp, open: () -> Unit) {
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  val image by rememberPhoto(photo, tafId, actions, maxSide = 512)
  var menu by remember { mutableStateOf(false) }
  Column(Modifier.width(size).testTag(photoTileTag(photo.id)), verticalArrangement = Arrangement.spacedBy(4.dp)) {
    Box(
      Modifier
        .size(size)
        .clip(RoundedCornerShape(12.dp))
        .background(Theme.line.copy(alpha = 0.4f))
        .pointerInput(photo.id) { detectTapGestures(onTap = { open() }, onLongPress = { menu = true }) }
        .semantics { contentDescription = Words.Chat.File.open(photo.name); onLongClick { menu = true; true } },
      contentAlignment = Alignment.Center,
    ) {
      when (val shown = image) {
        null -> CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = Theme.dim)
        else -> Image(shown, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
      }
      DriveMenu(expanded = menu, onDismissRequest = { menu = false }, containerColor = Theme.panel) {
        DropdownMenuItem(text = { Text(Words.Files.share) }, onClick = { menu = false; withPhoto(scope, photo, tafId, actions) { sharePhoto(context, it, photo) } })
        DropdownMenuItem(text = { Text(Words.Attachment.saveToPhotos) }, onClick = { menu = false; withPhoto(scope, photo, tafId, actions) { savePhoto(context, it, photo) } })
        DropdownMenuItem(text = { Text(Words.Common.open) }, onClick = { menu = false; open() })
      }
    }
    Text(photo.name, style = scaled(12, color = Theme.dim), maxLines = 1, overflow = TextOverflow.Ellipsis)
  }
}

/**
 * A photo opened: large and centred over the chat, which is dimmed behind it. At the top right, always: Zoom (Fit, Actual size,
 * 200%), Download (to the phone's photos), Share (the photo itself, never a link) and Close. Its name and when it was sent under
 * it; arrows to the message's other photos. A tap outside the photo, a swipe down or Back closes it.
 */
@Composable
internal fun PhotoViewer(photos: List<AttachmentRef>, start: Int, tafId: String, actions: FileActions, sentAt: String?, close: () -> Unit) {
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  var index by remember { mutableStateOf(start.coerceIn(0, photos.lastIndex)) }
  val photo = photos[index]
  val image by rememberPhoto(photo, tafId, actions, maxSide = 2048)
  var zoom by remember(index) { mutableStateOf(PhotoZoom.Fit) }
  var pinch by remember(index) { mutableFloatStateOf(1f) }
  var pan by remember(index) { mutableStateOf(Offset.Zero) }
  var zoomMenu by remember { mutableStateOf(false) }
  val transform = rememberTransformableState { change, move, _ -> pinch = (pinch * change).coerceIn(1f, 5f); pan += move }
  DriveDialog(onDismissRequest = close, properties = DialogProperties(usePlatformDefaultWidth = false)) {
    Box(
      Modifier
        .fillMaxSize()
        .background(Color.Black.copy(alpha = 0.92f))
        .testTag(PHOTO_VIEWER)
        .pointerInput(Unit) { detectTapGestures(onTap = { close() }) }
        .pointerInput(Unit) { detectVerticalDragGestures { _, drag -> if (drag > 40f && pinch == 1f) close() } },
    ) {
      image?.let { shown ->
        val base = when (zoom) {
          PhotoZoom.Fit -> 1f
          PhotoZoom.Actual -> 1f
          PhotoZoom.Double -> 2f
        }
        Image(
          shown,
          contentDescription = photo.name,
          contentScale = if (zoom == PhotoZoom.Fit) ContentScale.Fit else ContentScale.None,
          modifier = Modifier
            .fillMaxSize()
            .padding(vertical = 96.dp)
            .transformable(transform)
            .graphicsLayer(scaleX = base * pinch, scaleY = base * pinch, translationX = pan.x, translationY = pan.y)
            // A tap on the photo itself doesn't close it: only a tap outside does.
            .pointerInput(index) { detectTapGestures { } },
        )
      } ?: CircularProgressIndicator(Modifier.align(Alignment.Center), color = Color.White)
      Row(
        Modifier.align(Alignment.TopEnd).padding(12.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically,
      ) {
        Box {
          ViewerButton(Words.Attachment.zoom, PHOTO_ZOOM) { zoomMenu = true }
          DriveMenu(expanded = zoomMenu, onDismissRequest = { zoomMenu = false }, containerColor = Theme.panel) {
            DropdownMenuItem(text = { Text(Words.Attachment.zoomFit) }, onClick = { zoomMenu = false; zoom = PhotoZoom.Fit; pinch = 1f; pan = Offset.Zero })
            DropdownMenuItem(text = { Text(Words.Attachment.zoomActual) }, onClick = { zoomMenu = false; zoom = PhotoZoom.Actual; pinch = 1f; pan = Offset.Zero })
            DropdownMenuItem(text = { Text(java.text.NumberFormat.getPercentInstance(bot.tafs.app.model.Res.locale).format(2)) }, onClick = { zoomMenu = false; zoom = PhotoZoom.Double; pinch = 1f; pan = Offset.Zero })
          }
        }
        ViewerButton(Words.Files.download, PHOTO_DOWNLOAD) { withPhoto(scope, photo, tafId, actions) { savePhoto(context, it, photo) } }
        ViewerButton(Words.Files.share, PHOTO_SHARE) { withPhoto(scope, photo, tafId, actions) { sharePhoto(context, it, photo) } }
        Box(
          Modifier.size(44.dp).clip(RoundedCornerShape(22.dp)).tapping(onClick = close).testTag(PHOTO_CLOSE)
            .semantics { contentDescription = Words.Common.close },
          contentAlignment = Alignment.Center,
        ) { Icon(painterResource(R.drawable.ic_close), contentDescription = null, tint = Color.White, modifier = Modifier.size(16.dp)) }
      }
      Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(photo.name, style = scaled(14, FontWeight.SemiBold, Color.White), maxLines = 1, overflow = TextOverflow.Ellipsis)
        sentAt?.let { Text(Words.Attachment.sentAt(it), style = scaled(12, color = Color.White.copy(alpha = 0.7f))) }
      }
      if (index > 0) Arrow(R.drawable.ic_chevron_left, Words.Attachment.previousPhoto, Modifier.align(Alignment.CenterStart)) { index -= 1 }
      if (index < photos.lastIndex) Arrow(R.drawable.ic_chevron_right, Words.Attachment.nextPhoto, Modifier.align(Alignment.CenterEnd)) { index += 1 }
    }
  }
}

@Composable
private fun ViewerButton(label: String, tag: String, onClick: () -> Unit) {
  Text(
    label,
    style = scaled(14, FontWeight.SemiBold, Color.White),
    modifier = Modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(22.dp)).tapping(onClick = onClick).testTag(tag)
      .padding(horizontal = 10.dp, vertical = 12.dp),
  )
}

@Composable
private fun Arrow(icon: Int, label: String, modifier: Modifier, onClick: () -> Unit) {
  Box(
    modifier.padding(8.dp).size(48.dp).clip(RoundedCornerShape(24.dp)).background(Color.White.copy(alpha = 0.15f))
      .tapping(onClick = onClick).semantics { contentDescription = label },
    contentAlignment = Alignment.Center,
  ) { Icon(painterResource(icon), contentDescription = null, tint = Color.White, modifier = Modifier.size(20.dp)) }
}

/** The photo's picture, read from its downloaded copy at most [maxSide] pixels on its longer side; null while it's read. */
@Composable
private fun rememberPhoto(photo: AttachmentRef, tafId: String, actions: FileActions, maxSide: Int) =
  produceState<ImageBitmap?>(null, photo.id, maxSide) {
    // Downloaded from storage: read only through the bounded reader, its header first (PictureDecodeSourceTest).
    value = actions.open(photo, tafId)?.let { file -> withContext(Dispatchers.IO) { runCatching { itemBitmap(file.readBytes(), maxSide) }.getOrNull() } }
  }

/** Downloads the photo (or takes its kept copy) and does [act] with it, on the main thread. */
private fun withPhoto(scope: CoroutineScope, photo: AttachmentRef, tafId: String, actions: FileActions, act: (File) -> Unit) {
  scope.launch { actions.open(photo, tafId)?.let(act) }
}

/** Hands the photo itself to the share sheet, read-only: never a link to it (sr-files). */
internal fun sharePhoto(context: Context, file: File, photo: AttachmentRef) {
  val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", file)
  val send = Intent(Intent.ACTION_SEND).setType(photo.mediaType).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
  try {
    context.startActivity(Intent.createChooser(send, photo.name).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  } catch (_: ActivityNotFoundException) {
    Toast.makeText(context, Words.Chat.File.noAppOpens(photo.name), Toast.LENGTH_LONG).show()
  }
}

/** Saves a copy to the phone's photos (Pictures/tafs), and says whether it did. */
internal fun savePhoto(context: Context, file: File, photo: AttachmentRef) {
  val saved = runCatching {
    val values = ContentValues().apply {
      put(MediaStore.Images.Media.DISPLAY_NAME, photo.name)
      put(MediaStore.Images.Media.MIME_TYPE, photo.mediaType)
      put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/tafs")
    }
    val resolver = context.contentResolver
    val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values) ?: return@runCatching false
    resolver.openOutputStream(uri)?.use { out -> file.inputStream().use { it.copyTo(out) } } != null
  }.getOrDefault(false)
  val words = if (saved) Words.Files.saved else Words.Export.deviceNotSaved(device = bot.tafs.app.model.ThisDevice.word)
  Toast.makeText(context, words, Toast.LENGTH_SHORT).show()
}

internal fun photoTileTag(id: String) = "photo-tile-$id"
internal const val PHOTO_VIEWER = "photo-viewer"
internal const val PHOTO_ZOOM = "photo-zoom"
internal const val PHOTO_DOWNLOAD = "photo-download"
internal const val PHOTO_SHARE = "photo-share"
internal const val PHOTO_CLOSE = "photo-close"
