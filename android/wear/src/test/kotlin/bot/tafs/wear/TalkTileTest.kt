package bot.tafs.wear

import bot.tafs.watchlink.TafLine
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The Talk tile (docs/watch-wear.md): up to four names, kept only while the watch is unlocked, forgotten on lock, with no screen lock
 * and at sign-out, and drawn again as the watch locks; a tap calls only after checking the lock and the taf again (the
 * conditions for the tile, 13 Dec).
 */
class TalkTileTest {
  private class Memory : TalkTileNames.Store {
    var kept: List<TalkTileNames.Named>? = null
    override fun read() = kept
    override fun write(names: List<TalkTileNames.Named>) { kept = names }
    override fun clear() { kept = null }
  }

  private fun taf(id: String, halted: Boolean = false) = TafLine(tafId = id, name = "Taf $id", state = "Ready", halted = halted)

  @Test fun unlockedItKeepsUpToFourIdsAndNamesAndNothingElse() {
    val memory = Memory()
    TalkTileNames(memory).saw(listOf(taf("a"), taf("b"), taf("c"), taf("d"), taf("e")), unlocked = true)
    assertEquals(listOf("a", "b", "c", "d"), memory.kept!!.map { it.tafId })
    assertEquals("Taf a", memory.kept!![0].name)
    assertEquals(listOf("a", "b", "c", "d"), TalkTileNames(memory).shown(unlocked = true).map { it.tafId })
  }

  @Test fun lockedOrWithNoScreenLockNothingIsKeptAndWhatWasIsForgotten() {
    val memory = Memory().apply { kept = listOf(TalkTileNames.Named("a", "Taf a")) }
    TalkTileNames(memory).saw(listOf(taf("b")), unlocked = false)
    assertNull("no write while locked or with no screen lock, and what was kept goes", memory.kept)
    memory.kept = listOf(TalkTileNames.Named("a", "Taf a"))
    assertEquals(emptyList<TalkTileNames.Named>(), TalkTileNames(memory).shown(unlocked = false))
    assertNull("the next tile drawn while locked forgets the names", memory.kept)
  }

  @Test fun signingOutForgetsThem() {
    val memory = Memory().apply { kept = listOf(TalkTileNames.Named("a", "Taf a")) }
    TalkTileNames(memory).signedOut()
    assertNull(memory.kept)
  }

  @Test fun theAppNeverAsksForTheSystemsLockListener() {
    // KeyguardManager.addKeyguardLockedStateListener needs a permission only system apps hold: calling it would throw at every start.
    val app = File("src/main/kotlin/bot/tafs/wear/WatchApplication.kt").readText()
    assertFalse(app.contains("addKeyguardLockedStateListener"))
    assertFalse(File("src/main/AndroidManifest.xml").readText().contains("SUBSCRIBE_TO_KEYGUARD_LOCKED_STATE"))
    // The tile is drawn again as often as the names' entry ends, so a lock it didn't hear leaves them up at most that long.
    assertTrue(File("src/main/kotlin/bot/tafs/wear/TalkTileService.kt").readText().contains("FRESHNESS_MS = TalkTile.NAMES_WINDOW_MS"))
  }

  @Test fun onlyTheTilesOwnTokenStartsACallAndOnlyOnce() {
    val memory = Memory()
    var n = 0
    val names = TalkTileNames(memory) { "tok" + (++n) }
    names.saw(listOf(taf("a")), unlocked = true)
    assertEquals("tok1", memory.kept!!.single().token)
    // Another app's intent: no token, or a wrong one, calls no one.
    assertFalse(names.claim("a", null, unlocked = true))
    assertFalse(names.claim("a", "", unlocked = true))
    assertFalse(names.claim("a", "tok9", unlocked = true))
    assertFalse("another taf's id with the right token", names.claim("b", "tok1", unlocked = true))
    // A redraw keeps the token, so a tile drawn a moment ago still calls.
    names.saw(listOf(taf("a"), taf("b")), unlocked = true)
    assertEquals(setOf("tok1"), memory.kept!!.map { it.token }.toSet())
    assertTrue(names.claim("a", "tok1", unlocked = true))
    assertFalse("the same tap never calls twice", names.claim("a", "tok1", unlocked = true))
    assertEquals(setOf("tok2"), memory.kept!!.map { it.token }.toSet())
    // Locked: no call, and the names and token go.
    assertFalse(names.claim("a", "tok2", unlocked = false))
    assertNull(memory.kept)
    val watch = File("src/main/kotlin/bot/tafs/wear/WatchActivity.kt").readText()
    assertTrue(watch.contains("talkTile.claim(id, token, TalkTileService.unlocked(this))) tileCall.value = id"))
    assertTrue("no other way into a tile's call", Regex("tileCall\\.value = id").findAll(watch).count() == 1)
  }

  @Test fun aTapCallsOnlyUnlockedForATafStillListedAndNotHalted() {
    val tafs = listOf(taf("a"), taf("h", halted = true))
    assertTrue(TalkTile.mayCall("a", tafs, unlocked = true))
    assertFalse("locked", TalkTile.mayCall("a", tafs, unlocked = false))
    assertFalse("halted", TalkTile.mayCall("h", tafs, unlocked = true))
    assertFalse("gone from this account", TalkTile.mayCall("x", tafs, unlocked = true))
  }

