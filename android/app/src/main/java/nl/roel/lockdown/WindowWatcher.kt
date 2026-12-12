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
        /** Another app has a window on screen (pop-up view, split screen, recents, …). */
        @Volatile var otherAppVisible = false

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
        super.onDestroy()
    }

    fun check() {
        otherAppVisible = runCatching {
            windows.any { window ->
                window.type == AccessibilityWindowInfo.TYPE_APPLICATION &&
                    window.root?.packageName?.toString()?.let { it != packageName } == true
            }
        }.getOrDefault(false)
    }
}
