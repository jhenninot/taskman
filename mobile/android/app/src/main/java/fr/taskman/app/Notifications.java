package fr.taskman.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

/** Notification channels and helpers. */
final class Notifications {
    static final String CHANNEL_REMINDERS = "reminders";
    static final String CHANNEL_UPDATES = "updates";
    static final int UPDATE_NOTIFICATION_ID = 1;

    private Notifications() {}

    static void createChannels(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        NotificationChannel reminders = new NotificationChannel(
            CHANNEL_REMINDERS, context.getString(R.string.channel_reminders), NotificationManager.IMPORTANCE_HIGH);
        reminders.enableVibration(true);
        manager.createNotificationChannel(reminders);
        manager.createNotificationChannel(new NotificationChannel(
            CHANNEL_UPDATES, context.getString(R.string.channel_updates), NotificationManager.IMPORTANCE_DEFAULT));
    }

    /** Intent that opens the app on a path of the Taskman web app, e.g. "/?task=12". */
    static PendingIntent openPath(Context context, String path, int requestCode) {
        Intent intent = new Intent(context, MainActivity.class)
            .setAction(MainActivity.ACTION_OPEN_PATH)
            .putExtra(MainActivity.EXTRA_PATH, path)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, requestCode, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static boolean allowed(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return false;
        }
        return NotificationManagerCompat.from(context).areNotificationsEnabled();
    }

    @SuppressWarnings("MissingPermission")
    static void show(Context context, int id, String channel, String title, String body, PendingIntent tap) {
        createChannels(context);
        if (!allowed(context)) return;
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_stat_taskman)
            .setColor(ContextCompat.getColor(context, R.color.taskman_blue))
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(tap)
            .setPriority(CHANNEL_REMINDERS.equals(channel) ? NotificationCompat.PRIORITY_HIGH : NotificationCompat.PRIORITY_DEFAULT)
            .setCategory(CHANNEL_REMINDERS.equals(channel) ? NotificationCompat.CATEGORY_REMINDER : NotificationCompat.CATEGORY_STATUS);
        NotificationManagerCompat.from(context).notify(id, builder.build());
    }
}