  @Test fun theNamedEntryEndsWithinTheWindowAndANameFreeDefaultFollows() {
    val now = 1_765_640_000_000L
    val names = listOf(TalkTileNames.Named("a", "Taf a"))
    val entries = TalkTile.timeline(names, now)
    assertEquals(2, entries.size)
    assertEquals(names, entries[0].names)
    assertTrue("the named entry ends, no later than the window", entries[0].endsAt != null && entries[0].endsAt!! <= now + TalkTile.NAMES_WINDOW_MS)
    assertEquals(2 * 60 * 1000L, TalkTile.NAMES_WINDOW_MS)
    assertEquals("the default has no names and no end", TalkTile.Entry(emptyList(), null), entries[1])
    assertEquals(listOf(TalkTile.Entry(emptyList(), null)), TalkTile.timeline(emptyList(), now))
    val service = File("src/main/kotlin/bot/tafs/wear/TalkTileService.kt").readText()
    assertTrue("the end goes to the system's renderer", service.contains("entry.setValidity(TimelineBuilders.TimeInterval.Builder().setStartMillis(now).setEndMillis(end).build())"))
  }

  @Test fun theLockClearsTheNamesAndDrawsTheTileAgainInOneStep() {
    val service = File("src/main/kotlin/bot/tafs/wear/TalkTileService.kt").readText()
    val locked = service.substringAfter("fun locked(").substringBefore("\n    }\n")
    assertTrue(locked.contains("shown(unlocked = false)") && locked.contains("update(context)"))
    val app = File("src/main/kotlin/bot/tafs/wear/WatchApplication.kt").readText()
    assertTrue(app.contains("if (!TalkTileService.unlocked(context)) TalkTileService.locked(context)"))
    assertTrue(app.contains("Intent.ACTION_SCREEN_OFF"))
    // Each tile request checks the lock itself, so a tile asked for while locked draws no name.
    assertTrue(service.contains("TalkTile.timeline(names.shown(open), now)"))
    assertTrue("the lock is read on every request, never assumed", service.contains(".setTileTimeline(timeline(unlocked(this)))"))
    assertTrue(service.contains("context.getSystemService(android.app.KeyguardManager::class.java)?.let { it.isDeviceSecure && !it.isDeviceLocked } == true"))
    val watch = File("src/main/kotlin/bot/tafs/wear/WatchActivity.kt").readText()
    assertTrue(watch.contains("talkTile.signedOut()"))
    assertTrue("the tap is checked again, never trusted from the tile", watch.contains("if (TalkTile.mayCall(id, tileTafs, TalkTileService.unlocked(this@WatchActivity))) callTaf(id)"))
  }

  @Test fun nothingOfTheWatchMovesToAnotherDevice() {
    // allowBackup="false" covers cloud backup only up to Android 11; from 12, the rules must exclude both ways.
    val manifest = File("src/main/AndroidManifest.xml").readText()
    assertTrue(manifest.contains("android:allowBackup=\"false\""))
    assertTrue(manifest.contains("android:dataExtractionRules=\"@xml/data_extraction_rules\""))
    val rules = File("src/main/res/xml/data_extraction_rules.xml").readText()
    for (part in listOf("<cloud-backup>", "<device-transfer>")) {
      val body = rules.substringAfter(part).substringBefore("</" + part.drop(1))
      for (domain in listOf("root", "file", "database", "sharedpref", "external")) {
        assertTrue("$part excludes $domain", body.contains("<exclude domain=\"$domain\" path=\".\" />"))
      }
      assertFalse("$part includes nothing", body.contains("<include"))
    }
  }

  @Test fun everyWipeClearsThePinsAndTheTilesNamesOpenOrClosed() {
    // Closed: the stores' own wipe (KeptResults.Stores.wipe, from the phone's signed-out message) runs forgetAccount.
    val results = File("src/main/kotlin/bot/tafs/wear/AskResults.kt").readText()
    val others = results.substringAfter("others = {").substringBefore("},")
    assertTrue(others.contains("TalkTile.forgetAccount(context)"))
    // forgetAccount clears the pins, the names and the token, and redraws the tile at once, not when its 2-minute entry ends.
    val forget = File("src/main/kotlin/bot/tafs/wear/TalkTile.kt").readText().substringAfter("fun forgetAccount(").substringBefore("\n  }\n")
    assertTrue(forget.contains("PinnedTafs(context.getSharedPreferences(PinnedTafs.PREFS, android.content.Context.MODE_PRIVATE)).clear()"))
    assertTrue(forget.contains("TalkTileNames(EncryptedTalkTileStore.of(context)).signedOut()"))
    assertTrue("the redraw", forget.contains("TalkTileService.update(context)"))
    // Open: the model's wiped hook, which every wipe path calls (a phone sign-out, a read that says so, another account's mark).
    val watch = File("src/main/kotlin/bot/tafs/wear/WatchActivity.kt").readText()
    val wiped = watch.substringAfter("wiped = {").substringBefore("},")
    assertTrue(wiped.contains("pinned.clear()") && wiped.contains("talkTile.signedOut()") && wiped.contains("TalkTileService.update(this)"))
    assertTrue(watch.contains("getSharedPreferences(PinnedTafs.PREFS, MODE_PRIVATE)"))
  }
}
