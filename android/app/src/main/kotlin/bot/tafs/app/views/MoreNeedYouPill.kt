package bot.tafs.app.views

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import bot.tafs.app.design.Text
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.design.tapping
import bot.tafs.app.model.Words

/**
 * After an approval went back to the chat that asked (design/approve-back-to-chat-mockup): "{n} more need you", once, at that chat's
 * top. A tap opens Needs you; it goes when tapped or when the chat closes. In the mockup's look, as the iPhone's and the Mac's:
 * the solid amber with its text on it (`amberInk`, dark in Dark Mode where the amber is light).
 */
@Composable
fun MoreNeedYouPill(count: Int, onOpen: () -> Unit, modifier: Modifier = Modifier) {
  if (count <= 0) return
  Box(
    modifier
      .heightIn(min = 44.dp)
      .background(Theme.amberText, RoundedCornerShape(50))
      .tapping(onClick = onOpen)
      .padding(horizontal = 16.dp, vertical = 10.dp)
      .testTag("needsYou.moreNeedYou"),
  ) {
    Text(Words.NeedsYou.moreNeedYou(count), style = scaled(13, FontWeight.Bold, Theme.amberInk))
  }
}
