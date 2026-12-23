package app.baytna.life;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.os.Build;
import android.provider.Settings;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class BankCapture extends SQLiteOpenHelper {
    private static final String SETTINGS = "bank-capture-settings";
    private static final String CHANNEL = "baytna-bank-review-v1";
    private static final int PAGE_SIZE = 40;
    private static final int ALERT_ID = 401;
    private static final long MATCH_WINDOW = 2 * 24 * 60 * 60_000L;
    private static final ExecutorService WORKER = Executors.newSingleThreadExecutor();
    private static final Object CAPTURE_LOCK = new Object();
    private static BankCapture instance;
    private static volatile Runnable changedListener;
    private final Context context;

    private BankCapture(Context context) {
        super(context, "bank-captures.db", null, 1);
        this.context = context;
    }

    static synchronized BankCapture get(Context context) {
        if (instance == null) instance = new BankCapture(context.getApplicationContext());
        return instance;
    }

    @Override public void onCreate(SQLiteDatabase database) {
        database.execSQL("CREATE TABLE captures (id TEXT PRIMARY KEY, bank TEXT NOT NULL, type TEXT NOT NULL,"
            + " direction TEXT NOT NULL, amount INTEGER, merchant TEXT NOT NULL, card TEXT NOT NULL, reference TEXT NOT NULL,"
            + " date TEXT NOT NULL, time TEXT NOT NULL, explicit_time INTEGER, received_at INTEGER NOT NULL,"
            + " raw TEXT NOT NULL, raw_hash TEXT NOT NULL, source TEXT NOT NULL, ignored INTEGER NOT NULL DEFAULT 0)");
        database.execSQL("CREATE TABLE events (id TEXT PRIMARY KEY)");
        database.execSQL("CREATE INDEX bank_capture_matching ON captures(bank, type, reference, received_at)");
        database.execSQL("CREATE INDEX bank_capture_inbox ON captures(ignored, received_at, id)");
    }

    @Override public void onUpgrade(SQLiteDatabase database, int oldVersion, int newVersion) {
        throw new IllegalStateException("Unsupported bank inbox version");
    }

    private SharedPreferences preferences() {
        return context.getSharedPreferences(SETTINGS, Context.MODE_PRIVATE);
    }

    boolean isEnabled(String source) {
        return preferences().getBoolean(source, false);
    }

    private Set<String> appBanks(SharedPreferences saved) {
        Set<String> stored = saved.getStringSet("appBanks", null);
        if (stored != null) return stored;
        Set<String> all = new HashSet<>();
        for (String bank : BankMessage.BANKS) all.add(bank);
        return all;
    }

    boolean hasSmsPermission() {
        return context.checkSelfPermission(Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasAppPermission() {
        ComponentName receiver = new ComponentName(context, BankNotificationListener.class);
        if (Build.VERSION.SDK_INT >= 27) {
            return context.getSystemService(NotificationManager.class).isNotificationListenerAccessGranted(receiver);
        }
        String listeners = Settings.Secure.getString(context.getContentResolver(), "enabled_notification_listeners");
        if (listeners == null) return false;
        for (String name : listeners.split(":")) if (receiver.equals(ComponentName.unflattenFromString(name))) return true;
        return false;
    }

    String bankForSender(String sender) {
        String normalized = BankMessage.senderKey(sender);
        if (normalized.isEmpty()) return null;
        SharedPreferences settings = preferences();
        for (String bank : BankMessage.BANKS) {
            if (normalized.equals(BankMessage.senderKey(settings.getString(bank, "")))) return bank;
        }
        return null;
    }

    String configuration() {
        JSONObject result = new JSONObject();
        SharedPreferences saved = preferences();
        try {
            JSONObject aliases = new JSONObject();
            for (String bank : BankMessage.BANKS) aliases.put(bank, saved.getString(bank, ""));
            result.put("aliases", aliases);
            result.put("smsEnabled", saved.getBoolean("sms", false));
            result.put("appEnabled", saved.getBoolean("app", false));
            JSONArray banks = new JSONArray();
            Set<String> enabled = appBanks(saved);
            for (String bank : BankMessage.BANKS) if (enabled.contains(bank)) banks.put(bank);
            result.put("appBanks", banks);
            result.put("smsPermission", hasSmsPermission());
            result.put("appPermission", hasAppPermission());
            result.put("alertPermission", "granted".equals(ReminderReceiver.permissionStatus(context)));
        } catch (JSONException invalid) {
            return "{}";
        }
        return result.toString();
    }

    boolean configure(String body) {
        if (body == null || body.length() > 1000) return false;
        synchronized (CAPTURE_LOCK) {
            try {
                JSONObject requested = new JSONObject(body);
                JSONObject aliases = requested.getJSONObject("aliases");
                SharedPreferences.Editor save = preferences().edit();
                Set<String> claimed = new HashSet<>();
                for (String bank : BankMessage.BANKS) {
                    String alias = aliases.optString(bank, "").trim();
                    String normalized = BankMessage.senderKey(alias);
                    if (!alias.isEmpty() && (normalized.isEmpty() || !claimed.add(normalized))) return false;
                    save.putString(bank, alias);
                }
                boolean sms = requested.optBoolean("smsEnabled");
                if (sms && claimed.isEmpty()) return false;
                boolean app = requested.optBoolean("appEnabled");
                JSONArray banks = requested.optJSONArray("appBanks");
                if (banks != null) {
                    Set<String> allowed = new HashSet<>();
                    Set<String> supported = new HashSet<>();
                    for (String bank : BankMessage.BANKS) supported.add(bank);
                    for (int index = 0; index < banks.length(); index++) {
                        String bank = banks.getString(index);
                        if (!supported.contains(bank)) return false;
                        allowed.add(bank);
                    }
                    if (app && allowed.isEmpty()) return false;
                    save.putStringSet("appBanks", allowed);
                }
                return save.putBoolean("sms", sms).putBoolean("app", app).commit();
            } catch (JSONException invalid) {
                return false;
            }
        }
    }

    void enqueue(String source, String origin, String event, String raw, long receivedAt, Runnable finish) {
        WORKER.execute(() -> {
            try {
                boolean created;
                BankMessage parsed;
                synchronized (CAPTURE_LOCK) {
                    if (!isEnabled(source)) return;
                    String bank = "sms".equals(source) && hasSmsPermission() ? bankForSender(origin)
                        : "app".equals(source) && hasAppPermission() ? BankMessage.bankForPackage(origin) : null;
                    if (bank == null || "app".equals(source) && !appBanks(preferences()).contains(bank)) return;
                    parsed = BankMessage.parse(raw, receivedAt);
                    if (parsed == null) return;
                    created = store(bank, source, event, raw, receivedAt, parsed);
                }
                notifyChanged();
                if (created && !"declined".equals(parsed.type)) postAlert();
            } finally {
                if (finish != null) finish.run();
            }
        });
    }

    private boolean store(String bank, String source, String event, String raw, long receivedAt, BankMessage parsed) {
        String fingerprint = digest(BankMessage.clean(raw).trim().replaceAll("\\s+", " "));
        String eventId = digest(source + "\n" + bank + "\n" + event + "\n" + fingerprint);
        SQLiteDatabase database = getWritableDatabase();
        database.beginTransaction();
        try {
            ContentValues transport = new ContentValues();
            transport.put("id", eventId);
            if (database.insertWithOnConflict("events", null, transport, SQLiteDatabase.CONFLICT_IGNORE) == -1) return false;
            String existing = matchingReceipt(database, bank, source, receivedAt, parsed, fingerprint);
            if (existing != null) {
                ContentValues update = new ContentValues();
                if ("sms".equals(source)) {
                    update.put("raw", raw);
                    update.put("raw_hash", fingerprint);
                }
                database.execSQL("UPDATE captures SET source=CASE WHEN source=? THEN source ELSE 'both' END WHERE id=?", new Object[]{source, existing});
                if (update.size() > 0) database.update("captures", update, "id=?", new String[]{existing});
            } else {
                ContentValues receipt = new ContentValues();
                receipt.put("id", UUID.randomUUID().toString());
                receipt.put("bank", bank);
                receipt.put("type", parsed.type);
                receipt.put("direction", parsed.direction);
                receipt.put("amount", parsed.amount);
                receipt.put("merchant", parsed.merchant);
                receipt.put("card", parsed.card);
                receipt.put("reference", parsed.reference);
                receipt.put("date", parsed.date);
                receipt.put("time", parsed.time);
                receipt.put("explicit_time", parsed.explicitTime);
                receipt.put("received_at", receivedAt);
                receipt.put("raw", raw);
                receipt.put("raw_hash", fingerprint);
                receipt.put("source", source);
                database.insertOrThrow("captures", null, receipt);
            }
            database.setTransactionSuccessful();
            return existing == null;
        } finally {
            database.endTransaction();
        }
    }

    private String matchingReceipt(SQLiteDatabase database, String bank, String source, long receivedAt,
            BankMessage parsed, String fingerprint) {
        if (parsed.amount == null) return null;
        String base = "SELECT id FROM captures WHERE bank=? AND type=? AND amount=? AND received_at BETWEEN ? AND ?";
        String criteria;
        String[] arguments;
        String amount = parsed.amount.toString();
        String earliest = Long.toString(receivedAt - MATCH_WINDOW);
        String latest = Long.toString(receivedAt + MATCH_WINDOW);
        if (!parsed.reference.isEmpty()) {
            criteria = " AND reference=? COLLATE NOCASE";
            arguments = new String[]{bank, parsed.type, amount, earliest, latest, parsed.reference};
        } else if (parsed.explicitTime != null && parsed.explicitTime % 60_000 != 0 && !parsed.card.isEmpty()) {
            // A timestamp reported only to the minute cannot distinguish repeated equal payments.
            criteria = " AND source!=? AND source!='both' AND explicit_time=? AND card=? AND raw_hash=?";
            arguments = new String[]{bank, parsed.type, amount, earliest, latest, source, parsed.explicitTime.toString(), parsed.card, fingerprint};
        } else return null;
        try (Cursor matches = database.rawQuery(base + criteria + " LIMIT 2", arguments)) {
            return matches.getCount() == 1 && matches.moveToFirst() ? matches.getString(0) : null;
        }
    }

    String inbox(boolean ignored, int offset) {
        JSONArray entries = new JSONArray();
        String[] columns = {"id", "bank", "type", "direction", "amount", "merchant", "card", "reference", "date", "time", "raw", "source"};
        int start = Math.max(0, offset);
        try (Cursor cursor = getReadableDatabase().query("captures", columns, "ignored=?",
                new String[]{ignored ? "1" : "0"}, null, null, "received_at DESC, id DESC", (PAGE_SIZE + 1) + " OFFSET " + start)) {
            JSONObject result = new JSONObject();
            while (entries.length() < PAGE_SIZE && cursor.moveToNext()) {
                JSONObject row = new JSONObject();
                for (int column = 0; column < columns.length; column++) {
                    row.put(columns[column], "amount".equals(columns[column])
                        ? (cursor.isNull(column) ? JSONObject.NULL : cursor.getLong(column)) : cursor.getString(column));
                }
                row.put("currency", "SAR");
                entries.put(row);
            }
            result.put("items", entries);
            if (cursor.moveToNext()) result.put("nextOffset", start + PAGE_SIZE);
            return result.toString();
        } catch (JSONException invalid) {
            return "{}";
        }
    }

    boolean setIgnored(String id, boolean ignored) {
        if (id == null || !id.matches("[0-9a-f-]{36}")) return false;
        ContentValues change = new ContentValues();
        change.put("ignored", ignored ? 1 : 0);
        boolean updated = getWritableDatabase().update("captures", change, "id=?", new String[]{id}) == 1;
        if (updated) notifyChanged();
        return updated;
    }

    static void setChangedListener(Runnable callback) {
        changedListener = callback;
    }

    private void notifyChanged() {
        Runnable callback = changedListener;
        if (callback != null) callback.run();
    }

    private void postAlert() {
        if (!"granted".equals(ReminderReceiver.permissionStatus(context))) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        Notification.Builder alert;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "مراجعة العمليات البنكية", NotificationManager.IMPORTANCE_DEFAULT);
            channel.setLockscreenVisibility(Notification.VISIBILITY_SECRET);
            manager.createNotificationChannel(channel);
            alert = new Notification.Builder(context, CHANNEL);
        } else alert = new Notification.Builder(context);
        Intent open = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        open.putExtra(ReminderReceiver.ROUTE_EXTRA, "finance");
        open.putExtra(ReminderReceiver.TARGET_EXTRA, "bank");
        PendingIntent destination = PendingIntent.getActivity(context, ALERT_ID, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        manager.notify(ALERT_ID, alert.setSmallIcon(R.drawable.icon_reminder)
            .setContentTitle("عملية بنكية للمراجعة").setContentText("افتح بيتنا لاختيار طريقة تسجيلها.")
            .setVisibility(Notification.VISIBILITY_SECRET).setContentIntent(destination)
            .setAutoCancel(true).build());
    }

    private static String digest(String value) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(64);
            for (byte next : hash) hex.append(String.format(Locale.ROOT, "%02x", next & 255));
            return hex.toString();
        } catch (NoSuchAlgorithmException unavailable) {
            throw new IllegalStateException(unavailable);
        }
    }
}
