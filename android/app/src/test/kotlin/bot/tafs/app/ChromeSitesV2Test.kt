package bot.tafs.app

import bot.tafs.app.kiff.ChromePairing
import bot.tafs.app.kiff.ChromePairing.NamedSite
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * The v2 statement a phone signs for a paired Chrome with no site list (docs/chrome.md "Crypto"): label, a zero byte, then JCS of
 * `{chrome_id, grant, scope:"full", sites:[{site, acts}]}`, sites sorted by name, acts sorted. The bytes are written out here by
 * hand, as the iPhone pins them, so both phones and the extension sign and check the same bytes.
 */
class ChromeSitesV2Test {
  private fun expected(jcs: String) = "tafs-chrome/sites/v2".toByteArray() + byteArrayOf(0) + jcs.toByteArray()

  @Test fun twoNamedSitesSignAsPinnedWhateverOrderTheyCameIn() {
    val sites = listOf(NamedSite("shop.example", listOf("upload", "submit")), NamedSite("paypal.com", listOf("submit", "sign_in")))
    assertArrayEquals(
      expected("""{"chrome_id":"chrome_1","grant":"grt_1","scope":"full","sites":[{"acts":["sign_in","submit"],"site":"paypal.com"},{"acts":["submit","upload"],"site":"shop.example"}]}"""),
      ChromePairing.sitesV2Bytes("chrome_1", "grt_1", "full", sites),
    )
  }

  @Test fun aJobThatOnlyReadsSignsAnEmptyList() {
    assertArrayEquals(
      expected("""{"chrome_id":"chrome_1","grant":"grt_1","scope":"full","sites":[]}"""),
      ChromePairing.sitesV2Bytes("chrome_1", "grt_1", "full", emptyList()),
    )
  }

  /** A site named with no kind of write is named to read only (mail, health, government): signed with an empty acts list. */
  @Test fun aSiteNamedToReadOnlySignsAnEmptyActsList() {
    val sites = listOf(NamedSite("shop.example", listOf("submit")), NamedSite("mail.example", emptyList()))
    assertArrayEquals(
      expected("""{"chrome_id":"chrome_1","grant":"grt_1","scope":"full","sites":[{"acts":[],"site":"mail.example"},{"acts":["submit"],"site":"shop.example"}]}"""),
      ChromePairing.sitesV2Bytes("chrome_1", "grt_1", "full", sites),
    )
  }

  /** Nothing is signed over a list the extension or planque would read another way. */
  @Test fun aListThatIsntWellFormedIsNeverSigned() {
    val ok = NamedSite("shop.example", listOf("submit"))
    assertNull("a site twice", ChromePairing.sitesV2Bytes("chrome_1", "grt_1", "full", listOf(ok, ok)))
    assertNull("an act twice", ChromePairing.sitesV2Bytes("chrome_1", "grt_1", "full", listOf(NamedSite("shop.example", listOf("submit", "submit")))))
    assertNull("an unknown act", ChromePairing.sitesV2Bytes("chrome_1", "grt_1", "full", listOf(NamedSite("shop.example", listOf("send")))))
    assertNull("an empty site", ChromePairing.sitesV2Bytes("chrome_1", "grt_1", "full", listOf(NamedSite("", listOf("submit")))))
    assertNull("a scope other than full", ChromePairing.sitesV2Bytes("chrome_1", "grt_1", "listed", listOf(ok)))
    assertNull("no Chrome", ChromePairing.sitesV2Bytes("", "grt_1", "full", listOf(ok)))
  }
}
