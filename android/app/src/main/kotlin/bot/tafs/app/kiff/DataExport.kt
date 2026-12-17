package bot.tafs.app.kiff

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.longOrNull

/**
 * "Download my data" (docs/data.md, Download my data): tafs cloud's word on the person's one download, read as it says it.
 * [status] is `none`, `preparing`, `ready` or `failed`; [url] is a minute's link to the .zip, only with `ready`. The app
 * decides nothing here: what it draws follows the status as served.
 */
data class DataExportStatus(
  val status: String,
  val at: String? = null,
  val size: Long? = null,
  val url: String? = null,
  val expires: String? = null,
) {
  val preparing: Boolean get() = status == PREPARING
  val ready: Boolean get() = status == READY && url != null
  val failed: Boolean get() = status == FAILED || (status == READY && url == null)

  companion object {
    const val NONE = "none"
    const val PREPARING = "preparing"
    const val READY = "ready"
    const val FAILED = "failed"

    /**
     * tafs cloud's answer. A status this app doesn't know reads as `none`, so the row offers the tap again rather than a state
     * it can't draw; a link that isn't https to a host, or that carries a user or a password, is no link. Null when the answer
     * isn't an object with a status.
     */
    fun read(body: ByteArray): DataExportStatus? {
      val o = runCatching { KiffClient.json.parseToJsonElement(String(body)) as? JsonObject }.getOrNull() ?: return null
      fun text(name: String) = (o[name] as? JsonPrimitive)?.takeIf { it.isString }?.content?.ifEmpty { null }
      val status = text("status") ?: return null
      return DataExportStatus(
        status = if (status in listOf(NONE, PREPARING, READY, FAILED)) status else NONE,
        at = text("at"),
        size = (o["size"] as? JsonPrimitive)?.takeIf { !it.isString }?.longOrNull?.takeIf { it >= 0 },
        url = text("url")?.takeIf { usableLink(it) },
        expires = text("expires"),
      )
    }

    /** An https link to a host with no user or password in it, as tafs cloud, Linux and Windows hold a download link. */
    fun usableLink(link: String): Boolean = link.startsWith("https://") &&
      runCatching { java.net.URI(link) }.getOrNull()?.let { it.host != null && it.rawUserInfo == null } == true
  }
}
