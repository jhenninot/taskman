package fr.taskman.app;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * App updates outside the Play Store: the APK is published as a GitHub Release
 * (tag "app-vX.Y.Z") and installed through the Android package installer.
 */
final class Updates {
    static final String RELEASES_URL = "https://api.github.com/repos/jhenninot/taskman/releases?per_page=20";
    static final String TAG_PREFIX = "app-v";
    private static final long CHECK_EVERY_MS = 6L * 3600 * 1000;

    interface Progress {
        void onProgress(int percent);
    }

    private Updates() {}

    /** Latest published app release: { version, tag, notes, apkUrl, htmlUrl, publishedAt }, or null. */
    static JSONObject fetchLatest() throws Exception {
        Http.Response res = Http.get(RELEASES_URL, false);
        if (!res.ok()) throw new Exception("GitHub a répondu " + res.status);
        JSONArray releases = new JSONArray(res.body);
        JSONObject best = null;
        for (int i = 0; i < releases.length(); i++) {
            JSONObject r = releases.getJSONObject(i);
            String tag = r.optString("tag_name", "");
            if (r.optBoolean("draft") || r.optBoolean("prerelease") || !tag.startsWith(TAG_PREFIX)) continue;
            String apk = null;
            JSONArray assets = r.optJSONArray("assets");
            for (int j = 0; assets != null && j < assets.length(); j++) {
                JSONObject a = assets.getJSONObject(j);
                if (a.optString("name").endsWith(".apk")) apk = a.optString("browser_download_url");
            }
            if (apk == null) continue;
            String version = tag.substring(TAG_PREFIX.length());
            if (best != null && compare(version, best.getString("version")) <= 0) continue;
            best = new JSONObject()
                .put("version", version)
                .put("tag", tag)
                .put("notes", r.optString("body", ""))
                .put("apkUrl", apk)
                .put("htmlUrl", r.optString("html_url"))
                .put("publishedAt", r.optString("published_at"));
        }
        return best;
    }

    /** Status for the web app: current version, latest release, and whether it is newer. */
    static JSONObject status(Context context, JSONObject latest) throws Exception {
        JSONObject out = new JSONObject()
            .put("current", BuildConfig.VERSION_NAME)
            .put("available", latest != null && isNewer(latest.getString("version")));
        if (latest != null) out.put("latest", latest);
        Prefs.get(context).edit()
            .putString(Prefs.UPDATE_LATEST_JSON, latest == null ? null : latest.toString())
            .putLong(Prefs.UPDATE_CHECKED_AT, System.currentTimeMillis())
            .apply();
        return out;
    }

    /** Called by the background sync: checks every 6 hours and notifies once per new version. */
    static void checkInBackground(Context context) throws Exception {
        long last = Prefs.get(context).getLong(Prefs.UPDATE_CHECKED_AT, 0);
        if (System.currentTimeMillis() - last < CHECK_EVERY_MS) return;
        JSONObject latest = fetchLatest();
        status(context, latest);
        if (latest == null || !isNewer(latest.getString("version"))) return;
        notifyIfNew(context, latest.getString("version"));
    }

    static void notifyIfNew(Context context, String version) {
        String notified = Prefs.get(context).getString(Prefs.UPDATE_NOTIFIED_VERSION, "");
        if (version.equals(notified)) return;
        Prefs.get(context).edit().putString(Prefs.UPDATE_NOTIFIED_VERSION, version).apply();
        Notifications.show(context, Notifications.UPDATE_NOTIFICATION_ID, Notifications.CHANNEL_UPDATES,
            "Taskman " + version + " est disponible",
            "Touchez pour mettre à jour l’application (version actuelle : " + BuildConfig.VERSION_NAME + ").",
            Notifications.openPath(context, "/?update=1", 4100));
    }

    static boolean isNewer(String version) {
        return compare(version, BuildConfig.VERSION_NAME) > 0;
    }

    /** Compares "1.2.10" style versions numerically; anything unparsable counts as 0. */
    static int compare(String a, String b) {
        String[] pa = a.split("[.-]");
        String[] pb = b.split("[.-]");
        for (int i = 0; i < Math.max(pa.length, pb.length); i++) {
            int x = i < pa.length ? parse(pa[i]) : 0;
            int y = i < pb.length ? parse(pb[i]) : 0;
            if (x != y) return Integer.compare(x, y);
        }
        return 0;
    }

    private static int parse(String s) {
        try {
            return Integer.parseInt(s);
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    static boolean canInstall(Context context) {
        return context.getPackageManager().canRequestPackageInstalls();
    }

    static void openInstallPermissionSettings(Context context) {
        Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + context.getPackageName()))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(intent);
    }

    /** Downloads the APK into the cache (only from GitHub) and returns the file. */
    static File download(Context context, String apkUrl, Progress progress) throws Exception {
        Uri uri = Uri.parse(apkUrl);
        // Only this repository's releases: a key in a public repo must not let any other APK in.
        if (!"https".equals(uri.getScheme()) || !"github.com".equals(uri.getHost())
            || uri.getPath() == null || !uri.getPath().startsWith("/jhenninot/taskman/releases/download/")) {
            throw new Exception("Adresse de téléchargement refusée.");
        }
        File dir = new File(context.getCacheDir(), "updates");
        if (!dir.exists() && !dir.mkdirs()) throw new Exception("Impossible de créer le dossier de téléchargement.");
        File[] old = dir.listFiles();
        if (old != null) for (File f : old) f.delete();
        File target = new File(dir, "taskman-update.apk");

        String url = apkUrl;
        HttpURLConnection conn = null;
        // GitHub redirects release downloads to its CDN: follow a few redirects by hand.
        for (int i = 0; i < 5; i++) {
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15_000);
            conn.setReadTimeout(60_000);
            conn.setRequestProperty("User-Agent", "TaskmanAndroid/" + BuildConfig.VERSION_NAME);
            int status = conn.getResponseCode();
            if (status >= 300 && status < 400) {
                String next = conn.getHeaderField("Location");
                conn.disconnect();
                if (next == null || !next.startsWith("https://")) throw new Exception("Redirection invalide.");
                url = next;
                continue;
            }
            if (status != 200) {
                conn.disconnect();
                throw new Exception("Téléchargement impossible (HTTP " + status + ").");
            }
            break;
        }
        long total = conn.getContentLengthLong();
        try (InputStream in = conn.getInputStream(); OutputStream out = new FileOutputStream(target)) {
            byte[] buf = new byte[64 * 1024];
            long done = 0;
            int lastPercent = -1;
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                done += n;
                if (total > 0 && progress != null) {
                    int percent = (int) (done * 100 / total);
                    if (percent != lastPercent) progress.onProgress(lastPercent = percent);
                }
            }
        } finally {
            conn.disconnect();
        }
        return target;
    }

    /** Hands the APK to the Android installer, which asks the user to confirm. */
    static void install(Context context, File apk) {
        Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", apk);
        Intent intent = new Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(intent);
    }
}
