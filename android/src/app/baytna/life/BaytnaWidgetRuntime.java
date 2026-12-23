package app.baytna.life;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.AtomicFile;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Consumer;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class BaytnaWidgetRuntime {
    static final String BOUNDARY = "app.baytna.life.WIDGET_BOUNDARY";
    private static final String STORAGE = "baytna-widget-v1";
    private static final String PROFILE_NAME = "baytna-profile-v1.json";
    private static final String RUNTIME_URL = "https://appassets.androidplatform.net/assets/widget-runtime.html";
    private static final String SYNC_EVENT = "window.dispatchEvent(new Event('baytna-widget-sync'))";
    private static final int MAX_RESULT_CHARS = 192 * 1024;
    private static final int MAX_PROFILE_BYTES = 10 * 1024 * 1024;
    private static final int MAX_COMMANDS = 32;
    private static final int MAX_TOKEN_CHARS = 1024;
    private static final long BROADCAST_TIMEOUT = 8_000L;
    private static final long RUNTIME_TIMEOUT = 6_500L;
    private static final long FEEDBACK_TIMEOUT = 20_000L;
    private static final long RETRY_DELAY = 60_000L;
    private static final long FALLBACK_INTERVAL = 30L * 60_000L;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static final Object STORE_LOCK = new Object();
    private static final List<BroadcastReceiver.PendingResult> pendingBroadcasts = new ArrayList<>();
    private static final Map<String, Consumer<String>> callbacks = new HashMap<>();

    // An attached activity owns the store until it is destroyed, even when paused. Native callbacks
    // are serialized so there is never a second WebView running widget mutations alongside it.
    private static volatile WebView owner;
    private static boolean ownerCanWriteProfile;
    private static volatile String requestId;
    private static volatile boolean issuedCommands;
    private static WebView headless;
    private static WebView activity;
    private static boolean pageReady;
    private static boolean requested;
    private static Context app;
    private static Attach waiting;

    private BaytnaWidgetRuntime() {}

    private static final class Attach {
        final WebView browser;
        final Runnable start;
        Attach(WebView browser, Runnable start) { this.browser = browser; this.start = start; }
    }

    static void attach(Context context, WebView browser, Runnable start) {
        onMain(() -> {
            app = context.getApplicationContext();
            Attach next = new Attach(browser, start);
            if (headless != null || (activity != null && activity != browser)) waiting = next;
            else attachNow(next);
        });
    }

    private static void attachNow(Attach next) {
        activity = next.browser;
        setOwner(next.browser);
        pageReady = false;
        next.start.run();
    }

    static void foreground(Context context, WebView browser) {
        onMain(() -> {
            if (activity != browser) return;
            app = context.getApplicationContext();
            pageReady = true;
            requested = requested || BaytnaWidget.hasWidgets(app);
            launchIfNeeded();
        });
    }

    static void detach(WebView browser) {
        onMain(() -> {
            if (waiting != null && waiting.browser == browser) waiting = null;
            if (activity != browser) return;
            if (requestId != null) requested = true;
            activity = null;
            pageReady = false;
            setOwner(null);
            requestId = null;
            continueWork();
        });
    }

    static void request(Context context, BroadcastReceiver.PendingResult pending) {
        onMain(() -> {
            app = context.getApplicationContext();
            register(pending);
            requested = true;
            launchIfNeeded();
        });
    }

    static void action(Context context, String token, BroadcastReceiver.PendingResult pending) {
        onMain(() -> {
            app = context.getApplicationContext();
            register(pending);
            if (BaytnaWidget.hasWidgets(app)) enqueue(app, token);
            requested = true;
            launchIfNeeded();
        });
    }

    static void actionWithResult(Context context, String token, Consumer<String> feedback) {
        onMain(() -> {
            app = context.getApplicationContext();
            String command = BaytnaWidget.hasWidgets(app) ? enqueue(app, token) : null;
            if (command == null) {
                feedback.accept("تعذّر إضافة العملية الآن.");
                return;
            }
            callbacks.put(command, feedback);
            MAIN.postDelayed(() -> {
                if (callbacks.get(command) == feedback) {
                    callbacks.remove(command);
                    feedback.accept("الحفظ قيد المعالجة. راجع أحدث عملية قبل إعادة الإدخال.");
                }
            }, FEEDBACK_TIMEOUT);
            requested = true;
            launchIfNeeded();
        });
    }

    static void cancel(Context context) {
        onMain(() -> {
            if (!BaytnaWidget.hasWidgets(context)) cancelAlarm(context);
        });
    }

    private static void register(BroadcastReceiver.PendingResult pending) {
        if (pending == null) return;
        pendingBroadcasts.add(pending);
        MAIN.postDelayed(() -> {
            if (pendingBroadcasts.remove(pending)) pending.finish();
        }, BROADCAST_TIMEOUT);
    }

    private static void finishBroadcasts() {
        for (BroadcastReceiver.PendingResult pending : pendingBroadcasts) pending.finish();
        pendingBroadcasts.clear();
    }

    private static void launchIfNeeded() {
        if (app == null || requestId != null) return;
        if (!BaytnaWidget.hasWidgets(app)) {
            requested = false;
            cancelAlarm(app);
            finishBroadcasts();
            return;
        }
        if ((!requested && !hasCommands(app)) || (activity != null && !pageReady)) return;

        requested = false;
        String run = UUID.randomUUID().toString();
        issuedCommands = false;
        requestId = run;
        MAIN.postDelayed(() -> {
            if (run.equals(requestId)) failRun();
        }, RUNTIME_TIMEOUT);
        try {
            if (activity == null) startHeadless();
            else activity.evaluateJavascript(SYNC_EVENT, null);
        } catch (RuntimeException unavailable) {
            failRun();
        }
    }

    private static void startHeadless() {
        WebView browser = new WebView(app);
        headless = browser;
        setOwner(browser);
        WebSettings settings = browser.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setGeolocationEnabled(false);
        settings.setSupportMultipleWindows(false);
        browser.addJavascriptInterface(new HeadlessBridge(app, browser), "BaytnaAndroid");
        browser.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) { return true; }
            @Override public boolean shouldOverrideUrlLoading(WebView view, String url) { return true; }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (!"GET".equals(request.getMethod())) return MainActivity.readAsset(app, Uri.EMPTY);
                return MainActivity.readAsset(app, request.getUrl());
            }
            @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                if (view == headless) failRun();
                return true;
            }
        });
        browser.loadUrl(RUNTIME_URL);
    }

    private static final class HeadlessBridge {
        private final Context context;
        private final WebView browser;
        HeadlessBridge(Context context, WebView browser) { this.context = context; this.browser = browser; }

        @JavascriptInterface public String widgetCommands() { return commands(context, browser); }
        @JavascriptInterface public void widgetResult(String reply) { result(context, browser, reply); }
        @JavascriptInterface public boolean widgetHasInstances() { return BaytnaWidget.hasWidgets(context); }
        @JavascriptInterface public String readProfile() { return BaytnaWidgetRuntime.readProfile(context, browser); }
        @JavascriptInterface public boolean writeProfile(String value) { return BaytnaWidgetRuntime.writeProfile(context, browser, value); }
    }

    static String commands(Context context, WebView browser) {
        synchronized (STORE_LOCK) {
            if (browser == null || browser != owner) return "{}";
            String run = requestId;
            JSONObject response = new JSONObject();
            try {
                // Only a solicited run may read pending changes. An ordinary UI push is display-only.
                response.put("requestId", run == null ? JSONObject.NULL : run);
                JSONArray pending = run == null ? new JSONArray() : readCommands(preferences(context));
                if (pending.length() > 0) issuedCommands = true;
                response.put("commands", pending);
            } catch (JSONException invalid) {
                return "{}";
            }
            return response.toString();
        }
    }

    static void result(Context context, WebView browser, String serialized) {
        if (browser == null || serialized == null || serialized.length() > MAX_RESULT_CHARS) return;
        onMain(() -> {
            if (browser != owner) return;
            JSONObject response;
            try { response = new JSONObject(serialized); }
            catch (JSONException malformed) { return; }

            String run = response.isNull("requestId") ? "" : response.optString("requestId", "");
            boolean solicited = !run.isEmpty() && run.equals(requestId);
            if ((!run.isEmpty() && !solicited) || (run.isEmpty() && requestId != null)) return;

            app = context.getApplicationContext();
            JSONObject snapshot = response.optJSONObject("snapshot");
            if (snapshot == null || snapshot.optJSONObject("sections") == null) {
                if (solicited) failRun();
                return;
            }
            JSONArray acknowledgments = solicited ? response.optJSONArray("acknowledged") : null;
            if (solicited && issuedCommands && (acknowledgments == null || acknowledgments.length() == 0)) {
                failRun();
                return;
            }
            recordSnapshot(app, snapshot, acknowledgments);
            JSONArray reminders = solicited ? response.optJSONArray("reminders") : null;
            if (reminders != null) ReminderReceiver.replace(app, reminders.toString());
            BaytnaWidget.render(app);
            schedule(app, snapshot.optLong("nextBoundary", 0L));
            if (solicited) {
                deliverFeedback(response, acknowledgments);
                finishRun();
            }
        });
    }

    private static String notice(JSONObject parent, String key) {
        if (parent == null || parent.isNull(key)) return "";
        String text = parent.optString(key, "").trim();
        return text.length() <= 120 ? text : text.substring(0, 120);
    }

    private static void deliverFeedback(JSONObject response, JSONArray acknowledgments) {
        JSONArray outcomes = response.optJSONArray("outcomes");
        boolean deliveredDirect = false;
        for (int index = 0; acknowledgments != null && index < Math.min(MAX_COMMANDS, acknowledgments.length()); index++) {
            String id = acknowledgments.optString(index);
            Consumer<String> callback = callbacks.remove(id);
            if (callback == null) continue;
            deliveredDirect = true;
            JSONObject outcome = null;
            for (int position = 0; outcomes != null && position < Math.min(MAX_COMMANDS, outcomes.length()); position++) {
                JSONObject candidate = outcomes.optJSONObject(position);
                if (candidate != null && id.equals(candidate.optString("id"))) {
                    outcome = candidate;
                    break;
                }
            }
            String message = notice(outcome, "message");
            callback.accept(outcome != null && outcome.optBoolean("ok") ? null :
                message.isEmpty() ? "تعذّر تأكيد العملية. راجع أحدث عملية قبل إعادة الإدخال." : message);
        }
        String message = notice(response, "message");
        if (!deliveredDirect && !message.isEmpty()) Toast.makeText(app, message, Toast.LENGTH_SHORT).show();
    }

    private static void failRun() {
        requested = false;
        if (app != null) schedule(app, System.currentTimeMillis() + RETRY_DELAY);
        clearRun();
        finishBroadcasts();
        if (waiting != null) continueWork();
    }

    private static void finishRun() {
        clearRun();
        if (!requested && !hasCommands(app)) finishBroadcasts();
        continueWork();
    }

    private static void clearRun() {
        requestId = null;
        if (headless != null) {
            WebView browser = headless;
            headless = null;
            setOwner(activity);
            browser.removeJavascriptInterface("BaytnaAndroid");
            browser.destroy();
        }
    }

    private static void continueWork() {
        if (activity == null && waiting != null) {
            Attach next = waiting;
            waiting = null;
            attachNow(next);
        }
        launchIfNeeded();
    }

    private static SharedPreferences preferences(Context context) {
        return context.getApplicationContext().getSharedPreferences(STORAGE, Context.MODE_PRIVATE);
    }

    private static void setOwner(WebView browser) {
        synchronized (STORE_LOCK) {
            owner = browser;
            ownerCanWriteProfile = false;
        }
    }

    private static AtomicFile profile(Context context) {
        return new AtomicFile(new File(context.getApplicationContext().getFilesDir(), PROFILE_NAME));
    }

    private static boolean validProfile(String serialized) {
        try {
            JSONObject state = new JSONObject(serialized);
            return state.optInt("version", -1) == 1 && state.optJSONArray("tasks") != null &&
                state.optJSONArray("categories") != null && state.optJSONObject("settings") != null;
        } catch (JSONException malformed) {
            return false;
        }
    }

    static String readProfile(Context context, WebView browser) {
        synchronized (STORE_LOCK) {
            if (browser == null || browser != owner) return null;
            ownerCanWriteProfile = false;
            AtomicFile stored = profile(context);
            if (stored.getBaseFile().length() > MAX_PROFILE_BYTES) return null;
            try {
                byte[] bytes = stored.readFully();
                if (bytes.length > MAX_PROFILE_BYTES) return null;
                String serialized = new String(bytes, StandardCharsets.UTF_8);
                if (!validProfile(serialized)) return null;
                ownerCanWriteProfile = true;
                return serialized;
            } catch (IOException unavailable) {
                File base = stored.getBaseFile();
                ownerCanWriteProfile = !base.exists() && !new File(base.getPath() + ".bak").exists();
                return null;
            }
        }
    }

    static boolean writeProfile(Context context, WebView browser, String value) {
        if (browser == null || value == null || value.length() > MAX_PROFILE_BYTES) return false;
        byte[] bytes = value.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_PROFILE_BYTES || !validProfile(value)) return false;
        synchronized (STORE_LOCK) {
            if (browser != owner || !ownerCanWriteProfile) return false;
            AtomicFile stored = profile(context);
            FileOutputStream stream = null;
            try {
                File previous = new File(context.getFilesDir(), "profile-before-tasky5.json");
                if (stored.getBaseFile().exists() && !previous.exists() && value.contains("\"tasky5\"")) {
                    byte[] original = stored.readFully();
                    AtomicFile snapshot = new AtomicFile(previous);
                    FileOutputStream copy = snapshot.startWrite();
                    try {
                        copy.write(original);
                        snapshot.finishWrite(copy);
                    } catch (IOException failure) {
                        snapshot.failWrite(copy);
                        throw failure;
                    }
                    if (!Arrays.equals(original, snapshot.readFully())) return false;
                }
                stream = stored.startWrite();
                stream.write(bytes);
                stored.finishWrite(stream);
                stream = null;
                return Arrays.equals(bytes, stored.readFully());
            } catch (IOException failure) {
                if (stream != null) stored.failWrite(stream);
                return false;
            }
        }
    }

    static JSONObject snapshot(Context context) {
        synchronized (STORE_LOCK) {
            String saved = preferences(context).getString("snapshot", null);
            if (saved == null) return null;
            try { return new JSONObject(saved); }
            catch (JSONException malformed) { return null; }
        }
    }

    private static JSONArray readCommands(SharedPreferences preferences) {
        try { return new JSONArray(preferences.getString("commands", "[]")); }
        catch (JSONException malformed) { return new JSONArray(); }
    }

    private static boolean hasCommands(Context context) {
        synchronized (STORE_LOCK) { return readCommands(preferences(context)).length() > 0; }
    }

    private static String enqueue(Context context, String token) {
        if (token == null || token.isEmpty() || token.length() > MAX_TOKEN_CHARS) return null;
        synchronized (STORE_LOCK) {
            SharedPreferences preferences = preferences(context);
            JSONArray commands = readCommands(preferences);
            for (int index = 0; index < commands.length(); index++) {
                JSONObject pending = commands.optJSONObject(index);
                if (pending != null && token.equals(pending.optString("token"))) return pending.optString("id");
            }
            if (commands.length() >= MAX_COMMANDS) return null;
            try {
                String id = UUID.randomUUID().toString();
                commands.put(new JSONObject().put("id", id).put("token", token));
                return preferences.edit().putString("commands", commands.toString()).commit() ? id : null;
            } catch (JSONException invalid) {
                return null;
            }
        }
    }

    private static void recordSnapshot(Context context, JSONObject snapshot, JSONArray acknowledgments) {
        synchronized (STORE_LOCK) {
            SharedPreferences preferences = preferences(context);
            SharedPreferences.Editor editor = preferences.edit().putString("snapshot", snapshot.toString());
            if (acknowledgments != null && acknowledgments.length() > 0) {
                Set<String> completed = new HashSet<>();
                for (int index = 0; index < Math.min(MAX_COMMANDS, acknowledgments.length()); index++) {
                    completed.add(acknowledgments.optString(index));
                }
                JSONArray waiting = new JSONArray();
                JSONArray original = readCommands(preferences);
                for (int index = 0; index < original.length(); index++) {
                    JSONObject command = original.optJSONObject(index);
                    if (command != null && !completed.contains(command.optString("id"))) waiting.put(command);
                }
                editor.putString("commands", waiting.toString());
            }
            editor.commit();
        }
    }

    private static PendingIntent alarmIntent(Context context, int flags) {
        return PendingIntent.getBroadcast(context, 9001, new Intent(context, BaytnaWidget.class).setAction(BOUNDARY),
            flags | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void cancelAlarm(Context context) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        PendingIntent pending = alarmIntent(context, PendingIntent.FLAG_NO_CREATE);
        if (alarms != null && pending != null) alarms.cancel(pending);
    }

    private static void schedule(Context context, long boundary) {
        if (!BaytnaWidget.hasWidgets(context)) {
            cancelAlarm(context);
            return;
        }
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        if (alarms == null) return;
        long now = System.currentTimeMillis();
        long at = boundary > now ? Math.min(boundary, now + FALLBACK_INTERVAL) : now + FALLBACK_INTERVAL;
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, Math.max(now + 1_000L, at),
            alarmIntent(context, PendingIntent.FLAG_UPDATE_CURRENT));
    }

    private static void onMain(Runnable action) {
        if (Looper.myLooper() == Looper.getMainLooper()) action.run();
        else MAIN.post(action);
    }
}
