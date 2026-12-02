package com.fretopia.app

import android.content.Context
import android.net.Uri
import android.util.Log
import android.webkit.WebResourceResponse
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLConnection
import java.security.MessageDigest

/**
 * Keeps the app's copy of the Fretopia web app in step with the live site, so a change pushed to GitHub
 * reaches the phone without a new APK.
 *
 * The site publishes `app-files.json`: every web file the app keeps, with its SHA-256. The app downloads only
 * the files whose hash differs from the copy it has, checks each against the list, and switches to the new copy
 * only when every file is present and correct. The switch takes effect the next time the page loads.
 * Until a download succeeds the app uses the copy bundled in the APK, so it always works offline.
 */
class WebUpdater(
    private val context: Context,
    private val siteUrls: List<String> = SITES,
    private val appVersionCode: Long = BuildConfig.VERSION_CODE.toLong(),
) {
    private val root = File(context.filesDir, "web")
    private val activeFile = File(root, "active.json")

    /** The downloaded copy in use, or null for the copy bundled in the APK. */
    @Volatile
    var activeDir: File? = loadActive()
        private set

    /** A newer copy downloaded since the page last loaded. */
    @Volatile
    var pendingVersion: String? = null
        private set

    private fun loadActive(): File? = try {
        val a = JSONObject(activeFile.readText())
        val dir = File(root, a.getString("dir"))
        // An app update brings its own, newer bundled copy: start again from that.
        if (a.optLong("app", -1) != appVersionCode || !File(dir, MANIFEST).isFile) null else dir
    } catch (_: Exception) {
        null
    }

    /** Serves `/assets/web/...` from the downloaded copy when there is one, otherwise from the APK. */
    fun pathHandler(): WebViewAssetLoader.PathHandler {
        val bundled = WebViewAssetLoader.AssetsPathHandler(context)
        return WebViewAssetLoader.PathHandler { path ->
            val dir = activeDir
            if (dir != null && path.startsWith("web/")) {
                val rel = path.removePrefix("web/")
                val f = File(dir, rel)
                if (rel.isNotEmpty() && f.isFile && f.canonicalPath.startsWith(dir.canonicalPath + File.separator)) {
                    return@PathHandler WebResourceResponse(mimeFor(rel), null, FileInputStream(f))
                }
            }
            bundled.handle(path)
        }
    }

    /** The file list of the copy in use. */
    fun currentManifest(): JSONObject {
        activeDir?.let { d -> runCatching { return JSONObject(File(d, MANIFEST).readText()) } }
        return context.assets.open("web/$MANIFEST").use { JSONObject(it.readBytes().decodeToString()) }
    }

    sealed class Result {
        object UpToDate : Result()
        data class Updated(val version: String, val downloaded: Int) : Result()
        data class Skipped(val reason: String) : Result()
        data class Failed(val error: String) : Result()
    }

    /** Checks the site and downloads a newer copy if there is one. Blocking: call off the main thread. */
    @Synchronized
    fun check(): Result = try {
        // The first site that answers serves the whole update (the backup takes over if the main site is down).
        var siteUrl = siteUrls.first()
        var lastError: Exception? = null
        var remoteBytes: ByteArray? = null
        for (u in siteUrls) {
            try { remoteBytes = get("$u/$MANIFEST"); siteUrl = u; break } catch (e: Exception) { lastError = e }
        }
        if (remoteBytes == null) throw lastError ?: IOException("no site answered")
        val remote = JSONObject(remoteBytes.decodeToString())
        val current = currentManifest()
        when {
            remote.optInt("bridge", 1) > BRIDGE -> Result.Skipped("needs a newer app")
            (remote.optString("v").toIntOrNull() ?: 0) < (current.optString("v").toIntOrNull() ?: 0) -> Result.Skipped("older than this copy")
            sameFiles(remote, current) -> Result.UpToDate
            else -> download(siteUrl, remote, remoteBytes, current)
        }
    } catch (e: Exception) {
        Log.i(TAG, "web update check failed: $e")
        Result.Failed(e.toString())
    }

    private fun download(siteUrl: String, remote: JSONObject, remoteBytes: ByteArray, current: JSONObject): Result {
        val want = remote.getJSONObject("files")
        val have = current.getJSONObject("files")
        val id = sha256(remoteBytes).take(16)
        val dir = File(root, "w-$id")
        val staging = File(root, "staging-$id")
        staging.deleteRecursively()
        var downloaded = 0
        for (rel in want.keys()) {
            require(isSafe(rel)) { "bad path $rel" }
            val hash = want.getString(rel)
            val out = File(staging, rel).also { it.parentFile?.mkdirs() }
            val bytes = if (have.optString(rel) == hash) readCurrent(rel) else null
            val data = if (bytes != null && sha256(bytes) == hash) bytes else get("$siteUrl/" + Uri.encode(rel, "/")).also { downloaded++ }
            if (sha256(data) != hash) throw IOException("$rel does not match the list")
            out.writeBytes(data)
        }
        File(staging, MANIFEST).writeBytes(remoteBytes)
        dir.deleteRecursively()
        if (!staging.renameTo(dir)) throw IOException("could not finish the update")
        val tmp = File(root, "active.tmp")
        tmp.writeText(JSONObject().put("dir", dir.name).put("app", appVersionCode).put("v", remote.optString("v")).toString())
        if (!tmp.renameTo(activeFile)) throw IOException("could not switch to the update")
        val version = remote.optString("v")
        pendingVersion = version
        return Result.Updated(version, downloaded)
    }

    /** Called just before the page (re)loads: from now on serve the newest downloaded copy. */
    fun applyPending() {
        activeDir = loadActive()
        pendingVersion = null
        // Remove copies that are no longer in use.
        root.listFiles()?.forEach { f ->
            if (f.isDirectory && f != activeDir && (f.name.startsWith("w-") || f.name.startsWith("staging-"))) f.deleteRecursively()
        }
    }

    private fun readCurrent(rel: String): ByteArray? = try {
        val d = activeDir
        if (d != null && File(d, rel).isFile) File(d, rel).readBytes()
        else context.assets.open("web/$rel").use(InputStream::readBytes)
    } catch (_: IOException) {
        null
    }

    private fun sameFiles(a: JSONObject, b: JSONObject): Boolean {
        val fa = a.getJSONObject("files"); val fb = b.getJSONObject("files")
        if (fa.length() != fb.length()) return false
        for (k in fa.keys()) if (fa.getString(k) != fb.optString(k)) return false
        return true
    }

    private fun get(url: String): ByteArray {
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 15_000; c.readTimeout = 30_000
        c.useCaches = false
        c.setRequestProperty("Cache-Control", "no-cache")
        try {
            if (c.responseCode != 200) throw IOException("HTTP ${c.responseCode} for $url")
            return c.inputStream.use(InputStream::readBytes)
        } finally {
            c.disconnect()
        }
    }

    companion object {
        private const val TAG = "WebUpdater"
        const val SITE = "https://fretopia.vercel.app"
        /** Where updates come from, in order: the main site, then the GitHub Pages backup. */
        // Fretopia XT updates only from its own copy, so it never picks up the main app
        val SITES = listOf("https://wittysailor-blip.github.io/Fretopia/xt")
        const val MANIFEST = "app-files.json"
        /** The native features this app offers the page (see tools/app_files.py). */
        const val BRIDGE = 1

        fun sha256(b: ByteArray): String = MessageDigest.getInstance("SHA-256").digest(b).joinToString("") { "%02x".format(it) }

        private fun isSafe(rel: String) = rel.isNotEmpty() && !rel.startsWith("/") && rel.split('/').none { it == ".." || it.isEmpty() }

        fun mimeFor(name: String): String = when (name.substringAfterLast('.', "").lowercase()) {
            "html" -> "text/html"
            "js" -> "text/javascript"
            "json" -> "application/json"
            "webmanifest" -> "application/manifest+json"
            "css" -> "text/css"
            "woff2" -> "font/woff2"
            "mp3" -> "audio/mpeg"
            "svg" -> "image/svg+xml"
            "png" -> "image/png"
            "jpg", "jpeg" -> "image/jpeg"
            "webp" -> "image/webp"
            "txt" -> "text/plain"
            else -> URLConnection.guessContentTypeFromName(name) ?: "application/octet-stream"
        }
    }
}
