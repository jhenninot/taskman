package fr.taskman.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Alarms are cleared on reboot and app update: resync to schedule them again. */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        SyncWorker.schedulePeriodic(context);
        SyncWorker.runNow(context);
    }
}
