package bot.tafs.app

import bot.tafs.app.kiff.Ask
import bot.tafs.app.kiff.AskAct
import bot.tafs.app.kiff.Asks
import bot.tafs.app.kiff.KiffClient
import java.security.MessageDigest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** A computer's ask (design/add-this-mac.md): the phone draws and signs only the acts it has an approval screen for. */
class AsksTest {
  private val kiff = "https://api.kiff.dev"
  private val tafs = "https://cloud.tafs.kiff.dev"

  private fun sha(s: String) = MessageDigest.getInstance("SHA-256").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }
  private fun ask(url: String, method: String = "POST", body: String = "{}", hash: String = sha(body)) =
    Ask(id = "ask_1", status = "open", computerName = "Mac", method = method, url = url, body = body, bodySha256 = hash)

  @Test fun eachAskableActIsReadOnItsOwnServicesHost() {
    assertEquals(AskAct.ConfirmDraft("d_1"), Asks.act(ask("$kiff/v1/me/agent-drafts/d_1/confirm"), kiff, tafs))
    assertEquals(AskAct.NewCard, Asks.act(ask("$kiff/v1/me/mandates"), kiff, tafs))
    assertEquals(AskAct.ExtraRoom("c_9"), Asks.act(ask("$kiff/v1/me/mandates/c_9/extra-room"), kiff, tafs))
    // A Card's id is its maker's: any URL-safe one is read as it is.
    assertEquals(AskAct.ExtraRoom("inbox.v2~a-b_c"), Asks.act(ask("$kiff/v1/me/mandates/inbox.v2~a-b_c/extra-room"), kiff, tafs))
    assertEquals(AskAct.Switch("t_1", 3), Asks.act(ask("$tafs/v1/tafs/t_1/versions/3/switch"), kiff, tafs))
    assertEquals(AskAct.GoBack("t_1", 4), Asks.act(ask("$tafs/v1/tafs/t_1/versions/4/go-back"), kiff, tafs))
    assertEquals(AskAct.Live("t_1", 2), Asks.act(ask("$tafs/v1/tafs/t_1/versions/2/live"), kiff, tafs))
    assertEquals(AskAct.TrialInstall("t_1"), Asks.act(ask("$tafs/v1/tafs/t_1/trial/install"), kiff, tafs))
  }

  /** Never drawn, so never signed: anything the phone has no screen for, or anywhere it doesn't already talk to. */
  @Test fun anythingElseIsNeverDrawn() {
    val no = listOf(
      // A route that adds a device or changes sign-in: never askable, and never drawn here either.
      ask("$kiff/v1/me/pairings"),
      ask("$kiff/v1/me/devices/dev_1"),
      ask("$kiff/v1/me/sign-in"),
      // One service's route on the other's host.
      ask("$tafs/v1/me/mandates"),
      ask("$kiff/v1/tafs/t_1/versions/3/switch"),
      // Not plain https on our own host.
      ask("http://api.kiff.dev/v1/me/mandates"),
      ask("https://evil.example/v1/me/mandates"),
      ask("https://api.kiff.dev.evil.example/v1/me/mandates"),
      ask("https://user@api.kiff.dev/v1/me/mandates"),
      ask("https://api.kiff.dev:8443/v1/me/mandates"),
      ask("$kiff/v1/me/mandates?as=trial"),
      ask("$kiff/v1/me/mandates#x"),
      // Not the act's exact shape.
      ask("$kiff/v1/me/mandates", method = "DELETE"),
      ask("$kiff/v1/me/agent-drafts//confirm"),
      ask("$tafs/v1/tafs/t_1/versions/03/switch"),
      ask("$tafs/v1/tafs/t_1/versions/0/live"),
      ask("$tafs/v1/tafs/t_1/versions/3/delete"),
      ask("$tafs/v1/tafs/t_1/trial"),
      // An id that isn't plain: an encoded dot or slash a server might decode, a dot step, or one too long.
      ask("$kiff/v1/me/agent-drafts/%2e%2e/confirm"),
      ask("$kiff/v1/me/agent-drafts/a%2Fb/confirm"),
      ask("$kiff/v1/me/mandates/../extra-room"),
      ask("$kiff/v1/me/mandates/./extra-room"),
      ask("$kiff/v1/me/agent-drafts/${"a".repeat(129)}/confirm"),
      ask("not a url"),
    )
    for (a in no) assertNull("${a.method} ${a.url}", Asks.act(a, kiff, tafs))
  }

  /** The body the phone would send is the one KIFF stored: a body that doesn't hash to it is never drawn. */
  @Test fun aBodyThatIsntTheStoredOneIsNeverDrawn() {
    assertTrue(Asks.bodyMatches(ask("$kiff/v1/me/mandates", body = """{"budget":20}""")))
    assertNull(Asks.act(ask("$kiff/v1/me/mandates", body = """{"budget":2000}""", hash = sha("""{"budget":20}""")), kiff, tafs))
    assertNull(Asks.act(ask("$kiff/v1/me/mandates", hash = ""), kiff, tafs))
    assertFalse(Asks.bodyMatches(ask("$kiff/v1/me/mandates", hash = "ab")))
  }

  /** Declining is the phone's answer: signed, and by the approval key, as KIFF takes it. */
  @Test fun aDeclineIsSignedByTheApprovalKey() {
    val path = Asks.declinePath("ask_1")
    assertEquals("/v1/me/asks/ask_1/decline", path)
    assertTrue(KiffClient.signsSetup(path))
    assertTrue(KiffClient.grantsAuthority("POST", path))
    assertFalse(Asks.isDecline("/v1/me/asks"))
    assertFalse(Asks.isDecline("/v1/me/asks//decline"))
  }
}
