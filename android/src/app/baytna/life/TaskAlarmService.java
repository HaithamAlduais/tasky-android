package app.baytna.life;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.res.AssetFileDescriptor;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.text.TextUtils;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Plays the adhan at the prayer time independently of WebView or activity lifecycle. */
public final class TaskAlarmService extends Service {
    static final long PLAYBACK_WINDOW_MS = 10 * 60_000L;
    static final String CHANNEL = "baytna-schedule-clock-v1";
    private static final int NOTICE = 182;
    private static final String ENTRIES = "alarm-entries";
    private static final String ADHAN_ASSET = "alarm-sounds/madinah-adhan.ogg";
    private static final String PUZZLE_HINT = "لإيقاف الأذان، اضغط ابدأ ثم رتّب حروف الكلمة.";

    static final class Display {
        final long at;
        final String title;
        final String body;
        final boolean publicTitle;
        final List<JSONObject> entries;
        String puzzle;
        boolean armed;
        long silentUntil;
        boolean trial;


        Display(List<JSONObject> entries, Display previous) {
            this.entries = new ArrayList<>(entries);
            trial = "tasky-clock-test".equals(entries.get(0).optString("id"));
            long latest = 0;
            boolean publicEntries = true;
            for (JSONObject entry : entries) {
                latest = Math.max(latest, entry.optLong("at"));
                publicEntries &= "public".equals(entry.optString("visibility"));
            }
            at = latest;
            publicTitle = publicEntries;
            if (entries.size() == 1) {
                title = entries.get(0).optString("title");
                body = entries.get(0).optString("body");
            } else {
                title = "حان وقت الصلاة";
                List<String> labels = new ArrayList<>();
                for (JSONObject entry : entries) {
                    String label = entry.optString("title");
                    if (!labels.contains(label)) labels.add(label);
                }
                String combined = TextUtils.join("\n", labels);
                body = combined.length() <= 380 ? combined : combined.substring(0, 379) + "…";
            }
            silentUntil = previous == null ? 0 : previous.silentUntil;
            puzzle = previous == null ? null : previous.puzzle;
            armed = previous != null && previous.armed;
        }
    }

    private static volatile TaskAlarmService running;
    private static Display display;
    private static Runnable displayListener;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final AudioAttributes alarmAudio = new AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
    private final Runnable expiry = () -> { if(display != null && display.trial) endAlarm(); else reconcileCurrent(); };
    private final AudioManager.OnAudioFocusChangeListener audioListener = this::audioFocusChanged;

    private PowerManager.WakeLock wake;
    private AudioManager audio;
    private AudioFocusRequest audioRequest;
    private MediaPlayer player;
    private boolean ready;
    private boolean hasFocus;
    private int latestStartId;

    static Display active() { return display; }
    private final Runnable resumeSound = () -> {
        if (display == null || !display.armed) return;
        display.armed = false;
        display.silentUntil = 0;
        display.puzzle = null;
        if (ready && hasFocus && player != null) {
            try { player.start(); } catch (IllegalStateException error) { playFallbackNotice(); }
        }
        displayChanged();
    };

    static void beginPuzzle() {
        TaskAlarmService service = running;
        if (service == null || display == null || display.armed) return;
        String[] words = {"صباح", "سفر", "مسجد", "كتاب", "فجر", "قمر", "نخيل", "سحاب", "شروق", "مطر"};
        display.puzzle = words[new java.util.Random().nextInt(words.length)];
        display.armed = true;
        display.silentUntil = android.os.SystemClock.elapsedRealtime() + 30000L;
        if (service.ready && service.player != null) {
            try { service.player.pause(); } catch (IllegalStateException ignored) {}
        }
        service.handler.removeCallbacks(service.resumeSound);
        service.handler.postDelayed(service.resumeSound, 30000L);
        displayChanged();
    }

