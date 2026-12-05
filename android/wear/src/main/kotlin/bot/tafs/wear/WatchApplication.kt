package bot.tafs.wear

import android.app.Application

/** The watch app: its words, from its own resources, before anything is shown. */
class WatchApplication : Application() {
  override fun onCreate() {
    super.onCreate()
    Res.install(this)
    // The platform's currency data, read once in the background, so the first line a watch strips of amounts doesn't wait.
    java.util.concurrent.ForkJoinPool.commonPool().execute { runCatching { bot.tafs.watchlink.Amounts.warmUp() } }
  }
}
