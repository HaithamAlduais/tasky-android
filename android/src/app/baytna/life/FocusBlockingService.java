package app.baytna.life;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.Process;
import android.os.SystemClock;
import android.provider.Settings;
import android.telecom.TelecomManager;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityManager;
import android.view.inputmethod.InputMethodInfo;
import android.view.inputmethod.InputMethodManager;
import java.text.Collator;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Opt-in work periods. Only the package of the most recent window event is kept in memory. */
public final class FocusBlockingService extends AccessibilityService {
    private static final Set<String> ALWAYS_AVAILABLE = new HashSet<>(Arrays.asList(
        "android", "com.google.android.gms", "com.google.android.gsf", "com.google.android.permissioncontroller",
        "com.google.android.packageinstaller", "com.google.android.apps.safetyhub", "com.google.android.apps.wellbeing"));
    private static final Set<String> KNOWN_PREINSTALLED_APPS = new HashSet<>(Arrays.asList(
        "com.android.chrome", "com.google.android.youtube", "com.google.android.apps.youtube.music",
        "com.sec.android.app.sbrowser", "com.microsoft.emmx"));
    private static volatile FocusBlockingService connected;

    private final AtomicReference<FocusBlockingWindow> window = new AtomicReference<>();
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable transition = this::updateWindow;
    private String foreground;

