package app.baytna.life;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import java.util.ArrayList;
import java.util.List;
import java.util.TimeZone;
import java.util.function.Consumer;
import org.json.JSONException;
import org.json.JSONObject;

final class DeviceLocation {
    static final int PERMISSION_REQUEST = 13;
    private static final long FRESH_FIX_MS = 5 * 60_000L;
    private static final long FALLBACK_FIX_MS = 30 * 60_000L;
    private static final long TIMEOUT_MS = 10_000L;
    private static final String ASKED = "location-permission-requested";

    private final Activity activity;
    private final LocationManager manager;
    private final Consumer<String> publish;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final List<CancellationSignal> requests = new ArrayList<>();
    private final BroadcastReceiver enabledChanged;
    private final SharedPreferences preferences;
    private LocationListener legacyListener;
    private Runnable timeout;
    private boolean requestingPermission;
    private boolean receiverRegistered;
    private int generation;

    DeviceLocation(Activity activity, Consumer<String> publish, Runnable publishAvailability) {
        this.activity = activity;
        this.publish = publish;
        manager = activity.getSystemService(LocationManager.class);
        preferences = activity.getSharedPreferences("baytna-device-location", Context.MODE_PRIVATE);
        enabledChanged = new BroadcastReceiver() {
            @Override public void onReceive(Context context, Intent intent) { publishAvailability.run(); }
        };
        IntentFilter filters = new IntentFilter(LocationManager.MODE_CHANGED_ACTION);
        filters.addAction(LocationManager.PROVIDERS_CHANGED_ACTION);
        try {
            if (Build.VERSION.SDK_INT >= 33) activity.registerReceiver(enabledChanged, filters, Context.RECEIVER_NOT_EXPORTED);
            else activity.registerReceiver(enabledChanged, filters);
            receiverRegistered = true;
        } catch (RuntimeException unavailable) { /* Foreground refresh still reads the current status. */ }
    }

    private boolean authorized() {
        return activity.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            activity.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    String status() {
        if (manager == null) return "unsupported";
        try {
            boolean enabled = Build.VERSION.SDK_INT >= 28 ? manager.isLocationEnabled() :
                manager.isProviderEnabled(LocationManager.GPS_PROVIDER) || manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
            if (!enabled) return "disabled";
        } catch (RuntimeException unsupported) { return "unsupported"; }
        if (authorized()) return "granted";
        return preferences.getBoolean(ASKED, false) ? "denied" : "prompt";
    }

    private void openSettings(Intent intent) {
        try { activity.startActivity(intent); }
        catch (ActivityNotFoundException | SecurityException unavailable) { /* Keep the app available on restricted devices. */ }
    }

    void request(boolean interactive) {
        String status = status();
        if ("disabled".equals(status)) {
            if (interactive) openSettings(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS));
            send("disabled", null);
            return;
        }
        if ("unsupported".equals(status)) { send(status, null); return; }
        if (!authorized()) {
            if (!interactive) { send("denied", null); return; }
            if (requestingPermission) return;
            if (preferences.getBoolean(ASKED, false) && !activity.shouldShowRequestPermissionRationale(Manifest.permission.ACCESS_COARSE_LOCATION)) {
                openSettings(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", activity.getPackageName(), null)));
                send("denied", null);
                return;
            }
            requestingPermission = true;
            preferences.edit().putBoolean(ASKED, true).apply();
            activity.requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, PERMISSION_REQUEST);
            return;
        }
        locate(interactive);
    }

    void permissionResult() {
        requestingPermission = false;
        if (authorized()) locate(true);
        else send("denied", null);
    }

    private static boolean usable(Location fix, long maxAge) {
        if (fix == null || !Double.isFinite(fix.getLatitude()) || !Double.isFinite(fix.getLongitude())) return false;
        long age = SystemClock.elapsedRealtimeNanos() - fix.getElapsedRealtimeNanos();
        return age >= 0 && age <= maxAge * 1_000_000L;
    }

    private Location cached(List<String> providers) {
        Location recent = null;
        for (String provider : providers) {
            try {
                Location fix = manager.getLastKnownLocation(provider);
                if (usable(fix, FALLBACK_FIX_MS) && (recent == null || fix.getElapsedRealtimeNanos() > recent.getElapsedRealtimeNanos())) recent = fix;
            } catch (RuntimeException inaccessible) { /* Try the other enabled providers. */ }
        }
        return recent;
    }

    private void locate(boolean interactive) {
        if (!"granted".equals(status())) { send(status(), null); return; }
        if (timeout != null) return;
        List<String> providers = new ArrayList<>(manager.getProviders(true));
        providers.remove(LocationManager.PASSIVE_PROVIDER);
        Location last = cached(providers);
        if (!interactive && usable(last, FRESH_FIX_MS)) { send("ready", last); return; }
        int attempt = ++generation;
        timeout = () -> complete(attempt, last);
        main.postDelayed(timeout, TIMEOUT_MS);
        if (Build.VERSION.SDK_INT >= 30) {
            int[] left = { providers.size() };
            for (String provider : providers) {
                CancellationSignal cancel = new CancellationSignal();
                try {
                    manager.getCurrentLocation(provider, cancel, activity.getMainExecutor(), fix -> {
                        if (generation != attempt) return;
                        if (usable(fix, FALLBACK_FIX_MS)) complete(attempt, fix);
                        else if (--left[0] == 0) complete(attempt, last);
                    });
                    requests.add(cancel);
                } catch (RuntimeException inaccessible) { --left[0]; }
            }
            if (left[0] == 0) complete(attempt, last);
        } else {
            legacyListener = new LocationListener() {
                @Override public void onLocationChanged(Location fix) {
                    if (usable(fix, FALLBACK_FIX_MS)) complete(attempt, fix);
                }
                @Override public void onStatusChanged(String provider, int status, Bundle extras) { }
                @Override public void onProviderEnabled(String provider) { }
                @Override public void onProviderDisabled(String provider) { }
            };
            int started = 0;
            for (String provider : providers) {
                try {
                    manager.requestLocationUpdates(provider, 0, 0, legacyListener, Looper.getMainLooper());
                    started++;
                } catch (RuntimeException inaccessible) { /* Try another provider. */ }
            }
            if (started == 0) complete(attempt, last);
        }
    }

    private void complete(int attempt, Location fix) {
        if (attempt != generation) return;
        cancel();
        if (!authorized()) send("denied", null);
        else send(fix == null ? "unavailable" : "ready", fix);
    }

    private void cancel() {
        generation++;
        if (timeout != null) main.removeCallbacks(timeout);
        timeout = null;
        for (CancellationSignal request : requests) request.cancel();
        requests.clear();
        if (legacyListener != null) {
            try { manager.removeUpdates(legacyListener); }
            catch (RuntimeException unavailable) { /* The provider was already shut down. */ }
            legacyListener = null;
        }
    }

    void pause() {
        if (timeout == null) return;
        cancel();
        send("cancelled", null);
    }

    void destroy() {
        cancel();
        if (receiverRegistered) activity.unregisterReceiver(enabledChanged);
    }

    private void send(String status, Location fix) {
        JSONObject detail = new JSONObject();
        try {
            detail.put("status", status);
            if (fix != null) {
                detail.put("latitude", Math.round(fix.getLatitude() * 100) / 100.0);
                detail.put("longitude", Math.round(fix.getLongitude() * 100) / 100.0);
                detail.put("timeZone", TimeZone.getDefault().getID());
            }
            publish.accept(detail.toString());
        } catch (JSONException invalid) { publish.accept("{\"status\":\"unavailable\"}"); }
    }
}
