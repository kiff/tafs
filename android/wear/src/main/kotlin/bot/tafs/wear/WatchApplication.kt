package bot.tafs.wear

import android.app.Application

/** The watch app: its words, from its own resources, before anything is shown. */
class WatchApplication : Application() {
  override fun onCreate() {
    super.onCreate()
    Res.install(this)
    // The country a short currency symbol counts for: the app locale's, else the device's (a language picked in tafs often has none).
    bot.tafs.watchlink.Amounts.region = {
      java.util.Locale.getDefault().country.ifEmpty { android.content.res.Resources.getSystem().configuration.locales[0].country }
    }
    // The platform's currency data, read once in the background, so the first line a watch strips of amounts doesn't wait.
    java.util.concurrent.ForkJoinPool.commonPool().execute { runCatching { bot.tafs.watchlink.Amounts.warmUp() } }
    // The Talk tile's names go as the watch locks, and the tile is drawn again at once (TalkTileService.locked). On Android 13 and
    // later the lock itself is heard, so a watch that locks after its screen goes off (off the wrist, a grace period) clears them
    // then; before 13, the screen going off, and each tile request, which checks the lock itself.
    if (android.os.Build.VERSION.SDK_INT >= 33) {
      getSystemService(android.app.KeyguardManager::class.java)?.addKeyguardLockedStateListener(mainExecutor) { locked ->
        TalkTile.lockChanged(locked) { TalkTileService.locked(this) }
      }
    }
    registerReceiver(
      object : android.content.BroadcastReceiver() {
        override fun onReceive(context: android.content.Context, intent: android.content.Intent) {
          if (!TalkTileService.unlocked(context)) TalkTileService.locked(context)
        }
      },
      android.content.IntentFilter(android.content.Intent.ACTION_SCREEN_OFF),
    )
  }
}
