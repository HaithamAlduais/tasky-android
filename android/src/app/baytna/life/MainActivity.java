package app.baytna.life;

import android.Manifest;
import android.app.Activity;
import android.app.KeyguardManager;
import android.appwidget.AppWidgetManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.lang.ref.WeakReference;
import java.net.URLConnection;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Map;
import java.util.regex.Pattern;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String PREFIX = "/assets/";
    private static final String START = "https://" + HOST + PREFIX + "index.html";
    private static final String SAVED_ROUTE = "route";
    private static final String TASK_ROUTE = "tasks?task=";
    private static final String QURAN_ROUTE = "quran?session=";
    private static final String HABIT_ROUTE = "habits?task=";
    private static final String DAY_ROUTE = "today?view=day&day=";
    private static final Pattern WORSHIP_ROUTE = Pattern.compile(
        "worship\\?(?:prayer=(?:qiyam|fajr|dhuhr|asr|maghrib|isha)(?:&day=[0-9]{4}-[0-9]{2}-[0-9]{2})?|day=[0-9]{4}-[0-9]{2}-[0-9]{2})");
    private static final int NOTIFICATION_REQUEST = 10;
    private static final String NOTIFICATION_ASKED = "notification-permission-requested";
    private static final String CONTENT_POLICY = "default-src 'self'; connect-src 'self' https://tasky-eight-coral.vercel.app https://*.ts.net:*; script-src 'self'; "
        + "style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'";
    private static final String SYNC_SETTINGS = "tasky-sync";
    private static WeakReference<MainActivity> resumedActivity = new WeakReference<>(null);

    private WebView browser;
    private NotebookTransfer notebook;
    private AgendaBackupImport agendaBackup;
    private DeviceLocation deviceLocation;
    private boolean loaded;
    private LocalModel localModel;
    // The built-in model's replies and download progress, as window events for the web app.
    private final LocalModel.Events modelEvents = (name, detail) -> runOnUiThread(() -> {
        if (browser != null) browser.evaluateJavascript("window.dispatchEvent(new CustomEvent('" + name + "',{detail:" + detail + "}))", null);
    });
    private volatile String syncOrigin;
    private volatile String hermesOrigin;
    private boolean notificationRequestPending;
    private String pendingDeviceFix;
    private String targetRoute;
    private String reminderPermissions;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        notebook = new NotebookTransfer(this, state);
        syncOrigin = SyncOrigin.normalize(getSharedPreferences(SYNC_SETTINGS, Context.MODE_PRIVATE).getString("origin", null));
        hermesOrigin = SyncOrigin.normalize(getSharedPreferences(SYNC_SETTINGS, Context.MODE_PRIVATE).getString("hermesOrigin", null));
        agendaBackup = new AgendaBackupImport(this, this::publishAgendaBackup);
        deviceLocation = new DeviceLocation(this, this::publishDeviceLocation, this::publishLocationAvailability);
        targetRoute = readRoute(getIntent());
        if (targetRoute == null && state != null) targetRoute = canonicalFragment(state.getString(SAVED_ROUTE));
        boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        int background = dark ? Color.rgb(22, 29, 25) : Color.rgb(246, 246, 241);
        FrameLayout container = new FrameLayout(this);
        browser = new WebView(this);
        browser.setBackgroundColor(background);
        browser.setOverScrollMode(View.OVER_SCROLL_NEVER);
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
        browser.addJavascriptInterface(new AndroidBridge(), "BaytnaAndroid");
        localModel = LocalModel.get(this);
        localModel.attach(modelEvents);
        browser.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (localPath(url) != null) return false;
                if (request.isForMainFrame() && request.hasGesture() && !request.isRedirect() && "GET".equals(request.getMethod())) {
                    openReferenceInBrowser(url);
                }
                return true;
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return localPath(Uri.parse(url)) == null;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if ("https".equals(url.getScheme()) && "tasky-eight-coral.vercel.app".equals(url.getHost())
                    && url.getUserInfo() == null && url.getPort() == -1 && "/api/tasky".equals(url.getPath())) return null;
                // The paired Tasky sync service (tailnet HTTPS) goes to the network; everything else stays blocked.
                if (SyncOrigin.allows(syncOrigin, url.getScheme(), url.getHost(), url.getPort(), url.getUserInfo())) return null;
                // The paired Hermes Agent API server (tailnet HTTPS), for Tasky's chat.
                if (SyncOrigin.allows(hermesOrigin, url.getScheme(), url.getHost(), url.getPort(), url.getUserInfo())) return null;
                return "GET".equals(request.getMethod()) ? readAsset(MainActivity.this, request.getUrl()) : failure(405, "Method Not Allowed");
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (localPath(Uri.parse(url)) == null) return;
                loaded = true;
                openTarget();
                notifyPageOfResume();
            }
        });
        container.addView(browser, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(container);
        configureInsets(container, dark, background);
        BaytnaWidgetRuntime.attach(this, browser, () -> browser.loadUrl(targetRoute == null ? START : START + "#" + targetRoute));
    }

    private void configureInsets(FrameLayout root, boolean dark, int background) {
        root.setBackgroundColor(background);
        if (Build.VERSION.SDK_INT < 30) {
            root.setFitsSystemWindows(true);
            int lightBars = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= 26) lightBars |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            getWindow().getDecorView().setSystemUiVisibility(dark ? 0 : lightBars);
            return;
        }
        getWindow().setDecorFitsSystemWindows(false);
        WindowInsetsController controls = getWindow().getInsetsController();
        if (controls != null) {
            int lightBars = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            controls.setSystemBarsAppearance(dark ? 0 : lightBars, lightBars);
        }
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets safe = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            Insets navigation = insets.getInsets(WindowInsets.Type.navigationBars());
            view.setPadding(Math.max(safe.left, navigation.left), safe.top,
                Math.max(safe.right, navigation.right), Math.max(safe.bottom, navigation.bottom));
            return WindowInsets.CONSUMED;
        });
        root.requestApplyInsets();
    }

    private static String localPath(Uri uri) {
        String path = uri.getPath();
        if (!"https".equals(uri.getScheme()) || !HOST.equals(uri.getHost()) || uri.getUserInfo() != null
                || (uri.getPort() != -1 && uri.getPort() != 443) || path == null || !path.startsWith(PREFIX)) return null;
        String relative = path.substring(PREFIX.length());
        if (relative.isEmpty()) return "index.html";
        if (!relative.matches("[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*")) return null;
        for (String part : relative.split("/")) if (part.equals(".") || part.equals("..")) return null;
        return relative;
    }

    private void openReferenceInBrowser(Uri uri) {
        String host = uri.getHost();
        if (!"https".equals(uri.getScheme()) || host == null) return;
        String authority = uri.getEncodedAuthority();
        if (!host.equals(authority) && !(host + ":443").equals(authority)) return;
        if (!(host.equals("sunnah.com") || host.equals("www.sunnah.com") || host.equals("shamela.ws")
                || host.equals("tanzil.net") || host.equals("dorar.net") || host.equals("quran.com"))) return;
        Intent intent = new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE);
        try {
            startActivity(intent);
        } catch (ActivityNotFoundException | SecurityException unavailable) {
            Toast.makeText(this, "تعذّر فتح المصدر في المتصفح.", Toast.LENGTH_SHORT).show();
        }
    }

    static WebResourceResponse readAsset(Context context, Uri uri) {
        String path = localPath(uri);
        if (path == null) return failure(403, "Forbidden");
        try {
            InputStream file = context.getAssets().open("web/" + path);
            String mime = mimeType(path);
            String encoding = mime.startsWith("text/") || mime.equals("application/json") ? "UTF-8" : null;
            Map<String, String> headers = Collections.singletonMap("Content-Security-Policy", CONTENT_POLICY);
            return new WebResourceResponse(mime, encoding, 200, "OK", headers, file);
        } catch (IOException missing) {
            return failure(404, "Not Found");
        }
    }

    private static String mimeType(String path) {
        if (path.endsWith(".js") || path.endsWith(".mjs")) return "text/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".webp")) return "image/webp";
        if (path.endsWith(".json")) return "application/json";
        if (path.endsWith(".webmanifest")) return "application/manifest+json";
        if (path.endsWith(".ttf")) return "font/ttf";
        if (path.endsWith(".woff2")) return "font/woff2";
        String inferred = URLConnection.guessContentTypeFromName(path);
        return inferred == null ? "application/octet-stream" : inferred;
    }

    private static WebResourceResponse failure(int status, String reason) {
        return new WebResourceResponse("text/plain", "UTF-8", status, reason, null,
            new ByteArrayInputStream(reason.getBytes(StandardCharsets.UTF_8)));
    }

    private static String readRoute(Intent intent) {
        if (intent == null) return null;
        String route = intent.getStringExtra(ReminderReceiver.ROUTE_EXTRA);
        String target = intent.getStringExtra(ReminderReceiver.TARGET_EXTRA);
        intent.removeExtra(ReminderReceiver.ROUTE_EXTRA);
        intent.removeExtra(ReminderReceiver.TARGET_EXTRA);
        return canonicalFragment(ReminderReceiver.routeHash(route, target));
    }

    private static String canonicalFragment(String fragment) {
        if (fragment == null) return null;
        if (fragment.equals("finance") || fragment.startsWith("finance?")) return "finance";
        if (fragment.equals("notes") || fragment.startsWith("notes?")) return "today";
        if (WORSHIP_ROUTE.matcher(fragment).matches()) return fragment;
        if (fragment.startsWith(TASK_ROUTE)) {
            return ReminderReceiver.routeHash("tasks", Uri.decode(fragment.substring(TASK_ROUTE.length())));
        }
        if (fragment.startsWith(HABIT_ROUTE)) {
            return ReminderReceiver.routeHash("habits", Uri.decode(fragment.substring(HABIT_ROUTE.length())));
        }
        if (fragment.startsWith(DAY_ROUTE)) {
            return ReminderReceiver.routeHash("today", Uri.decode(fragment.substring(DAY_ROUTE.length())));
        }
        if (fragment.startsWith(QURAN_ROUTE)) {
            return ReminderReceiver.routeHash("quran", Uri.decode(fragment.substring(QURAN_ROUTE.length())));
        }
        return ReminderReceiver.routeHash(fragment, null);
    }

    private void openTarget() {
        if (!loaded || targetRoute == null) return;
        String hash = JSONObject.quote("#" + targetRoute);
        browser.evaluateJavascript("if(location.hash===" + hash + "){window.dispatchEvent(new Event('hashchange'));}else{location.hash=" + hash + ";}", null);
        targetRoute = null;
    }

    private void notifyPageOfResume() {
        if (!loaded) return;
        if (pendingDeviceFix != null) publishDeviceLocation(pendingDeviceFix);
        browser.evaluateJavascript("window.dispatchEvent(new Event('baytna-resume'))", null);
        publishNotificationPermission();
        BaytnaWidgetRuntime.foreground(this, browser);
    }

    private void publishDeviceLocation(String json) {
        if (!loaded || browser == null) { pendingDeviceFix = json; return; }
        pendingDeviceFix = null;
        browser.evaluateJavascript("window.dispatchEvent(new CustomEvent('baytna-device-location',{detail:" + json + "}))", null);
    }

    private void publishLocationAvailability() {
        if (loaded && browser != null) browser.evaluateJavascript("window.dispatchEvent(new Event('baytna-location-state'))", null);
    }

    private void publishNotificationPermission() {
        if (!loaded || notificationRequestPending) return;
        String status = JSONObject.quote(ReminderReceiver.permissionStatus(this));
        browser.evaluateJavascript("window.dispatchEvent(new CustomEvent('baytna-notification-permission',{detail:{status:" + status + "}}))", null);
    }

    @Override protected void onResume() {
        super.onResume();
        resumedActivity = new WeakReference<>(this);
        String status = ReminderReceiver.permissionStatus(this) + ":" + TaskAlarmService.permissionStatus(this)
            + ":" + ReminderReceiver.channelStatus(this);
        if (!status.equals(reminderPermissions)) {
            reminderPermissions = status;
            ReminderReceiver.permissionsChanged(getApplicationContext());
        }
        if (browser != null) browser.onResume();
        notifyPageOfResume();
    }

    @Override protected void onPause() {
        if (resumedActivity.get() == this) resumedActivity.clear();
        deviceLocation.pause();
        if (browser != null) browser.onPause();
        super.onPause();
    }

    static void showAlarmWhileVisible() {
        MainActivity activity = resumedActivity.get();
        if (activity == null || activity.isFinishing() || !activity.hasWindowFocus()) return;
        KeyguardManager manager = activity.getSystemService(KeyguardManager.class);
        if (manager != null && manager.isKeyguardLocked()) return;
        try { activity.startActivity(TaskAlarmService.screenIntent(activity)); }
        catch (IllegalStateException | SecurityException ignored) {
            // The system notification still opens the alarm if the foreground changed in the meantime.
        }
    }

    static void refreshRemindersWhileVisible() {
        MainActivity activity = resumedActivity.get();
        if (activity != null && activity.loaded && !activity.isFinishing()) {
            activity.browser.evaluateJavascript("window.dispatchEvent(new Event('baytna-resume'))", null);
        }
    }

    private void openChannelSettings(String channel) {
        if (Build.VERSION.SDK_INT < 26) return;
        Intent request = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
            .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()).putExtra(Settings.EXTRA_CHANNEL_ID, channel);
        try { startActivity(request); }
        catch (ActivityNotFoundException | SecurityException unavailable) {
            Toast.makeText(this, "تحقّق من إعدادات إشعارات Tasky.", Toast.LENGTH_LONG).show();
        }
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        String url = browser.getUrl();
        if (url != null) {
            String route = canonicalFragment(Uri.parse(url).getEncodedFragment());
            if (route != null) state.putString(SAVED_ROUTE, route);
        }
        notebook.saveState(state);
        super.onSaveInstanceState(state);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        notebook.completeExport(requestCode, resultCode, data);
        agendaBackup.complete(requestCode, resultCode, data);
    }

    private void publishAgendaBackup(String id, String payload, boolean cancelled) {
        if (!loaded || browser == null || isFinishing() || browser.getUrl() == null || localPath(Uri.parse(browser.getUrl())) == null) return;
        browser.evaluateJavascript("window.dispatchEvent(new CustomEvent('tasky-agenda-backup-file',{detail:{id:"
            + JSONObject.quote(id) + ",payload:" + (payload == null ? "null" : JSONObject.quote(payload))
            + ",cancelled:" + cancelled + "}}))", null);
    }

    private String sleepDay, sleepZone;
    private void publishSleep(long minutes) {
        if(browser!=null)browser.evaluateJavascript("window.dispatchEvent(new CustomEvent('tasky-sleep',{detail:"+minutes+"}))",null);
    }
    private void readSleep(){
        if(android.os.Build.VERSION.SDK_INT>=34) SleepPrivacy.read(this,sleepDay,sleepZone,this::publishSleep);
        else publishSleep(-1);
    }
    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if(requestCode==717){if(results.length>0&&results[0]==0)readSleep();else publishSleep(-2);return;}
        if (requestCode == DeviceLocation.PERMISSION_REQUEST) {
            deviceLocation.permissionResult();
            return;
        }
        if (requestCode != NOTIFICATION_REQUEST) return;
        notificationRequestPending = false;
        if ("granted".equals(ReminderReceiver.permissionStatus(this))) ReminderReceiver.permissionsChanged(getApplicationContext());
        publishNotificationPermission();
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        targetRoute = readRoute(intent);
        openTarget();
    }

    @Override public void onBackPressed() {
        if (loaded && browser != null) {
            browser.evaluateJavascript("window.dispatchEvent(new Event('baytna-back',{cancelable:true}))", result -> {
                if (!"false".equals(result) && !isFinishing()) navigateBack();
            });
        } else navigateBack();
    }

    private void navigateBack() {
        if (browser != null && browser.canGoBack()) browser.goBack();
        else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        loaded = false;
        deviceLocation.destroy();
        BaytnaWidgetRuntime.detach(browser);
        browser.removeJavascriptInterface("BaytnaAndroid");
        if (localModel != null) localModel.detach(modelEvents);
        browser.destroy();
        super.onDestroy();
    }

    private final class AndroidBridge {
        @JavascriptInterface public boolean exportTaskyAgenda(String name,String text,boolean pdf){
            if(text==null||text.length()>1800000||name==null||!name.matches("Tasky-(?:(?:Compact|Skill|State|Delta)-)?[0-9-]+[.](txt|pdf)"))return false;
            try{
                byte[] bytes=pdf?new AgendaReport().build(text):text.getBytes(java.nio.charset.StandardCharsets.UTF_8);
                if(bytes.length>10*1024*1024)return false;
                return notebook.export(name,pdf?"application/pdf":"text/plain",android.util.Base64.encodeToString(bytes,android.util.Base64.NO_WRAP));
            }catch(Exception failure){return false;}
        }
        @JavascriptInterface public boolean copyTaskyText(String text){
            if(text==null||text.isEmpty()||text.length()>180000)return false;
            try{
                android.content.ClipboardManager clipboard=(android.content.ClipboardManager)getSystemService(CLIPBOARD_SERVICE);
                android.content.ClipData clip=android.content.ClipData.newPlainText("Tasky",text);
                android.os.PersistableBundle extras=new android.os.PersistableBundle();
                extras.putBoolean("android.content.extra.IS_SENSITIVE",true);
                clip.getDescription().setExtras(extras);
                clipboard.setPrimaryClip(clip);
                return true;
            }catch(RuntimeException unavailable){return false;}
        }
        /** Registers the paired sync origin (an https *.ts.net origin); an empty value forgets it. */
        @JavascriptInterface public boolean setSyncOrigin(String origin) {
            boolean forget = origin == null || origin.isEmpty();
            String next = forget ? null : SyncOrigin.normalize(origin);
            if (!forget && next == null) return false;
            syncOrigin = next;
            return getSharedPreferences(SYNC_SETTINGS, Context.MODE_PRIVATE).edit().putString("origin", next).commit();
        }

        /** Registers the paired Hermes origin (an https *.ts.net origin); an empty value forgets it. */
        @JavascriptInterface public boolean setHermesOrigin(String origin) {
            boolean forget = origin == null || origin.isEmpty();
            String next = forget ? null : SyncOrigin.normalize(origin);
            if (!forget && next == null) return false;
            hermesOrigin = next;
            return getSharedPreferences(SYNC_SETTINGS, Context.MODE_PRIVATE).edit().putString("hermesOrigin", next).commit();
        }

        /** The built-in model: its file, download and engine state as JSON. */
        @JavascriptInterface public String localModelStatus() { return localModel.status(); }
        @JavascriptInterface public boolean downloadLocalModel(boolean allowMetered) { return localModel.download(allowMetered); }
        @JavascriptInterface public void cancelLocalModelDownload() { localModel.cancelDownload(); }
        @JavascriptInterface public boolean deleteLocalModel() { return localModel.delete(); }
        /** One model call; the answer comes back as a «tasky-agent-reply» window event carrying the same id. */
        @JavascriptInterface public void agentRequest(String id, String payload) { localModel.request(id, payload); }
        @JavascriptInterface public void agentCancel() { localModel.cancel(); }

        @JavascriptInterface public String deviceLocationStatus() {
            return deviceLocation.status();
        }

        @JavascriptInterface public void requestDeviceLocation(boolean interactive) {
            runOnUiThread(() -> deviceLocation.request(interactive));
        }
        @JavascriptInterface public void importSleep(String day,String zone){
            runOnUiThread(()->{
                if(android.os.Build.VERSION.SDK_INT<34){publishSleep(-1);return;}
                sleepDay=day;sleepZone=zone;
                if(checkSelfPermission("android.permission.health.READ_SLEEP")==0)readSleep();
                else requestPermissions(new String[]{"android.permission.health.READ_SLEEP"},717);
            });
        }
        @JavascriptInterface public String bankSettings(){return BankCapture.get(MainActivity.this).configuration();}
        @JavascriptInterface public boolean configureBanks(String body){return BankCapture.get(MainActivity.this).configure(body);}
        @JavascriptInterface public String bankItems(int offset){return BankCapture.get(MainActivity.this).inbox(false,offset);}
        @JavascriptInterface public boolean ignoreBankItem(String id){return BankCapture.get(MainActivity.this).setIgnored(id,true);}
        @JavascriptInterface public void enableBankAccess(){
            runOnUiThread(()->{try{startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));}
            catch(ActivityNotFoundException|SecurityException e){Toast.makeText(MainActivity.this,"تعذر فتح إعدادات الوصول",Toast.LENGTH_SHORT).show();}});
        }
        @JavascriptInterface public void setReadingScreen(boolean full) {
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) return;
                View decor = getWindow().getDecorView();
                if (Build.VERSION.SDK_INT >= 30) {
                    WindowInsetsController bars = getWindow().getInsetsController();
                    if (bars == null) return;
                    if (full) {
                        bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                        bars.hide(WindowInsets.Type.systemBars());
                    } else {
                        bars.show(WindowInsets.Type.systemBars());
                        bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_DEFAULT);
                    }
                } else {
                    int flags = View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION;
                    int previous = decor.getSystemUiVisibility();
                    decor.setSystemUiVisibility(full ? previous | flags : previous & ~flags);
                }
            });
        }
        @JavascriptInterface public String readProfile() {
            return BaytnaWidgetRuntime.readProfile(MainActivity.this, browser);
        }

        @JavascriptInterface public boolean writeProfile(String profile) {
            return BaytnaWidgetRuntime.writeProfile(MainActivity.this, browser, profile);
        }

        @JavascriptInterface public boolean exportNote(String filename, String mime, String base64) {
            return notebook.export(filename, mime, base64);
        }

        @JavascriptInterface public boolean chooseAgendaBackup(String id) {
            return agendaBackup.choose(id);
        }

        @JavascriptInterface public boolean widgetHasInstances() {
            return BaytnaWidget.hasWidgets(MainActivity.this);
        }

        @JavascriptInterface public String widgetCommands() {
            return BaytnaWidgetRuntime.commands(MainActivity.this, browser);
        }

        @JavascriptInterface public void widgetResult(String payload) {
            BaytnaWidgetRuntime.result(MainActivity.this, browser, payload);
        }

        @JavascriptInterface public void pinHomeWidget() {
            runOnUiThread(() -> {
                AppWidgetManager manager = AppWidgetManager.getInstance(MainActivity.this);
                if (Build.VERSION.SDK_INT >= 26 && manager.isRequestPinAppWidgetSupported() &&
                        manager.requestPinAppWidget(new ComponentName(MainActivity.this, BaytnaWidget.class), null, null)) return;
                Toast.makeText(MainActivity.this, "اضغط مطولًا على الشاشة الرئيسية واختر أدوات Tasky.", Toast.LENGTH_LONG).show();
            });
        }

        @JavascriptInterface public boolean showAgentMessage(String payload) {
            return ReminderReceiver.agentMessage(getApplicationContext(), payload);
        }

        @JavascriptInterface public boolean replaceReminders(String payload) {
            return ReminderReceiver.replace(getApplicationContext(), payload);
        }

        @JavascriptInterface public String focusBlockingStatus() {
            return FocusBlockingService.status(getApplicationContext());
        }

        @JavascriptInterface public String focusBlockingApps() {
            return FocusBlockingService.apps(getApplicationContext());
        }

        @JavascriptInterface public boolean setFocusBlockingSession(String payload) {
            return FocusBlockingService.setSession(getApplicationContext(), payload);
        }

        @JavascriptInterface public void openFocusBlockingSettings() {
            runOnUiThread(() -> {
                try { startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)); }
                catch (ActivityNotFoundException | SecurityException unavailable) {
                    Toast.makeText(MainActivity.this, R.string.focus_blocking_settings_unavailable, Toast.LENGTH_LONG).show();
                }
            });
        }

        @JavascriptInterface public void requestNotificationPermission() {
            runOnUiThread(() -> {
                if (notificationRequestPending) return;
                if ("granted".equals(ReminderReceiver.permissionStatus(MainActivity.this))) {
                    publishNotificationPermission();
                    return;
                }
                android.content.SharedPreferences permissions = getSharedPreferences("baytna-permissions", Context.MODE_PRIVATE);
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
                    (!permissions.getBoolean(NOTIFICATION_ASKED, false) || shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))) {
                    notificationRequestPending = true;
                    permissions.edit().putBoolean(NOTIFICATION_ASKED, true).apply();
                    requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATION_REQUEST);
                } else {
                    Intent settings = Build.VERSION.SDK_INT >= 26 ? new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()) : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.fromParts("package", getPackageName(), null));
                    try { startActivity(settings); }
                    catch (ActivityNotFoundException | SecurityException unavailable) { publishNotificationPermission(); }
                }
            });
        }

        @JavascriptInterface public String notificationPermissionStatus() {
            return ReminderReceiver.permissionStatus(getApplicationContext());
        }

        @JavascriptInterface public String reminderChannelStatus() {
            return ReminderReceiver.channelStatus(getApplicationContext());
        }

        @JavascriptInterface public void openReminderChannel() {
            runOnUiThread(() -> {
                ReminderReceiver.channelStatus(MainActivity.this);
                openChannelSettings(ReminderReceiver.START_CHANNEL);
            });
        }

        @JavascriptInterface public String alarmPermissionStatus() {
            return TaskAlarmService.permissionStatus(getApplicationContext());
        }

        @JavascriptInterface public void requestAlarmPermission() {
            runOnUiThread(() -> {
                String permission = TaskAlarmService.permissionStatus(MainActivity.this);
                String action;
                if ("alarm-channel".equals(permission)) {
                    openChannelSettings(TaskAlarmService.CHANNEL);
                    return;
                }
                if ("exact".equals(permission) && Build.VERSION.SDK_INT >= 31) {
                    action = Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM;
                } else if ("full-screen".equals(permission) && Build.VERSION.SDK_INT >= 34) {
                    action = Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT;
                } else return;
                Intent settings = new Intent(action, Uri.fromParts("package", getPackageName(), null));
                try { startActivity(settings); }
                catch (ActivityNotFoundException | SecurityException unavailable) {
                    Toast.makeText(MainActivity.this, "تحقّق من أذونات المنبّه في إعدادات أندرويد.", Toast.LENGTH_LONG).show();
                }
            });
        }

        @JavascriptInterface public boolean testPrayerAlarm(boolean enabled) {
            return ReminderReceiver.testClock(getApplicationContext(),enabled);
        }
        @JavascriptInterface public String alarmDetails() {
            return ReminderReceiver.alarmDetails(getApplicationContext());
        }
        @JavascriptInterface public boolean previewReminder() {
            return ReminderReceiver.preview(getApplicationContext());
        }

    }
}
