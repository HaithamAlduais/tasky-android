package app.baytna.life;

import android.app.KeyguardManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

public class BaytnaWidget extends AppWidgetProvider {
    private static final String PREVIOUS = "app.baytna.life.WIDGET_PREVIOUS";
    private static final String NEXT = "app.baytna.life.WIDGET_NEXT";
    private static final String REFRESH = "app.baytna.life.WIDGET_REFRESH";
    private static final String RECORD = "app.baytna.life.WIDGET_RECORD";
    private static final String TOKEN = "token";
    private static final String SECTION = "section";
    private static final String[] SECTIONS = { "today", "quran", "worship", "habits", "training" };
    private static final String[] LABELS = { "اليوم", "الورد", "العبادات", "العادات", "التمرين" };

    private static AppWidgetManager manager(Context context) {
        return AppWidgetManager.getInstance(context);
    }

    private static int[] widgets(Context context) {
        AppWidgetManager manager = manager(context);
        int[] home = manager.getAppWidgetIds(new ComponentName(context, BaytnaWidget.class));
        int[] lock = manager.getAppWidgetIds(new ComponentName(context, BaytnaLockWidget.class));
        int[] ids = Arrays.copyOf(home, home.length + lock.length);
        System.arraycopy(lock, 0, ids, home.length, lock.length);
        return ids;
    }

    static boolean hasWidgets(Context context) {
        return widgets(context).length > 0;
    }

    private static SharedPreferences sections(Context context) {
        return context.getSharedPreferences("baytna-widget-sections", Context.MODE_PRIVATE);
    }

    private static int sectionFor(Context context, int id, boolean keyguard) {
        int index = sections(context).getInt(String.valueOf(id), keyguard ? 2 : 0);
        if (keyguard) return index == 1 ? 1 : 2;
        return index >= 0 && index < SECTIONS.length ? index : 0;
    }

    private static boolean ownsWidget(Context context, int id) {
        for (int candidate : widgets(context)) if (candidate == id) return true;
        return false;
    }

    private static boolean hiddenOnKeyguard(String section) {
        return !"quran".equals(section) && !"worship".equals(section);
    }

    private static boolean isKeyguardWidget(Context context, int id, Bundle options) {
        AppWidgetProviderInfo info = manager(context).getAppWidgetInfo(id);
        if (info != null && info.provider != null && BaytnaLockWidget.class.getName().equals(info.provider.getClassName())) return true;
        int category = options.getInt(AppWidgetManager.OPTION_APPWIDGET_HOST_CATEGORY, AppWidgetProviderInfo.WIDGET_CATEGORY_HOME_SCREEN);
        return (category & AppWidgetProviderInfo.WIDGET_CATEGORY_KEYGUARD) != 0;
    }

    private static boolean deviceLocked(Context context) {
        KeyguardManager keyguard = (KeyguardManager) context.getSystemService(Context.KEYGUARD_SERVICE);
        return keyguard != null && keyguard.isDeviceLocked();
    }

