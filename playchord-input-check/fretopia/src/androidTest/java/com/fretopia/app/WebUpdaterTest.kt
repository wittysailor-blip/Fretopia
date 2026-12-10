package com.fretopia.app

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/**
 * Downloads from the live site (https://fretopia.vercel.app). It pretends the phone holds an older index.html,
 * then checks that the updater fetches the live one, verifies it, and serves it in place of the bundled copy.
 */
@RunWith(AndroidJUnit4::class)
class WebUpdaterTest {
    private val ctx = InstrumentationRegistry.getInstrumentation().targetContext

    @Test
    fun downloadsChangedFilesVerifiesThemAndServesThem() {
        val root = File(ctx.filesDir, "web").apply { deleteRecursively(); mkdirs() }
        val bundled = ctx.assets.open("web/app-files.json").use { JSONObject(it.readBytes().decodeToString()) }
        // An "older" copy: same list, but index.html differs.
        val old = File(root, "w-old").apply { mkdirs() }
        File(old, "index.html").writeText("<html>old</html>")
        bundled.getJSONObject("files").put("index.html", WebUpdater.sha256("<html>old</html>".toByteArray()))
        File(old, WebUpdater.MANIFEST).writeText(bundled.toString())
        File(root, "active.json").writeText(JSONObject().put("dir", "w-old").put("app", 7L).toString())

        val u = WebUpdater(ctx, appVersionCode = 7L)
        assertEquals(old, u.activeDir)
        val served0 = u.pathHandler().handle("web/index.html")!!.data.use { it.readBytes().decodeToString() }
        assertEquals("<html>old</html>", served0)

        val r = u.check()
        // Before the first deploy that publishes app-files.json there is nothing to download yet.
        assumeTrue("the live site has no ${WebUpdater.MANIFEST} yet ($r)", !(r is WebUpdater.Result.Failed && r.error.contains("HTTP 404")))
        // A build ahead of the live site (a branch before deploy) correctly refuses to go back to the older copy.
        assumeTrue("this build is newer than the live site ($r)", !(r is WebUpdater.Result.Skipped && r.reason.contains("older")))
        assertTrue("expected an update, got $r", r is WebUpdater.Result.Updated)
        assertTrue("index.html should have been downloaded", (r as WebUpdater.Result.Updated).downloaded >= 1)
        u.applyPending()
        val dir = u.activeDir!!
        assertTrue(dir.name.startsWith("w-") && dir.name != "w-old")
        assertTrue("the old copy is removed", !old.exists())

        val live = JSONObject(File(dir, WebUpdater.MANIFEST).readText()).getJSONObject("files")
        for (k in live.keys()) assertEquals(k, live.getString(k), WebUpdater.sha256(File(dir, k).readBytes()))
        val served = u.pathHandler().handle("web/index.html")!!.data.use { it.readBytes().decodeToString() }
        assertTrue(served.contains("Fretopia"))

        // Same list again: nothing to do.
        assertEquals(WebUpdater.Result.UpToDate, u.check())

        // A new app version starts again from its own bundled copy.
        assertEquals(null, WebUpdater(ctx, appVersionCode = 8L).activeDir)
        root.deleteRecursively()
    }

    @Test
    fun theLatestGithubReleaseCanBeRead() {
        // Network check of the release feed the app uses (null is fine before the first release exists). GitHub's API
        // turns away unauthenticated calls from busy CI addresses with HTTP 403 (rate limit): that skips the check
        // rather than failing it, since it says nothing about the app.
        val r = try { AppUpdater.latest() } catch (e: java.io.IOException) {
            assumeTrue("GitHub API refused the call: ${e.message}", e.message?.contains("403") != true && e.message?.contains("429") != true)
            throw e
        }
        if (r != null) assertTrue(r.apkUrl.endsWith(".apk") && r.versionCode > 1000)
    }
}
