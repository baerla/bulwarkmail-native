package com.reactnativeandroidwidget

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The token patches/react-native-android-widget puts in every widget image URI
 * (docs/security/H1-widget-image-provider.md). In the library's package to
 * reach its package-private functions.
 */
class RNWidgetImageTokenTest {
    private val key = ByteArray(32) { it.toByte() }
    private val file = "widget_7_mode_light.png"

    @Test
    fun acceptsOnlyTheFilesOwnToken() {
        val token = RNWidgetImageProvider.tokenFor(key, file)
        assertEquals(64, token.length)
        assertTrue(RNWidgetImageProvider.isValidToken(key, file, token))
        assertFalse(RNWidgetImageProvider.isValidToken(key, "widget_8_mode_light.png", token))
        assertFalse(RNWidgetImageProvider.isValidToken(key, "widget_7_mode_dark.png", token))
        assertFalse(RNWidgetImageProvider.isValidToken(key, file, ""))
        assertFalse(RNWidgetImageProvider.isValidToken(key, file, token.dropLast(1)))
    }

    @Test
    fun anotherInstallsKeyGivesAnotherToken() {
        assertNotEquals(
            RNWidgetImageProvider.tokenFor(key, file),
            RNWidgetImageProvider.tokenFor(ByteArray(32) { 1 }, file),
        )
    }

    @Test
    fun aStoredKeyReadsBackAndADamagedOneIsReplaced() {
        val bytes = ByteArray(32) { (it * 9).toByte() }
        assertArrayEquals(bytes, RNWidgetImageProvider.fromHex(RNWidgetImageProvider.toHex(bytes)))
        assertNull(RNWidgetImageProvider.fromHex(null))
        assertNull(RNWidgetImageProvider.fromHex("abcd"))
        assertNull(RNWidgetImageProvider.fromHex("zz".repeat(32)))
    }
}
