package app.albionscanner.trade;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;

@CapacitorPlugin(name = "AlbionInventory", permissions = {
    @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS})
})
public class InventoryShortcutPlugin extends Plugin {
    static final String OPEN = "app.albionscanner.trade.OPEN_INVENTORY";
    private static final String CHANNEL = "inventory-shortcut";
    private static final int NOTICE = 501;
    private static final int MAX_BYTES = 12 * 1024 * 1024;
    private Uri pending;
    private boolean open;

    @Override protected void handleOnNewIntent(Intent intent) {
        receive(intent, true);
    }

    @Override public void load() {
        receive(getActivity().getIntent(), false);
    }

    private synchronized void receive(Intent intent, boolean announce) {
        if (intent == null) return;
        if (OPEN.equals(intent.getAction())) {
            open = true;
        } else if (Intent.ACTION_SEND.equals(intent.getAction()) &&
                   intent.getType() != null && intent.getType().startsWith("image/") &&
                   (intent.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION) != 0) {
            Uri uri;
            try {
                uri = androidx.core.content.IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri.class);
                if (uri == null && intent.getClipData() != null && intent.getClipData().getItemCount() == 1) {
                    uri = intent.getClipData().getItemAt(0).getUri();
                }
            } catch (RuntimeException invalid) { return; }
            if (uri == null || !"content".equals(uri.getScheme()) || uri.getAuthority() == null ||
                    uri.getAuthority().startsWith(getContext().getPackageName()) ||
                    getContext().checkUriPermission(uri, android.os.Process.myPid(), android.os.Process.myUid(),
                        Intent.FLAG_GRANT_READ_URI_PERMISSION) != PackageManager.PERMISSION_GRANTED) return;
            pending = uri;
            open = true;
        } else return;
        // Don't reopen a previously consumed share after rotating/recreating the activity.
        intent.setAction(Intent.ACTION_MAIN);
        if (announce) notifyListeners("inventoryIntent", new JSObject(), true);
    }

    @PluginMethod public void take(PluginCall call) {
        final Uri uri;
        final JSObject request = new JSObject();
        synchronized (this) {
            uri = pending;
            pending = null;
            request.put("open", open);
            open = false;
        }
        if (uri == null) { call.resolve(request); return; }
        // A slow ContentProvider must not block other Capacitor features.
        new Thread(() -> readImage(call, uri, request), "albion-screenshot").start();
    }

    private void readImage(PluginCall call, Uri uri, JSObject request) {
        try {
            try (InputStream input = getContext().getContentResolver().openInputStream(uri);
                 ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
                if (input == null) throw new IOException("Missing image");
                byte[] buffer = new byte[8192];
                int read;
                while ((read = input.read(buffer)) != -1) {
                    if (bytes.size() + read > MAX_BYTES) throw new IOException("Oversized image");
                    bytes.write(buffer, 0, read);
                }
                byte[] image = bytes.toByteArray();
                BitmapFactory.Options opts = new BitmapFactory.Options();
                opts.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(image, 0, image.length, opts);
                if (!"image/png".equals(opts.outMimeType) && !"image/jpeg".equals(opts.outMimeType) &&
                    !"image/webp".equals(opts.outMimeType)) throw new IOException("Unsupported image");
                if (opts.outWidth < 1 || opts.outHeight < 1 ||
                    (long) opts.outWidth * opts.outHeight > 30_000_000L) throw new IOException("Unsupported size");
                opts.inSampleSize = 1;
                while (Math.max(opts.outWidth, opts.outHeight) / opts.inSampleSize > 2600) opts.inSampleSize *= 2;
                opts.inJustDecodeBounds = false;
                Bitmap bitmap = BitmapFactory.decodeByteArray(image, 0, image.length, opts);
                if (bitmap == null) throw new IOException("Invalid image");
                try (ByteArrayOutputStream normalized = new ByteArrayOutputStream()) {
                    if (!bitmap.compress(Bitmap.CompressFormat.JPEG, 92, normalized)) throw new IOException("Encoding failed");
                    request.put("image", Base64.encodeToString(normalized.toByteArray(), Base64.NO_WRAP));
                } finally { bitmap.recycle(); }
            }
        } catch (IOException | RuntimeException ignored) {
            request.put("invalid", true);
        }
        call.resolve(request);
    }

    private NotificationManager manager() {
        return (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
    }

    @PluginMethod public void shortcutStatus(PluginCall call) {
        JSObject data = new JSObject();
        boolean shown = false;
        for (android.service.notification.StatusBarNotification notice : manager().getActiveNotifications()) {
            if (notice.getId() == NOTICE) { shown = true; break; }
        }
        data.put("shown", shown);
        call.resolve(data);
    }

    @PluginMethod public void removeShortcut(PluginCall call) {
        manager().cancel(NOTICE);
        call.resolve();
    }

    @PluginMethod public void showShortcut(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(getContext(),
                Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissionForAlias("notifications", call, "shortcutPermission");
        } else publish(call);
    }

    @PermissionCallback private void shortcutPermission(PluginCall call) {
        publish(call);
    }

    private void publish(PluginCall call) {
        NotificationManager manager = manager();
        if (!manager.areNotificationsEnabled()) { call.reject("Notifications disabled"); return; }
        boolean english = "en".equals(call.getString("lang"));
        String label = english ? "Open personal bank" : "Открыть личный банк";
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(new NotificationChannel(CHANNEL,
                english ? "Inventory shortcut" : "Быстрый доступ к инвентарю", NotificationManager.IMPORTANCE_LOW));
            if (manager.getNotificationChannel(CHANNEL).getImportance() == NotificationManager.IMPORTANCE_NONE) {
                call.reject("Notifications disabled"); return;
            }
        }
        Intent open = new Intent(getContext(), MainActivity.class).setAction(OPEN)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent target = PendingIntent.getActivity(getContext(), NOTICE, open,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        manager.notify(NOTICE, new NotificationCompat.Builder(getContext(), CHANNEL)
            .setSmallIcon(R.drawable.ic_inventory_shortcut).setContentTitle("Albion Scanner")
            .setContentText(label).setContentIntent(target).setOngoing(true).setOnlyAlertOnce(true)
            .setSilent(true).setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .addAction(R.drawable.ic_inventory_shortcut, label, target).build());
        call.resolve();
    }
}
