package expo.modules.brainrotusage

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** Small persistent log of focus-monitor activity, readable from the debug screen. */
internal object FocusMonitorLog {
  private const val PREFS = "brainrot_focus_monitor"
  private const val KEY = "log"
  private const val MAX_ENTRIES = 300

  @Synchronized
  fun append(context: Context, entry: Map<String, Any?>) {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val entries = JSONArray(prefs.getString(KEY, "[]"))
    entries.put(JSONObject(entry.filterValues { it != null }))
    val kept = if (entries.length() <= MAX_ENTRIES) {
      entries
    } else {
      JSONArray().also { out ->
        for (i in entries.length() - MAX_ENTRIES until entries.length()) out.put(entries.get(i))
      }
    }
    prefs.edit().putString(KEY, kept.toString()).apply()
  }

  @Synchronized
  fun read(context: Context): List<Map<String, Any?>> {
    val entries = JSONArray(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, "[]"))
    return (0 until entries.length()).map { i ->
      val item = entries.getJSONObject(i)
      item.keys().asSequence().associateWith { key -> item.get(key) }
    }
  }

  @Synchronized
  fun clear(context: Context) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(KEY).apply()
  }
}
