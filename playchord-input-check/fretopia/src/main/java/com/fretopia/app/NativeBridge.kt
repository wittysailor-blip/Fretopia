package com.fretopia.app

import android.content.Context
import android.media.AudioManager
import android.media.MediaRecorder
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.util.Log
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.playchord.audioinput.AudioInputEngine
import com.playchord.audioinput.AudioRecordSourceFactory
import com.playchord.audioinput.CaptureRequest
import com.playchord.audioinput.EngineState
import com.playchord.audioinput.CaptureError
import com.playchord.audioinput.InputConsumer
import com.playchord.audioinput.OutputBlock
import com.playchord.audioinput.SessionSnapshot
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicInteger

/**
 * Connects the bundled Fretopia web app to the native PlayChord audio-input engine.
 *
 * The web app sees a `FretopiaNative` object, injected only for the app's own origin. It sends JSON
 * commands; the bridge answers with JSON state messages and binary audio blocks:
 * [AudioPacket] uses the legacy header until a page explicitly opts into capture timestamps.
 */
class NativeBridge(
    private val host: Host,
    private val capture: AudioRecordSourceFactory = AudioRecordSourceFactory(),
    private val engine: AudioInputEngine = AudioInputEngine(capture, REQUEST),
) : WebViewCompat.WebMessageListener {

    /** A start asked for while the last session is still stopping (an echo-mode switch): run it once that has stopped. */
    private var pendingStart = false

    interface Host {
        fun hasMicPermission(): Boolean
        fun requestMicPermission()
        fun openMicCheck()
        fun clips(): ClipHandler
        /** Play-along wants landscape: the system rotates for real, either way round. */
        fun setLandscape(on: Boolean) {}
    }

    private val main = Handler(Looper.getMainLooper())
    private var reply: JavaScriptReplyProxy? = null
    private var binary = false
    @Volatile private var timed = false

    /** Blocks posted to the UI thread but not yet sent. Beyond the cap, blocks are dropped (the web side sees a frame gap). */
    private val inFlight = AtomicInteger(0)

    private val dropped = java.util.concurrent.atomic.AtomicLong()
    val droppedBlocks: Long get() = dropped.get()

    /** The consumer registered with the engine: copies each borrowed block into an owned message. */
    private val consumer = object : InputConsumer {
        override fun onBlock(block: OutputBlock): Boolean {
            if (inFlight.get() >= MAX_IN_FLIGHT) {
                dropped.incrementAndGet()
                return false
            }
            val queuedNs = System.nanoTime()
            val format = timed
            val bytes = AudioPacket.encode(block, format, queuedNs)
            inFlight.incrementAndGet()
            main.post {
                inFlight.decrementAndGet()
                if (format == timed && System.nanoTime() - queuedNs <= 200_000_000L) sendAudio(bytes)
                else dropped.incrementAndGet()
            }
            return true
        }
    }

    init {
        engine.addListener { s ->
            main.post {
                sendState(s)
                if (pendingStart && !s.state.let { it == EngineState.STOPPING || it == EngineState.STARTING || it == EngineState.OPENING }) {
                    pendingStart = false
                    if (!engine.snapshot.isCapturing) startMic()
                }
            }
        }
    }

    /** Registers the bridge on [webView] for [origin]. Returns false if this WebView is too old. */
    fun attach(webView: WebView, origin: String): Boolean {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return false
        binary = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_ARRAY_BUFFER)
        WebViewCompat.addWebMessageListener(webView, "FretopiaNative", setOf(origin), this)
        return true
    }

    override fun onPostMessage(
        view: WebView,
        message: WebMessageCompat,
        sourceOrigin: Uri,
        isMainFrame: Boolean,
        replyProxy: JavaScriptReplyProxy,
    ) {
        if (!isMainFrame) return
        reply = replyProxy
        val text = message.data ?: return
        val m = try {
            JSONObject(text)
        } catch (e: Exception) {
            return
        }
        when (m.optString("t")) {
            "hello" -> {
                timed = m.optInt("timing") == 2
                sendState(engine.snapshot)
            }
            "clock" -> if (timed) {
                send(JSONObject().put("t", "clock").put("id", m.optLong("id")).put("ms", System.nanoTime() / 1e6))
            }
            "orient" -> host.setLandscape(m.optBoolean("land", false))
            "mic-start" -> {
                timed = m.optInt("timing") == 2
                val echo = m.optBoolean("echo", false)
                if (echo != capture.echoCancel) {
                    capture.echoCancel = echo
                    // the running session was opened in the other mode: reopen it
                    if (engine.snapshot.isCapturing) {
                        pendingStart = true
                        engine.stop()
                        return
                    }
                }
                startMic()
            }
            "mic-stop" -> engine.stop()
            "open-mic-check" -> {
                engine.stop()
                host.openMicCheck()
            }
            "file-begin" -> host.clips().begin(m.getString("id"), m.optString("name", "fretopia-take.mp4"), m.optString("mime", "video/mp4"))
            "file-chunk" -> host.clips().chunk(m.getString("id"), m.getString("d"))
            "file-end" -> host.clips().end(m.getString("id"), m.optString("action", "share")) { ok, action ->
                send(JSONObject().put("t", "file-done").put("ok", ok).put("action", action))
            }
        }
    }

    fun startMic() {
        if (!host.hasMicPermission()) {
            host.requestMicPermission()
            return
        }
        if (engine.snapshot.state == EngineState.STOPPING) {
            pendingStart = true
            return
        }
        if (!engine.start(consumer)) sendState(engine.snapshot) // already starting or running
    }

    fun onMicPermissionResult(granted: Boolean, canAskAgain: Boolean) {
        if (granted) {
            startMic()
        } else {
            send(
                JSONObject().put("t", "mic-state").put("state", "STOPPED").put("gen", engine.snapshot.generation)
                    .put("error", if (canAskAgain) "denied" else "denied-permanent"),
            )
        }
    }

    /** The app went to the background: capture never continues there (Gate A). */
    fun onAppHidden() = engine.stop()

    /** The app is visible again: the web side restarts the mic if it was in use. */
    fun onAppVisible() = send(JSONObject().put("t", "resume"))

    fun close() = engine.close()

    val snapshot: SessionSnapshot get() = engine.snapshot

    // ---------------------------------------------------------------- sending (UI thread)

    private fun sendState(s: SessionSnapshot) {
        val o = JSONObject().put("t", "mic-state").put("state", s.state.name).put("gen", s.generation)
            .put("timing", if (timed) 2 else 1)
        s.info?.let { o.put("rate", it.format.sampleRateHz).put("channels", it.format.channelCount) }
        if (s.info != null) {
            o.put("src", AudioRecordSourceFactory.sourceName(capture.lastSource))
            o.put("fxOff", capture.lastEffectsOff.joinToString(","))
            o.put("dropped", droppedBlocks)
            o.put("capCh", capture.lastCaptureChannels)
            o.put("api", capture.lastApi)
            capture.lastPicker?.let { o.put("pickCh", it.channel).put("pickDecided", it.decided) }
        }
        capture.lastEchoEnabled?.let { if (s.state == EngineState.RUNNING) o.put("echo", it) }
        errorCode(s.error)?.let { o.put("error", it) }
        send(o)
    }

    private fun errorCode(e: CaptureError?): String? = when (e) {
        null -> null
        is CaptureError.PermissionDenied -> "denied"
        is CaptureError.UnsupportedFormat -> "unsupported"
        is CaptureError.InitFailed, is CaptureError.StartFailed -> "busy"
        else -> "other"
    }

    private fun send(o: JSONObject) {
        try {
            reply?.postMessage(o.toString())
        } catch (e: Exception) {
            Log.w(TAG, "send failed", e)
        }
    }

    private fun sendAudio(bytes: ByteArray) {
        val r = reply ?: return
        try {
            if (binary) r.postMessage(bytes) else r.postMessage("A:" + Base64.encodeToString(bytes, Base64.NO_WRAP))
        } catch (e: Exception) {
            binary = false // fall back to text if this WebView refuses binary messages
        }
    }

    companion object {
        /**
         * The phone's own capture rate where it has one: 48,000 Hz (most phones run their microphones there), else
         * 44,100. The web app resamples with its own filters, so the phone doesn't have to.
         */
        val REQUEST = CaptureRequest(sampleRateHz = 48_000, channelCount = 1, fallbackRates = listOf(44_100))

        /**
         * The microphone as raw as the phone allows: UNPROCESSED where the phone says it supports it, else
         * VOICE_RECOGNITION (Android's compatibility rules require noise reduction and gain control off for it), else
         * DEFAULT; noise suppressor, gain control and echo canceller switched off wherever they are attached as effects.
         */
        fun captureFor(context: Context): AudioRecordSourceFactory {
            val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val raw = am.getProperty(AudioManager.PROPERTY_SUPPORT_AUDIO_SOURCE_UNPROCESSED) == "true"
            val chain = listOfNotNull(
                if (raw) MediaRecorder.AudioSource.UNPROCESSED else null,
                MediaRecorder.AudioSource.VOICE_RECOGNITION,
                MediaRecorder.AudioSource.DEFAULT,
            )
            return AudioRecordSourceFactory(chain.first(), chain.drop(1), effectsOff = true, pickChannel = true, aaudioFirst = true)
        }

        private const val TAG = "FretopiaBridge"
        private const val MAX_IN_FLIGHT = 20 // about 200 ms with 10 ms reads
    }
}
