package fr.taskman.app;

import android.content.Context;
import android.util.Log;
import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;

/**
 * Background sync, every 15 minutes and after each change made in the app:
 * fetches the tasks, reschedules the reminder alarms, refreshes the widget,
 * and checks GitHub for a new release of the app.
 */
public class SyncWorker extends Worker {
    private static final String TAG = "TaskmanSync";
    private static final String PERIODIC = "taskman-sync";
    private static final String ONE_SHOT = "taskman-sync-now";

    public SyncWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    static void schedulePeriodic(Context context) {
        PeriodicWorkRequest request = new PeriodicWorkRequest.Builder(SyncWorker.class, 15, TimeUnit.MINUTES)
            .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build();
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.KEEP, request);
    }

    static void runNow(Context context) {
        OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(SyncWorker.class)
            .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build();
        WorkManager.getInstance(context).enqueueUniqueWork(ONE_SHOT, ExistingWorkPolicy.REPLACE, request);
    }

    static void cancelAll(Context context) {
        WorkManager.getInstance(context).cancelUniqueWork(PERIODIC);
        WorkManager.getInstance(context).cancelUniqueWork(ONE_SHOT);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context context = getApplicationContext();
        String server = Prefs.serverUrl(context);
        if (server != null) {
            try {
                syncTasks(context, server);
            } catch (Exception e) {
                Log.w(TAG, "Synchronisation des tâches impossible", e);
            }
        }
        try {
            Updates.checkInBackground(context);
        } catch (Exception e) {
            Log.w(TAG, "Vérification de mise à jour impossible", e);
        }
        return Result.success();
    }

    static void syncTasks(Context context, String server) throws Exception {
        Http.Response tasks = Http.get(server + "/api/tasks", true);
        if (tasks.status == 401) {
            // Logged out: no reminders and an empty widget until the next login.
            Reminders.cancelAll(context);
            TaskWidget.store(context, new JSONArray(), null, false);
            return;
        }
        if (!tasks.ok()) throw new Exception("HTTP " + tasks.status);
        Http.Response projects = Http.get(server + "/api/projects", true);
        JSONArray taskList = new JSONArray(tasks.body);
        JSONArray projectList = projects.ok() ? new JSONArray(projects.body) : new JSONArray();
        Reminders.schedule(context, taskList, projectList);
        TaskWidget.store(context, taskList, projectList, true);
    }
}
