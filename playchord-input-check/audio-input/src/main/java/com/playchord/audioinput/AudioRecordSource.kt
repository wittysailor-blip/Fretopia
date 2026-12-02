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
 * Production source: Android AudioRecord, mono PCM16, 44,100 Hz requested (Blueprint 5 §0.1).
 *
 * Sizes: AudioRecord.getMinBufferSize() returns **bytes**. One mono PCM16 frame is 2 bytes, so the
 * read size in frames is `minBytes / 2`. The recorder gets twice the minimum in bytes for headroom.
 */
class AudioRecordSourceFactory(
    private val audioSource: Int = MediaRecorder.AudioSource.DEFAULT,
) : PcmSourceFactory {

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

    @SuppressLint("MissingPermission") // the caller requests RECORD_AUDIO; a SecurityException is reported as PermissionDenied
    override fun open(request: CaptureRequest): OpenResult {
        val channelMask = if (request.channelCount == 1) AudioFormat.CHANNEL_IN_MONO else AudioFormat.CHANNEL_IN_STEREO
        val encoding = AudioFormat.ENCODING_PCM_16BIT
        val minBytes = AudioRecord.getMinBufferSize(request.sampleRateHz, channelMask, encoding)
        if (minBytes == AudioRecord.ERROR_BAD_VALUE || minBytes == AudioRecord.ERROR || minBytes <= 0) {
            return OpenResult.Failed(
                CaptureError.InitFailed("this phone rejected ${request.sampleRateHz} Hz mono PCM16 (getMinBufferSize = $minBytes)"),
            )
        }
        val bytesPerFrame = BYTES_PER_PCM16_SAMPLE * request.channelCount
        val framesPerRead = minBytes / bytesPerFrame
        val recorderBytes = Math.multiplyExact(minBytes, 2)

        val echo = echoCancel
        val record = try {
            AudioRecord(sourceFor(echo, audioSource), request.sampleRateHz, channelMask, encoding, recorderBytes)
        } catch (e: SecurityException) {
            return OpenResult.Failed(CaptureError.PermissionDenied)
        } catch (e: IllegalArgumentException) {
            return OpenResult.Failed(CaptureError.InitFailed(e.message ?: "invalid AudioRecord parameters"))
        }
        if (record.state != AudioRecord.STATE_INITIALIZED) {
            record.release()
            return OpenResult.Failed(CaptureError.InitFailed("AudioRecord did not initialise (is another app using the microphone?)"))
        }

        val effects = if (echo) voiceEffects(record.audioSessionId) else emptyList()
        lastEchoEnabled = echo && effects.any { it is AcousticEchoCanceler && it.enabled }

        val observed = StreamFormat(
            sampleRateHz = record.sampleRate,
            channelCount = record.channelCount,
            encoding = when (record.audioFormat) {
                AudioFormat.ENCODING_PCM_16BIT -> PcmEncoding.PCM_16BIT
                AudioFormat.ENCODING_PCM_8BIT -> PcmEncoding.PCM_8BIT
                AudioFormat.ENCODING_PCM_FLOAT -> PcmEncoding.PCM_FLOAT
                else -> PcmEncoding.OTHER
            },
        )
        return OpenResult.Opened(AudioRecordSource(record, observed, framesPerRead, minBytes, recorderBytes, effects))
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
    }
}

internal class AudioRecordSource(
    private val record: AudioRecord,
    override val format: StreamFormat,
    override val framesPerRead: Int,
    override val minBufferBytes: Int,
    override val recorderBufferBytes: Int,
    private val effects: List<AudioEffect> = emptyList(),
) : PcmSource {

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

    override fun read(destination: ShortArray, offset: Int, length: Int): Int =
        record.read(destination, offset, length)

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
