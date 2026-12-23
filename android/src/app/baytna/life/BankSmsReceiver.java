package app.baytna.life;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.provider.Telephony;
import android.telephony.SmsMessage;

public final class BankSmsReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        if (!Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(intent.getAction())) return;
        BankCapture inbox = BankCapture.get(context);
        if (!inbox.isEnabled("sms") || !inbox.hasSmsPermission()) return;
        SmsMessage[] parts = Telephony.Sms.Intents.getMessagesFromIntent(intent);
        if (parts == null || parts.length == 0 || parts[0] == null) return;
        String sender = parts[0].getOriginatingAddress();
        if (sender == null || inbox.bankForSender(sender) == null) return;
        String alias = BankMessage.senderKey(sender);
        StringBuilder message = new StringBuilder();
        for (SmsMessage part : parts) {
            if (part == null || part.getMessageBody() == null || part.getOriginatingAddress() == null
                    || !alias.equals(BankMessage.senderKey(part.getOriginatingAddress()))) return;
            message.append(part.getMessageBody());
            if (message.length() > BankMessage.MAX_LENGTH) return;
        }
        long timestamp = parts[0].getTimestampMillis();
        PendingResult pending = goAsync();
        inbox.enqueue("sms", sender, alias + ":" + timestamp, message.toString(),
            timestamp > 0 ? timestamp : System.currentTimeMillis(), pending::finish);
    }
}
