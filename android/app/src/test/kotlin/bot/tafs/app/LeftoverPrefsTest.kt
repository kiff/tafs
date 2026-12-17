package bot.tafs.app

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class LeftoverPrefsTest {
  private val context: Context = ApplicationProvider.getApplicationContext()

  /** A going-back token a phone kept before that feature went is deleted, and a file still in use is left as it is. */
  @Test fun aGoneFeaturesFileIsDeletedAndNothingElse() {
    context.getSharedPreferences("tafs_go_backs", Context.MODE_PRIVATE).edit().putString("t_1", "token").commit()
    context.getSharedPreferences("still_used", Context.MODE_PRIVATE).edit().putString("k", "v").commit()
    LeftoverPrefs.clear(context)
    assertTrue(context.getSharedPreferences("tafs_go_backs", Context.MODE_PRIVATE).all.isEmpty())
    assertEquals("v", context.getSharedPreferences("still_used", Context.MODE_PRIVATE).getString("k", null))
  }

  /** A phone that never had the file starts as before. */
  @Test fun noFileIsNothingToDo() {
    LeftoverPrefs.clear(context)
    assertTrue(context.getSharedPreferences("tafs_go_backs", Context.MODE_PRIVATE).all.isEmpty())
  }
}
