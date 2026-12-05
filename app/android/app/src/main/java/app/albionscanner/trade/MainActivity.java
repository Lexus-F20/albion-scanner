package app.albionscanner.trade;

import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import java.net.URL;
import java.util.Scanner;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final String REPO = "Lexus-F20/albion-scanner";
    private long checkedAt;

    @Override public void onCreate(Bundle state) {
        registerPlugin(AlbionAccountPlugin.class);
        registerPlugin(InventoryShortcutPlugin.class);
        super.onCreate(state);
    }

    @Override public void onResume() {
        super.onResume();
        long now = android.os.SystemClock.elapsedRealtime();
        if (checkedAt != 0 && now - checkedAt < 3600000L) return;
        checkedAt = now;
        new Thread(this::checkRelease).start();
    }

    private void checkRelease() {
        if (getPackageName().endsWith(".mobile")) return; // Separate signing/update channel.
        HttpsURLConnection connection = null;
        try {
            connection = (HttpsURLConnection) new URL("https://api.github.com/repos/" + REPO + "/releases/latest").openConnection();
            connection.setConnectTimeout(6000);
            connection.setReadTimeout(6000);
            connection.setRequestProperty("User-Agent", "AlbionScanner-Android");
            if (connection.getResponseCode() != 200) return;
            JSONObject release;
            try (Scanner reader = new Scanner(connection.getInputStream(), "UTF-8")) {
                release = new JSONObject(reader.useDelimiter("\\A").next());
            }
            String tag = release.optString("tag_name");
            if (!tag.matches("android-[1-9][0-9]{0,8}")) return;
            int version = Integer.parseInt(tag.substring(8));
            if (version <= getPackageManager().getPackageInfo(getPackageName(), 0).versionCode) return;
            String file = getPackageName().endsWith(".standalone") ? "albion-scanner-standalone.apk" : "albion-scanner.apk";
            String address = "https://github.com/" + REPO + "/releases/download/" + tag + "/" + file;
            JSONArray assets = release.getJSONArray("assets");
            for (int i = 0; i < assets.length(); i++) {
                if (!address.equals(assets.getJSONObject(i).optString("browser_download_url"))) continue;
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed()) return;
                    new AlertDialog.Builder(this).setTitle("Обновление Albion Scanner")
                        .setMessage("Доступна новая версия. Скачать APK из релиза проекта?")
                        .setNegativeButton("Позже", null)
                        .setPositiveButton("Скачать", (dialog, which) ->
                            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(address)))).show();
                });
                break;
            }
        } catch (Exception ignored) {
            // Offline startup and repositories without Android releases are supported.
        } finally {
            if (connection != null) connection.disconnect();
        }
    }
}
