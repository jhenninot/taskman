package fr.taskman.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.CookieManager;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.CapConfig;

/**
 * Loads the user's Taskman server in the Capacitor WebView. Before the server address is
 * known, the bundled setup page (assets/public/index.html) asks for it.
 */
public class MainActivity extends BridgeActivity {
    static final String ACTION_OPEN_PATH = "fr.taskman.app.OPEN_PATH";
    static final String EXTRA_PATH = "path";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(TaskmanPlugin.class);
        String server = Prefs.serverUrl(this);
        if (server != null) {
            config = new CapConfig.Builder(this)
                .setServerUrl(server)
                .setErrorPath("offline.html")
                .setAppendedUserAgentString("TaskmanAndroid/" + BuildConfig.VERSION_NAME)
                .setBackgroundColor("#f6f7fb")
                .create();
        }
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        Notifications.createChannels(this);
        // Back button: let the web app close its open panel first, otherwise leave the app.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (bridge == null) {
                    moveTaskToBack(true);
                    return;
                }
                bridge.getWebView().evaluateJavascript(
                    "window.taskmanBack ? String(window.taskmanBack()) : 'false'",
                    result -> {
                        if (!"\"true\"".equals(result)) moveTaskToBack(true);
                    });
            }
        });
        if (server != null) {
            SyncWorker.schedulePeriodic(this);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        if (Prefs.serverUrl(this) != null) SyncWorker.runNow(this);
    }

    @Override
    public void onPause() {
        super.onPause();
        // Persist the session cookie so background syncs can use it.
        CookieManager.getInstance().flush();
    }

    /** Restarts the activity so the new (or cleared) server address takes effect. */
    void reloadWithServer() {
        Intent intent = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK | Intent.FLAG_ACTIVITY_NEW_TASK);
        startActivity(intent);
        finish();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String path = pathFor(intent);
        String server = Prefs.serverUrl(this);
        if (path == null || server == null || bridge == null) return;
        String url = server + path;
        bridge.getWebView().post(() -> bridge.getWebView().loadUrl(url));
    }

    /** Path of the web app to open for a notification, widget or share intent. */
    private static String pathFor(Intent intent) {
        if (intent == null) return null;
        if (ACTION_OPEN_PATH.equals(intent.getAction())) {
            String path = intent.getStringExtra(EXTRA_PATH);
            return path != null && path.startsWith("/") ? path : null;
        }
        if (Intent.ACTION_SEND.equals(intent.getAction()) && "text/plain".equals(intent.getType())) {
            String text = intent.getStringExtra(Intent.EXTRA_TEXT);
            if (text == null || text.trim().isEmpty()) return null;
            String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
            String path = "/?share=" + Uri.encode(text.trim());
            if (subject != null && !subject.trim().isEmpty()) path += "&subject=" + Uri.encode(subject.trim());
            return path;
        }
        return null;
    }
}
