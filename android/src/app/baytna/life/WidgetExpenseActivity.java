package app.baytna.life;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.DialogInterface;
import android.os.Bundle;
import android.text.InputFilter;
import android.text.InputType;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.math.BigDecimal;
import java.util.UUID;
import org.json.JSONException;
import org.json.JSONObject;

public final class WidgetExpenseActivity extends Activity {
    private String nonce;
    private String currency;
    private EditText amount;
    private EditText title;
    private EditText category;
    private EditText person;
    private TextView status;
    private AlertDialog dialog;
    private boolean saving;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if (deviceLocked()) {
            finishAndRemoveTask();
            return;
        }
        nonce = state == null ? UUID.randomUUID().toString() : state.getString("nonce", UUID.randomUUID().toString());
        currency = state == null ? selectedCurrency() : state.getString("currency", selectedCurrency());
        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        form.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        form.setPadding(dp(20), dp(8), dp(20), dp(4));
        amount = field(form, currency.isEmpty() ? "المبلغ" : "المبلغ · " + currency,
            InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL, 20);
        amount.setTextDirection(View.TEXT_DIRECTION_LTR);
        title = field(form, "الوصف · اختياري", InputType.TYPE_CLASS_TEXT, 96);
        category = field(form, "الفئة · اختياري", InputType.TYPE_CLASS_TEXT, 80);
        person = field(form, "الشخص · اختياري", InputType.TYPE_CLASS_TEXT, 80);
        status = new TextView(this);
        status.setVisibility(View.GONE);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        form.addView(status, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        if (state != null) {
            amount.setText(state.getString("amount"));
            title.setText(state.getString("title"));
            category.setText(state.getString("category"));
            person.setText(state.getString("person"));
        }

        ScrollView scroll = new ScrollView(this);
        scroll.addView(form);
        dialog = new AlertDialog.Builder(this).setTitle("سجّل مصروفًا")
            .setView(scroll).setPositiveButton("حفظ المصروف", null).setNegativeButton("إلغاء", null).create();
        dialog.setOnDismissListener(value -> { if (!isFinishing()) finishAndRemoveTask(); });
        dialog.show();
        dialog.getWindow().getDecorView().setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE | WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
        amount.requestFocus();
        dialog.getButton(DialogInterface.BUTTON_POSITIVE).setOnClickListener(view -> save());
    }

    private EditText field(LinearLayout parent, String label, int inputType, int maxLength) {
        TextView caption = new TextView(this);
        caption.setText(label);
        caption.setTextSize(13);
        caption.setPadding(0, dp(8), 0, 0);
        parent.addView(caption);
        EditText input = new EditText(this);
        int id = View.generateViewId();
        input.setId(id);
        caption.setLabelFor(id);
        input.setMinHeight(dp(44));
        input.setSingleLine(true);
        input.setInputType(inputType);
        input.setTextSize(16);
        input.setFilters(new InputFilter[] { new InputFilter.LengthFilter(maxLength) });
        parent.addView(input, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        return input;
    }

    private void save() {
        if (saving || deviceLocked()) return;
        String normalized = normalizeAmount(value(amount));
        if (normalized == null) {
            amount.setError("أدخل مبلغًا أكبر من صفر");
            amount.requestFocus();
            return;
        }
        try {
            JSONObject expense = new JSONObject().put("nonce", nonce).put("amount", normalized).put("currency", currency)
                .put("title", value(title)).put("category", value(category)).put("person", value(person));
            setSaving(true);
            BaytnaWidgetRuntime.actionWithResult(this, "expense:" + expense, error -> runOnUiThread(() -> {
                if (isFinishing() || isDestroyed() || !dialog.isShowing()) return;
                if (error == null) {
                    dialog.dismiss();
                } else {
                    setSaving(false);
                    status.setText(error);
                    status.setVisibility(View.VISIBLE);
                }
            }));
        } catch (JSONException error) {
            status.setText("تعذّر تجهيز المصروف");
            status.setVisibility(View.VISIBLE);
        }
    }

    private void setSaving(boolean active) {
        saving = active;
        Button save = dialog.getButton(DialogInterface.BUTTON_POSITIVE);
        save.setText(active ? "جارٍ الحفظ…" : "حفظ المصروف");
        save.setEnabled(!active);
        dialog.getButton(DialogInterface.BUTTON_NEGATIVE).setEnabled(!active);
        dialog.setCancelable(!active);
        for (EditText field : new EditText[] { amount, title, category, person }) field.setEnabled(!active);
        status.setVisibility(View.GONE);
    }

    @Override public void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        out.putString("nonce", nonce);
        out.putString("currency", currency);
        if (amount != null) {
            out.putString("amount", value(amount));
            out.putString("title", value(title));
            out.putString("category", value(category));
            out.putString("person", value(person));
        }
    }

    @Override protected void onDestroy() {
        if (dialog != null && dialog.isShowing()) {
            dialog.setOnDismissListener(null);
            dialog.dismiss();
        }
        super.onDestroy();
    }

    private String selectedCurrency() {
        JSONObject snapshot = BaytnaWidgetRuntime.snapshot(this);
        JSONObject sections = snapshot == null ? null : snapshot.optJSONObject("sections");
        JSONObject finance = sections == null ? null : sections.optJSONObject("finance");
        String code = finance == null ? "" : finance.optString("currency");
        return code.matches("[A-Z]{3}") ? code : "";
    }

    private boolean deviceLocked() {
        KeyguardManager manager = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
        return manager != null && manager.isDeviceLocked();
    }

    private static String normalizeAmount(String value) {
        StringBuilder normalized = new StringBuilder();
        for (int index = 0; index < value.length(); index++) {
            char character = value.charAt(index);
            int digit = Character.digit(character, 10);
            if (digit >= 0) normalized.append((char) ('0' + digit));
            else if (character == '.' || character == ',' || character == '٫') normalized.append('.');
            else return null;
        }
        String number = normalized.toString();
        if (!number.matches("(?=\\d|\\.\\d)\\d{0,12}(?:\\.\\d{1,3})?")) return null;
        BigDecimal valueAsNumber = new BigDecimal(number);
        return valueAsNumber.signum() > 0 ? valueAsNumber.stripTrailingZeros().toPlainString() : null;
    }

    private static String value(EditText field) {
        return field.getText().toString().trim();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
