package app.baytna.life;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;

import android.widget.ScrollView;
import android.widget.TextView;
import java.text.NumberFormat;
import java.util.Locale;

/** The system opens this view from the ongoing alarm notification. */
public final class TaskAlarmActivity extends Activity {
    private static final int BACKGROUND = Color.rgb(21, 31, 25);
    private static final int SURFACE = Color.rgb(28, 41, 33);
    private static final int TEXT = Color.rgb(239, 247, 239);
    private static final int SECONDARY = Color.rgb(188, 207, 194);
    private static final int ACCENT = Color.rgb(159, 221, 183);
    private static final int OUTLINE = Color.rgb(59, 79, 67);
    private final NumberFormat numbers = NumberFormat.getIntegerInstance(new Locale("ar", "SA"));
    private final Runnable refresh = this::refresh;
    private Typeface regular;
    private Typeface bold;
    private TextView title;
    private TextView details;
    private final Runnable countdown = new Runnable() {
        @Override public void run() {
            TaskAlarmService.Display alarm = TaskAlarmService.active();
            if (alarm == null || !alarm.armed) return;
            long left = Math.max(0L,alarm.silentUntil-android.os.SystemClock.elapsedRealtime());
            details.setText("عودة الرنين خلال " + numbers.format((left+999L)/1000L) + " ث");
            if (left>0) details.postDelayed(this,250L);
        }
    };

    private TextView hint;
    private Button start;

