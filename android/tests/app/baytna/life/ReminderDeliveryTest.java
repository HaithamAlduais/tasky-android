package app.baytna.life;

public final class ReminderDeliveryTest {
    public static void main(String[] args) {
        long firstForecast = 1_787_000_000_000L;
        long nextForecast = firstForecast + 60_000;
        String[] issueTypes = { "shortfall", "reserve", "miss-deadline", "miss-reserve", "overrun" };
        for (String issue : issueTypes) {
            String id = "deadline:" + issue + ":task-1:2026-11-27";
            check(!ReminderReceiver.alreadyDelivered(id, firstForecast, null), id);
            check(ReminderReceiver.alreadyDelivered(id, nextForecast, firstForecast), id);
        }
        String[] otherReminders = { "deadline:2026-11-27", "deadline:reserve-preview", "task:task-1", "prayer:dhuhr" };
        for (String id : otherReminders) {
            check(ReminderReceiver.alreadyDelivered(id, firstForecast, firstForecast), id);
            check(!ReminderReceiver.alreadyDelivered(id, nextForecast, firstForecast), id);
        }
        check(ReminderReceiver.quietStart(false, false, true, "period"), "scheduled period start is quiet");
        check(ReminderReceiver.quietStart(false, false, true, "task"), "scheduled task start is quiet");
        check(ReminderReceiver.quietStart(false, true, true, "task"), "alarm notification fallback is quiet");
        check(ReminderReceiver.quietStart(true, false, false, "task"), "explicit quiet notification");
        check(!ReminderReceiver.quietStart(false, false, true, "deadline"), "exact deadline advisory keeps its channel");
        check(!ReminderReceiver.quietStart(false, false, false, "task"), "ordinary advisory keeps its channel");
        check("2026-11-27".equals(ReminderReceiver.dayTarget("2026-11-27")), "calendar day target");
        check(ReminderReceiver.dayTarget("tasks?task=other") == null, "calendar day cannot redirect");
        check("legacy-habit-one~2026-11-27".equals(ReminderReceiver.habitTarget("legacy-habit-one~2026-11-27")), "legacy habit occurrence target");
        check(ReminderReceiver.habitTarget("legacy-habit-one") == null, "habit target requires an occurrence date");
        check(!ReminderReceiver.forecastMayHaveAgedOut(firstForecast, firstForecast + 89_999L), "fresh cancelled delivery can be removed");
        check(ReminderReceiver.forecastMayHaveAgedOut(firstForecast, firstForecast + 90_000L), "aged forecast leaves posted delivery available");
        String day = "2026-11-27";
        for (String prayer : new String[] { "fajr", "dhuhr", "asr", "maghrib", "isha" }) {
            String id = "prayer:" + prayer + ":" + day;
            check(ReminderReceiver.isCanonicalPrayerAlarm(id, "prayer", "worship", prayer), "canonical alarm for " + prayer);
            check(!ReminderReceiver.isCanonicalPrayerAlarm(id + ":before", "prayer", "worship", prayer), "early alarm for " + prayer);
            check(!ReminderReceiver.isCanonicalPrayerAlarm(id, "prayer", "today", prayer), "incorrect route for " + prayer);
            check(!ReminderReceiver.isCanonicalPrayerAlarm(id, "period", "worship", prayer), "incorrect kind for " + prayer);
        }
        check(!ReminderReceiver.isCanonicalPrayerAlarm("prayer:qiyam:" + day, "prayer", "worship", "qiyam"), "qiyam stays a notification");
        check(!ReminderReceiver.isCanonicalPrayerAlarm("task:task-1:before", "task", "tasks", "task-1"), "old task ringer rejected");
        check(!ReminderReceiver.isCanonicalPrayerAlarm("slot:1000:before", "prayer", "worship", "fajr"), "old group ringer rejected");
        check(!ReminderReceiver.isCanonicalPrayerAlarm("prayer:asr:" + day, "prayer", "worship", "isha"), "alarm target matches the occurrence");
        check(!ReminderReceiver.withinPrayerRingWindow(firstForecast, firstForecast - 1), "alarm cannot ring before adhan");
        check(ReminderReceiver.withinPrayerRingWindow(firstForecast, firstForecast), "alarm begins at adhan");
        check(ReminderReceiver.withinPrayerRingWindow(firstForecast, firstForecast + 89_999), "short Android delivery grace");
        check(!ReminderReceiver.withinPrayerRingWindow(firstForecast, firstForecast + 90_000), "late adhan falls back to notification");
    }

    private static void check(boolean condition, String id) {
        if (!condition) throw new AssertionError(id);
    }
}
