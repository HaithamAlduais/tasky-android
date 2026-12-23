package app.baytna.life;

public final class SyncOriginTest {
    private static int checks;

    private static void expect(boolean condition) {
        if (!condition) throw new AssertionError("Unexpected result in check " + (checks + 1));
        checks++;
    }

    public static void main(String[] ignored) {
        String paired = SyncOrigin.normalize("https://Desktop-TR889CR.tail92da7c.ts.net:8444/");
        expect("https://desktop-tr889cr.tail92da7c.ts.net:8444".equals(paired));
        expect("https://pc.tail1.ts.net".equals(SyncOrigin.normalize("https://pc.tail1.ts.net:443")));
        expect(SyncOrigin.normalize("http://pc.tail1.ts.net:8444") == null);
        expect(SyncOrigin.normalize("https://ts.net") == null);
        expect(SyncOrigin.normalize("https://evil.example.com") == null);
        expect(SyncOrigin.normalize("https://pc.ts.net.evil.com") == null);
        expect(SyncOrigin.normalize("https://user@pc.tail1.ts.net") == null);
        expect(SyncOrigin.normalize("https://pc.tail1.ts.net/sync") == null);
        expect(SyncOrigin.normalize("https://pc.tail1.ts.net/?x=1") == null);
        expect(SyncOrigin.normalize("") == null && SyncOrigin.normalize(null) == null);

        expect(SyncOrigin.allows(paired, "https", "desktop-tr889cr.tail92da7c.ts.net", 8444, null));
        expect(!SyncOrigin.allows(paired, "https", "desktop-tr889cr.tail92da7c.ts.net", -1, null));
        expect(!SyncOrigin.allows(paired, "https", "desktop-tr889cr.tail92da7c.ts.net", 8443, null));
        expect(!SyncOrigin.allows(paired, "https", "other.tail92da7c.ts.net", 8444, null));
        expect(!SyncOrigin.allows(paired, "http", "desktop-tr889cr.tail92da7c.ts.net", 8444, null));
        expect(!SyncOrigin.allows(paired, "https", "desktop-tr889cr.tail92da7c.ts.net", 8444, "user"));
        expect(!SyncOrigin.allows(null, "https", "desktop-tr889cr.tail92da7c.ts.net", 8444, null));
        System.out.println("SyncOrigin checks passed: " + checks);
    }
}
