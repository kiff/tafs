package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import java.time.Instant
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A phone door's own greeting (docs/doors.md): what every caller hears first. The owner writes the opening and picks a language
 * tafs cloud offers; setting it is signed with the approval key over exactly the request sent, clearing it is a tap. tafs cloud's
 * own line after the opening, and every word of the sheet, are tafs cloud's: the app draws the sheet only with them.
 */
class DoorGreetingTest {
  private val transport = FakeTransport()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  private val secrets = InMemorySecretStore()
  private val t0 = Instant.parse("2026-12-16T09:00:00Z")
  private val base = "/v1/tafs/taf_1/doors"
  private val patch = "PATCH $base/door_ph"

  private val words =
    """"words":{"greeting":{"title":"Greeting","line":"What callers hear first, before their message.","hint":"You've reached Acme's orders line",
        "fixed_line":"An AI assistant working for Acme reads the messages left on this line and prepares the replies.",
        "on_prompt":"Set what every caller to Refunds hears first","clear":"Use the line's own greeting",
        "languages":[{"code":"en-US","name":"English (United States)"},{"code":"es-US","name":"Spanish (United States)"}]}}"""

  private fun phoneDoor(greeting: String = "null", withWords: Boolean = true) =
    """{"id":"door_ph","app":"phone","kind":"phone","label":"Phone","open":true,"address":"+573000000000","proof":"none",
        "how":"Anyone can call","keys":[],"today":0,"limit":20,"resting":false,"greeting":$greeting${if (withWords) ",$words" else ""}}"""

  private val emailDoor =
    """{"id":"door_1","app":"email","kind":"email","label":"Email","open":true,"address":"refunds@tafs.example","proof":"proven",
        "how":"It checks the sender's server signed the message","keys":[],"today":0,"limit":20,"resting":false}"""

