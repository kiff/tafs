package bot.tafs.app

import bot.tafs.app.model.Words
import bot.tafs.app.views.boxHint
import org.junit.Assert.assertEquals
import org.junit.Test

/** The chat box's empty line: Coach's own chat asks for anything about the tafs, as iPhone and iPad do. */
class BoxHintTest {
  @Test fun coachsChatAsksAnythingAboutTheTafs() {
    assertEquals(Words.Coach.askAnything, boxHint(thinking = false, coach = true, name = null))
    assertEquals(Words.Coach.askAnything, boxHint(thinking = false, coach = true, name = "Coach"))
  }

  @Test fun aTafsChatNamesTheTaf() {
    assertEquals(Words.Chat.messageTaf("Refunds"), boxHint(thinking = false, coach = false, name = "Refunds"))
    assertEquals(Words.Chat.messageYourTaf, boxHint(thinking = false, coach = false, name = null))
  }

  @Test fun whileItWorksTheNextMessageWinsEverywhere() {
    assertEquals(Words.Chat.writeNext, boxHint(thinking = true, coach = true, name = null))
    assertEquals(Words.Chat.writeNext, boxHint(thinking = true, coach = false, name = "Refunds"))
  }
}
