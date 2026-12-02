package com.playchord.audioinput

import android.media.MediaRecorder
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class EchoModeTest {
    @Test
    fun echoModeUsesTheVoiceCommunicationSource() {
        assertEquals(MediaRecorder.AudioSource.VOICE_COMMUNICATION, AudioRecordSourceFactory.sourceFor(true, MediaRecorder.AudioSource.DEFAULT))
    }

    @Test
    fun plainModeKeepsTheConfiguredSource() {
        assertEquals(MediaRecorder.AudioSource.DEFAULT, AudioRecordSourceFactory.sourceFor(false, MediaRecorder.AudioSource.DEFAULT))
        assertEquals(MediaRecorder.AudioSource.UNPROCESSED, AudioRecordSourceFactory.sourceFor(false, MediaRecorder.AudioSource.UNPROCESSED))
    }

    @Test
    fun echoModeIsOffUntilAsked() {
        val f = AudioRecordSourceFactory()
        assertFalse(f.echoCancel)
        assertEquals(null, f.lastEchoEnabled)
    }
}