    static void answer(String word) {
        if (running == null || display == null || !display.armed) return;
        if (android.os.SystemClock.elapsedRealtime() >= display.silentUntil) {
            running.handler.removeCallbacks(running.resumeSound);
            running.resumeSound.run();
        } else if (word.equals(display.puzzle)) running.endAlarm();
    }

    static void stopTest() {
        if (running != null && display != null && display.trial) running.endAlarm();
    }

    static void reconcile() {
        TaskAlarmService service = running;
        if (service != null) service.handler.post(service::reconcileCurrent);
    }
    static void attachDisplay(Runnable listener) { displayListener = listener; }
    static void detachDisplay(Runnable listener) {
        if (displayListener == listener) displayListener = null;
    }
    private static void displayChanged() { if (displayListener != null) displayListener.run(); }

    static boolean canScheduleClock(Context context) {
        AlarmManager manager = context.getSystemService(AlarmManager.class);
        return manager != null && (Build.VERSION.SDK_INT < 31 || manager.canScheduleExactAlarms());
    }



    static String permissionStatus(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return "unsupported";
        if (!canScheduleClock(context)) return "exact";
        if (Build.VERSION.SDK_INT >= 26 && !alarmChannelEnabled(manager)) return "alarm-channel";
        if (Build.VERSION.SDK_INT >= 34 && !manager.canUseFullScreenIntent()) return "full-screen";
        return "granted";
    }

    private static NotificationChannel ensureChannel(NotificationManager manager) {
        NotificationChannel channel = new NotificationChannel(CHANNEL, "أذان الصلوات", NotificationManager.IMPORTANCE_HIGH);
        // The service owns playback, so presenting the notification must not play a second sound.
        channel.setSound(null, null);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        manager.createNotificationChannel(channel);
        return manager.getNotificationChannel(CHANNEL);
    }

    private static boolean alarmChannelEnabled(NotificationManager manager) {
        NotificationChannel channel = ensureChannel(manager);
        return channel != null && channel.getImportance() >= NotificationManager.IMPORTANCE_HIGH;
    }

    static void startTest(Context context) {
        if (display != null || !"granted".equals(ReminderReceiver.permissionStatus(context))) return;
        Intent request = new Intent(context, TaskAlarmService.class).putExtra("clockTrial",true);
        try {
            if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(request);
            else context.startService(request);
        } catch (IllegalStateException | SecurityException blocked) {
            ReminderReceiver.preview(context);
        }
    }

    static boolean ring(Context context, List<JSONObject> entries) {
        if (entries.isEmpty()) return false;
        if (!"granted".equals(ReminderReceiver.permissionStatus(context))) return false;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return false;
        if (Build.VERSION.SDK_INT >= 26 && !alarmChannelEnabled(manager)) return false;
        Intent request = new Intent(context, TaskAlarmService.class).putExtra(ENTRIES, new JSONArray(entries).toString());
        try {
            if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(request);
            else context.startService(request);
            return true;
        } catch (IllegalStateException | SecurityException unavailable) {
            return false;
        }
    }

    @Override public void onCreate() {
        super.onCreate();
        running = this;
    }

    @Override public IBinder onBind(Intent request) { return null; }

