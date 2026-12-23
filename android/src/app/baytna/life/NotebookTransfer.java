package app.baytna.life;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.AtomicFile;
import android.util.Base64;
import android.widget.Toast;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Comparator;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class NotebookTransfer {
    private static final String NEW_NOTE = "app.baytna.life.NEW_NOTE";
    private static final String SAVED_EXPORT = "baytna-note-export";
    private static final int EXPORT_REQUEST = 12;
    private static final int MAX_RECORD_BYTES = 10 * 1024 * 1024;
    private static final int MAX_SHARED_CHARS = 200_000;
    private static final Object LOCK = new Object();

    private final Activity activity;
    private File pendingExport;

    NotebookTransfer(Activity activity, Bundle state) {
        this.activity = activity;
        String name = state == null ? null : state.getString(SAVED_EXPORT);
        if (name != null && name.matches("note-export-[0-9]+\\.tmp")) {
            File restored = new File(activity.getCacheDir(), name);
            if (restored.isFile()) pendingExport = restored;
        }
    }

    void saveState(Bundle out) {
        if (pendingExport != null) out.putString(SAVED_EXPORT, pendingExport.getName());
    }

    String accept(Intent intent) {
        if (intent == null) return null;
        if (NEW_NOTE.equals(intent.getAction())) {
            intent.setAction(Intent.ACTION_MAIN);
            return "notes?new=1";
        }
        if (!Intent.ACTION_SEND.equals(intent.getAction()) || !"text/plain".equals(intent.getType())) return null;
        try {
            CharSequence input = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            String text = input == null ? "" : input.toString();
            String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
            intent.setAction(Intent.ACTION_MAIN);
            intent.removeExtra(Intent.EXTRA_TEXT);
            intent.removeExtra(Intent.EXTRA_SUBJECT);
            if (text.trim().isEmpty() || text.length() > MAX_SHARED_CHARS) {
                toast("تعذّر استقبال النص. جرّب تحديد جزء منه.");
                return "notes";
            }
            String id = UUID.randomUUID().toString();
            JSONObject record = new JSONObject();
            record.put("id", id);
            record.put("text", text);
            if (subject != null) record.put("subject", subject.substring(0, Math.min(120, subject.length())));
            if (!write("note-inbox", id, record.toString())) toast("تعذّر حفظ النص المشارك.");
        } catch (RuntimeException | JSONException unavailable) {
            toast("تعذّر قراءة النص المشارك.");
        }
        return "notes";
    }

    String nextCapture() {
        JSONArray entries = records("note-inbox");
        JSONObject first = entries.optJSONObject(0);
        return first == null ? "" : first.toString();
    }

    boolean acknowledgeCapture(String id) {
        return remove("note-inbox", id);
    }

    boolean writeDraft(String id, String payload) {
        return write("note-drafts", id, payload);
    }

    boolean clearDraft(String id) {
        return remove("note-drafts", id);
    }

    String drafts() {
        return records("note-drafts").toString();
    }

    private File entry(String folder, String id) {
        if (id == null || !id.matches("[A-Za-z0-9_-]{1,128}")) return null;
        return new File(new File(activity.getFilesDir(), folder), id + ".json");
    }

    private boolean write(String folder, String id, String json) {
        File file = entry(folder, id);
        if (file == null || json == null || json.length() > MAX_RECORD_BYTES) return false;
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_RECORD_BYTES) return false;
        synchronized (LOCK) {
            File parent = file.getParentFile();
            if (!parent.isDirectory() && !parent.mkdirs()) return false;
            AtomicFile stored = new AtomicFile(file);
            FileOutputStream stream = null;
            try {
                stream = stored.startWrite();
                stream.write(bytes);
                stored.finishWrite(stream);
                return true;
            } catch (IOException unavailable) {
                if (stream != null) stored.failWrite(stream);
                return false;
            }
        }
    }

    private boolean remove(String folder, String id) {
        File file = entry(folder, id);
        if (file == null) return false;
        synchronized (LOCK) {
            new AtomicFile(file).delete();
            return !file.exists();
        }
    }

    private JSONArray records(String folder) {
        JSONArray records = new JSONArray();
        synchronized (LOCK) {
            File[] files = new File(activity.getFilesDir(), folder).listFiles(
                (parent, name) -> name.endsWith(".json"));
            if (files == null) return records;
            Arrays.sort(files, Comparator.comparingLong(File::lastModified));
            for (File file : files) {
                if (file.length() > MAX_RECORD_BYTES) continue;
                try {
                    byte[] bytes = new AtomicFile(file).readFully();
                    if (bytes.length <= MAX_RECORD_BYTES) records.put(new JSONObject(new String(bytes, StandardCharsets.UTF_8)));
                } catch (IOException | JSONException damaged) {
                    // A damaged draft is never written over a saved note.
                }
            }
        }
        return records;
    }

    boolean copy(String text) {
        if (text == null || text.length() > MAX_SHARED_CHARS) return false;
        ClipboardManager clipboard = (ClipboardManager) activity.getSystemService(Context.CLIPBOARD_SERVICE);
        if (clipboard == null) return false;
        try {
            clipboard.setPrimaryClip(ClipData.newPlainText("ملاحظة من بيتنا", text));
            return true;
        } catch (SecurityException unavailable) {
            return false;
        }
    }

    boolean share(String title, String text) {
        if (text == null || text.length() > MAX_SHARED_CHARS) return false;
        Intent intent = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
        if (title != null) intent.putExtra(Intent.EXTRA_SUBJECT, title);
        activity.runOnUiThread(() -> {
            try {
                activity.startActivity(Intent.createChooser(intent, "مشاركة الملاحظة"));
            } catch (ActivityNotFoundException | SecurityException unavailable) {
                toast("تعذّر فتح قائمة المشاركة.");
            }
        });
        return true;
    }

    synchronized boolean export(String filename, String mime, String base64) {
        if (pendingExport != null || filename == null || filename.trim().isEmpty() || filename.length() > 180
                || filename.indexOf('/') >= 0 || filename.indexOf('\\') >= 0
                || !("text/plain".equals(mime) || "application/zip".equals(mime) || "application/pdf".equals(mime))
                || base64 == null || base64.length() > ((MAX_RECORD_BYTES + 2L) / 3L) * 4L) return false;
        try {
            byte[] bytes = Base64.decode(base64, Base64.NO_WRAP);
            if (bytes.length > MAX_RECORD_BYTES) return false;
            pendingExport = File.createTempFile("note-export-", ".tmp", activity.getCacheDir());
            try (FileOutputStream file = new FileOutputStream(pendingExport)) {
                file.write(bytes);
            }
        } catch (IOException | IllegalArgumentException failed) {
            clearExport();
            return false;
        }
        Intent request = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(mime).putExtra(Intent.EXTRA_TITLE, filename);
        activity.runOnUiThread(() -> {
            try {
                activity.startActivityForResult(request, EXPORT_REQUEST);
            } catch (ActivityNotFoundException | SecurityException unavailable) {
                clearExport();
                toast("تعذّر فتح مكان حفظ الملف.");
            }
        });
        return true;
    }

    void completeExport(int requestCode, int resultCode, Intent data) {
        if (requestCode != EXPORT_REQUEST || pendingExport == null) return;
        Uri output = data == null ? null : data.getData();
        try {
            if (resultCode != Activity.RESULT_OK || output == null) return;
            try (FileInputStream source = new FileInputStream(pendingExport);
                    OutputStream destination = activity.getContentResolver().openOutputStream(output, "w")) {
                if (destination == null) throw new IOException("Document destination unavailable");
                byte[] buffer = new byte[16 * 1024];
                for (int n; (n = source.read(buffer)) != -1;) destination.write(buffer, 0, n);
            }
            toast("حُفظ الملف.");
        } catch (IOException | SecurityException failed) {
            toast("تعذّر حفظ الملف.");
        } finally {
            clearExport();
        }
    }

    private synchronized void clearExport() {
        if (pendingExport != null) pendingExport.delete();
        pendingExport = null;
    }

    private void toast(String message) {
        Toast.makeText(activity, message, Toast.LENGTH_SHORT).show();
    }
}
