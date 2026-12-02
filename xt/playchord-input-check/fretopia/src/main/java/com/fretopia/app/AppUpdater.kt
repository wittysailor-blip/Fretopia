package com.fretopia.app

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * New versions of the app itself (changes to the native side) are published as GitHub Releases by the
 * android-release workflow. This checks the latest one, and when it is newer than the installed app it asks the
 * person whether to update. Android then shows its own install screen; nothing installs without that.
 */
class AppUpdater(private val activity: Activity) {

    data class Release(val versionCode: Long, val name: String, val notes: String, val apkUrl: String, val size: Long)

    private val io = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private val prefs = activity.getSharedPreferences("updates", Context.MODE_PRIVATE)
    private var downloaded: File? = null

    /** Looks for a newer release at most every [minGapMs]; shows the offer on the main thread. */
    fun checkSoon(minGapMs: Long = 6 * 60 * 60 * 1000L) {
        val now = System.currentTimeMillis()
        if (now - prefs.getLong("lastCheck", 0) < minGapMs) return
        prefs.edit().putLong("lastCheck", now).apply()
        io.execute {
            val r = runCatching { latest() }.onFailure { Log.i(TAG, "release check failed: $it") }.getOrNull() ?: return@execute
            if (r.versionCode <= BuildConfig.VERSION_CODE) return@execute
            val later = prefs.getLong("laterCode", 0) == r.versionCode && now - prefs.getLong("laterAt", 0) < 24 * 60 * 60 * 1000L
            if (!later) main.post { offer(r) }
        }
    }

    private fun offer(r: Release) {
        if (activity.isFinishing || activity.isDestroyed) return
        val mb = if (r.size > 0) " (%.1f MB)".format(r.size / 1_048_576.0) else ""
        AlertDialog.Builder(activity)
            .setTitle("Update Fretopia")
            .setMessage("Version ${r.name} is ready$mb." + if (r.notes.isNotBlank()) "\n\n${r.notes.take(400)}" else "")
            .setPositiveButton("Update") { _, _ -> download(r) }
            .setNegativeButton("Later") { _, _ -> prefs.edit().putLong("laterCode", r.versionCode).putLong("laterAt", System.currentTimeMillis()).apply() }
            .show()
    }

    private fun download(r: Release) {
        val progress = AlertDialog.Builder(activity).setTitle("Downloading update").setMessage("Starting…").setCancelable(false).show()
        io.execute {
            try {
                val dir = File(activity.cacheDir, "update").apply { deleteRecursively(); mkdirs() }
                val apk = File(dir, "Fretopia.apk")
                val c = URL(r.apkUrl).openConnection() as HttpURLConnection
                c.connectTimeout = 15_000; c.readTimeout = 30_000
                c.instanceFollowRedirects = true
                if (c.responseCode != 200) throw IOException("HTTP ${c.responseCode}")
                val total = c.contentLengthLong.takeIf { it > 0 } ?: r.size
                c.inputStream.use { input ->
                    apk.outputStream().use { out ->
                        val buf = ByteArray(64 * 1024); var done = 0L; var lastPct = -1
                        while (true) {
                            val n = input.read(buf); if (n < 0) break
                            out.write(buf, 0, n); done += n
                            val pct = if (total > 0) (done * 100 / total).toInt() else -1
                            if (pct != lastPct) { lastPct = pct; main.post { progress.setMessage(if (pct >= 0) "$pct%" else "${done / 1024} KB") } }
                        }
                    }
                }
                c.disconnect()
                downloaded = apk
                main.post { progress.dismiss(); install() }
            } catch (e: Exception) {
                Log.w(TAG, "download failed", e)
                main.post {
                    progress.dismiss()
                    AlertDialog.Builder(activity).setTitle("Update failed").setMessage("The download didn't finish. Fretopia will offer it again later.").setPositiveButton("OK", null).show()
                }
            }
        }
    }

    /** Hands the downloaded APK to Android's installer, first asking for "install unknown apps" if needed. */
    fun install() {
        val apk = downloaded ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !activity.packageManager.canRequestPackageInstalls()) {
            AlertDialog.Builder(activity)
                .setTitle("One-time permission")
                .setMessage("To update itself, Fretopia needs permission to install apps. Turn on \"Allow from this source\", then come back.")
                .setPositiveButton("Open settings") { _, _ ->
                    waitingForPermission = true
                    activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}")))
                }
                .setNegativeButton("Not now", null)
                .show()
            return
        }
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.files", apk)
        activity.startActivity(
            Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        )
    }

    private var waitingForPermission = false

    /** Call from onResume: continues the install after the person comes back from the permission screen. */
    fun onResume() {
        if (waitingForPermission) {
            waitingForPermission = false
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || activity.packageManager.canRequestPackageInstalls()) install()
        }
    }

    companion object {
        private const val TAG = "AppUpdater"
        const val REPO = "wittysailor-blip/Fretopia"
        const val TAG_PREFIX = "android-v"

        /** The newest Android release on GitHub. Blocking. */
        fun latest(repo: String = REPO): Release? {
            val c = URL("https://api.github.com/repos/$repo/releases?per_page=20").openConnection() as HttpURLConnection
            c.connectTimeout = 15_000; c.readTimeout = 20_000
            c.setRequestProperty("Accept", "application/vnd.github+json")
            c.setRequestProperty("User-Agent", "Fretopia-Android")
            try {
                if (c.responseCode != 200) throw IOException("HTTP ${c.responseCode}")
                return parse(JSONArray(c.inputStream.use { it.readBytes().decodeToString() }))
            } finally {
                c.disconnect()
            }
        }

        fun parse(releases: JSONArray): Release? {
            var best: Release? = null
            for (i in 0 until releases.length()) {
                val r = releases.getJSONObject(i)
                if (r.optBoolean("draft") || r.optBoolean("prerelease")) continue
                val tag = r.optString("tag_name")
                if (!tag.startsWith(TAG_PREFIX)) continue
                val code = tag.removePrefix(TAG_PREFIX).toLongOrNull() ?: continue
                val asset = apkAsset(r.optJSONArray("assets")) ?: continue
                if (best == null || code > best.versionCode) {
                    best = Release(code, r.optString("name").removePrefix("Fretopia for Android ").ifBlank { tag }, r.optString("body"),
                        asset.getString("browser_download_url"), asset.optLong("size"))
                }
            }
            return best
        }

        private fun apkAsset(a: JSONArray?): JSONObject? {
            if (a == null) return null
            for (i in 0 until a.length()) a.getJSONObject(i).let { if (it.optString("name").endsWith(".apk")) return it }
            return null
        }
    }
}
