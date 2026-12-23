package app.baytna.life;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.concurrent.atomic.AtomicReference;

final class AgendaBackupImport {
    private static final int REQUEST = 14;
    private static final int MAX_BYTES = 2 * 1024 * 1024;
    private final Activity activity;
    private final Result result;
    private final AtomicReference<String> pending = new AtomicReference<>();

    interface Result { void receive(String id, String payload, boolean cancelled); }

    AgendaBackupImport(Activity activity, Result result) {
        this.activity = activity;
        this.result = result;
    }

    boolean choose(String id) {
        if (id == null || !id.matches("[a-z0-9-]{36}") || !pending.compareAndSet(null, id)) return false;
        Intent open = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES, new String[] {"text/plain", "application/json"})
            .putExtra(Intent.EXTRA_LOCAL_ONLY, true).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        activity.runOnUiThread(() -> {
            try { activity.startActivityForResult(open, REQUEST); }
            catch (ActivityNotFoundException | SecurityException unavailable) { finish(id, null, false); }
        });
        return true;
    }

    void complete(int requestCode, int resultCode, Intent data) {
        if (requestCode != REQUEST) return;
        String id = pending.get();
        if (id == null) return;
        if (resultCode != Activity.RESULT_OK) { finish(id, null, true); return; }
        Uri input = data == null ? null : data.getData();
        if (input == null || !"content".equals(input.getScheme())) { finish(id, null, false); return; }
        new Thread(() -> finish(id, read(input), false), "tasky-agenda-import").start();
    }

    private String read(Uri input) {
        try (InputStream file = activity.getContentResolver().openInputStream(input);
                ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
            if (file == null) return null;
            byte[] chunk = new byte[8192];
            for (int count; (count = file.read(chunk)) != -1;) {
                if (bytes.size() + count > MAX_BYTES) return null;
                bytes.write(chunk, 0, count);
            }
            return Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP);
        } catch (IOException | RuntimeException unavailable) {
            return null;
        }
    }

    private void finish(String id, String payload, boolean cancelled) {
        if (pending.compareAndSet(id, null)) activity.runOnUiThread(() -> result.receive(id, payload, cancelled));
    }
}