  private fun reads(door: String) {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","tenant_display_name":"Acme"}""")
    transport.answer("GET /v1/home", 200,
      """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[],"doors_offered":["email","phone"]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{"refunds-1":{"use":true,"oversee":true,"manage":true}}}""")
    transport.answer("GET $base", 200, """{"doors":[$door],"apps":[],"knocks":[]}""")
  }

  private suspend fun model(): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return testModel(auth = auth, transport = transport, secrets = secrets, signer = signer, clock = { t0 }, start = false).also { it.restore() }
  }

  private suspend fun shown(m: AppModel) = m.state.value.doors["refunds-1"]!!.doors.single()

  @Test fun aPhoneDoorReadsItsGreetingAndTafsCloudsWordsForTheSheet() = runTest {
    reads(phoneDoor(greeting = """{"opening":"You've reached Acme","language":"en-US"}"""))
    val m = model()
    m.loadDoors("refunds-1")
    val door = shown(m)
    assertEquals("You've reached Acme", door.greeting?.opening)
    assertEquals("en-US", door.greeting?.language)
    assertNotNull(door.words?.greetingShown)
    val w = door.words!!.greetingShown!!
    assertEquals("Greeting", w.title)
    assertTrue(w.fixedLine.startsWith("An AI assistant working for Acme"))
    assertEquals(listOf("en-US", "es-US"), w.languages.map { it.code })
  }

  @Test fun noGreetingIsNullAndASheetWithoutAllItsWordsIsNotDrawn() = runTest {
    reads(phoneDoor().replace("\"on_prompt\":\"Set what every caller to Refunds hears first\",", ""))
    val m = model()
    m.loadDoors("refunds-1")
    val door = shown(m)
    assertNull(door.greeting)
    assertNull("no fingerprint words, no sheet", door.words?.greetingShown)
  }

  @Test fun settingItIsSignedOverExactlyTheRequestSent() = runTest {
    reads(phoneDoor())
    val set = """{"opening":"You've reached \"Acme\" orders","language":"es-US"}"""
    transport.answer(patch, 200, """{"door":${phoneDoor(greeting = set)}}""")
    val m = model()
    m.loadDoors("refunds-1")
    m.setDoorGreeting("refunds-1", shown(m), "You've reached \"Acme\" orders", "es-US", reason = "Set what every caller to Refunds hears first")
    val sent = transport.requestsTo(patch).single()
    val body = KiffClient.json.parseToJsonElement(String(sent.body!!)).jsonObject
    assertEquals(setOf("greeting"), body.keys)
    val g = body["greeting"]!!.jsonObject
    assertEquals("You've reached \"Acme\" orders", g["opening"]!!.jsonPrimitive.content)
    assertEquals("es-US", g["language"]!!.jsonPrimitive.content)
    val header = sent.headers["KIFF-Device-Signature"]!!
    val at = header.substringAfter("t=").substringBefore(",")
    val message = KiffClient.requestMessage("t_01", "PATCH", "$base/door_ph", sent.body!!, at)
    val key = java.security.KeyFactory.getInstance("EC").generatePublic(java.security.spec.X509EncodedKeySpec(signer.approvalPublicKeyDER))
    assertTrue("the approval key signed it", java.security.Signature.getInstance("SHA256withECDSA").run {
      initVerify(key); update(message); verify(java.util.Base64.getDecoder().decode(header.substringAfter("v1=").substringBefore(",")))
    })
    assertEquals(listOf("Set what every caller to Refunds hears first"), auth.asked)
    assertEquals("es-US", shown(m).greeting?.language)
  }

  @Test fun clearingItIsATapNeverSigned() = runTest {
    reads(phoneDoor(greeting = """{"opening":"You've reached Acme","language":"en-US"}"""))
    transport.answer(patch, 200, """{"door":${phoneDoor()}}""")
    val m = model()
    m.loadDoors("refunds-1")
    m.clearDoorGreeting("refunds-1", shown(m))
    val sent = transport.requestsTo(patch).single()
    assertEquals("""{"greeting":null}""", String(sent.body!!))
    assertNull(sent.headers["KIFF-Device-Signature"])
    assertTrue(auth.asked.isEmpty())
    assertNull(shown(m).greeting)
  }

  @Test fun aClosedFingerprintSendsNothing() = runTest {
    reads(phoneDoor())
    val m = model()
    m.loadDoors("refunds-1")
    auth.fails = bot.tafs.app.signing.PromptClosed()
    m.setDoorGreeting("refunds-1", shown(m), "You've reached Acme", "en-US", reason = "Set what every caller to Refunds hears first")
    assertTrue(transport.requestsTo(patch).isEmpty())
    assertNull(shown(m).greeting)
  }

  @Test fun onlyAPhoneDoorTakesAGreeting() = runTest {
    reads(emailDoor)
    val m = model()
    m.loadDoors("refunds-1")
    m.setDoorGreeting("refunds-1", shown(m), "Hello", "en-US", reason = "x")
    m.clearDoorGreeting("refunds-1", shown(m))
    assertTrue(transport.requests.none { it.method == "PATCH" })
  }

  @Test fun aRefusalIsShownInTafsCloudsWordsAndTheGreetingStaysAsItWas() = runTest {
    reads(phoneDoor(greeting = """{"opening":"You've reached Acme","language":"en-US"}"""))
    transport.answer(patch, 409, """{"error":"the greeting names the business: give the account its name first, in its brand",
      "words":"Give the account its name first, in its brand: the greeting names it."}""")
    val m = model()
    m.loadDoors("refunds-1")
    m.setDoorGreeting("refunds-1", shown(m), "New words", "en-US", reason = "Set what every caller to Refunds hears first")
    val doors = m.state.value.doors["refunds-1"]!!
    assertEquals("You've reached Acme", doors.doors.single().greeting?.opening)
    assertTrue("the refusal is said", doors.error.orEmpty().contains("Give the account its name first"))
  }

  /** Today's refusals carry only tafs cloud's English `error` and a `code`: the app says its own line, never the English. */
  @Test fun aRefusalWithoutWordsIsSaidInTheAppsOwnLineAndNothingChanges() = runTest {
    reads(phoneDoor(greeting = """{"opening":"You've reached Acme","language":"en-US"}"""))
    transport.answer(patch, 409, """{"error":"the greeting names the business: give the account its name first, in its brand","code":"greeting_no_business"}""")
    val m = model()
    m.loadDoors("refunds-1")
    m.setDoorGreeting("refunds-1", shown(m), "New words", "en-US", reason = "Set what every caller to Refunds hears first")
    val doors = m.state.value.doors["refunds-1"]!!
    assertEquals("You've reached Acme", doors.doors.single().greeting?.opening)
    assertTrue("something is said", !doors.error.isNullOrBlank())
    assertTrue("never tafs cloud's English error", !doors.error!!.contains("give the account its name first"))
  }
}