    @Override public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(action) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action) ||
                Intent.ACTION_TIME_CHANGED.equals(action) || Intent.ACTION_TIMEZONE_CHANGED.equals(action) ||
                BaytnaWidgetRuntime.BOUNDARY.equals(action)) {
            if (hasWidgets(context)) BaytnaWidgetRuntime.request(context, goAsync());
            return;
        }
        if (PREVIOUS.equals(action) || NEXT.equals(action) || REFRESH.equals(action) || RECORD.equals(action)) {
            int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
            if (!ownsWidget(context, id)) return;
            boolean keyguard = isKeyguardWidget(context, id, manager(context).getAppWidgetOptions(id));
            if (PREVIOUS.equals(action) || NEXT.equals(action)) {
                int delta = NEXT.equals(action) ? 1 : -1;
                int current = sectionFor(context, id, keyguard);
                int next = keyguard ? 3 - current : (current + delta + SECTIONS.length) % SECTIONS.length;
                sections(context).edit().putInt(String.valueOf(id), next).apply();
                JSONObject snapshot = BaytnaWidgetRuntime.snapshot(context);
                renderOne(context, id, snapshot, null);
                if (snapshot == null || snapshot.optLong("nextBoundary", 0L) <= System.currentTimeMillis()) {
                    BaytnaWidgetRuntime.request(context, goAsync());
                }
            } else if (REFRESH.equals(action)) {
                renderOne(context, id, BaytnaWidgetRuntime.snapshot(context), "جارٍ التحديث…");
                BaytnaWidgetRuntime.request(context, goAsync());
            } else {
                String section = intent.getStringExtra(SECTION);
                if (hiddenOnKeyguard(section) && (keyguard || deviceLocked(context))) {
                    renderOne(context, id, BaytnaWidgetRuntime.snapshot(context), null);
                    return;
                }
                String token = intent.getStringExtra(TOKEN);
                if (token == null || token.isEmpty() || "finance".equals(section) || token.startsWith("expense:")) return;
                renderOne(context, id, BaytnaWidgetRuntime.snapshot(context), "جارٍ الحفظ…");
                BaytnaWidgetRuntime.action(context, token, goAsync());
            }
            return;
        }
        super.onReceive(context, intent);
    }

    @Override public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] ids) {
        JSONObject snapshot = BaytnaWidgetRuntime.snapshot(context);
        for (int id : ids) renderOne(context, id, snapshot, null);
        BaytnaWidgetRuntime.request(context, goAsync());
    }

    @Override public void onAppWidgetOptionsChanged(Context context, AppWidgetManager appWidgetManager, int id, Bundle options) {
        renderOne(context, id, BaytnaWidgetRuntime.snapshot(context), null);
    }

    @Override public void onDeleted(Context context, int[] ids) {
        SharedPreferences.Editor storage = sections(context).edit();
        for (int id : ids) storage.remove(String.valueOf(id));
        storage.apply();
    }

    @Override public void onDisabled(Context context) {
        BaytnaWidgetRuntime.cancel(context);
    }

    static void render(Context context) {
        JSONObject snapshot = BaytnaWidgetRuntime.snapshot(context);
        for (int id : widgets(context)) renderOne(context, id, snapshot, null);
    }

    private static void renderOne(Context context, int id, JSONObject snapshot, String status) {
        Bundle options = manager(context).getAppWidgetOptions(id);
        boolean keyguard = isKeyguardWidget(context, id, options);
        int index = sectionFor(context, id, keyguard);
        String section = SECTIONS[index];
        JSONObject content = snapshot == null ? null : snapshot.optJSONObject("sections");
        JSONObject page = content == null ? null : content.optJSONObject(section);
        JSONArray items = page == null ? null : page.optJSONArray("rows");
        List<JSONObject> rows = new ArrayList<>();
        if (items != null) for (int position = 0; position < items.length(); position++) {
            JSONObject item = items.optJSONObject(position);
            if (item != null && (!keyguard || !"private".equals(item.optString("privacy")))) rows.add(item);
        }
        int width = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 200);
        // Some hosts report the outer bounds, including their 8dp inset on each edge.
        int height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 180) - 16;
        float fontScale = context.getResources().getConfiguration().fontScale;
        boolean twoArrows = !keyguard && width >= 160 + Math.round(55 * fontScale);

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.baytna_widget);
        String title = page == null ? LABELS[index] : clip(page.optString("title", LABELS[index]));
        views.setTextViewText(R.id.widget_title, title);
        views.setContentDescription(R.id.widget_title, title + "، " + context.getString(R.string.baytna_widget_open));
        views.setOnClickPendingIntent(R.id.widget_title, open(context, id, section, ""));
        views.setViewVisibility(R.id.widget_next, twoArrows ? View.VISIBLE : View.GONE);
        views.setImageViewResource(R.id.widget_previous, twoArrows ? R.drawable.widget_chevron_right : R.drawable.widget_chevron_left);
        views.setContentDescription(R.id.widget_previous, context.getString(twoArrows ? R.string.baytna_widget_prev : R.string.baytna_widget_next));
        views.setOnClickPendingIntent(R.id.widget_previous, broadcast(context, id, twoArrows ? PREVIOUS : NEXT, "", ""));
        views.setOnClickPendingIntent(R.id.widget_next, broadcast(context, id, NEXT, "", ""));
        views.setOnClickPendingIntent(R.id.widget_refresh, broadcast(context, id, REFRESH, "", ""));
        views.removeAllViews(R.id.widget_rows);

        boolean showDetail = height >= 190 || fontScale <= 1.4f;
        int rowHeight = Math.max(53, Math.round((showDetail ? 32 : 20) * fontScale) + 10);
        int budget = Math.max(rowHeight, height - 60);
        if (budget < rowHeight * 2 + 48) rows.sort(Comparator.comparingInt(item -> hasRecordAction(item) ? 0 : 1));
        int subtitleHeight = Math.round(20 * fontScale);
        String subtitle = status;
        if (subtitle == null && !keyguard && snapshot != null) subtitle = snapshot.optString("notice");
        if ((subtitle == null || subtitle.isEmpty()) && page != null) {
            JSONObject first = rows.isEmpty() ? null : rows.get(0);
            JSONArray firstActions = first == null ? null : first.optJSONArray("actions");
            int firstHeight = first == null ? 0 : rowHeight + (firstActions != null && firstActions.length() > 1 ? 48 : 0);
            if (budget >= firstHeight + subtitleHeight) subtitle = page.optString("subtitle");
        }
        boolean showSubtitle = subtitle != null && !subtitle.isEmpty();
        views.setViewVisibility(R.id.widget_subtitle, showSubtitle ? View.VISIBLE : View.GONE);
        if (showSubtitle) views.setTextViewText(R.id.widget_subtitle, clip(subtitle));

        int rendered = 0;
        if (showSubtitle) budget -= subtitleHeight;
        for (JSONObject item : rows) {
            if (rendered == 5) break;
            JSONArray actions = item.optJSONArray("actions");
            int count = actions == null || status != null ? 0 : Math.min(3, actions.length());
            if (rendered == 0 && count > 1 && budget < rowHeight + 48) count = 1;
            int needed = rowHeight + (count > 1 ? 48 : 0);
            if (rendered > 0 && budget < needed) break;
            views.addView(R.id.widget_rows, row(context, id, section, item, actions, count, showDetail));
            rendered++;
            budget -= needed;
        }

        views.setViewVisibility(R.id.widget_empty, rendered == 0 ? View.VISIBLE : View.GONE);
        if (rendered == 0) {
            String empty = snapshot == null ? "اضغط تحديث أو افتح بيتنا للإعداد" : "لا توجد إجراءات حاليًا";
            views.setTextViewText(R.id.widget_empty, empty);
            views.setOnClickPendingIntent(R.id.widget_empty, open(context, id, section, ""));
        }
        manager(context).updateAppWidget(id, views);
    }

    private static boolean hasRecordAction(JSONObject item) {
        JSONArray actions = item.optJSONArray("actions");
        if (actions == null) return false;
        for (int position = 0; position < actions.length(); position++) {
            JSONObject action = actions.optJSONObject(position);
            if (action != null && !action.optString("token").isEmpty()) return true;
        }
        return false;
    }

    private static RemoteViews row(Context context, int id, String section, JSONObject item, JSONArray actions, int count, boolean showDetail) {
        RemoteViews view = new RemoteViews(context.getPackageName(), R.layout.baytna_widget_row);
        String title = clip(item.optString("title"));
        String detail = clip(item.optString("subtitle"));
        view.setTextViewText(R.id.widget_row_title, title);
        view.setViewVisibility(R.id.widget_row_detail, detail.isEmpty() || !showDetail ? View.GONE : View.VISIBLE);
        if (!detail.isEmpty() && showDetail) view.setTextViewText(R.id.widget_row_detail, detail);
        if (count == 1) {
            JSONObject action = actions.optJSONObject(0);
            if (action != null && actionButton(context, id, section, view, R.id.widget_inline_action, title, action)) {
                view.setViewVisibility(R.id.widget_inline_action, View.VISIBLE);
            }
        } else if (count > 1) {
            view.setViewVisibility(R.id.widget_row_actions, View.VISIBLE);
            for (int i = 0; i < count; i++) {
                JSONObject action = actions.optJSONObject(i);
                if (action == null) continue;
                RemoteViews button = new RemoteViews(context.getPackageName(), R.layout.baytna_widget_action);
                if (actionButton(context, id, section, button, R.id.widget_action_button, title, action)) {
                    view.addView(R.id.widget_row_actions, button);
                }
            }
        }
        return view;
    }

    private static boolean actionButton(Context context, int id, String section, RemoteViews view, int actionId, String title, JSONObject action) {
        String label = clip(action.optString("label"));
        if (label.isEmpty()) return false;
        String token = action.optString("token");
        PendingIntent click = token.isEmpty()
            ? open(context, id, action.optString("route", section), action.optString("target"))
            : broadcast(context, id, RECORD, section, token);
        view.setTextViewText(actionId, label);
        view.setContentDescription(actionId, title.isEmpty() ? label : label + "، " + title);
        view.setOnClickPendingIntent(actionId, click);
        return true;
    }

    private static PendingIntent broadcast(Context context, int id, String action, String section, String token) {
        Intent intent = new Intent(context, BaytnaWidget.class).setAction(action)
            .setData(new Uri.Builder().scheme("baytna-widget").authority("action").appendPath(String.valueOf(id)).appendPath(action).appendPath(section).appendPath(token).build())
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).putExtra(SECTION, section).putExtra(TOKEN, token);
        return PendingIntent.getBroadcast(context, id, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent open(Context context, int id, String route, String target) {
        if (route.contains("?")) {
            String[] parts = route.split("\\?", 2);
            route = parts[0];
            if (target.isEmpty() && parts[1].startsWith("view=")) target = parts[1].substring(5);
        }
        if ("finance".equals(route) || "notes".equals(route)) {
            route = "today";
            target = "";
        }
        Intent intent = new Intent(context, MainActivity.class)
            .setData(new Uri.Builder().scheme("baytna-widget").authority("open").appendPath(String.valueOf(id)).appendPath(route).appendPath(target).build())
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(ReminderReceiver.ROUTE_EXTRA, route).putExtra(ReminderReceiver.TARGET_EXTRA, target);
        return PendingIntent.getActivity(context, id, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static String clip(String label) {
        return label.length() <= 130 ? label : label.substring(0, 129) + "…";
    }
}
