package com.fretopia.app

import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AppUpdaterParseTest {
    private fun rel(tag: String, apk: Boolean = true, draft: Boolean = false, pre: Boolean = false) = """
        {"tag_name":"$tag","name":"Fretopia for Android 1.${tag.takeLast(1)}","body":"notes","draft":$draft,"prerelease":$pre,
         "assets":[${if (apk) """{"name":"Fretopia.apk","size":123,"browser_download_url":"https://example.org/$tag/Fretopia.apk"}""" else """{"name":"x.txt","size":1,"browser_download_url":"u"}"""}]}
    """

    @Test
    fun picksTheHighestAndroidReleaseWithAnApk() {
        val json = JSONArray("[${rel("android-v1003")},${rel("android-v1005", apk = false)},${rel("android-v1004")},${rel("v2.0")},${rel("android-v1009", draft = true)},${rel("android-v1008", pre = true)}]")
        val r = AppUpdater.parse(json)!!
        assertEquals(1004L, r.versionCode)
        assertEquals("1.4", r.name)
        assertEquals("https://example.org/android-v1004/Fretopia.apk", r.apkUrl)
        assertEquals(123L, r.size)
    }

    @Test
    fun noAndroidReleaseMeansNothingToOffer() {
        assertNull(AppUpdater.parse(JSONArray("[${rel("v2.0")}]")))
        assertNull(AppUpdater.parse(JSONArray("[]")))
    }
}
