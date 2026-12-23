package app.baytna.life;

public final class BankMessageTest {
    private static final long RECEIVED = 1_795_228_800_000L;
    private static int checks;

    private static BankMessage check(String body, String type, String direction, Long amount) {
        BankMessage actual = BankMessage.parse(body, RECEIVED);
        if (actual == null || !type.equals(actual.type) || !direction.equals(actual.direction)
                || (amount == null ? actual.amount != null : !amount.equals(actual.amount))) {
            throw new AssertionError("Unexpected parsing in fixture " + (checks + 1));
        }
        checks++;
        return actual;
    }

    private static void reject(String body) {
        expect(BankMessage.parse(body, RECEIVED) == null);
    }

    private static void expect(boolean condition) {
        if (!condition) throw new AssertionError("Unexpected result in fixture " + (checks + 1));
        checks++;
    }

    public static void main(String[] ignored) {
        BankMessage store = check("شراء نقاط البيع\nبطاقة: **1234\nالمبلغ ٢٢٤٫٤٨ SAR\nرصيد ٥٠٠ ريال\nلدى Test shop\n"
            + "رقم المرجع: ABC-12345\n2026-11-21 13:35:11", "purchase", "out", 22448L);
        expect(store.card.equals("1234") && store.merchant.equals("Test shop") && store.reference.equals("ABC-12345"));
        expect(store.date.equals("2026-11-21") && store.time.equals("13:35") && store.explicitTime % 60_000 == 11_000);
        check("إشعار بطاقة\nشراء إنترنت\nمبلغ: 21.99 SAR\nرسوم وضريبة: 0.51 SAR\nاجمالي المبلغ المستحق: 22.50 SAR\n"
            + "رصيد 99 ريال", "purchase", "out", 2250L);
        check("شراء PoS\nمن1234;مدى Pay\nبـ32SR\nمن متجر\n12/11/26 19:23", "purchase", "out", 3200L);
        check("حوالة محلية واردة بـSR 50\nمن: شخص تجريبي\n26/11/21 16:47", "income", "in", 5000L);
        check("حوالة داخلية صادرة\nبـ:54ر.س\nإلى: شخص تجريبي\n12/11/26 13:23", "transfer", "out", 5400L);
        check("تحويل إلى حساب جاري\nبطاقة 1234\nمبلغ 300 SAR\nرصيد 900 SAR", "transfer", "", 30000L);
        check("تم إضافة 0.45 ريال إجمالي الاسترداد النقدي", "refund", "in", 45L);
        check("تم رفض العملية: الرصيد غير كافٍ.\nالعملية: شراء\nالمبلغ: SAR 249.99", "declined", "", 24999L);
        check("شراء إنترنت\nبطاقة 1234\nمبلغ: 23.45 USD\nرصيد: 900 SAR", "review", "out", null);
        check("Purchase pending SAR 1,234.56", "review", "out", 123456L);
        check("Purchase SAR 23.45", "purchase", "out", 2345L);
        reject("OTP 1234 Purchase SAR 23.45");
        reject("شراء انترنت\nمبلغ 23.45 SAR\nرَمْز 1234");
        reject("Purchase SAR 23.45\nYour one-time password is 1234.");
        reject("شراء 10 ريال\nلا تشارك الكود");
        reject("الرصيد المتاح 99 ريال");
        reject("Congrats! Welcome to our service");
        reject("شراء إنترنت\nمبلغ 2.144 SAR");
        reject("شراء إنترنت\nمبلغ 2.144 USD\nرصيد: 99 SAR");
        expect(BankMessage.senderKey("  TEST bank  ").equals("test bank"));
        expect(BankMessage.senderKey("bank%alias").isEmpty());
        expect(BankMessage.senderKey("٥٥٥٠١٠١").equals("5550101"));
        expect(BankMessage.bankForPackage("sa.com.stcbank").equals("stc"));
        expect(BankMessage.bankForPackage("sa.com.barraq").equals("barq"));
        expect(BankMessage.bankForPackage("com.alrajhiretailapp").equals("rajhi"));
        expect(BankMessage.bankForPackage("com.alrajhiretailapp.preview") == null);
        System.out.println("Passed " + checks + " synthetic bank message checks.");
    }
}