    private LinearLayout puzzlePanel;
    private String renderedWord;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
            | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().getDecorView().setSystemUiVisibility(0);
        getWindow().setStatusBarColor(BACKGROUND);
        getWindow().setNavigationBarColor(BACKGROUND);
        setVolumeControlStream(android.media.AudioManager.STREAM_ALARM);
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        regular = loadFont("Regular", Typeface.DEFAULT);
        bold = loadFont("Bold", Typeface.DEFAULT_BOLD);

        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(BACKGROUND);
        scroll.setFillViewport(true);
        scroll.setOverScrollMode(View.OVER_SCROLL_IF_CONTENT_SCROLLS);
        scroll.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets safe = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            }
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        FrameLayout viewport = new FrameLayout(this);
        viewport.setPadding(dp(20), dp(20), dp(20), dp(20));
        scroll.addView(viewport, new ScrollView.LayoutParams(-1, -2));

        LinearLayout content = new LinearLayout(this) {
            @Override protected void onMeasure(int widthSpec, int heightSpec) {
                int width = Math.min(dp(432), MeasureSpec.getSize(widthSpec));
                super.onMeasure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), heightSpec);
            }
        };
        content.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(dp(22), dp(20), dp(22), dp(22));
        content.setBackground(shape(SURFACE, 24, OUTLINE));
        viewport.addView(content, new FrameLayout.LayoutParams(-1, -2, Gravity.CENTER));

        TextView label = line(14, ACCENT, true);
        label.setText("أذان المدينة");
        content.addView(label, params(12));
        title = line(29, TEXT, true);
        if (Build.VERSION.SDK_INT >= 28) title.setAccessibilityHeading(true);
        content.addView(title, params(4));
        details = line(15, SECONDARY, false);
        content.addView(details, params(18));

        View divider = new View(this);
        divider.setBackgroundColor(OUTLINE);
        LinearLayout.LayoutParams dividerLayout = new LinearLayout.LayoutParams(-1, dp(1));
        dividerLayout.bottomMargin = dp(14);
        content.addView(divider, dividerLayout);
        hint = line(15, SECONDARY, false);
        content.addView(hint, params(12));

        start = new Button(this);
        start.setText("ابدأ");
        start.setAllCaps(false);
        start.setTextColor(BACKGROUND);
        start.setTextSize(18);
        start.setTypeface(bold);
        start.setMinHeight(dp(52));
        start.setPadding(dp(16), dp(9), dp(16), dp(9));
        start.setBackground(new RippleDrawable(ColorStateList.valueOf(Color.rgb(110, 174, 135)), shape(ACCENT, 14, 0), null));
        start.setOnClickListener(view -> TaskAlarmService.beginPuzzle());
        content.addView(start, params(0));
        puzzlePanel = new LinearLayout(this);
        puzzlePanel.setOrientation(LinearLayout.HORIZONTAL);
        puzzlePanel.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        content.addView(puzzlePanel, params(8));
        TaskAlarmService.Display shown = TaskAlarmService.active();
        if (shown != null && shown.trial) {
            Button cancel = new Button(this);
            cancel.setText("إنهاء الاختبار");
            cancel.setBackgroundColor(SURFACE);
            cancel.setTextColor(SECONDARY);
            cancel.setOnClickListener(v -> TaskAlarmService.stopTest());
            content.addView(cancel, params(0));
        }
        setContentView(scroll);
        scroll.requestApplyInsets();
    }

    @Override protected void onStart() {
        super.onStart();
        TaskAlarmService.attachDisplay(refresh);
        refresh();
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) refresh();
    }

    @Override protected void onStop() {
        details.removeCallbacks(countdown);
        TaskAlarmService.detachDisplay(refresh);
        super.onStop();
    }

    private void refresh() {
        TaskAlarmService.Display alarm = TaskAlarmService.active();
        if (alarm == null) { finish(); return; }
        KeyguardManager keyguard = getSystemService(KeyguardManager.class);
        boolean canShow = alarm.publicTitle || keyguard == null || !keyguard.isKeyguardLocked();
        title.setText(canShow ? alarm.title : "حان وقت الصلاة");
        details.removeCallbacks(countdown);
        if (alarm.armed) countdown.run();
        else details.setText(android.text.format.DateFormat.getTimeFormat(this).format(new java.util.Date(alarm.at)));
        start.setVisibility(alarm.armed ? View.GONE : View.VISIBLE);
        puzzlePanel.setVisibility(alarm.armed ? View.VISIBLE : View.GONE);
        if (!alarm.armed) {
            renderedWord = null;
            hint.setText("اضغط ابدأ لكتم الأذان ٣٠ ثانية وترتيب الحروف");
            return;
        }
        final String word = alarm.puzzle;
        if (word == null || word.equals(renderedWord)) return;
        renderedWord = word;
        hint.setText("رتّب الحروف لتكوين كلمة «" + word + "»");
        puzzlePanel.removeAllViews();
        final StringBuilder answer = new StringBuilder();
        java.util.List<String> letters = new java.util.ArrayList<>();
        for (int i=0; i<word.length(); i++) letters.add(word.substring(i,i+1));
        do { java.util.Collections.shuffle(letters); } while (word.equals(android.text.TextUtils.join("", letters)));
        for (String letter : letters) {
            Button tile = new Button(this);
            tile.setText(letter);
            tile.setTextSize(23);
            tile.setTextColor(TEXT);
            tile.setTypeface(bold);
            tile.setBackground(new RippleDrawable(ColorStateList.valueOf(OUTLINE),shape(BACKGROUND,12,OUTLINE),null));
            tile.setPadding(0,0,0,0);
            tile.setOnClickListener(v -> {
                if (word.startsWith(answer.toString()+letter)) {
                    answer.append(letter);
                    tile.setEnabled(false);tile.setAlpha(0.32f);
                    hint.setText(word+"  ·  "+answer.toString());
                    if (answer.length()==word.length()) TaskAlarmService.answer(answer.toString());
                } else hint.setText("حاول مرة أخرى · "+word+"  ·  "+answer.toString());
            });
            LinearLayout.LayoutParams cell=new LinearLayout.LayoutParams(0,dp(60),1);
            cell.setMargins(dp(3),0,dp(3),0);
            puzzlePanel.addView(tile,cell);
        }
    }

    private TextView line(int sp, int color, boolean emphasized) {
        TextView line = new TextView(this);
        line.setTextSize(sp);
        line.setTextColor(color);
        line.setTypeface(emphasized ? bold : regular);
        line.setGravity(Gravity.START);
        line.setTextDirection(View.TEXT_DIRECTION_FIRST_STRONG_RTL);
        return line;
    }

    private Typeface loadFont(String weight, Typeface fallback) {
        try { return Typeface.createFromAsset(getAssets(), "web/IBMPlexSansArabic-" + weight + ".ttf"); }
        catch (RuntimeException unavailable) { return fallback; }
    }

    private GradientDrawable shape(int color, int radius, int outline) {
        GradientDrawable background = new GradientDrawable();
        background.setColor(color);
        background.setCornerRadius(dp(radius));
        if (outline != 0) background.setStroke(dp(1), outline);
        return background;
    }

    private LinearLayout.LayoutParams params(int bottom) {
        LinearLayout.LayoutParams value = new LinearLayout.LayoutParams(-1, -2);
        value.bottomMargin = dp(bottom);
        return value;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
