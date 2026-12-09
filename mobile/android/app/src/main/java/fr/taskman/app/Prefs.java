package fr.taskman.app;

import android.content.Context;
import android.content.SharedPreferences;

/** Small wrapper around the app's SharedPreferences. */
final class Prefs {
    private static final String NAME = "taskman";
    static final String SERVER_URL = "server_url";
    static final String WIDGET_TASKS = "widget_tasks";
    static final String WIDGET_UPDATED = "widget_updated";
    static final String SCHEDULED_IDS = "scheduled_ids";
    static final String UPDATE_CHECKED_AT = "update_checked_at";
    static final String UPDATE_NOTIFIED_VERSION = "update_notified_version";
    static final String UPDATE_LATEST_JSON = "update_latest_json";

    private Prefs() {}

    static SharedPreferences get(Context context) {
        return context.getApplicationContext().getSharedPreferences(NAME, Context.MODE_PRIVATE);
    }

    /** The Taskman server origin, without trailing slash, or null before the first setup. */
    static String serverUrl(Context context) {
        return get(context).getString(SERVER_URL, null);
    }
}
