package expo.modules.brainrotusage

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Runs only while a focus session is active. Polls usage events and, when a tracked app comes to
 * the foreground, posts one reminder per distraction episode (subject to a cooldown). Every step is
 * timestamped in FocusMonitorLog so the Phase 1 spike can measure delay and battery cost.
 */
class FocusMonitorService : Service() {
  companion object {
    private const val CHANNEL_RUNNING = "brainrot_focus_running"
    private const val CHANNEL_REMINDER = "brainrot_focus_reminder"
    private const val NOTIFICATION_RUNNING = 4101
    private const val NOTIFICATION_REMINDER = 4102
    private const val OVERLAP_MS = 3_000L
    private const val EXTRA_SESSION = "sessionId"
    private const val EXTRA_PACKAGES = "packages"
    private const val EXTRA_UNTIL = "untilMs"
    private const val EXTRA_COOLDOWN = "cooldownMs"
    private const val EXTRA_POLL = "pollMs"
    private const val EXTRA_MESSAGES = "messages"

    @Volatile
    var isRunning = false
      private set

    @Volatile
    var listener: ((Map<String, Any?>) -> Unit)? = null

    fun start(context: Context, config: FocusMonitorConfig) {
      val intent = Intent(context, FocusMonitorService::class.java).apply {
        putExtra(EXTRA_SESSION, config.sessionId)
        putStringArrayListExtra(EXTRA_PACKAGES, ArrayList(config.packages))
        putExtra(EXTRA_UNTIL, config.untilMs.toLong())
        putExtra(EXTRA_COOLDOWN, config.cooldownMs.toLong())
        putExtra(EXTRA_POLL, config.pollMs.toLong())
        putStringArrayListExtra(EXTRA_MESSAGES, ArrayList(config.messages))
      }
      ContextCompat.startForegroundService(context, intent)
    }

    fun stop(context: Context) {
      context.stopService(Intent(context, FocusMonitorService::class.java))
    }
  }

  private val handler = Handler(Looper.getMainLooper())
  private lateinit var usageStats: UsageStatsManager
  private var sessionId = ""
  private var packages: Set<String> = emptySet()
  private var untilMs = 0L
  private var cooldownMs = 300_000L
  private var pollMs = 5_000L
  private var messages: List<String> = emptyList()
  private var queriedUntil = 0L
  private var currentTrackedApp: String? = null
  private var lastReminderAt = 0L
  private var reminderCount = 0
  private var finished = false
  private val seen = LinkedHashSet<String>()

  private val poll = object : Runnable {
    override fun run() {
      try {
        tick()
      } catch (e: Exception) {
        log("error", mapOf("message" to (e.message ?: e.javaClass.simpleName)))
      }
      if (isRunning && !finished) handler.postDelayed(this, pollMs)
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    usageStats = getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
    createChannels()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent == null) {
      stopSelf()
      return START_NOT_STICKY
    }
    sessionId = intent.getStringExtra(EXTRA_SESSION) ?: ""
    packages = intent.getStringArrayListExtra(EXTRA_PACKAGES)?.toSet() ?: emptySet()
    untilMs = intent.getLongExtra(EXTRA_UNTIL, 0L)
    cooldownMs = intent.getLongExtra(EXTRA_COOLDOWN, 300_000L)
    pollMs = intent.getLongExtra(EXTRA_POLL, 5_000L).coerceIn(1_000L, 60_000L)
    messages = intent.getStringArrayListExtra(EXTRA_MESSAGES) ?: emptyList()

    val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
    } else {
      0
    }
    ServiceCompat.startForeground(this, NOTIFICATION_RUNNING, runningNotification(), type)

