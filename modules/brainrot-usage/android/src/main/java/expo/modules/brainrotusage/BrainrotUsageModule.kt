package expo.modules.brainrotusage

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class FocusMonitorConfig : Record {
  @Field val sessionId: String = ""
  @Field val packages: List<String> = emptyList()

  /** Flat list start0, end0, start1, end1, … (epoch ms): reminders fire only inside these work windows. */
  @Field val windows: List<Double> = emptyList()
  @Field val untilMs: Double = 0.0
  @Field val cooldownMs: Double = 300_000.0
  @Field val pollMs: Double = 5_000.0
  @Field val remind: Boolean = true
  @Field val messages: List<String> = emptyList()
  @Field val blockDoneText: String = "Focus block complete."
  @Field val breakOverText: String = "Break's over."
  @Field val sessionDoneText: String = "Focus session complete."
}

class BrainrotUsageModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("BrainrotUsage")

    Events("onFocusInterruption")

    OnCreate {
      FocusMonitorService.listener = { payload -> sendEvent("onFocusInterruption", payload) }
    }

    OnDestroy {
      FocusMonitorService.listener = null
    }

    Function("getUsageAccess") {
      if (UsageAccess.isGranted(context)) "granted" else "denied"
    }

    Function("openUsageAccessSettings") {
      UsageAccess.openSettings(context)
    }

    AsyncFunction("queryEvents") { fromMs: Double, toMs: Double, includeAll: Boolean ->
      UsageEventsReader.read(context, fromMs.toLong(), toMs.toLong(), includeAll)
    }

    AsyncFunction("listLaunchableApps") {
      InstalledApps.launchable(context)
    }

    Function("getDeviceInfo") {
      mapOf(
        "manufacturer" to Build.MANUFACTURER,
        "model" to Build.MODEL,
        "sdkInt" to Build.VERSION.SDK_INT,
        "release" to Build.VERSION.RELEASE,
        "packageName" to context.packageName
      )
    }

    Function("isIgnoringBatteryOptimizations") {
      val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
      power.isIgnoringBatteryOptimizations(context.packageName)
    }

    Function("requestIgnoreBatteryOptimizations") {
      val intent = Intent(
        Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
        Uri.parse("package:${context.packageName}")
      ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
    }

    Function("startFocusMonitor") { config: FocusMonitorConfig ->
      FocusMonitorService.start(context, config)
    }

    Function("stopFocusMonitor") {
      FocusMonitorService.stop(context)
    }

    Function("isFocusMonitorRunning") {
      FocusMonitorService.isRunning
    }

    AsyncFunction("getFocusMonitorLog") {
      FocusMonitorLog.read(context)
    }

    Function("clearFocusMonitorLog") {
      FocusMonitorLog.clear(context)
    }
  }
}
