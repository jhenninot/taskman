package fr.taskman.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.view.View;
import android.widget.RemoteViews;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/** Home screen widget: tasks due today and overdue ones, plus a "+" button. */
public class TaskWidget extends AppWidgetProvider {
    private static final int MAX_ROWS = 6;
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("HH:mm", Locale.FRANCE);
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("d MMM", Locale.FRANCE);

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        render(context, manager, ids);
        SyncWorker.runNow(context);
    }

    /** Keeps today's tasks (and overdue ones) for the widget, then redraws it. */
    static void store(Context context, JSONArray tasks, JSONArray projects, boolean loggedIn) {
        ZoneId zone = ZoneId.systemDefault();
        LocalDate today = LocalDate.now(zone);
        long endOfDay = today.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli();
        long now = System.currentTimeMillis();
        List<JSONObject> rows = new ArrayList<>();
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject t = tasks.optJSONObject(i);
            if (t == null || t.optInt("done", 0) != 0) continue;
            long due;
            try {
                due = Instant.parse(t.optString("due_at", "")).toEpochMilli();
            } catch (Exception e) {
                continue;
            }
            if (due >= endOfDay) continue;
            ZonedDateTime dueLocal = Instant.ofEpochMilli(due).atZone(zone);
            try {
                JSONObject row = new JSONObject();
                row.put("id", t.optInt("id"));
                row.put("title", t.optString("title"));
                row.put("due", due);
                row.put("time", dueLocal.toLocalDate().isBefore(today) ? DAY.format(dueLocal) : TIME.format(dueLocal));
                row.put("late", due < now);
                rows.add(row);
            } catch (Exception ignored) {
                // JSONObject.put only throws on invalid numbers.
            }
        }
        rows.sort((a, b) -> Long.compare(a.optLong("due"), b.optLong("due")));
        Prefs.get(context).edit()
            .putString(Prefs.WIDGET_TASKS, new JSONArray(rows).toString())
            .putBoolean(Prefs.WIDGET_UPDATED, loggedIn)
            .apply();
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        render(context, manager, manager.getAppWidgetIds(new ComponentName(context, TaskWidget.class)));
    }

    private static void render(Context context, AppWidgetManager manager, int[] ids) {
        if (ids == null || ids.length == 0) return;
        JSONArray rows;
        try {
            rows = new JSONArray(Prefs.get(context).getString(Prefs.WIDGET_TASKS, "[]"));
        } catch (Exception e) {
            rows = new JSONArray();
        }
        boolean loggedIn = Prefs.get(context).getBoolean(Prefs.WIDGET_UPDATED, false);
        for (int id : ids) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_today);
            views.removeAllViews(R.id.widget_list);
            int shown = Math.min(rows.length(), MAX_ROWS);
            for (int i = 0; i < shown; i++) {
                JSONObject t = rows.optJSONObject(i);
                RemoteViews row = new RemoteViews(context.getPackageName(), R.layout.widget_row);
                row.setTextViewText(R.id.row_time, t.optString("time"));
                row.setTextColor(R.id.row_time, context.getColor(t.optBoolean("late") ? R.color.widget_late : R.color.widget_muted));
                row.setTextViewText(R.id.row_title, t.optString("title"));
                int taskId = t.optInt("id");
                row.setOnClickPendingIntent(R.id.row_root, Notifications.openPath(context, "/?task=" + taskId, 5000 + taskId));
                views.addView(R.id.widget_list, row);
            }
            if (rows.length() > MAX_ROWS) {
                RemoteViews more = new RemoteViews(context.getPackageName(), R.layout.widget_row);
                more.setTextViewText(R.id.row_title, "+ " + (rows.length() - MAX_ROWS) + " autres");
                views.addView(R.id.widget_list, more);
            }
            views.setViewVisibility(R.id.widget_empty, shown == 0 ? View.VISIBLE : View.GONE);
            views.setTextViewText(R.id.widget_empty, loggedIn
                ? context.getString(R.string.widget_empty)
                : "Ouvrez Taskman pour vous connecter");
            String title = context.getString(R.string.widget_title) + (rows.length() > 0 ? " · " + rows.length() : "");
            views.setTextViewText(R.id.widget_title, title);
            PendingIntent open = Notifications.openPath(context, "/", 4000);
            views.setOnClickPendingIntent(R.id.widget_title, open);
            views.setOnClickPendingIntent(R.id.widget_empty, open);
            views.setOnClickPendingIntent(R.id.widget_add, Notifications.openPath(context, "/?new=1", 4001));
            manager.updateAppWidget(id, views);
        }
    }
}