    @Override public int onStartCommand(Intent request, int flags, int startId) {
        latestStartId = startId;
        if (request != null && request.getBooleanExtra("clockTrial", false)) {
            if (display != null) return START_NOT_STICKY;
            try {
                JSONObject test = new JSONObject().put("id","tasky-clock-test").put("at",System.currentTimeMillis())
                    .put("title","اختبار المنبّه").put("visibility","public");
                if (showAlarms(java.util.Collections.singletonList(test))) {
                    playAdhan();
                    MainActivity.showAlarmWhileVisible();
                }
            } catch (JSONException impossible) { stopSelf(startId); }
            return START_NOT_STICKY;
        }
        List<JSONObject> requested = new ArrayList<>();
        if (display != null) requested.addAll(display.entries);
        String payload = request == null ? null : request.getStringExtra(ENTRIES);
        if (payload != null) try {
            JSONArray incoming = new JSONArray(payload);
            for (int index = 0; index < incoming.length(); index++) {
                JSONObject entry = incoming.optJSONObject(index);
                if (entry != null && ReminderReceiver.isPrayerAlarm(entry)) requested.add(entry);
            }
        } catch (JSONException ignored) {
            // Keep any alarm that is already active.
        }
        List<JSONObject> active = ReminderReceiver.currentAlarms(this, requested);
        if (active.isEmpty()) {
            if (display == null) stopSelf(startId); else endAlarm();
            return START_NOT_STICKY;
        }
        if (display != null && display.trial) {
            handler.removeCallbacks(resumeSound);
            display = null;
        }
        boolean alreadyRinging = player != null;

        if (!showAlarms(active)) return START_NOT_STICKY;
        if (!alreadyRinging) {
            playAdhan();
        } else if (ready && hasFocus && display != null && !display.armed && !player.isPlaying()) {
            player.start();
        }
        if (!alreadyRinging && display != null) MainActivity.showAlarmWhileVisible();
        return START_NOT_STICKY;
    }

    private void reconcileCurrent() {
        if (display == null) return;
        if (display.trial) {
            if (System.currentTimeMillis() >= display.at + 60000L) endAlarm();
            return;
        }
        List<JSONObject> active = ReminderReceiver.currentAlarms(this, display.entries);
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (active.isEmpty() || !"granted".equals(ReminderReceiver.permissionStatus(this))) { endAlarm(); return; }
        if (Build.VERSION.SDK_INT >= 26 && (manager == null || !alarmChannelEnabled(manager))) {
            ReminderReceiver.showAlarmFallback(this, active);
            endAlarm();
            return;
        }
        showAlarms(active);
    }

    private boolean showAlarms(List<JSONObject> active) {
        Display next = new Display(active, display);
        long now = System.currentTimeMillis();
        long firstEnd = Long.MAX_VALUE;
        for (JSONObject item : active) firstEnd = Math.min(firstEnd, item.optLong("at") + (next.trial ? 60000L : PLAYBACK_WINDOW_MS));
        handler.removeCallbacks(expiry);
        handler.postDelayed(expiry, Math.max(10L, firstEnd - now));
        if (display != null && new JSONArray(display.entries).toString().equals(new JSONArray(active).toString())) return true;
        display = next;
        try {
            startForeground(NOTICE, notification(next));
        } catch (IllegalStateException | SecurityException unavailable) {
            ReminderReceiver.showAlarmFallback(this, active);
            endAlarm();
            return false;
        }
        if (wake != null && wake.isHeld()) wake.release();
        PowerManager power = getSystemService(PowerManager.class);
        if (power != null) {
            wake = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Tasky:prayer-alarm");
            wake.acquire(Math.max(1_000L, next.at + PLAYBACK_WINDOW_MS - now + 1_000L));
        }
        displayChanged();
        return true;
    }

