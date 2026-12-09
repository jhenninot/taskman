package fr.taskman.app;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/** Native features exposed to the Taskman web app as Capacitor plugin "TaskmanNative". */
@CapacitorPlugin(
    name = "TaskmanNative",
    permissions = { @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }) }
)
public class TaskmanPlugin extends Plugin {
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void getInfo(PluginCall call) {
        JSObject out = new JSObject();
        out.put("version", BuildConfig.VERSION_NAME);
        out.put("versionCode", BuildConfig.VERSION_CODE);
        out.put("serverUrl", Prefs.serverUrl(getContext()));
        out.put("notifications", Notifications.allowed(getContext()));
        out.put("canInstall", Updates.canInstall(getContext()));
        call.resolve(out);
    }

    /** Opens a URL outside the app (attachments: PDF viewer, downloads), with the phone's default app. */
    @PluginMethod
    public void openExternal(PluginCall call) {
        String url = call.getString("url", "");
        if (!url.matches("(?i)^https?://.*")) {
            call.reject("Adresse invalide.");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("Aucune application ne peut ouvrir ce fichier.");
        }
    }

    /** Checks that the address answers like a Taskman server, saves it and reloads the app on it. */
    @PluginMethod
    public void setServerUrl(PluginCall call) {
        String raw = call.getString("url", "").trim();
        if (raw.isEmpty()) {
            call.reject("Indiquez l’adresse de votre serveur Taskman.");
            return;
        }
        if (!raw.matches("(?i)^https?://.*")) raw = "https://" + raw;
        final String input = raw;
        io.execute(() -> {
            try {
                URL url = new URL(input);
                String origin = url.getProtocol() + "://" + url.getAuthority() + url.getPath().replaceAll("/+$", "");
                Http.Response res = Http.get(origin + "/api/health", false);
                if (!res.ok() || !res.body.contains("\"ok\"")) {
                    call.reject("Ce serveur ne répond pas comme Taskman (HTTP " + res.status + ").");
                    return;
                }
                Prefs.get(getContext()).edit().putString(Prefs.SERVER_URL, origin).commit();
                call.resolve(new JSObject().put("serverUrl", origin));
                getActivity().runOnUiThread(() -> ((MainActivity) getActivity()).reloadWithServer());
            } catch (Exception e) {
                call.reject("Serveur injoignable : " + e.getMessage());
            }
        });
    }

    /** Forgets the server address and goes back to the setup screen. */
    @PluginMethod
    public void resetServer(PluginCall call) {
        Prefs.get(getContext()).edit().remove(Prefs.SERVER_URL).commit();
        Reminders.cancelAll(getContext());
        TaskWidget.store(getContext(), new org.json.JSONArray(), null, false);
        call.resolve();
        getActivity().runOnUiThread(() -> ((MainActivity) getActivity()).reloadWithServer());
    }

    /** Called by the web app after any change to tasks: reschedules reminders and refreshes the widget. */
    @PluginMethod
    public void sync(PluginCall call) {
        SyncWorker.runNow(getContext());
        call.resolve();
    }

    @PluginMethod
    public void requestNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || getPermissionState("notifications") == PermissionState.GRANTED) {
            call.resolve(new JSObject().put("granted", Notifications.allowed(getContext())));
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationsResult");
    }

    @PermissionCallback
    private void notificationsResult(PluginCall call) {
        call.resolve(new JSObject().put("granted", Notifications.allowed(getContext())));
    }

    /** Looks for a newer release on GitHub. */
    @PluginMethod
    public void checkUpdate(PluginCall call) {
        io.execute(() -> {
            try {
                JSONObject latest = Updates.fetchLatest();
                JSONObject status = Updates.status(getContext(), latest);
                call.resolve(JSObject.fromJSONObject(status));
            } catch (Exception e) {
                call.reject("Vérification impossible : " + e.getMessage());
            }
        });
    }

    /** Downloads the latest APK and opens the Android installer. Emits "updateProgress" events. */
    @PluginMethod
    public void installUpdate(PluginCall call) {
        if (!Updates.canInstall(getContext())) {
            Updates.openInstallPermissionSettings(getContext());
            call.reject("Autorisez Taskman à installer des applications, puis relancez la mise à jour.", "INSTALL_PERMISSION");
            return;
        }
        io.execute(() -> {
            try {
                JSONObject latest = Updates.fetchLatest();
                if (latest == null || !Updates.isNewer(latest.getString("version"))) {
                    call.reject("Aucune mise à jour disponible.", "UP_TO_DATE");
                    return;
                }
                File apk = Updates.download(getContext(), latest.getString("apkUrl"),
                    percent -> notifyListeners("updateProgress", new JSObject().put("percent", percent)));
                Updates.install(getContext(), apk);
                call.resolve(new JSObject().put("version", latest.getString("version")));
            } catch (Exception e) {
                call.reject("Mise à jour impossible : " + e.getMessage());
            }
        });
    }
}
