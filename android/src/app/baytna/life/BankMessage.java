package app.baytna.life;

import java.math.BigDecimal;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class BankMessage {
    static final String[] BANKS = {"stc", "barq", "rajhi"};
    static final int MAX_LENGTH = 10_000;
    private static final TimeZone RIYADH = TimeZone.getTimeZone("Asia/Riyadh");
    private static final String SAR = "(?:SAR|SR|ر\\.?\\s*س\\.?|ريال(?:\\s+سعودي)?)";
    private static final String NUMBER = "([0-9]{1,12}(?:,[0-9]{3})*(?:\\.[0-9]{1,2})?)";
    private static final Pattern MONEY = pattern("(?:(?<![A-Za-z])" + SAR + "\\s*" + NUMBER
        + "|(?<![0-9,.])" + NUMBER + "\\s*" + SAR + ")(?![A-Za-z0-9,.])");
    private static final Pattern OTP = pattern("رمز|تحقق|كود|لا\\s+تشارك|كلمة\\s+(?:المرور|السر)|الرقم\\s+السري|"
        + "\\botp\\b|verification|one[ -]time|passcode|password|security\\s+code|\\b2fa\\b");
    private static final Pattern ARABIC_MARKS = Pattern.compile("[\\u0610-\\u061A\\u064B-\\u065F\\u0670]");
    private static final Pattern DECLINED = pattern("مرفوض|تم\\s+رفض|غير\\s+كاف|لم\\s+تنجح|فشلت|ألغيت|إلغاء|declined|insufficient|cancelled|canceled|failed");
    private static final Pattern PURCHASE = pattern("شراء|purchase|\\bpos\\b|دفع\\s+عبر\\s+ال[اإ]نترنت"
        + "|سحب\\s+(?:نقد[ىي]|من\\s+(?:الصراف|أجهزة\\s+الصراف))|\\b(?:cash|ATM)\\s+withdrawal\\b");
    private static final Pattern REFUND = pattern("استرداد|استرجاع|عكس\\s+(?:ال)?عملية|cashback|refund");
    private static final Pattern INCOMING = pattern("(?:حوالة|تحويل)\\s+(?:[\\p{L}]+\\s+){0,3}(?:واردة|وارد)|incoming\\s+transfer|transfer\\s+received"
        + "|[إا]يداع\\s+(?:(?:ال)?راتب(?:ك|كم)?|مبلغ)|راتب\\s+(?:مودع|مضاف)"
        + "|\\bsalary\\s+(?:deposit|payment|credit(?:ed)?)\\b|\\b(?:amount|funds)\\s+credited\\b"
        + "|\\bcredited\\s+to\\s+your\\s+account\\b");
    private static final Pattern OUTGOING = pattern("(?:حوالة|تحويل)\\s+(?:[\\p{L}]+\\s+){0,3}(?:صادرة|صادر)|outgoing\\s+transfer|transfer\\s+sent");
    private static final Pattern TRANSFER = pattern("تحويل|حوالة|[اإ]ضافة\\s+أموال|سداد|top[ -]?up|transfer");
    private static final Pattern PENDING = pattern("قيد\\s+المعالجة|معلّ?قة|pending|authorization\\s+hold");
    private static final Pattern AMOUNT = pattern("^(?:(?:ال)?مبلغ(?:\\s+العملية)?|amount\\b|مدى\\s*(?=[0-9])|ب[ـ\\s]*:?(?=\\s*(?:" + SAR + "|[0-9])))");
    private static final Pattern TOTAL = pattern("^(?:[اإ]جمالي|المبلغ\\s+المستحق|total\\b)");
    private static final Pattern MERCHANT = pattern("^(?:لدى|ل[ـ]+|merchant\\b|at\\s+|[اإ]لى\\s*:|من\\s*[:：]?\\s*(?=\\p{L}))\\s*[:：]?\\s*(.+)$");
    private static final Pattern CARD = pattern("(?:بطاقة\\s*(?:فيزا|مدى)?\\s*[:：]?\\s*|عبر\\s*[:：]?\\s*|من\\s*[:：]?\\s*)\\*{0,4}\\s*([0-9]{4})(?![0-9])");
    private static final Pattern REFERENCE = pattern("(?m)^(?:رقم\\s+(?:المرجع|مرجع\\s+العملية|العملية)|(?:transaction|transfer)\\s+(?:id|reference)|reference(?:\\s+number)?)\\s*[:#：]?\\s*([A-Za-z0-9][A-Za-z0-9-]{4,79})\\s*$");
    private static final Pattern DATE = pattern("(?<!\\d)(\\d{1,4})([-/])(\\d{1,2})\\2(\\d{1,4})\\s+(\\d{1,2}):(\\d{2})(?::(\\d{2}))?(?!\\d)");
    private static final Pattern ALIAS = pattern("[\\p{L}\\p{N}+._ -]{1,40}");

    final String type;
    final String direction;
    final Long amount;
    final String merchant;
    final String card;
    final String reference;
    final String date;
    final String time;
    final Long explicitTime;

    private BankMessage(String type, String direction, Long amount, String merchant, String card,
            String reference, Long explicitTime, long receivedAt) {
        this.type = type;
        this.direction = direction;
        this.amount = amount;
        this.merchant = merchant;
        this.card = card;
        this.reference = reference;
        this.explicitTime = explicitTime;
        long occurredAt = explicitTime == null ? receivedAt : explicitTime;
        date = format(occurredAt, "yyyy-MM-dd");
        time = format(occurredAt, "HH:mm");
    }

    static String bankForPackage(String sourcePackage) {
        if ("sa.com.stcbank".equals(sourcePackage)) return "stc";
        if ("sa.com.barraq".equals(sourcePackage)) return "barq";
        if ("com.alrajhiretailapp".equals(sourcePackage)) return "rajhi";
        return null;
    }

    static String clean(String raw) {
        StringBuilder result = new StringBuilder(raw.length());
        for (int i = 0; i < raw.length(); i++) {
            char value = raw.charAt(i);
            if (value >= '٠' && value <= '٩') value = (char) ('0' + value - '٠');
            else if (value >= '۰' && value <= '۹') value = (char) ('0' + value - '۰');
            else if (value == '٫') value = '.';
            else if (value == '٬') value = ',';
            else if (value == '\u00a0' || value == '\u202f') value = ' ';
            else if (Character.getType(value) == Character.FORMAT) continue;
            result.append(value);
        }
        return result.toString();
    }

    static String senderKey(String candidate) {
        String clean = clean(candidate).trim().toLowerCase(Locale.ROOT);
        return ALIAS.matcher(clean).matches() ? clean : "";
    }

    static boolean containsOtp(String raw) {
        return matches(OTP, ARABIC_MARKS.matcher(clean(raw)).replaceAll(""));
    }

    static BankMessage parse(String raw, long receivedAt) {
        if (raw == null || raw.length() > MAX_LENGTH || receivedAt <= 0) return null;
        String clean = clean(raw);
        if (matches(OTP, ARABIC_MARKS.matcher(clean).replaceAll(""))) return null;
        String[] lines = clean.trim().split("\\s*\\r?\\n\\s*");
        String header = lines[0] + (lines.length > 1 ? "\n" + lines[1] : "");
        String type;
        String direction;
        Pattern heading;
        if (matches(DECLINED, header)) {
            type = "declined"; direction = ""; heading = DECLINED;
        } else if (matches(REFUND, header)) {
            type = "refund"; direction = "in"; heading = REFUND;
        } else if (matches(INCOMING, header)) {
            type = "income"; direction = "in"; heading = INCOMING;
        } else if (matches(TRANSFER, header)) {
            type = "transfer"; direction = matches(OUTGOING, header) ? "out" : ""; heading = TRANSFER;
        } else if (matches(PURCHASE, header)) {
            type = matches(PENDING, header) ? "review" : "purchase";
            direction = "out"; heading = PURCHASE;
        } else return null;

        Long amount = null;
        Long total = null;
        String merchant = "";
        for (String line : lines) {
            if (amount == null && matches(AMOUNT, line)) amount = money(line);
            if (total == null && matches(TOTAL, line)) total = money(line);
            if (merchant.isEmpty()) merchant = group(MERCHANT, line, 100);
        }
        for (int index = 0; index < Math.min(2, lines.length) && amount == null; index++) {
            String line = lines[index];
            if (matches(heading, line) || (!direction.isEmpty() && MONEY.matcher(line).matches())) amount = money(line);
        }
        if ((type.equals("purchase") || type.equals("review")) && total != null) amount = total;
        Long timestamp = timestamp(clean, receivedAt);
        String card = group(CARD, clean, 4);
        String reference = group(REFERENCE, clean, 80);
        if (amount == null && card.isEmpty() && timestamp == null && reference.isEmpty()) return null;
        if (amount == null && type.equals("purchase")) type = "review";
        return new BankMessage(type, direction, amount, merchant, card, reference, timestamp, receivedAt);
    }

    private static Long money(String line) {
        Matcher match = MONEY.matcher(line);
        if (!match.find()) return null;
        String number = match.group(1) == null ? match.group(2) : match.group(1);
        try {
            long minor = new BigDecimal(number.replace(",", "")).movePointRight(2).longValueExact();
            return minor > 0 && minor <= 999_999_999_999L ? minor : null;
        } catch (ArithmeticException ignored) {
            return null;
        }
    }

    private static Long timestamp(String message, long receivedAt) {
        Matcher match = DATE.matcher(message);
        if (!match.find()) return null;
        String first = match.group(1);
        String last = match.group(4);
        int month = Integer.parseInt(match.group(3));
        int hours = Integer.parseInt(match.group(5));
        int minutes = Integer.parseInt(match.group(6));
        int seconds = match.group(7) == null ? 0 : Integer.parseInt(match.group(7));
        if (first.length() == 4) return timestamp(first, last, month, hours, minutes, seconds);
        if (last.length() == 4) return timestamp(last, first, month, hours, minutes, seconds);
        Long dayFirst = timestamp(last, first, month, hours, minutes, seconds);
        Long yearFirst = timestamp(first, last, month, hours, minutes, seconds);
        if (dayFirst == null) return yearFirst;
        if (yearFirst == null) return dayFirst;
        return Math.abs(dayFirst - receivedAt) <= Math.abs(yearFirst - receivedAt) ? dayFirst : yearFirst;
    }

    private static Long timestamp(String rawYear, String rawDay, int month, int hours, int minutes, int seconds) {
        int year = Integer.parseInt(rawYear);
        if (year < 100) year += 2000;
        if (year < 2000 || year > 2099) return null;
        Calendar value = Calendar.getInstance(RIYADH);
        value.clear();
        value.setLenient(false);
        value.set(year, month - 1, Integer.parseInt(rawDay), hours, minutes, seconds);
        try {
            return value.getTimeInMillis();
        } catch (IllegalArgumentException invalid) {
            return null;
        }
    }

    private static String format(long at, String format) {
        SimpleDateFormat formatter = new SimpleDateFormat(format, Locale.ROOT);
        formatter.setTimeZone(RIYADH);
        return formatter.format(new Date(at));
    }

    private static Pattern pattern(String source) {
        return Pattern.compile(source, Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    }

    private static boolean matches(Pattern pattern, String value) {
        return pattern.matcher(value).find();
    }

    private static String group(Pattern pattern, String value, int limit) {
        Matcher match = pattern.matcher(value);
        if (!match.find()) return "";
        String group = match.group(1).trim();
        return group.substring(0, Math.min(group.length(), limit));
    }
}