    val restarted = (flags and START_FLAG_REDELIVERY) != 0
    queriedUntil = System.currentTimeMillis() - pollMs
    currentTrackedApp = null
    lastReminderAt = 0L
    reminderCount = 0
    finished = false
    seen.clear()
    isRunning = true
    handler.removeCallbacks(poll)
    handler.post(poll)
    log(
      if (restarted) "restart" else "start",
      mapOf("packages" to packages.size, "pollMs" to pollMs, "untilMs" to untilMs, "battery" to batteryPercent())
    )
    return START_REDELIVER_INTENT
  }

  override fun onDestroy() {
    handler.removeCallbacks(poll)
    if (!finished) log("stop", mapOf("battery" to batteryPercent()))
    isRunning = false
    super.onDestroy()
  }

  private fun tick() {
    val now = System.currentTimeMillis()
    if (now >= untilMs) {
      finished = true
      log("end", mapOf("battery" to batteryPercent(), "reminders" to reminderCount))
      stopSelf()
      return
    }
    val events: UsageEvents = usageStats.queryEvents(queriedUntil - OVERLAP_MS, now) ?: return
    val event = UsageEvents.Event()
    while (events.hasNextEvent()) {
      events.getNextEvent(event)
      val key = "${event.timeStamp}|${event.eventType}|${event.packageName}|${event.className}"
      if (!seen.add(key)) continue
      when (event.eventType) {
        UsageEvents.Event.ACTIVITY_RESUMED -> onResumed(event.packageName ?: "", event.timeStamp, now)
        UsageEvents.Event.SCREEN_NON_INTERACTIVE -> currentTrackedApp = null
      }
    }
    while (seen.size > 500) seen.remove(seen.first())
    queriedUntil = now
  }

  /** One episode lasts from entering any tracked app until a non-tracked app resumes or the screen turns off. */
  private fun onResumed(packageName: String, eventAt: Long, detectedAt: Long) {
    if (packageName in packages) {
      if (currentTrackedApp == null) {
        currentTrackedApp = packageName
        if (detectedAt - lastReminderAt >= cooldownMs) {
          remind(packageName, eventAt, detectedAt)
        } else {
          log("cooldown", mapOf("packageName" to packageName, "eventAt" to eventAt, "detectedAt" to detectedAt))
        }
      } else {
        currentTrackedApp = packageName
      }
    } else {
      currentTrackedApp = null
    }
  }

  @SuppressLint("MissingPermission")
  private fun remind(packageName: String, eventAt: Long, detectedAt: Long) {
    val text = if (messages.isEmpty()) "Back to your focus block?" else messages[reminderCount % messages.size]
    reminderCount++
    lastReminderAt = detectedAt
    val manager = NotificationManagerCompat.from(this)
    var delivered = manager.areNotificationsEnabled()
    if (delivered) {
      try {
        manager.notify(NOTIFICATION_REMINDER, reminderNotification(text))
      } catch (e: SecurityException) {
        delivered = false
      }
    }
    val payload = mapOf(
      "sessionId" to sessionId,
      "packageName" to packageName,
      "eventAt" to eventAt,
      "detectedAt" to detectedAt,
      "postedAt" to System.currentTimeMillis(),
      "delivered" to delivered
    )
    log(if (delivered) "reminder" else "reminder_blocked", payload)
    listener?.invoke(payload)
  }

  private fun log(kind: String, data: Map<String, Any?>) {
    FocusMonitorLog.append(this, mapOf("kind" to kind, "at" to System.currentTimeMillis(), "sessionId" to sessionId) + data)
  }

  private fun batteryPercent(): Int {
    val battery = getSystemService(Context.BATTERY_SERVICE) as BatteryManager
    return battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
  }

  private fun createChannels() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(
      NotificationChannel(CHANNEL_RUNNING, "Focus session", NotificationManager.IMPORTANCE_LOW).apply {
        description = "Shown while a focus session is running"
      }
    )
    manager.createNotificationChannel(
      NotificationChannel(CHANNEL_REMINDER, "Focus reminders", NotificationManager.IMPORTANCE_HIGH).apply {
        description = "A nudge when a tracked app opens during focus"
      }
    )
  }

  private fun openAppIntent(): PendingIntent? {
    val launch = packageManager.getLaunchIntentForPackage(packageName) ?: return null
    launch.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    return PendingIntent.getActivity(this, 0, launch, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  private fun runningNotification(): Notification =
    NotificationCompat.Builder(this, CHANNEL_RUNNING)
      .setSmallIcon(applicationInfo.icon)
      .setContentTitle("Focus session running")
      .setContentText("Brainrot will nudge you if a tracked app opens.")
      .setOngoing(true)
      .setContentIntent(openAppIntent())
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .build()

  private fun reminderNotification(text: String): Notification =
    NotificationCompat.Builder(this, CHANNEL_REMINDER)
      .setSmallIcon(applicationInfo.icon)
      .setContentTitle("Focus session")
      .setContentText(text)
      .setAutoCancel(true)
      .setContentIntent(openAppIntent())
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .build()
}
