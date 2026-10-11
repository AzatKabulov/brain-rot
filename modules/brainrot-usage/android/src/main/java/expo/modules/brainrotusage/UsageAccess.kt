package expo.modules.brainrotusage

import android.Manifest
import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Process
import android.provider.Settings

internal object UsageAccess {
  // Both AppOps checks are deprecated in recent SDKs, but they remain the supported way to read this access.
  @Suppress("DEPRECATION")
  fun isGranted(context: Context): Boolean {
    val appOps = context.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
    val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      appOps.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
    } else {
      appOps.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
    }
    if (mode == AppOpsManager.MODE_DEFAULT) {
      return context.checkCallingOrSelfPermission(Manifest.permission.PACKAGE_USAGE_STATS) ==
        PackageManager.PERMISSION_GRANTED
    }
    return mode == AppOpsManager.MODE_ALLOWED
  }

  fun openSettings(context: Context) {
    context.startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }
}

internal object UsageEventsReader {
  private val relevant = setOf(
    UsageEvents.Event.ACTIVITY_RESUMED,
    UsageEvents.Event.ACTIVITY_PAUSED,
    UsageEvents.Event.ACTIVITY_STOPPED,
    UsageEvents.Event.SCREEN_INTERACTIVE,
    UsageEvents.Event.SCREEN_NON_INTERACTIVE,
    UsageEvents.Event.KEYGUARD_SHOWN,
    UsageEvents.Event.KEYGUARD_HIDDEN,
    UsageEvents.Event.DEVICE_SHUTDOWN,
    UsageEvents.Event.DEVICE_STARTUP
  )

  fun typeName(type: Int): String = when (type) {
    UsageEvents.Event.ACTIVITY_RESUMED -> "activity_resumed"
    UsageEvents.Event.ACTIVITY_PAUSED -> "activity_paused"
    UsageEvents.Event.ACTIVITY_STOPPED -> "activity_stopped"
    UsageEvents.Event.SCREEN_INTERACTIVE -> "screen_interactive"
    UsageEvents.Event.SCREEN_NON_INTERACTIVE -> "screen_non_interactive"
    UsageEvents.Event.KEYGUARD_SHOWN -> "keyguard_shown"
    UsageEvents.Event.KEYGUARD_HIDDEN -> "keyguard_hidden"
    UsageEvents.Event.DEVICE_SHUTDOWN -> "device_shutdown"
    UsageEvents.Event.DEVICE_STARTUP -> "device_startup"
    UsageEvents.Event.FOREGROUND_SERVICE_START -> "foreground_service_start"
    UsageEvents.Event.FOREGROUND_SERVICE_STOP -> "foreground_service_stop"
    UsageEvents.Event.CONFIGURATION_CHANGE -> "configuration_change"
    UsageEvents.Event.USER_INTERACTION -> "user_interaction"
    UsageEvents.Event.SHORTCUT_INVOCATION -> "shortcut_invocation"
    UsageEvents.Event.STANDBY_BUCKET_CHANGED -> "standby_bucket_changed"
    else -> "other_$type"
  }

  /** Columns instead of one map per event: a day can hold thousands of events. */
  fun read(context: Context, fromMs: Long, toMs: Long, includeAll: Boolean): Map<String, Any> {
    val packageNames = ArrayList<String>()
    val classNames = ArrayList<String>()
    val types = ArrayList<String>()
    val timestamps = ArrayList<Double>()
    val usageStats = context.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
    val events: UsageEvents? = usageStats.queryEvents(fromMs, toMs)
    if (events != null) {
      val event = UsageEvents.Event()
      while (events.hasNextEvent()) {
        events.getNextEvent(event)
        if (!includeAll && event.eventType !in relevant) continue
        packageNames.add(event.packageName ?: "")
        classNames.add(event.className ?: "")
        types.add(typeName(event.eventType))
        timestamps.add(event.timeStamp.toDouble())
      }
    }
    return mapOf(
      "packageNames" to packageNames,
      "classNames" to classNames,
      "types" to types,
      "timestamps" to timestamps
    )
  }
}

internal object InstalledApps {
  fun launchable(context: Context): List<Map<String, String>> {
    val pm = context.packageManager
    val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
    val infos = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      pm.queryIntentActivities(intent, PackageManager.ResolveInfoFlags.of(0))
    } else {
      @Suppress("DEPRECATION")
      pm.queryIntentActivities(intent, 0)
    }
    return infos
      .map { mapOf("packageName" to it.activityInfo.packageName, "label" to it.loadLabel(pm).toString()) }
      .distinctBy { it["packageName"] }
      .sortedBy { it["label"]?.lowercase() }
  }
}
