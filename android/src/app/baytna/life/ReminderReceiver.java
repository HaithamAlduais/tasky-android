package app.baytna.life;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.service.notification.StatusBarNotification;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public final class ReminderReceiver extends BroadcastReceiver {
    static final String ROUTE_EXTRA = "app.baytna.life.route";
    static final String TARGET_EXTRA = "app.baytna.life.target";
    private static final String FIRE = "app.baytna.life.NEXT_REMINDER";
    private static final String TEST_CLOCK = "app.baytna.life.TEST_CLOCK";
    private static final String FIRE_CLOCK = "app.baytna.life.NEXT_CLOCK";
    private static final String DISMISS = "app.baytna.life.DISMISS_REMINDER";
    private static final String ID_EXTRA = "app.baytna.life.reminder";
    private static final String TIME_EXTRA = "app.baytna.life.reminder.time";
    private static final String COPY_EXTRA = "app.baytna.life.reminder.copy";
    private static final String FINANCE_DATES_EXTRA = "app.baytna.life.reminder.financeDates";
    private static final String FINANCE_RECEIPT_PREFIX = "finance-date:";
    private static final String TAG_PREFIX = "baytna-reminder:";
    private static final String PREVIEW_ID = "preview:task";
    static final String START_CHANNEL = "tasky-schedule-start-v1";
    // Agent messages («رسائل المساعد»): their own channel, tag and notification id, so reminder reconciliation never touches them.
    static final String AGENT_CHANNEL = "tasky-agent-messages-v1";
    private static final String AGENT_TAG_PREFIX = "tasky-agent:";
    private static final int AGENT_NOTIFICATION_ID = 2;
    private static final String FORECAST_KEY = "forecast";
    private static final String DELIVERED_KEY = "delivered";
    private static final String NEXT_KEY = "next";
    private static final String NEXT_EXACT_KEY = "nextExact";
    private static final String NEXT_CLOCK_KEY = "nextClock";
    private static final int NOTIFICATION_ID = 1;
    private static final int MAX_REMINDERS = 600;
    private static final int MAX_PAYLOAD_CHARS = 512 * 1024;
    private static final long LATE_GRACE_MS = 15L * 60_000;
    private static final long PRAYER_RING_GRACE_MS = 90_000L;
    private static final long CLOCK_GUARD_MS = 60_000L;
    private static final long FORECAST_REFRESH_GRACE_MS = 90_000L;
    private static final long RECEIPT_RETENTION_MS = 24L * 60 * 60_000;
    private static final long FINANCE_RECEIPT_RETENTION_MS = 3 * RECEIPT_RETENTION_MS;
    private static final long MAX_INTERVAL_MS = 32L * 24 * 60 * 60_000;
    private static final Set<String> ROUTES = new HashSet<>(Arrays.asList(
        "today", "week", "tasks", "plan", "more", "quran", "training", "habits", "finance", "notes", "worship", "settings", "notifications", "muhasaba",
        "inbox"));
    private static final Set<String> CLOCK_ROUTES = new HashSet<>(Arrays.asList(
        "today", "tasks", "quran", "training", "habits", "worship", "muhasaba"));
    private static final Comparator<JSONObject> ORDER = Comparator
        .comparingLong((JSONObject entry) -> entry.optLong("at")).thenComparing(entry -> entry.optString("id"));

    private enum Destination {
        STARTS(START_CHANNEL, "إشعار بدء الموعد", NotificationManager.IMPORTANCE_LOW, Notification.PRIORITY_LOW),
        TASKS("baytna-life-tasks-v1", "المهام والمواعيد النهائية", NotificationManager.IMPORTANCE_HIGH, Notification.PRIORITY_HIGH),
        ROUTINES("baytna-life-routines-v1", "العادات", NotificationManager.IMPORTANCE_DEFAULT, Notification.PRIORITY_DEFAULT),
        WORSHIP("baytna-life-worship-v1", "الصلوات والقيام", NotificationManager.IMPORTANCE_DEFAULT, Notification.PRIORITY_DEFAULT),
        SUMMARIES("baytna-life-summaries-v1", "الملخصات ومراجعة اليوم", NotificationManager.IMPORTANCE_DEFAULT, Notification.PRIORITY_DEFAULT),
        BUDGET("baytna-life-budget-v1", "ميزانية المصروفات", NotificationManager.IMPORTANCE_DEFAULT, Notification.PRIORITY_DEFAULT),
        FINANCE("baytna-life-finance-v1", "التذكيرات المالية", NotificationManager.IMPORTANCE_LOW, Notification.PRIORITY_LOW);

        final String channel;
        final String label;
        final int importance;
        final int priority;

        Destination(String channel, String label, int importance, int priority) {
            this.channel = channel;
            this.label = label;
            this.importance = importance;
            this.priority = priority;
        }
    }

    static boolean knownRoute(String route) {
        return ROUTES.contains(route);
    }

    static String taskTarget(String target) {
        return target != null && target.matches("[A-Za-z0-9_.~:-]{1,128}") ? target : null;
    }

    static String quranTarget(String target) {
        return target != null && target.matches("quran-[A-Za-z0-9_-]{1,100}~[0-9]{4}-[0-9]{2}-[0-9]{2}") ? target : null;
    }

    private static String prayerTarget(String target) {
        return target != null && target.matches("fajr|dhuhr|asr|maghrib|isha|qiyam") ? target : null;
    }

    static String dayTarget(String target) {
        return target != null && target.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}") ? target : null;
    }

    static String habitTarget(String target) {
        return target != null && target.matches("legacy-habit-[A-Za-z0-9_-]{1,100}~[0-9]{4}-[0-9]{2}-[0-9]{2}") ? target : null;
    }

    private static String reminderTarget(String route, String target) {
        if ("finance".equals(route)) return "due".equals(target) ? target : null;
        if ("quran".equals(route)) return quranTarget(target);
        if ("worship".equals(route)) return prayerTarget(target);
        if ("today".equals(route)) return dayTarget(target);
        if ("habits".equals(route)) return habitTarget(target);
        return "tasks".equals(route) ? taskTarget(target) : null;
    }

    private static List<String> financeDates(JSONObject item) {
        List<String> dates = new ArrayList<>();
        JSONArray planned = item.optJSONArray("financeDueDates");
        if (planned == null) return dates;
        for (int i = 0; i < Math.min(planned.length(), 2); i++) {
            String date = planned.optString(i);
            if (date.matches("\\d{4}-\\d{2}-\\d{2}") && !dates.contains(date)) dates.add(date);
        }
        return dates;
    }

    static boolean isCanonicalPrayerAlarm(String id, String kind, String route, String target) {
        if (!"prayer".equals(kind) || !"worship".equals(route) || target == null || !target.matches("fajr|dhuhr|asr|maghrib|isha")) return false;
        String prefix = "prayer:" + target + ":";
        return id.startsWith(prefix) && dayTarget(id.substring(prefix.length())) != null;
    }

    static boolean isPrayerAlarm(JSONObject item) {
        return Boolean.TRUE.equals(item.opt("alarm")) && isCanonicalPrayerAlarm(item.optString("id"), item.optString("kind"),
            item.optString("route"), item.optString("target"));
    }

    static boolean withinPrayerRingWindow(long at, long now) {
        return at <= now && now < at + PRAYER_RING_GRACE_MS;
    }

    static String routeHash(String route, String target) {
        if (!knownRoute(route)) return null;
        if ("finance".equals(route) && "due".equals(target)) return "finance?view=due";
        if ("finance".equals(route) && "bank".equals(target)) return "finance?view=bank";
        if ("finance".equals(route) && "quick".equals(target)) return "finance?view=quick";
        if ("quran".equals(route) && quranTarget(target) != null) return "quran?session=" + Uri.encode(target);
        if ("worship".equals(route) && prayerTarget(target) != null) return "worship?prayer=" + Uri.encode(target);
        if ("today".equals(route) && dayTarget(target) != null) return "today?view=day&day=" + target;
        if ("habits".equals(route) && habitTarget(target) != null) return "habits?task=" + Uri.encode(target);
        String task = taskTarget(target);
        return "tasks".equals(route) && task != null ? "tasks?task=" + Uri.encode(task) : route;
    }

    static String permissionStatus(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return "unsupported";
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return "denied";
        }
        return manager.areNotificationsEnabled() ? "granted" : "denied";
    }

    static String channelStatus(Context context) {
        if (Build.VERSION.SDK_INT < 26) return "granted";
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return "blocked";
        NotificationChannel channel = ensureChannel(manager, Destination.STARTS);
        return channel != null && channel.getImportance() != NotificationManager.IMPORTANCE_NONE ? "granted" : "blocked";
    }

    private static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("baytna-life-reminders", Context.MODE_PRIVATE);
    }

    private static List<JSONObject> readForecast(SharedPreferences local, long now) {
        try {
            return forecast(new JSONArray(local.getString(FORECAST_KEY, "[]")), now);
        } catch (JSONException invalid) {
            return new ArrayList<>();
        }
    }

    private static List<JSONObject> forecast(JSONArray candidates, long now) throws JSONException {
        Map<String, JSONObject> unique = new LinkedHashMap<>();
        for (int i = 0; i < Math.min(MAX_REMINDERS * 2, candidates.length()); i++) {
            JSONObject candidate = candidates.optJSONObject(i);
            if (candidate == null) continue;
            String id = clipped(candidate.optString("id"), 180);
            String title = clipped(candidate.optString("title"), 120);
            long time = candidate.optLong("at", -1);
            if (id.isEmpty() || PREVIEW_ID.equals(id) || title.isEmpty() || time < now - LATE_GRACE_MS || time > now + MAX_INTERVAL_MS) continue;
            String route = candidate.optString("route");
            if (!knownRoute(route)) route = "today";
            String target = reminderTarget(route, candidate.optString("target"));
            JSONObject item = new JSONObject().put("id", id).put("at", time).put("title", title)
                .put("body", clipped(candidate.optString("body"), 480)).put("route", route)
                .put("target", target).put("kind", clipped(candidate.optString("kind"), 24));
            boolean alarm = Boolean.TRUE.equals(candidate.opt("alarm"));
            // Discard old lead alarms on restore, before WebView has published an updated forecast.
            if (alarm && !isPrayerAlarm(candidate)) continue;
            if (CLOCK_ROUTES.contains(route)) {
                if (alarm) item.put("alarm", true);
                if (alarm || Boolean.TRUE.equals(candidate.opt("exact"))) item.put("exact", true);
            }
            if (Boolean.TRUE.equals(candidate.opt("quiet"))) item.put("quiet", true);
            List<String> financeDates = financeDates(candidate);
            if (!financeDates.isEmpty() && ("finance".equals(route) || "today".equals(route))) {
                item.put("financeDueDates", new JSONArray(financeDates));
                if ("today".equals(route)) item.put("kindWithoutFinance", clipped(candidate.optString("kindWithoutFinance"), 24))
                    .put("bodyWithoutFinance", clipped(candidate.optString("bodyWithoutFinance"), 480));
            }
            if ("public".equals(candidate.optString("visibility"))) item.put("visibility", "public");
            JSONObject previous = unique.get(id);
            if (previous == null || ORDER.compare(item, previous) <= 0) unique.put(id, item);
        }
        List<JSONObject> sorted = new ArrayList<>(unique.values());
        sorted.sort(ORDER);
        return sorted.size() <= MAX_REMINDERS ? sorted : new ArrayList<>(sorted.subList(0, MAX_REMINDERS));
    }

    static synchronized boolean replace(Context context, String payload) {
        if (payload == null || payload.length() > MAX_PAYLOAD_CHARS) return false;
        long now = System.currentTimeMillis();
        try {
            List<JSONObject> proposed = forecast(new JSONArray(payload), now);
            SharedPreferences local = preferences(context);
            // The web forecast omits past events after 90 seconds. A refresh
            // must not dismiss a still ringing prayer when adhan remains on.
            boolean keep=false;
            for(JSONObject item:proposed) if(isPrayerAlarm(item)){keep=true;break;}
            if(keep){
                for(JSONObject item:readForecast(local,now)){
                    long at=item.optLong("at");
                    if(!isPrayerAlarm(item)||at>now||at+TaskAlarmService.PLAYBACK_WINDOW_MS<=now)continue;
                    boolean present=false;
                    for(JSONObject next:proposed)if(item.optString("id").equals(next.optString("id"))){present=true;break;}
                    if(!present&&alreadyDelivered(item.optString("id"),at,delivered(local,now).get(item.optString("id")))){
                        proposed=new ArrayList<>(proposed);
                        proposed.add(0,item);
                    }
                }
            }
            return update(context, local, proposed, now, false, false);
        } catch (JSONException invalid) {
            return false;
        }
    }

    static synchronized void permissionsChanged(Context context) {
        long now = System.currentTimeMillis();
        SharedPreferences local = preferences(context);
        update(context, local, readForecast(local, now), now, true, false);
    }

    static String alarmDetails(Context context) {
        SharedPreferences local = preferences(context);
        android.media.AudioManager audio=context.getSystemService(android.media.AudioManager.class);
        try {
            JSONObject status=new JSONObject().put("next",local.getLong(NEXT_CLOCK_KEY,0)).put("test",local.getLong(TEST_CLOCK,0));
            if(audio!=null)status.put("volume",Math.round(100f*audio.getStreamVolume(android.media.AudioManager.STREAM_ALARM)
                /Math.max(1,audio.getStreamMaxVolume(android.media.AudioManager.STREAM_ALARM))));
            return status.toString();
        }catch(JSONException ignored){return "{}";}
    }

    static synchronized boolean testClock(Context context,boolean enabled) {
        AlarmManager alarms=context.getSystemService(AlarmManager.class);
        if(alarms==null)return false;
        PendingIntent fire=PendingIntent.getBroadcast(context,71,new Intent(context,ReminderReceiver.class).setAction(TEST_CLOCK),
            PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        if(!enabled){
            alarms.cancel(fire);
            return preferences(context).edit().remove(TEST_CLOCK).commit();
        }
        String status=TaskAlarmService.permissionStatus(context);
        if(!"granted".equals(permissionStatus(context)) || (!"granted".equals(status)&&!"full-screen".equals(status)))return false;
        long at=System.currentTimeMillis()+10000L;
        if(!preferences(context).edit().putLong(TEST_CLOCK,at).commit())return false;
        try{
            PendingIntent view=PendingIntent.getActivity(context,71,new Intent(context,MainActivity.class),PendingIntent.FLAG_IMMUTABLE);
            alarms.setAlarmClock(new AlarmManager.AlarmClockInfo(at,view),fire);
            return true;
        }catch(SecurityException denied){
            preferences(context).edit().remove(TEST_CLOCK).apply();
            return false;
        }
    }

    private static synchronized void fireTest(Context context) {
        SharedPreferences prefs=preferences(context);
        long at=prefs.getLong(TEST_CLOCK,0),now=System.currentTimeMillis();
        if(at<=0||at>now)return;
        prefs.edit().remove(TEST_CLOCK).apply();
        if(now-at<30000L)TaskAlarmService.startTest(context);
    }

    static boolean preview(Context context) {
        try {
            return notify(context, new JSONObject().put("id", PREVIEW_ID).put("at", System.currentTimeMillis())
                .put("title", "تنبيه تجريبي من Tasky").put("body", "هكذا يظهر تنبيه المهام على جهازك. افتح إعدادات التنبيهات أو تجاهله.")
                .put("route", "notifications").put("kind", "task").put("quiet", true));
        } catch (JSONException impossible) {
            return false;
        }
    }

    /** Shows one agent message now. Payload: {"id","from","title","body","at"}. Tapping opens the in-app inbox. */
    static boolean agentMessage(Context context, String payload) {
        if (payload == null || payload.length() > 16_384 || !"granted".equals(permissionStatus(context))) return false;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return false;
        try {
            JSONObject entry = new JSONObject(payload);
            String id = entry.optString("id");
            if (!id.matches("[A-Za-z0-9_.:~-]{1,140}")) return false;
            String from = clipped(entry.optString("from"), 40);
            String title = clipped(entry.optString("title"), 160);
            String body = clipped(entry.optString("body"), 1000);
            long at = entry.optLong("at", System.currentTimeMillis());
            if (title.isEmpty()) return false;
            Notification.Builder builder;
            if (Build.VERSION.SDK_INT >= 26) {
                manager.createNotificationChannel(new NotificationChannel(AGENT_CHANNEL, "رسائل المساعد", NotificationManager.IMPORTANCE_HIGH));
                NotificationChannel channel = manager.getNotificationChannel(AGENT_CHANNEL);
                if (channel == null || channel.getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
                builder = new Notification.Builder(context, AGENT_CHANNEL);
            } else {
                builder = new Notification.Builder(context).setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
            }
            Intent navigate = new Intent(context, MainActivity.class).setAction(Intent.ACTION_VIEW)
                .setData(Uri.parse("baytna-life://agent/" + Uri.encode(id)))
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(ROUTE_EXTRA, "inbox");
            PendingIntent click = PendingIntent.getActivity(context, 0, navigate, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            String heading = from.isEmpty() ? title : from + " · " + title;
            builder.setSmallIcon(R.drawable.icon_reminder).setContentTitle(heading).setContentText(body)
                .setStyle(new Notification.BigTextStyle().setBigContentTitle(heading).bigText(body))
                .setContentIntent(click).setCategory(Notification.CATEGORY_MESSAGE).setVisibility(Notification.VISIBILITY_PRIVATE)
                .addAction(new Notification.Action.Builder(0, "افتح الرسائل", click).build())
                .setAutoCancel(true).setShowWhen(true).setWhen(at);
            Notification.Builder hidden = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(context, AGENT_CHANNEL) : new Notification.Builder(context);
            builder.setPublicVersion(hidden.setSmallIcon(R.drawable.icon_reminder).setContentTitle("Tasky")
                .setContentText("رسالة جديدة من المساعد.").setVisibility(Notification.VISIBILITY_PUBLIC).setShowWhen(true).setWhen(at).build());
            manager.notify(AGENT_TAG_PREFIX + id, AGENT_NOTIFICATION_ID, builder.build());
            return true;
        } catch (JSONException | SecurityException failed) {
            return false;
        }
    }

    private static String clipped(String value, int maximum) {
        return value.length() <= maximum ? value : value.substring(0, maximum);
    }

    @Override public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if(TEST_CLOCK.equals(action)){ fireTest(context);return; }
        if (DISMISS.equals(action)) {
            dismiss(context, intent.getStringExtra(ID_EXTRA), intent.getLongExtra(TIME_EXTRA, 0));
        } else if (FIRE.equals(action) || FIRE_CLOCK.equals(action) ||
                AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED.equals(action) ||
                Intent.ACTION_BOOT_COMPLETED.equals(action) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
                || Intent.ACTION_TIME_CHANGED.equals(action) || Intent.ACTION_TIMEZONE_CHANGED.equals(action)
                || NotificationManager.ACTION_NOTIFICATION_CHANNEL_BLOCK_STATE_CHANGED.equals(action)
                || NotificationManager.ACTION_APP_BLOCK_STATE_CHANGED.equals(action)) {
            consume(context, FIRE_CLOCK.equals(action));
            if (Intent.ACTION_TIME_CHANGED.equals(action) || Intent.ACTION_TIMEZONE_CHANGED.equals(action)) {
                MainActivity.refreshRemindersWhileVisible();
            }
        }
    }

    private static synchronized void dismiss(Context context, String id, long time) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null || id == null) return;
        String tag = TAG_PREFIX + id;
        for (StatusBarNotification notice : manager.getActiveNotifications()) {
            if (tag.equals(notice.getTag()) && notice.getId() == NOTIFICATION_ID && notice.getNotification().when == time) {
                manager.cancel(tag, NOTIFICATION_ID);
                return;
            }
        }
    }

    private static synchronized void consume(Context context, boolean firedClock) {
        SharedPreferences local = preferences(context);
        long now = System.currentTimeMillis();
        // Android clears queued alarms on reboot. Always re-arm the first remaining occurrence.
        update(context, local, readForecast(local, now), now, true, firedClock);
    }

    private static Map<String, Long> delivered(SharedPreferences local, long now) {
        Map<String, Long> retained = new LinkedHashMap<>();
        try {
            JSONObject stored = new JSONObject(local.getString(DELIVERED_KEY, "{}"));
            List<String> ids = new ArrayList<>();
            stored.keys().forEachRemaining(ids::add);
            ids.sort(Comparator.comparingLong(stored::optLong));
            for (String id : ids.subList(Math.max(0, ids.size() - MAX_REMINDERS * 2), ids.size())) {
                long time = stored.optLong(id, -1);
                long lifetime = RECEIPT_RETENTION_MS;
                if (id.startsWith(FINANCE_RECEIPT_PREFIX)) lifetime = FINANCE_RECEIPT_RETENTION_MS;
                else if (isDeadlinePolicyWarning(id)) lifetime = MAX_INTERVAL_MS;
                if (time >= now - lifetime) retained.put(id, time);
            }
        } catch (JSONException invalid) {
            // A partial or obsolete receipt does not invalidate the schedule.
        }
        return retained;
    }

    private static JSONObject pendingFinance(JSONObject item, Map<String, Long> delivered, List<String> alreadyShown) {
        List<String> dates = financeDates(item);
        if (dates.isEmpty()) return item;
        List<String> remaining = new ArrayList<>();
        for (String date : dates) {
            boolean seen = delivered.containsKey(FINANCE_RECEIPT_PREFIX + date) || delivered.containsKey("finance:" + date);
            if (alreadyShown.contains(date) || !seen) remaining.add(date);
        }
        if (dates.equals(remaining)) return item;
        boolean standalone = "finance".equals(item.optString("route"));
        if (remaining.isEmpty() && standalone) return null;
        try {
            JSONObject copy = new JSONObject(item.toString()).put("financeDueDates", new JSONArray(remaining));
            if (remaining.isEmpty()) copy.put("kind", item.optString("kindWithoutFinance")).put("body", item.optString("bodyWithoutFinance"));
            else if (standalone) copy.put("body", "راجع الدفعات المفتوحة في المالية.");
            return copy;
        } catch (JSONException invalid) {
            return null;
        }
    }

    private static void markDelivered(Map<String, Long> delivered, String id, long at, List<String> financeDates) {
        delivered.put(id, at);
        for (String date : financeDates) delivered.putIfAbsent(FINANCE_RECEIPT_PREFIX + date, at);
    }

    private static boolean isBudgetNotice(JSONObject item) {
        return item != null && "finance-budget".equals(item.optString("kind"));
    }

    private static boolean isDeadlinePolicyWarning(String id) {
        return id.startsWith("deadline:shortfall:") || id.startsWith("deadline:reserve:")
            || id.startsWith("deadline:miss-deadline:") || id.startsWith("deadline:miss-reserve:")
            || id.startsWith("deadline:overrun:");
    }

    static boolean alreadyDelivered(String id, long at, Long deliveredAt) {
        return deliveredAt != null && (deliveredAt == at || isDeadlinePolicyWarning(id));
    }

    private static boolean update(Context context, SharedPreferences local, List<JSONObject> entries, long now,
                               boolean forceAlarm, boolean firedClock) {
        Map<String, Long> delivered = delivered(local, now);
        Map<String, JSONObject> active = new LinkedHashMap<>();
        for (JSONObject item : entries) active.put(item.optString("id"), item);
        reconcileNotices(context, active, delivered, now);
        boolean exact = TaskAlarmService.canScheduleClock(context);
        long next = 0;
        boolean nextExact = false;
        long nextClock = 0;
        List<JSONObject> ringingNow = new ArrayList<>();
        for (JSONObject entry : entries) {
            JSONObject item = pendingFinance(entry, delivered, java.util.Collections.emptyList());
            if (item == null) continue;
            String id = item.optString("id");
            if (isBudgetNotice(item) && delivered.containsKey(id)) continue;
            long at = item.optLong("at");
            if (alreadyDelivered(id, at, delivered.get(id))) continue;
            boolean timed = exact && item.optBoolean("exact");
            boolean prayerClock = timed && isPrayerAlarm(item);
            if (at > now) {
                if (prayerClock && nextClock == 0) nextClock = at;
                long ordinaryCheck = prayerClock ? at + CLOCK_GUARD_MS : at;
                boolean precise = timed && !prayerClock;
                if (next == 0 || ordinaryCheck < next || (ordinaryCheck == next && precise)) {
                    next = ordinaryCheck;
                    nextExact = precise;
                }
            } else if (prayerClock && withinPrayerRingWindow(at, now)) {
                if (firedClock) ringingNow.add(item);
                // The prayer clock broadcast is allowed to start a foreground playback service.
                else if (nextClock == 0) nextClock = at;
            } else if (notify(context, item)) {
                markDelivered(delivered, id, at, financeDates(item));
            }
        }
        if (!ringingNow.isEmpty()) {
            boolean requested = TaskAlarmService.ring(context, ringingNow);
            for (JSONObject item : ringingNow) if (requested || notify(context, item)) {
                markDelivered(delivered, item.optString("id"), item.optLong("at"), financeDates(item));
            }
        }
        long previousNext = local.getLong(NEXT_KEY, 0);
        boolean previousExact = local.getBoolean(NEXT_EXACT_KEY, false);
        long previousClock = local.getLong(NEXT_CLOCK_KEY, 0);
        // Record delivery and the authoritative forecast together so rapid resume + alarm callbacks stay idempotent.
        int excess = Math.max(0, delivered.size() - MAX_REMINDERS * 2);
        java.util.Iterator<String> oldest = delivered.keySet().iterator();
        while (excess-- > 0 && oldest.hasNext()) { oldest.next(); oldest.remove(); }
        boolean stored = local.edit().putString(FORECAST_KEY, new JSONArray(entries).toString())
            .putString(DELIVERED_KEY, new JSONObject(delivered).toString()).putLong(NEXT_KEY, next)
            .putBoolean(NEXT_EXACT_KEY, nextExact).putLong(NEXT_CLOCK_KEY, nextClock).commit();
        if (forceAlarm || next != previousNext || nextExact != previousExact) queueAlarm(context, next, false, nextExact);
        if (forceAlarm || nextClock != previousClock) queueAlarm(context, nextClock, true, true);
        TaskAlarmService.reconcile();
        return stored;
    }

    static synchronized List<JSONObject> currentAlarms(Context context, List<JSONObject> requests) {
        long now = System.currentTimeMillis();
        List<JSONObject> result = new ArrayList<>();
        for (JSONObject item : readForecast(preferences(context), now)) {
            long at = item.optLong("at");
            if (!isPrayerAlarm(item) || at > now || at + TaskAlarmService.PLAYBACK_WINDOW_MS <= now) continue;
            for (JSONObject request : requests) if (sameAlarm(item, request)) {
                result.add(item);
                break;
            }
        }
        return result;
    }

    static boolean sameAlarm(JSONObject first, JSONObject second) {
        return first.optLong("at") == second.optLong("at") && first.optString("id").equals(second.optString("id"));
    }

    static void showAlarmFallback(Context context, List<JSONObject> entries) {
        for (JSONObject item : entries) notify(context, item);
    }

    static boolean forecastMayHaveAgedOut(long reminderAt, long now) {
        return reminderAt <= now - FORECAST_REFRESH_GRACE_MS;
    }

    private static void reconcileNotices(Context context, Map<String, JSONObject> active, Map<String, Long> delivered, long now) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        for (StatusBarNotification notice : manager.getActiveNotifications()) {
            String tag = notice.getTag();
            if (tag == null || notice.getId() != NOTIFICATION_ID) continue;
            String id = tag.startsWith(TAG_PREFIX) ? tag.substring(TAG_PREFIX.length()) : tag;
            if (PREVIEW_ID.equals(id)) continue;
            Notification shown = notice.getNotification();
            JSONObject fresh = active.get(id);
            // Older deliveries naturally disappear from the planning forecast. Keep them in the shade until dismissed.
            if (fresh == null && tag.startsWith(TAG_PREFIX) && forecastMayHaveAgedOut(shown.when, now)) continue;
            if (isBudgetNotice(fresh)) {
                delivered.putIfAbsent(id, shown.when);
                continue;
            }
            boolean stableDeadline = isDeadlinePolicyWarning(id);
            if (fresh == null || (!stableDeadline && fresh.optLong("at") != shown.when)) {
                manager.cancel(tag, notice.getId());
                continue;
            }
            List<String> dates = shown.extras == null ? null : shown.extras.getStringArrayList(FINANCE_DATES_EXTRA);
            if (dates == null) dates = java.util.Collections.emptyList();
            markDelivered(delivered, id, shown.when, dates);
            JSONObject visible = pendingFinance(fresh, delivered, dates);
            if (visible == null) continue;
            if (stableDeadline && visible.optLong("at") != shown.when) {
                try {
                    visible = new JSONObject(visible.toString()).put("at", shown.when);
                } catch (JSONException invalid) {
                    continue;
                }
            }
            boolean privacyChanged = visibility(visible) != shown.visibility;
            if (tag.startsWith(TAG_PREFIX) && (privacyChanged || shown.extras == null || shown.extras.getInt(COPY_EXTRA) != signature(visible))) {
                notify(context, visible);
            } else if (privacyChanged) {
                manager.cancel(tag, notice.getId());
            }
        }
    }

    private static void queueAlarm(Context context, long at, boolean prayer, boolean exact) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        if (alarms == null) return;
        Intent target = new Intent(context, ReminderReceiver.class).setAction(prayer ? FIRE_CLOCK : FIRE);
        PendingIntent pending = PendingIntent.getBroadcast(context, 0, target, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        if (at == 0) alarms.cancel(pending);
        else if (prayer) {
            Intent show = new Intent(context, MainActivity.class)
                .putExtra(ROUTE_EXTRA, "today").setData(Uri.parse("baytna-life://next-clock"));
            PendingIntent display = PendingIntent.getActivity(context, 0, show, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            try {
                alarms.setAlarmClock(new AlarmManager.AlarmClockInfo(at, display), pending);
            } catch (SecurityException revoked) {
                alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending);
            }
        } else if (exact) {
            try {
                alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending);
            } catch (SecurityException revoked) {
                alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending);
            }
        } else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending);
    }

    private static Destination destination(String kind, String route) {
        if ("finance-budget".equals(kind)) return Destination.BUDGET;
        if ("worship".equals(route) || "muhasaba".equals(route)) return Destination.WORSHIP;
        if ("finance".equals(kind) || "finance".equals(route)) return Destination.FINANCE;
        if ("summary".equals(kind)) return Destination.SUMMARIES;
        if ("task".equals(kind) || "deadline".equals(kind) || "tasks".equals(route)) return Destination.TASKS;
        if ("quran".equals(route) || "training".equals(route) || "habits".equals(route)) return Destination.ROUTINES;
        return Destination.SUMMARIES;
    }

    private static String primaryLabel(String route, boolean hasTask) {
        switch (route) {
            case "tasks": return hasTask ? "افتح المهمة" : "افتح المهام";
            case "quran": return "افتح الورد";
            case "training": return "افتح التمرين";
            case "habits": return "افتح العادات";
            case "finance": return "افتح المالية";
            case "notifications": return "افتح إعدادات التنبيهات";
            case "week": return "افتح الأسبوع";
            case "plan": return "افتح الخطة";
            case "more": return "افتح المزيد";
            default: return "افتح اليوم";
        }
    }

    private static int visibility(JSONObject entry) {
        return "public".equals(entry.optString("visibility")) ? Notification.VISIBILITY_PUBLIC : Notification.VISIBILITY_PRIVATE;
    }

    private static int signature(JSONObject entry) {
        return entry.toString().hashCode();
    }

    static boolean quietStart(boolean quiet, boolean alarm, boolean exact, String kind) {
        return quiet || alarm || exact && !"deadline".equals(kind);
    }

    private static NotificationChannel ensureChannel(NotificationManager manager, Destination destination) {
        NotificationChannel channel = new NotificationChannel(destination.channel, destination.label, destination.importance);
        if (destination == Destination.STARTS) {
            channel.setSound(null, null);
            channel.enableVibration(false);
        }
        manager.createNotificationChannel(channel);
        return manager.getNotificationChannel(destination.channel);
    }

    private static Notification.Builder builder(Context context, Destination destination) {
        if (Build.VERSION.SDK_INT >= 26) {
            return new Notification.Builder(context, destination.channel);
        }
        Notification.Builder builder = new Notification.Builder(context).setPriority(destination.priority);
        if (destination != Destination.FINANCE && destination != Destination.STARTS) builder.setDefaults(Notification.DEFAULT_ALL);
        return builder;
    }

    private static boolean notify(Context context, JSONObject entry) {
        if (!"granted".equals(permissionStatus(context))) return false;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return false;
        String id = entry.optString("id");
        long at = entry.optLong("at");
        String route = entry.optString("route");
        if (!knownRoute(route)) route = "today";
        String target = reminderTarget(route, entry.optString("target"));
        String kind = entry.optString("kind");
        Destination destination = quietStart(entry.optBoolean("quiet"), entry.optBoolean("alarm"), entry.optBoolean("exact"), kind)
            ? Destination.STARTS : destination(kind, route);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel available = ensureChannel(manager, destination);
            if (available == null || available.getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
        }
        Intent navigate = new Intent(context, MainActivity.class).setAction(Intent.ACTION_VIEW)
            .setData(Uri.parse("baytna-life://reminder/" + Uri.encode(id)))
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(ROUTE_EXTRA, route).putExtra(TARGET_EXTRA, target);
        PendingIntent click = PendingIntent.getActivity(context, 0, navigate, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Intent dismiss = new Intent(context, ReminderReceiver.class).setAction(DISMISS)
            .setData(Uri.parse("baytna-life://dismiss/" + Uri.encode(id) + "/" + at)).putExtra(ID_EXTRA, id).putExtra(TIME_EXTRA, at);
        PendingIntent clear = PendingIntent.getBroadcast(context, 0, dismiss, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        String title = entry.optString("title");
        String body = entry.optString("body");
        int visibility = visibility(entry);
        Bundle metadata = new Bundle();
        metadata.putInt(COPY_EXTRA, signature(entry));
        metadata.putStringArrayList(FINANCE_DATES_EXTRA, new ArrayList<>(financeDates(entry)));
        Notification.Builder builder = builder(context, destination)
            .setSmallIcon(R.drawable.icon_reminder).setContentTitle(title).setContentText(body)
            .setStyle(new Notification.BigTextStyle().setBigContentTitle(title).bigText(body))
            .setContentIntent(click).setDeleteIntent(clear).setCategory(Notification.CATEGORY_REMINDER)
            .setVisibility(visibility).addExtras(metadata)
            .addAction(new Notification.Action.Builder(0, primaryLabel(route, target != null), click).build())
            .addAction(new Notification.Action.Builder(0, "تجاهل", clear).build())
            .setSortKey(String.format(Locale.ROOT, "%013d:%s", at, id))
            .setAutoCancel(true).setOnlyAlertOnce(true).setShowWhen(true).setWhen(at);
        if (visibility != Notification.VISIBILITY_PUBLIC) {
            builder.setPublicVersion(builder(context, destination).setSmallIcon(R.drawable.icon_reminder)
                .setContentTitle("Tasky").setContentText("لديك تذكير جديد.")
                .setCategory(Notification.CATEGORY_REMINDER).setVisibility(Notification.VISIBILITY_PUBLIC)
                .setShowWhen(true).setWhen(at).build());
        }
        try {
            manager.notify(TAG_PREFIX + id, NOTIFICATION_ID, builder.build());
            return true;
        } catch (SecurityException permissionChanged) {
            return false;
        }
    }
}
