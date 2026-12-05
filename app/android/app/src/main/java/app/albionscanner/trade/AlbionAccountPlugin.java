package app.albionscanner.trade;

import android.content.Intent;
import android.net.Uri;
import android.util.AtomicFile;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Locale;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

@CapacitorPlugin(name = "AlbionAccount")
public class AlbionAccountPlugin extends Plugin {
    private static final String SITE = "https://albionscan.online";

    private AtomicFile stored() {
        // App-private, and deliberately excluded from Android backup and device transfer.
        return new AtomicFile(new File(getContext().getNoBackupFilesDir(), "account-proof-v1"));
    }

    private static String hex(byte[] value) {
        char[] result = new char[value.length * 2];
        final String alphabet = "0123456789abcdef";
        for (int i = 0; i < value.length; i++) {
            result[i * 2] = alphabet.charAt((value[i] & 255) >>> 4);
            result[i * 2 + 1] = alphabet.charAt(value[i] & 15);
        }
        return new String(result);
    }

    private synchronized String readProof() {
        try {
            String proof = new String(stored().readFully(), StandardCharsets.US_ASCII);
            return proof.matches("[a-f0-9]{64}") ? proof : "";
        } catch (Exception ignored) {
            return "";
        }
    }

    private synchronized String ensureProof(boolean rotate) throws Exception {
        String existing = readProof();
        if (!rotate && !existing.isEmpty()) return existing;
        byte[] randomness = new byte[32];
        new SecureRandom().nextBytes(randomness);
        String proof = hex(randomness);
        AtomicFile file = stored();
        FileOutputStream handle = file.startWrite();
        try {
            handle.write(proof.getBytes(StandardCharsets.US_ASCII));
            file.finishWrite(handle);
        } catch (Exception e) {
            file.failWrite(handle);
            throw e;
        }
        return proof;
    }

    private static JSObject result(String state) {
        JSObject data = new JSObject();
        data.put("state", state);
        return data;
    }

    private void browser(PluginCall call, String target, JSObject data) {
        getActivity().runOnUiThread(() -> {
            try {
                getActivity().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(target)));
                call.resolve(data);
            } catch (Exception ignored) {
                call.reject("Browser unavailable");
            }
        });
    }

    private String challenge(boolean rotate) throws Exception {
        return hex(MessageDigest.getInstance("SHA-256").digest(ensureProof(rotate).getBytes(StandardCharsets.US_ASCII)));
    }

    @PluginMethod
    public void prepare(PluginCall call) {
        try {
            JSObject data = result("pending");
            data.put("code", challenge(true).substring(0, 8).toUpperCase(Locale.ROOT));
            call.resolve(data);
        } catch (Exception ignored) {
            call.reject("Could not prepare sign-in");
        }
    }

    @PluginMethod
    public void begin(PluginCall call) {
        try {
            String digest = challenge(false);
            String lang = "en".equals(call.getString("lang")) ? "en" : "ru";
            JSObject data = result("pending");
            data.put("code", digest.substring(0, 8).toUpperCase(Locale.ROOT));
            browser(call, SITE + "/desktop/connect/#platform=android&lang=" + lang + "&p=" + digest, data);
        } catch (Exception ignored) {
            call.reject("Could not begin sign-in");
        }
    }

    @PluginMethod
    public void openPortal(PluginCall call) {
        String lang = "en".equals(call.getString("lang")) ? "en" : "ru";
        browser(call, SITE + "/account/?lang=" + lang, result("opened"));
    }

    @PluginMethod
    public void check(PluginCall call) {
        String proof = readProof();
        if (proof.isEmpty()) {
            call.resolve(result("login"));
            return;
        }
        new Thread(() -> {
            HttpsURLConnection conn = null;
            try {
                conn = (HttpsURLConnection) new URL(SITE + "/api/android/status").openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(5000);
                conn.setReadTimeout(6000);
                conn.setUseCaches(false);
                conn.setRequestMethod("POST");
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setRequestProperty("Accept", "application/json");
                byte[] body = new JSONObject().put("proof", proof).toString().getBytes(StandardCharsets.UTF_8);
                conn.setFixedLengthStreamingMode(body.length);
                try (java.io.OutputStream out = conn.getOutputStream()) { out.write(body); }
                if (conn.getResponseCode() != 200) { call.resolve(result("offline")); return; }
                try (InputStream in = conn.getInputStream(); ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
                    byte[] buffer = new byte[256];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        if (bytes.size() + read > 2048) { call.resolve(result("offline")); return; }
                        bytes.write(buffer, 0, read);
                    }
                    String state = new JSONObject(new String(bytes.toByteArray(), StandardCharsets.UTF_8)).optString("state");
                    if (!proof.equals(readProof())) state = "login";
                    call.resolve(result("ready".equals(state) ? "ready" : "login"));
                }
            } catch (Exception ignored) {
                call.resolve(result("offline"));
            } finally {
                if (conn != null) conn.disconnect();
            }
        }, "albion-account-status").start();
    }

    @PluginMethod
    public synchronized void signOut(PluginCall call) {
        stored().delete();
        if (readProof().isEmpty()) call.resolve(result("login"));
        else call.reject("Could not sign out");
    }
}
