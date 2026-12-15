package bot.tafs.wear

import androidx.concurrent.futures.CallbackToFutureAdapter
import androidx.wear.protolayout.ActionBuilders
import androidx.wear.protolayout.DimensionBuilders
import androidx.wear.protolayout.LayoutElementBuilders
import androidx.wear.protolayout.ModifiersBuilders
import androidx.wear.protolayout.ResourceBuilders
import androidx.wear.protolayout.TimelineBuilders
import androidx.wear.tiles.RequestBuilders
import androidx.wear.tiles.TileBuilders
import androidx.wear.tiles.TileService
import com.google.common.util.concurrent.ListenableFuture

/**
 * The Talk tile (docs/watch-wear.md, design/watch-talk-mockup): the tafs pinned on the watch, or the ones called lately, each a tap
 * from its call. Only while the watch has a screen lock and is unlocked; locked, off the wrist or with no lock it shows tafs's name
 * and "Unlock to talk", and the names are forgotten. A tap opens the watch app, which checks the lock and the taf again before any
 * call ([WatchActivity.EXTRA_CALL]); the microphone and the phone's relay stay Talk's own.
 */
class TalkTileService : TileService() {
  private val names by lazy { TalkTileNames(EncryptedTalkTileStore.of(this)) }

  override fun onTileRequest(requestParams: RequestBuilders.TileRequest): ListenableFuture<TileBuilders.Tile> {
    val tile = TileBuilders.Tile.Builder()
      .setResourcesVersion(RESOURCES)
      .setFreshnessIntervalMillis(FRESHNESS_MS)
      .setTileTimeline(timeline(unlocked(this)))
      .build()
    return CallbackToFutureAdapter.getFuture { it.set(tile) }
  }

  /**
   * The names' entry ends [TalkTile.NAMES_WINDOW_MS] after it's drawn, kept by the system's renderer even without the app's
   * process; then the name-free default, "Unlock to talk", with no end.
   */
  private fun timeline(open: Boolean): TimelineBuilders.Timeline {
    val now = System.currentTimeMillis()
    val timeline = TimelineBuilders.Timeline.Builder()
    val entries = TalkTile.timeline(names.shown(open), now)
    entries.forEach { e ->
      // The default after a named entry is drawn by the system alone, so it can't know the lock: it says how to talk. With no names
      // at all, the line shows only while locked.
      val unlockLine = if (entries.size > 1) e.names.isEmpty() else !open
      val entry = TimelineBuilders.TimelineEntry.Builder()
        .setLayout(LayoutElementBuilders.Layout.Builder().setRoot(layout(e.names, unlockLine)).build())
      e.endsAt?.let { end -> entry.setValidity(TimelineBuilders.TimeInterval.Builder().setStartMillis(now).setEndMillis(end).build()) }
      timeline.addTimelineEntry(entry.build())
    }
    return timeline.build()
  }

  override fun onTileResourcesRequest(requestParams: RequestBuilders.ResourcesRequest): ListenableFuture<ResourceBuilders.Resources> =
    CallbackToFutureAdapter.getFuture { it.set(ResourceBuilders.Resources.Builder().setVersion(RESOURCES).build()) }

  private fun layout(shown: List<TalkTileNames.Named>, unlockLine: Boolean): LayoutElementBuilders.LayoutElement {
    val column = LayoutElementBuilders.Column.Builder()
    if (shown.isEmpty()) {
      column.addContent(text(getString(R.string.app_name), 20f))
      // Locked, or with no screen lock: how to talk. Unlocked with nothing pinned or called yet: tafs's name, and a tap opens it.
      if (unlockLine) column.addContent(text(Words.Watch.unlockToCall, 14f))
      column.setModifiers(ModifiersBuilders.Modifiers.Builder().setClickable(clickable("open", open(null))).build())
    } else {
      column.addContent(text(Words.Watch.callTile, 14f, AMBER))
      shown.forEach { n ->
        column.addContent(
          LayoutElementBuilders.Box.Builder()
            .setModifiers(
              ModifiersBuilders.Modifiers.Builder()
                .setClickable(clickable("call:" + n.tafId, open(n.tafId, n.token)))
                .setPadding(ModifiersBuilders.Padding.Builder().setTop(DimensionBuilders.dp(6f)).setBottom(DimensionBuilders.dp(6f)).build())
                .build(),
            )
            .addContent(text(n.name, 16f))
            .build(),
        )
      }
    }
    return LayoutElementBuilders.Box.Builder().setWidth(DimensionBuilders.expand()).setHeight(DimensionBuilders.expand()).addContent(column.build()).build()
  }

  private fun clickable(id: String, action: ActionBuilders.Action) = ModifiersBuilders.Clickable.Builder().setId(id).setOnClick(action).build()

  /**
   * Opens the watch app; with [tafId], asking it for that taf's call with the tile's one-time [token], which the app claims before
   * any call: another app's intent has no token, so it only opens the app.
   */
  private fun open(tafId: String?, token: String = ""): ActionBuilders.Action {
    val activity = ActionBuilders.AndroidActivity.Builder().setPackageName(packageName).setClassName(WatchActivity::class.java.name)
    if (tafId != null) {
      activity.addKeyToExtraMapping(WatchActivity.EXTRA_CALL, ActionBuilders.AndroidStringExtra.Builder().setValue(tafId).build())
      activity.addKeyToExtraMapping(WatchActivity.EXTRA_CALL_TOKEN, ActionBuilders.AndroidStringExtra.Builder().setValue(token).build())
    }
    return ActionBuilders.LaunchAction.Builder().setAndroidActivity(activity.build()).build()
  }

  private fun text(words: String, size: Float, color: Int? = null) = LayoutElementBuilders.Text.Builder()
    .setText(words)
    .setFontStyle(
      LayoutElementBuilders.FontStyle.Builder().setSize(DimensionBuilders.sp(size))
        .apply { if (color != null) setColor(androidx.wear.protolayout.ColorBuilders.argb(color)) }
        .build(),
    )
    .build()

  companion object {
    private const val RESOURCES = "1"
    private const val AMBER = 0xFFFF8A1F.toInt()
    private const val FRESHNESS_MS = TalkTile.NAMES_WINDOW_MS

    /** A screen lock, and unlocked: the only time a taf's name may show or be kept. */
    fun unlocked(context: android.content.Context): Boolean =
      context.getSystemService(android.app.KeyguardManager::class.java)?.let { it.isDeviceSecure && !it.isDeviceLocked } == true

    /** Asks the system to draw the tile again: after the names changed, at sign-out, and as the watch locks. */
    fun update(context: android.content.Context) {
      runCatching { getUpdater(context).requestUpdate(TalkTileService::class.java) }
    }

    /**
     * The watch locked (or has no screen lock): the names go and the tile is asked for again in the same step, so the system's last
     * drawn tile, with the names, is replaced by "Unlock to talk".
     */
    fun locked(context: android.content.Context) {
      TalkTileNames(EncryptedTalkTileStore.of(context)).shown(unlocked = false)
      update(context)
    }
  }
}