    static String status(Context context) {
        AccessibilityManager manager = context.getSystemService(AccessibilityManager.class);
        if (manager == null) return "unsupported";
        if (connected == null) return "disabled";
        for (AccessibilityServiceInfo info : manager.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK)) {
            ResolveInfo service = info.getResolveInfo();
            if (service != null && service.serviceInfo != null && context.getPackageName().equals(service.serviceInfo.packageName)
                && FocusBlockingService.class.getName().equals(service.serviceInfo.name)) return "enabled";
        }
        return "disabled";
    }

    static String apps(Context context) {
        Map<String, String> apps = launchableApps(context);
        ArrayList<Map.Entry<String, String>> names = new ArrayList<>(apps.entrySet());
        Collator order = Collator.getInstance();
        names.sort((first, second) -> order.compare(first.getValue(), second.getValue()));
        JSONArray result = new JSONArray();
        try {
            for (Map.Entry<String, String> app : names) {
                result.put(new JSONObject().put("id", app.getKey()).put("title", app.getValue()));
            }
        } catch (JSONException unavailable) { return "[]"; }
        return result.toString();
    }

    private static Map<String, String> launchableApps(Context context) {
        PackageManager manager = context.getPackageManager();
        Map<String, String> apps = new LinkedHashMap<>();
        try {
            Set<String> protectedApps = protectedPackages(context);
            Intent launcher = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
            for (ResolveInfo item : manager.queryIntentActivities(launcher, 0)) {
                if (item.activityInfo == null || !item.activityInfo.enabled || !item.activityInfo.exported) continue;
                ApplicationInfo app = item.activityInfo.applicationInfo;
                if (!eligible(app, protectedApps)) continue;
                CharSequence label = app.loadLabel(manager);
                apps.putIfAbsent(app.packageName, label == null ? app.packageName : label.toString());
            }
        } catch (RuntimeException unavailable) { return new LinkedHashMap<>(); }
        return apps;
    }

    private static boolean eligible(ApplicationInfo app, Set<String> protectedApps) {
        if (app == null || !app.enabled || app.uid < Process.FIRST_APPLICATION_UID ||
            protectedApps.contains(app.packageName) || ALWAYS_AVAILABLE.contains(app.packageName)) return false;
        if (KNOWN_PREINSTALLED_APPS.contains(app.packageName)) return true;
        if (app.packageName.startsWith("com.android.")) return false;
        boolean preinstalled = (app.flags & (ApplicationInfo.FLAG_SYSTEM | ApplicationInfo.FLAG_UPDATED_SYSTEM_APP)) != 0;
        return !preinstalled || Build.VERSION.SDK_INT >= 26 && app.category != ApplicationInfo.CATEGORY_UNDEFINED &&
            app.category != ApplicationInfo.CATEGORY_ACCESSIBILITY;
    }

    private static Set<String> protectedPackages(Context context) {
        Set<String> protectedApps = new HashSet<>();
        protectedApps.add(context.getPackageName());
        PackageManager manager = context.getPackageManager();
        protectHandlers(manager, new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), protectedApps);
        protectHandlers(manager, new Intent(Settings.ACTION_SETTINGS), protectedApps);
        protectHandlers(manager, new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS), protectedApps);
        TelecomManager telecom = context.getSystemService(TelecomManager.class);
        if (telecom != null) {
            protectedApps.add(telecom.getDefaultDialerPackage());
            if (Build.VERSION.SDK_INT >= 29) protectedApps.add(telecom.getSystemDialerPackage());
        }
        InputMethodManager input = context.getSystemService(InputMethodManager.class);
        if (input != null) for (InputMethodInfo keyboard : input.getEnabledInputMethodList()) protectedApps.add(keyboard.getPackageName());
        AccessibilityManager accessibility = context.getSystemService(AccessibilityManager.class);
        if (accessibility != null) for (AccessibilityServiceInfo item : accessibility.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK)) {
            ResolveInfo service = item.getResolveInfo();
            if (service != null && service.serviceInfo != null) protectedApps.add(service.serviceInfo.packageName);
        }
        return protectedApps;
    }

    private static void protectHandlers(PackageManager manager, Intent intent, Set<String> protectedApps) {
        for (ResolveInfo item : manager.queryIntentActivities(intent, 0)) {
            if (item.activityInfo != null) protectedApps.add(item.activityInfo.packageName);
        }
    }

    static boolean setSession(Context context, String payload) {
        FocusBlockingService service = connected;
        if (payload != null && payload.length() <= 65_536 && !payload.trim().equals("null")) {
            try {
                if (service != null && "enabled".equals(status(context))) {
                    JSONObject request = new JSONObject(payload);
                    JSONArray allowed = request.getJSONArray("packages");
                    Set<String> blocked = new HashSet<>(launchableApps(context).keySet());
                    for (int index = 0; index < allowed.length(); index++) {
                        blocked.remove(allowed.getString(index));
                    }
                    long now = System.currentTimeMillis();
                    JSONObject cycle = request.optJSONObject("cycle");
                    if (request.has("cycle") && !request.isNull("cycle") && cycle == null) throw new JSONException("Invalid cycle");
                    long work = cycle == null ? 0 : cycle.getLong("workMs");
                    if (cycle != null && work <= 0) throw new JSONException("Invalid work duration");
                    FocusBlockingWindow next = FocusBlockingWindow.create(blocked, request.getLong("until"),
                        cycle == null ? now : cycle.getLong("startsAt"), work,
                        cycle == null ? 0 : cycle.getLong("breakMs"), now, SystemClock.elapsedRealtime());
                    if (next != null && service == connected) {
                        service.replaceWindow(blocked.isEmpty() ? null : next);
                        return true;
                    }
                }
            } catch (JSONException | RuntimeException unavailable) { /* Fail open. */ }
            if (service != null) service.replaceWindow(null);
            return false;
        }
        if (service != null) service.replaceWindow(null);
        return payload == null || payload.trim().equals("null");
    }

    private void replaceWindow(FocusBlockingWindow next) {
        window.set(next);
        handler.post(transition);
    }

    @Override protected void onServiceConnected() {
        connected = this;
        updateWindow();
    }

    @Override public void onAccessibilityEvent(AccessibilityEvent event) {
        if (connected != this || event.getEventType() != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return;
        FocusBlockingWindow current = window.get();
        if (current == null) return;
        CharSequence packageName = event.getPackageName();
        foreground = packageName == null ? null : packageName.toString();
        if (current.isWork(System.currentTimeMillis(), SystemClock.elapsedRealtime())) dismissDistractingWindow(current);
    }

    private void updateWindow() {
        if (connected != this) return;
        handler.removeCallbacks(transition);
        FocusBlockingWindow current = window.get();
        long now = System.currentTimeMillis();
        long elapsed = SystemClock.elapsedRealtime();
        long next = current == null ? 0 : current.nextTransition(now, elapsed);
        if (next == 0) window.compareAndSet(current, null);
        AccessibilityServiceInfo info = getServiceInfo();
        int events = next > 0 ? AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED : 0;
        if (info != null && info.eventTypes != events) {
            info.eventTypes = events;
            setServiceInfo(info);
        }
        if (next == 0) {
            foreground = null;
            return;
        }
        handler.postDelayed(transition, next);
        if (current.isWork(now, elapsed)) dismissDistractingWindow(current);
    }

    private void dismissDistractingWindow(FocusBlockingWindow current) {
        String packageName = foreground;
        if (packageName == null || !current.watches(packageName)) return;
        KeyguardManager keys = getSystemService(KeyguardManager.class);
        PowerManager power = getSystemService(PowerManager.class);
        if (keys == null || keys.isKeyguardLocked() || power == null || !power.isInteractive()) {
            foreground = null;
            return;
        }
        try {
            ApplicationInfo app = getPackageManager().getApplicationInfo(packageName, 0);
            if (!eligible(app, protectedPackages(this))) return;
            if (connected == this && current == window.get() && current.isWork(System.currentTimeMillis(), SystemClock.elapsedRealtime()) &&
                performGlobalAction(GLOBAL_ACTION_HOME)) foreground = null;
        } catch (PackageManager.NameNotFoundException | RuntimeException unavailable) {
            foreground = null;
        }
    }

    @Override public void onInterrupt() { replaceWindow(null); }

    @Override public boolean onUnbind(Intent intent) {
        disarm();
        return super.onUnbind(intent);
    }

    @Override public void onDestroy() {
        disarm();
        super.onDestroy();
    }

    private void disarm() {
        if (connected == this) {
            connected = null;
        }
        window.set(null);
        foreground = null;
        handler.removeCallbacks(transition);
    }
}
