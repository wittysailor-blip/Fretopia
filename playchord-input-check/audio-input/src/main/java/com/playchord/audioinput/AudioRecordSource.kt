package com.playchord.audioinput

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.AudioEffect
import android.media.audiofx.AutomaticGainControl
import android.media.audiofx.NoiseSuppressor
import android.os.Process

/**
 * Production source: Android AudioRecord, mono PCM16 (Blueprint 5 §0.1), at the first of the request's rates that opens.
 *
 * Sizes: AudioRecord.getMinBufferSize() returns **bytes**. One mono PCM16 frame is 2 bytes, so the read size in frames
 * is `minBytes / 2`. The recorder gets twice the minimum in bytes for headroom.
 *
 * Sources: [audioSource] first, then [fallbackSources], in plain mode; voice communication in echo mode. With
 * [effectsOff], plain mode also switches off the noise suppressor, gain control and echo canceller wherever the phone
 * exposes them as effects on the session (a call-style noise suppressor takes a sustained string for background noise).
 */
class AudioRecordSourceFactory(
    private val audioSource: Int = MediaRecorder.AudioSource.DEFAULT,
    private val fallbackSources: List<Int> = emptyList(),
    private val effectsOff: Boolean = false,
    /**
     * Plain mode, mono requests only: open the microphones in stereo where the phone allows and hand on one of them
     * ([PickChannel]), instead of letting the phone mix two microphones a few centimetres apart into one (their path
     * difference to the guitar notches some partials). Falls back to mono capture where stereo won't open.
     */
    private val pickChannel: Boolean = false,
    /**
     * Plain mode: try AAudio first (Android 9+, [AAudioPcmSource]: low-latency, shared, PCM16, the same sources as input
     * presets, a 131,072-frame ring drained every 10 ms), and fall back to AudioRecord where AAudio won't open.
     */
    private val aaudioFirst: Boolean = false,
) : PcmSourceFactory {

    /** "aaudio" or "audiorecord": which API the last session opened through. */
    @Volatile
    var lastApi: String = "audiorecord"
        private set

    /**
     * Echo mode, read when the next session opens. When the app plays a song through the phone speaker that it has no
     * audio for (a YouTube player), the system echo canceller is the only part that has the song's samples: capture then
     * uses the voice-communication source with the platform canceller on, and noise suppression and gain control off
     * (both flatten a sustained chord). Whether a phone actually cancels media playback this way is device-dependent.
     */
    @Volatile
    var echoCancel: Boolean = false

    /** What the last opened session got: null before any, else whether a platform echo canceller was enabled. */
    @Volatile
    var lastEchoEnabled: Boolean? = null
        private set

    /** The MediaRecorder.AudioSource the last opened session used (null before any). */
    @Volatile
    var lastSource: Int? = null
        private set

    /** Channels the last session captured (2 when one channel is picked from stereo), and the picker, if any. */
    @Volatile
    var lastCaptureChannels: Int = 0
        private set

    @Volatile
    var lastPicker: PickChannel? = null
        private set

    /** Effects found on the last plain-mode session and switched off, by name (empty when none were attached). */
    @Volatile
    var lastEffectsOff: List<String> = emptyList()
        private set

    override fun open(request: CaptureRequest): OpenResult {
        val echo = echoCancel
        val sources = if (echo) listOf(MediaRecorder.AudioSource.VOICE_COMMUNICATION) else (listOf(audioSource) + fallbackSources).distinct()
        var failed: OpenResult.Failed? = null
        val stereoFirst = pickChannel && !echo && request.channelCount == 1
        if (aaudioFirst && !echo && request.channelCount == 1 && AAudioNative.available) {
            for (src in sources) for (rate in request.rates) for (ch in if (stereoFirst) listOf(2, 1) else listOf(1)) {
                val preset = if (src == MediaRecorder.AudioSource.DEFAULT) MediaRecorder.AudioSource.MIC else src
                val a = AAudioPcmSource.open(preset, rate, ch, stereoFirst) { session -> if (effectsOff) plainEffects(session) else emptyList() } ?: continue
                lastApi = "aaudio"; lastSource = src; lastEchoEnabled = false
                lastCaptureChannels = ch; lastPicker = a.pickerOrNull()
                lastEffectsOff = a.effectNames()
                return OpenResult.Opened(a)
            }
        }
        lastApi = "audiorecord"
        for (src in sources) for (rate in request.rates) for (stereo in if (stereoFirst) listOf(true, false) else listOf(false)) {
            when (val r = openOne(src, rate, request.channelCount, echo, stereo)) {
                is OpenResult.Opened -> { lastSource = src; return r }
                is OpenResult.Failed -> { if (r.error is CaptureError.PermissionDenied) return r; failed = r }
            }
        }
        return failed ?: OpenResult.Failed(CaptureError.InitFailed("no audio source to try"))
    }

    @SuppressLint("MissingPermission") // the caller requests RECORD_AUDIO; a SecurityException is reported as PermissionDenied
    private fun openOne(source: Int, rate: Int, wanted: Int, echo: Boolean, stereoPick: Boolean = false): OpenResult {
        val channels = if (stereoPick) 2 else wanted
        val channelMask = if (channels == 1) AudioFormat.CHANNEL_IN_MONO else AudioFormat.CHANNEL_IN_STEREO
        val encoding = AudioFormat.ENCODING_PCM_16BIT
        val minBytes = AudioRecord.getMinBufferSize(rate, channelMask, encoding)
        if (minBytes == AudioRecord.ERROR_BAD_VALUE || minBytes == AudioRecord.ERROR || minBytes <= 0) {
            return OpenResult.Failed(CaptureError.InitFailed("this phone rejected $rate Hz PCM16 (getMinBufferSize = $minBytes)"))
        }
        val bytesPerFrame = BYTES_PER_PCM16_SAMPLE * channels
        val framesPerRead = minBytes / bytesPerFrame
        val recorderBytes = Math.multiplyExact(minBytes, 2)

        val record = try {
            AudioRecord(source, rate, channelMask, encoding, recorderBytes)
        } catch (e: SecurityException) {
            return OpenResult.Failed(CaptureError.PermissionDenied)
        } catch (e: IllegalArgumentException) {
            return OpenResult.Failed(CaptureError.InitFailed(e.message ?: "invalid AudioRecord parameters"))
        }
        if (record.state != AudioRecord.STATE_INITIALIZED) {
            record.release()
            return OpenResult.Failed(CaptureError.InitFailed("AudioRecord did not initialise (is another app using the microphone?)"))
        }
        if (record.sampleRate != rate) { // asked for one rate, got another: try the next one
            record.release()
            return OpenResult.Failed(CaptureError.InitFailed("asked for $rate Hz, got ${record.sampleRate} Hz"))
        }
        if (stereoPick && record.channelCount != 2) {
            record.release()
            return OpenResult.Failed(CaptureError.InitFailed("stereo capture gave ${record.channelCount} channel(s)"))
        }

        val effects = when {
            echo -> voiceEffects(record.audioSessionId)
            effectsOff -> plainEffects(record.audioSessionId)
            else -> emptyList()
        }
        lastEchoEnabled = echo && effects.any { it is AcousticEchoCanceler && it.enabled }
        lastEffectsOff = if (echo) emptyList() else effects.filter { !it.enabled }.map { it.javaClass.simpleName }

        lastCaptureChannels = record.channelCount
        val picker = if (stereoPick) PickChannel(record.sampleRate) else null
        lastPicker = picker
        val observed = StreamFormat(
            sampleRateHz = record.sampleRate,
            channelCount = if (picker != null) 1 else record.channelCount,   // the engine gets the picked channel
            encoding = when (record.audioFormat) {
                AudioFormat.ENCODING_PCM_16BIT -> PcmEncoding.PCM_16BIT
                AudioFormat.ENCODING_PCM_8BIT -> PcmEncoding.PCM_8BIT
                AudioFormat.ENCODING_PCM_FLOAT -> PcmEncoding.PCM_FLOAT
                else -> PcmEncoding.OTHER
            },
        )
        return OpenResult.Opened(AudioRecordSource(record, observed, framesPerRead, minBytes, recorderBytes, effects, picker))
    }

    /** Plain mode: every call-style effect the phone attaches to the session, off. */
    private fun plainEffects(session: Int): List<AudioEffect> {
        val out = ArrayList<AudioEffect>(3)
        fun off(e: AudioEffect?) {
            if (e == null) return
            try { e.enabled = false; out.add(e) } catch (_: Exception) { e.release() }
        }
        try {
            if (NoiseSuppressor.isAvailable()) off(NoiseSuppressor.create(session))
            if (AutomaticGainControl.isAvailable()) off(AutomaticGainControl.create(session))
            if (AcousticEchoCanceler.isAvailable()) off(AcousticEchoCanceler.create(session))
        } catch (_: Exception) {
        }
        return out
    }

    /** Echo canceller on; noise suppression and gain control off where the phone offers them as effects. */
    private fun voiceEffects(session: Int): List<AudioEffect> {
        val out = ArrayList<AudioEffect>(3)
        fun keep(e: AudioEffect?, on: Boolean) {
            if (e == null) return
            try {
                e.enabled = on
                out.add(e)
            } catch (_: Exception) {
                e.release()
            }
        }
        try {
            if (AcousticEchoCanceler.isAvailable()) keep(AcousticEchoCanceler.create(session), true)
            if (NoiseSuppressor.isAvailable()) keep(NoiseSuppressor.create(session), false)
            if (AutomaticGainControl.isAvailable()) keep(AutomaticGainControl.create(session), false)
        } catch (_: Exception) {
        }
        return out
    }

    companion object {
        private const val BYTES_PER_PCM16_SAMPLE = 2

        /** The capture source for a session: voice communication (the one the platform canceller is tuned for) in echo mode. */
        fun sourceFor(echo: Boolean, plain: Int): Int = if (echo) MediaRecorder.AudioSource.VOICE_COMMUNICATION else plain

        /** A short name for a MediaRecorder.AudioSource, for status messages. */
        fun sourceName(source: Int?): String = when (source) {
            null -> "none"
            MediaRecorder.AudioSource.UNPROCESSED -> "unprocessed"
            MediaRecorder.AudioSource.VOICE_RECOGNITION -> "voice-recognition"
            MediaRecorder.AudioSource.VOICE_COMMUNICATION -> "voice-communication"
            MediaRecorder.AudioSource.MIC -> "mic"
            MediaRecorder.AudioSource.DEFAULT -> "default"
            else -> "source-$source"
        }
    }
}

