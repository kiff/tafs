package bot.tafs.app.kiff

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * A switch's ⓘ sheet, as tafs cloud serves it (docs/doors.md): its title, then its sections (what it does, why it starts as
 * it does, what could go wrong, when to use it), each a heading and its text, with the taf's own facts in tafs cloud's words.
 * An email door's two answer settings carry one (`words.proven_senders.sheet`, `words.replies.sheet`), and so do pairing
 * (`words.pair_sheet`), Pause every start (the knob's `pause_sheet`) and Halt all (`GET /v1/halt`'s `sheet`). The app adds no
 * words of its own: a sheet that isn't whole is none, and no ⓘ is drawn.
 */
data class SettingSheet(val title: String, val sections: List<Section>) {
  data class Section(val heading: String, val text: String)

  companion object {
    /**
     * The sheet [served] holds, only when whole: a title and at least one section, each an object with a heading and a
     * text, none of them blank. Anything else (a section that isn't an object, a field that isn't text) is none, and takes
     * nothing else of the answer with it: the field is read apart from the rest of the answer.
     */
    fun read(served: JsonElement?): SettingSheet? {
      val sheet = served as? JsonObject ?: return null
      val title = text(sheet["title"]) ?: return null
      val items = sheet["sections"] as? JsonArray ?: return null
      if (items.isEmpty()) return null
      val sections = items.map { item ->
        val o = item as? JsonObject ?: return null
        Section(text(o["heading"]) ?: return null, text(o["text"]) ?: return null)
      }
      return SettingSheet(title, sections)
    }

    private fun text(e: JsonElement?): String? =
      (e as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim()?.takeIf { it.isNotEmpty() }
  }
}
