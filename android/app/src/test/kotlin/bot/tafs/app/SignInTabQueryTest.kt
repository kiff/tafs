package bot.tafs.app

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory

/**
 * An app's sign-in opens in the browser's private tab where it has one (`BrowserVendorSignIn(privateBrowsing = true)`), found
 * through `CustomTabsClient.getPackageName`. From Android 11 a browser's tab service is seen only by an app whose manifest asks
 * for it in `<queries>`; without that, no browser is found and the sign-in opens in an ordinary tab.
 */
class SignInTabQueryTest {
  @Test fun theManifestAsksToSeeABrowsersTabService() {
    val doc = DocumentBuilderFactory.newInstance().apply { isNamespaceAware = true }.newDocumentBuilder()
      .parse(File("src/main/AndroidManifest.xml"))
    val queries = doc.getElementsByTagName("queries")
    var actions = emptyList<String>()
    for (i in 0 until queries.length) {
      val found = (queries.item(i) as org.w3c.dom.Element).getElementsByTagName("action")
      actions = actions + (0 until found.length).map {
        (found.item(it) as org.w3c.dom.Element).getAttributeNS("http://schemas.android.com/apk/res/android", "name")
      }
    }
    assertTrue("queries ask for $actions", "android.support.customtabs.action.CustomTabsService" in actions)
  }

  @Test fun theSignInTabStillAsksForAPrivateBrowser() {
    val app = File("src/main/kotlin/bot/tafs/app/TafsApplication.kt").readText()
    assertTrue(app.contains("BrowserVendorSignIn(this, privateBrowsing = true)"))
    val tab = File("src/main/kotlin/bot/tafs/app/kiff/BrowserVendorSignIn.kt").readText()
    assertTrue(tab.contains("CustomTabsClient.getPackageName(context, null)"))
  }
}
