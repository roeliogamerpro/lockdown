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
        /** Apps you may switch to during focus: only Claude, to help with your work. */
        val ALLOWED = setOf("com.anthropic.claude")

        /** Another app (not an allowed one) has a window on screen (pop-up view, split screen, recents, …). */
        @Volatile var otherAppVisible = false

        /** The Claude app has a window on screen. */
        @Volatile var claudeVisible = false

        fun refresh() {
            instance?.check()
        }
    }

    override fun onServiceConnected() {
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
}