internal class AudioRecordSource(
    private val record: AudioRecord,
    override val format: StreamFormat,
    override val framesPerRead: Int,
    override val minBufferBytes: Int,
    override val recorderBufferBytes: Int,
    private val effects: List<AudioEffect> = emptyList(),
    private val picker: PickChannel? = null,
) : PcmSource {
    private var stereo = ShortArray(0)

    override fun start() {
        try {
            record.startRecording()
        } catch (e: IllegalStateException) {
            throw CaptureException(CaptureError.StartFailed(e.message ?: "startRecording failed"))
        }
        if (record.recordingState != AudioRecord.RECORDSTATE_RECORDING) {
            throw CaptureException(CaptureError.StartFailed("the recorder is not recording (the microphone may be in use)"))
        }
    }

    private val stamp = android.media.AudioTimestamp()

    override fun timestamp(out: LongArray): Boolean {
        if (record.getTimestamp(stamp, android.media.AudioTimestamp.TIMEBASE_MONOTONIC) != AudioRecord.SUCCESS) return false
        out[0] = stamp.framePosition
        out[1] = stamp.nanoTime
        return true
    }

    override fun read(destination: ShortArray, offset: Int, length: Int): Int {
        val p = picker ?: return record.read(destination, offset, length)
        if (stereo.size < 2 * length) stereo = ShortArray(2 * length)
        val n = record.read(stereo, 0, 2 * length)
        if (n <= 0) return n
        val frames = n / 2
        p.pick(stereo, frames, destination, offset)
        return frames
    }

    override fun requestStop() {
        // Releases a blocked read() so the worker can exit before resources are freed.
        try {
            if (record.recordingState == AudioRecord.RECORDSTATE_RECORDING) record.stop()
        } catch (_: IllegalStateException) {
        }
    }

    override fun release() {
        for (e in effects) try { e.release() } catch (_: Exception) {}
        record.release()
    }

    override fun onCaptureThreadStart() {
        Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
    }

    override fun describeReadError(code: Int): String = when (code) {
        AudioRecord.ERROR_INVALID_OPERATION -> "ERROR_INVALID_OPERATION"
        AudioRecord.ERROR_BAD_VALUE -> "ERROR_BAD_VALUE"
        AudioRecord.ERROR_DEAD_OBJECT -> "ERROR_DEAD_OBJECT"
        AudioRecord.ERROR -> "ERROR"
        else -> "error"
    }
}

