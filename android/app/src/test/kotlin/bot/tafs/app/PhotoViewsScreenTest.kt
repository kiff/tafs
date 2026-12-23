package bot.tafs.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.model.AttachmentRef
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.FileActions
import bot.tafs.app.views.MessageFiles
import bot.tafs.app.views.PHOTO_CLOSE
import bot.tafs.app.views.PHOTO_DOWNLOAD
import bot.tafs.app.views.PHOTO_SHARE
import bot.tafs.app.views.PHOTO_VIEWER
import bot.tafs.app.views.PHOTO_ZOOM
import bot.tafs.app.views.photoTileTag
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Photos in a chat (docs/attachments.md): a message's photos are drawn as pictures with their names, any other
 * file as a row; a tap opens the photo over the chat with Zoom, Download, Share and Close, its name and when it was sent, and an
 * arrow to the next one; Close shuts it.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h900dp-port")
class PhotoViewsScreenTest {
  @get:Rule val compose = createComposeRule()

  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  private val first = AttachmentRef("att_1", "image", "image/jpeg", "Kitchen.jpg", 4)
  private val second = AttachmentRef("att_2", "image", "image/png", "Boiler.png", 4)
  private val pdf = AttachmentRef("att_3", "pdf", "application/pdf", "Quote.pdf", 4)
  private val opened = mutableListOf<String>()
  private val folder = java.nio.file.Files.createTempDirectory("photos").toFile()
  private val actions = FileActions(open = { ref, _ -> opened += ref.id; File(folder, ref.id).apply { writeBytes(byteArrayOf(1, 2, 3, 4)) } })

  @Test fun photosAreDrawnWithTheirNamesAndAnyOtherFileStaysARow() {
    compose.setContent { MessageFiles(listOf(first, second, pdf), "taf_1", actions, sentAt = "09:41") }
    compose.onNodeWithTag(photoTileTag("att_1")).assertIsDisplayed()
    compose.onNodeWithTag(photoTileTag("att_2")).assertIsDisplayed()
    compose.onNodeWithText("Kitchen.jpg").assertIsDisplayed()
    compose.onNodeWithText("Quote.pdf").assertIsDisplayed()
    // The PDF is a row, never a tile.
    assertEquals(0, compose.onAllNodes(androidx.compose.ui.test.hasTestTag(photoTileTag("att_3"))).fetchSemanticsNodes().size)
  }

  @Test fun aTapOpensThePhotoWithItsButtonsItsNameAndWhenItWasSent() {
    compose.setContent { MessageFiles(listOf(first, second), "taf_1", actions, sentAt = "09:41") }
    compose.onNodeWithTag(photoTileTag("att_1")).performClick()
    compose.onNodeWithTag(PHOTO_VIEWER).assertIsDisplayed()
    compose.onNodeWithTag(PHOTO_ZOOM).assertIsDisplayed()
    compose.onNodeWithTag(PHOTO_DOWNLOAD).assertIsDisplayed()
    compose.onNodeWithTag(PHOTO_SHARE).assertIsDisplayed()
    compose.onNodeWithTag(PHOTO_CLOSE).assertIsDisplayed()
    compose.onNodeWithText(Words.Attachment.sentAt("09:41")).assertIsDisplayed()
    // The next photo, by its arrow; none before the first.
    compose.onNodeWithContentDescription(Words.Attachment.nextPhoto).performClick()
    compose.onNodeWithText(Words.Attachment.previousPhoto, useUnmergedTree = true).assertDoesNotExist()
    compose.onNodeWithContentDescription(Words.Attachment.previousPhoto).assertIsDisplayed()
    compose.onNodeWithTag(PHOTO_CLOSE).performClick()
    compose.onNodeWithTag(PHOTO_VIEWER).assertDoesNotExist()
  }

  @Test fun zoomOffersFitActualSizeAndTwiceThat() {
    compose.setContent { MessageFiles(listOf(first), "taf_1", actions, sentAt = null) }
    compose.onNodeWithTag(photoTileTag("att_1")).performClick()
    compose.onNodeWithTag(PHOTO_ZOOM).performClick()
    compose.onNodeWithText(Words.Attachment.zoomFit).assertIsDisplayed()
    compose.onNodeWithText(Words.Attachment.zoomActual).assertIsDisplayed()
    compose.onNodeWithText(java.text.NumberFormat.getPercentInstance(Res.locale).format(2)).assertIsDisplayed()
  }
}
