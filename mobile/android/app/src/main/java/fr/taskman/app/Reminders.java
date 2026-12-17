package fr.taskman.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Turns the task list into exact alarms on the device, so reminders ring on time even
 * when the phone sleeps or is offline. Re-run after every sync: it replaces the previous alarms.
 */
final class Reminders {
    private static final long HORIZON_MS = 14L * 24 * 3600 * 1000;
    /** A reminder at most this late (sync came after its time) still fires immediately. */
    private static final long GRACE_MS = 10L * 60 * 1000;
    private static final String FIRED = "fired_keys";
    private static final DateTimeFormatter WHEN = DateTimeFormatter.ofPattern("EEEE d MMMM", Locale.FRANCE);

    private Reminders() {}

    static void schedule(Context context, JSONArray tasks, JSONArray projects) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        SharedPreferences prefs = Prefs.get(context);
        Set<String> previous = new HashSet<>(prefs.getStringSet(Prefs.SCHEDULED_IDS, new HashSet<>()));
        Set<String> scheduled = new HashSet<>();
        Set<String> fired = new HashSet<>(prefs.getStringSet(FIRED, new HashSet<>()));
        long now = System.currentTimeMillis();

        for (int i = 0; i < tasks.length(); i++) {
            JSONObject t = tasks.optJSONObject(i);
            if (t == null || t.optInt("done", 0) != 0 || !t.isNull("reminded_at")) continue;
            String remindAt = t.optString("remind_at", "");
            if (remindAt.isEmpty() || "null".equals(remindAt)) continue;
            long at;
            try {
                at = Instant.parse(remindAt).toEpochMilli();
            } catch (Exception e) {
                continue;
            }
            if (at > now + HORIZON_MS) continue;
            int id = t.optInt("id");
            String key = id + "@" + remindAt;
            if (fired.contains(key)) continue;
            if (at < now - GRACE_MS) continue;

            String title = t.optString("title", "Tâche");
            String body = body(t, projectName(projects, t.optInt("project_id", -1)), Math.max(at, now));
            PendingIntent pi = alarmIntent(context, id, title, body, key);
            if (at <= now) {
                fire(context, id, title, body, key);
                continue;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !alarms.canScheduleExactAlarms()) {
                alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            } else {
                alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            }
            scheduled.add(String.valueOf(id));
        }

        // Cancel alarms of tasks that were completed, deleted or moved out of range.
        for (String id : previous) {
            if (scheduled.contains(id)) continue;
            int taskId = Integer.parseInt(id);
            alarms.cancel(alarmIntent(context, taskId, "", "", ""));
        }
        prefs.edit().putStringSet(Prefs.SCHEDULED_IDS, scheduled).apply();
    }

    /** Shows the reminder now and remembers it, so a later sync does not show it again. */
    static void fire(Context context, int taskId, String title, String body, String key) {
        SharedPreferences prefs = Prefs.get(context);
        Set<String> fired = new HashSet<>(prefs.getStringSet(FIRED, new HashSet<>()));
        if (key != null && !key.isEmpty()) {
            if (fired.contains(key)) return;
            if (fired.size() > 300) fired.clear();
            fired.add(key);
            prefs.edit().putStringSet(FIRED, fired).apply();
        }
        Notifications.show(context, 1000 + taskId, Notifications.CHANNEL_REMINDERS, title, body,
            Notifications.openPath(context, "/?task=" + taskId, 1000 + taskId));
    }

    static void cancelAll(Context context) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        SharedPreferences prefs = Prefs.get(context);
        for (String id : prefs.getStringSet(Prefs.SCHEDULED_IDS, new HashSet<>())) {
            alarms.cancel(alarmIntent(context, Integer.parseInt(id), "", "", ""));
        }
        prefs.edit().remove(Prefs.SCHEDULED_IDS).apply();
    }

    private static PendingIntent alarmIntent(Context context, int taskId, String title, String body, String key) {
        Intent intent = new Intent(context, ReminderReceiver.class)
            .setAction("fr.taskman.app.REMINDER." + taskId)
            .putExtra("taskId", taskId)
            .putExtra("title", title)
            .putExtra("body", body)
            .putExtra("key", key);
        return PendingIntent.getBroadcast(context, taskId, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Same wording as the server's Web Push reminders. */
    private static String body(JSONObject task, String projectName, long firesAt) {
        String when;
        ZoneId zone = ZoneId.systemDefault();
        LocalDate day = TaskWidget.dueDay(task.optString("due_at", ""), zone);
        LocalDate firing = Instant.ofEpochMilli(firesAt).atZone(zone).toLocalDate();
        if (day == null) when = "Rappel";
        else if (day.equals(firing)) when = "À faire aujourd’hui";
        else if (day.equals(firing.plusDays(1))) when = "À faire demain";
        else if (day.isBefore(firing)) when = "En retard";
        else when = "À faire le " + WHEN.format(day);
        return projectName == null ? when : when + " · " + projectName;
    }

    static String projectName(JSONArray projects, int projectId) {
        if (projects == null) return null;
        for (int i = 0; i < projects.length(); i++) {
            JSONObject p = projects.optJSONObject(i);
            if (p != null && p.optInt("id") == projectId) return p.optString("name", null);
        }
        return null;
    }
}