/**
 * One microphone out of a stereo capture. It starts on channel 0 (the phone's primary microphone, the spec's device
 * example) and moves, once per session, to the other channel when that one is clearly the better ear: over a second of
 * playing (frames well above the quiet level), at least 3 dB louder. It decides once per session, so the stream is
 * never chopped back and forth between microphones; a move is a single splice between two blocks, early in the session.
 */
class PickChannel(private val rate: Int) {
    @Volatile
    var channel: Int = 0
        private set
    /** Whether the choice is made for this session. */
    @Volatile
    var decided: Boolean = false
        private set
    private val e = DoubleArray(2)
    private var quiet = -1.0
    private var loudFrames = 0L

    internal fun pick(stereo: ShortArray, frames: Int, out: ShortArray, offset: Int) {
        var e0 = 0.0
        var e1 = 0.0
        for (i in 0 until frames) {
            val a = stereo[2 * i].toInt()
            val b = stereo[2 * i + 1].toInt()
            e0 += (a * a).toDouble(); e1 += (b * b).toDouble()
            out[offset + i] = stereo[2 * i + channel]
        }
        if (decided || frames == 0) return
        val level = (e0 + e1) / (2.0 * frames)
        quiet = if (quiet < 0) level else minOf(level, quiet * 1.002)   // slow-rising floor
        if (level > 16 * quiet) {   // playing: 12 dB over the quiet level
            e[0] += e0; e[1] += e1; loudFrames += frames
            if (loudFrames >= rate) {   // a second of playing heard
                val other = 1 - channel
                if (e[other] > 2.0 * e[channel]) channel = other
                decided = true
            }
        }
    }
}
