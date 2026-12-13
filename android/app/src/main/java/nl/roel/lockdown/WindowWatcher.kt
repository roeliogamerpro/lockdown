package nl.roel.lockdown

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityWindowInfo

/**
 * Sees which app windows are on screen, so a pop-up (floating) window of another app over Lockdown counts as
 * leaving it, also while Lockdown itself still has the focus. Only window types and package names are read,
 * nothing that is shown in them.
 */
class WindowWatcher : AccessibilityService() {
    companion object {
        @Volatile var instance: WindowWatcher? = null
        /** Apps you may switch to during focus: Claude, and the camera and photo/file pickers Claude opens. */
        val ALLOWED = mutableSetOf(
            "com.anthropic.claude",
            "com.nothing.camera",
            "com.android.camera",
            "com.android.camera2",
            "com.google.android.GoogleCamera",
            "com.android.documentsui",
            "com.google.android.documentsui",
            "com.google.android.providers.media.module",
            "com.android.providers.media.module",
            "com.google.android.photopicker",
            "com.google.android.apps.photos",
        )

        /** Another app (not an allowed one) has a window on screen (pop-up view, split screen, recents, …). */
        @Volatile var otherAppVisible = false

        /** Claude (or the camera or picker it opened) has a window on screen. */
        @Volatile var claudeVisible = false

        fun refresh() {
            instance?.check()
        }
    }

    override fun onServiceConnected() {
        addCameraApps()
        instance = this
        check()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        check()
    }

    override fun onInterrupt() = Unit

    override fun onDestroy() {
        instance = null
        otherAppVisible = false
        claudeVisible = false
        super.onDestroy()
    }

    fun check() {
        val apps = runCatching {
            windows.filter { it.type == AccessibilityWindowInfo.TYPE_APPLICATION }.mapNotNull { it.root?.packageName?.toString() }
        }.getOrDefault(emptyList())
        otherAppVisible = apps.any { it != packageName && it !in ALLOWED }
        claudeVisible = apps.any { it in ALLOWED }
    }

    /** Whatever camera app this phone uses for "take a photo". */
    private fun addCameraApps() {
        runCatching {
            val intent = android.content.Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE)
            packageManager.queryIntentActivities(intent, 0).forEach { ALLOWED.add(it.activityInfo.packageName) }
        }
    }
}
