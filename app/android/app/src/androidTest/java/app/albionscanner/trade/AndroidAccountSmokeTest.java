package app.albionscanner.trade;

import static org.junit.Assert.assertTrue;
import android.app.Activity;
import android.app.Application;
import android.app.Instrumentation;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.content.Intent;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class AndroidAccountSmokeTest {
    @Test
    public void nativeSignInDisplaysPairingCode() throws Exception {
        Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
        Intent intent = new Intent(instrumentation.getTargetContext(), MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        // Observe Activity.onResume without the global idle wait in startActivitySync.
        Application application = (Application) instrumentation.getTargetContext().getApplicationContext();
        Handler main = new Handler(Looper.getMainLooper());
        AtomicReference<MainActivity> launched = new AtomicReference<>();
        CountDownLatch resumed = new CountDownLatch(1);
        Application.ActivityLifecycleCallbacks lifecycle = new Application.ActivityLifecycleCallbacks() {
            @Override public void onActivityCreated(Activity a, Bundle b) {}
            @Override public void onActivityStarted(Activity a) {}
            @Override public void onActivityResumed(Activity a) {
                if (a instanceof MainActivity) { launched.set((MainActivity) a); resumed.countDown(); }
            }
            @Override public void onActivityPaused(Activity a) {}
            @Override public void onActivityStopped(Activity a) {}
            @Override public void onActivitySaveInstanceState(Activity a, Bundle b) {}
            @Override public void onActivityDestroyed(Activity a) {}
        };
        main.post(() -> {
            application.registerActivityLifecycleCallbacks(lifecycle);
            instrumentation.getTargetContext().startActivity(intent);
        });
        assertTrue("The Android activity must resume", resumed.await(12, TimeUnit.SECONDS));
        MainActivity activity = launched.get();
        try {
            String available = "(() => {const nav=document.querySelector('[data-account-nav]');" +
                "return !!nav && !nav.hidden && !!nav.querySelector('[data-account-link]');})()";
            assertTrue("The installed app must display a sign-in button", until(main, activity, available));
            js(main, activity, "document.querySelector('[data-account-nav] [data-account-link]').click(); true");
            String code = "(() => {const panel=document.getElementById('android-account-dialog');" +
                "return !!panel && panel.open && /[0-9A-F]{8}/.test(panel.textContent);})()";
            assertTrue("The real Android bridge must generate and display the matching code", until(main, activity, code));
        } finally {
            main.post(() -> { application.unregisterActivityLifecycleCallbacks(lifecycle); activity.finish(); });
        }
    }

    private boolean until(Handler main, MainActivity activity, String expr) throws Exception {
        long until = android.os.SystemClock.elapsedRealtime() + 7000;
        while (android.os.SystemClock.elapsedRealtime() < until) {
            if ("true".equals(js(main, activity, expr))) return true;
            Thread.sleep(200);
        }
        return false;
    }

    private String js(Handler main, MainActivity activity, String expr) throws Exception {
        AtomicReference<String> result = new AtomicReference<>();
        CountDownLatch latch = new CountDownLatch(1);
        main.post(() -> activity.getBridge().getWebView().evaluateJavascript(expr, value -> {
            result.set(value);
            latch.countDown();
        }));
        return latch.await(2, TimeUnit.SECONDS) ? result.get() : "";
    }
}
