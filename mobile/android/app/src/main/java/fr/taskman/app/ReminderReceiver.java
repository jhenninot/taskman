package fr.taskman.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Receives the exact alarm of a task reminder and shows the notification. */
public class ReminderReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        int taskId = intent.getIntExtra("taskId", 0);
        if (taskId == 0) return;
        Reminders.fire(context, taskId, intent.getStringExtra("title"), intent.getStringExtra("body"),
            intent.getStringExtra("key"));
    }
}
