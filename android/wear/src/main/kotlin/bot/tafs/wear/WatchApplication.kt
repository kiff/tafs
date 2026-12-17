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
    // The Talk tile's names go as the screen goes off on a locked watch, and the tile is drawn again at once (TalkTileService.locked).
    // An app can't hear the lock itself (KeyguardManager's listener is for system apps alone), so a watch that locks later relies
    // on each tile request, which checks the lock, and on the named entry's own short end (TalkTile.NAMES_WINDOW_MS).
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
