package app.baytna.life;

import android.app.Notification;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

public final class BankNotificationListener extends NotificationListenerService {
    @Override public void onNotificationPosted(StatusBarNotification posted) {
        if (posted == null || BankMessage.bankForPackage(posted.getPackageName()) == null) return;
        BankCapture inbox = BankCapture.get(this);
        if (!inbox.isEnabled("app")) return;
        Notification notification = posted.getNotification();
        if (notification == null || (notification.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
        Bundle data = notification.extras;
        if (data == null) return;
        String title = field(data, Notification.EXTRA_TITLE);
        String shortText = field(data, Notification.EXTRA_TEXT);
        String bigText = field(data, Notification.EXTRA_BIG_TEXT);
        String body = bigText.isEmpty() ? shortText : bigText;
        if (body.isEmpty() && title.isEmpty()) return;
        if (title.length() + shortText.length() + bigText.length() > BankMessage.MAX_LENGTH * 2) return;
        // Treat every supplied variant as sensitive if any of them is a verification prompt.
        if (BankMessage.containsOtp(title + "\n" + shortText + "\n" + bigText)) return;
        String message = title.isEmpty() || body.startsWith(title) ? body : body.isEmpty() ? title : title + "\n" + body;
        inbox.enqueue("app", posted.getPackageName(), posted.getKey() + ":" + posted.getPostTime(),
            message, posted.getPostTime(), null);
    }

    private static String field(Bundle data, String name) {
        CharSequence value = data.getCharSequence(name);
        return value == null ? "" : value.toString();
    }
}