    private Notification.Builder noticeBuilder() {
        return Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL)
            : new Notification.Builder(this).setPriority(Notification.PRIORITY_MAX);
    }

    private Notification notification(Display next) {
        PendingIntent alarmScreen = PendingIntent.getActivity(this, 0, screenIntent(this),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder builder = noticeBuilder().setSmallIcon(R.drawable.icon_reminder)
            .setContentTitle(next.title).setContentText(PUZZLE_HINT)
            .setCategory(Notification.CATEGORY_ALARM).setWhen(next.at).setShowWhen(true).setOngoing(true)
            .setOnlyAlertOnce(true).setContentIntent(alarmScreen).setFullScreenIntent(alarmScreen, true)
            .setVisibility(next.publicTitle ? Notification.VISIBILITY_PUBLIC : Notification.VISIBILITY_PRIVATE);
        if (next.body != null && !next.body.isEmpty()) {
            builder.setStyle(new Notification.BigTextStyle().bigText(next.body + "\n" + PUZZLE_HINT));
        }
        if (!next.publicTitle) {
            builder.setPublicVersion(noticeBuilder().setSmallIcon(R.drawable.icon_reminder)
                .setContentTitle("أذان Tasky").setContentText("حان وقت الصلاة.")
                .setCategory(Notification.CATEGORY_ALARM).setVisibility(Notification.VISIBILITY_PUBLIC).build());
        }
        return builder.build();
    }

    static Intent screenIntent(Context context) {
        return new Intent(context, TaskAlarmActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    }

    private void playAdhan() {
        audio = getSystemService(AudioManager.class);
        if (audio != null) {
            if (Build.VERSION.SDK_INT >= 26) {
                audioRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                    .setAudioAttributes(alarmAudio).setAcceptsDelayedFocusGain(true)
                    .setOnAudioFocusChangeListener(audioListener, handler).build();
                int result = audio.requestAudioFocus(audioRequest);
                if (result == AudioManager.AUDIOFOCUS_REQUEST_FAILED) { playFallbackNotice(); return; }
                hasFocus = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
            } else {
                hasFocus = audio.requestAudioFocus(audioListener, AudioManager.STREAM_ALARM,
                    AudioManager.AUDIOFOCUS_GAIN_TRANSIENT) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
                if (!hasFocus) { playFallbackNotice(); return; }
            }
        } else hasFocus = true;
        try {
            player = new MediaPlayer();
            player.setAudioAttributes(alarmAudio);
            player.setLooping(true);
            try (AssetFileDescriptor file = getAssets().openFd(ADHAN_ASSET)) {
                player.setDataSource(file.getFileDescriptor(), file.getStartOffset(), file.getLength());
            } catch (IOException unavailable) {
                player.setDataSource(this, RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM));
            }
            player.setOnPreparedListener(prepared -> {
                if (player != prepared || display == null) return;
                ready = true;
                try {
                    if (hasFocus && !display.armed) prepared.start();
                } catch (IllegalStateException unavailable) {
                    playFallbackNotice();
                }
            });

            player.setOnErrorListener((failed, what, extra) -> {
                if (player == failed) playFallbackNotice();
                return true;
            });
            player.prepareAsync();
        } catch (IOException | RuntimeException unavailable) {
            playFallbackNotice();
        }
    }

    private void playFallbackNotice() {
        if (display == null) return;
        ReminderReceiver.showAlarmFallback(this, display.entries);
        endAlarm();
    }

    private void audioFocusChanged(int change) {
        hasFocus = change == AudioManager.AUDIOFOCUS_GAIN;
        if (player == null || !ready) return;
        try {
            if (hasFocus && display != null && !display.armed) player.start();
            else if (player.isPlaying()) player.pause();
        } catch (IllegalStateException unavailable) { playFallbackNotice(); }
    }

    private void clearPlayer() {
        ready = false;
        if (player == null) return;
        player.release();
        player = null;
    }

    private void endAlarm() {
        display = null;
        cleanUp();
        displayChanged();
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf(latestStartId);
    }

    private void cleanUp() {
        handler.removeCallbacks(expiry);
        handler.removeCallbacks(resumeSound);
        clearPlayer();
        if (audio != null) {
            if (Build.VERSION.SDK_INT >= 26 && audioRequest != null) audio.abandonAudioFocusRequest(audioRequest);
            else audio.abandonAudioFocus(audioListener);
        }
        audio = null;
        audioRequest = null;
        hasFocus = false;
        if (wake != null && wake.isHeld()) wake.release();
        wake = null;
    }

    @Override public void onDestroy() {
        if (running == this) running = null;
        cleanUp();
        display = null;
        displayChanged();
        super.onDestroy();
    }
}
