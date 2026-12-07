package bot.tafs.app

import bot.tafs.app.kiff.TafsCloud
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Every `GET /v1/setup` says this app checks the account's item tools (`X-Tafs-Item-Tools: 1`): tafs cloud adds them to the
 * batch and the step's group only for an app that says so, and this build's `CardStepCheck.batchMatches` holds them to tafs
 * cloud's items server (CardStepTest). A read that leaves the header out would get no item tools, and items would stay off for
 * the account. Fails when one of the three reads drops it (plant: `setup()` back on a plain `get`).
 */
class SetupItemToolsHeaderTest {
  private val transport = FakeTransport()
  private val cloud = TafsCloud(transport, token = "at_1")

  @Test fun everySetupReadSaysThisAppChecksTheItemTools() = runTest {
    transport.answer("GET /v1/setup", 200, """{"setup":null,"tools":null}""")
    cloud.setup()
    cloud.coachTools()
    cloud.setupRead()
    val reads = transport.requestsTo("GET /v1/setup")
    assertEquals(3, reads.size)
    for (r in reads) assertEquals("each read carries the header", "1", r.headers["X-Tafs-Item-Tools"])
    // The first start's read keeps the phone's zone beside it.
    assertEquals(java.time.ZoneId.systemDefault().id, reads.last().headers["X-Time-Zone"])
  }
}
