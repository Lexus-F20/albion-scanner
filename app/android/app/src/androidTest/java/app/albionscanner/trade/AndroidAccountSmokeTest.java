package app.albionscanner.trade;

import static org.junit.Assert.assertTrue;
import android.app.Instrumentation;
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
        MainActivity activity = (MainActivity) instrumentation.startActivitySync(intent);
        try {
            String available = "(() => {const nav=document.querySelector('[data-account-nav]');" +
                "return !!nav && !nav.hidden && !!nav.querySelector('[data-account-link]');})()";
            assertTrue("The installed app must display a sign-in button", until(instrumentation, activity, available));
            js(instrumentation, activity, "document.querySelector('[data-account-nav] [data-account-link]').click(); true");
            String code = "(() => {const panel=document.getElementById('android-account-dialog');" +
                "return !!panel && panel.open && /[0-9A-F]{8}/.test(panel.textContent);})()";
            assertTrue("The real Android bridge must generate and display the matching code", until(instrumentation, activity, code));
        } finally {
            instrumentation.runOnMainSync(activity::finish);
        }
    }

    private boolean until(Instrumentation instrumentation, MainActivity activity, String expr) throws Exception {
        for (int i = 0; i < 30; i++) {
            if ("true".equals(js(instrumentation, activity, expr))) return true;
            Thread.sleep(250);
        }
        return false;
    }

    private String js(Instrumentation instrumentation, MainActivity activity, String expr) throws Exception {
        AtomicReference<String> result = new AtomicReference<>();
        CountDownLatch latch = new CountDownLatch(1);
        instrumentation.runOnMainSync(() -> activity.getBridge().getWebView().evaluateJavascript(expr, value -> {
            result.set(value);
            latch.countDown();
        }));
        return latch.await(2, TimeUnit.SECONDS) ? result.get() : "";
    }
}
