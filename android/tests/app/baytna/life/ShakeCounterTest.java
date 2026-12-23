package app.baytna.life;

/** Run with javac and java alongside ShakeCounter.java. */
public final class ShakeCounterTest {
    private static final long MS = 1_000_000L;

    public static void main(String[] args) {
        countsThirtyCompleteCycles();
        countsHeldPeaksOnlyOnce();
        ignoresTiltAndTransportNoise();
        ignoresIncompleteAndImplausiblyFastPairs();
        System.out.println("Passed 4 shake counter tests");
    }

    private static void countsHeldPeaksOnlyOnce() {
        ShakeCounter counter = new ShakeCounter();
        long at = 0;
        counter.sample(at, 0, 0, 9.81f);
        for (int shake = 1; shake <= ShakeCounter.REQUIRED; shake++) {
            for (int i = 0; i < 8; i++) counter.sample(at += 20 * MS, 22, 0, 9.81f);
            check(counter.count() == shake - 1, "A held return peak cannot seed a new shake");
            for (int i = 0; i < 8; i++) counter.sample(at += 20 * MS, -22, 0, 9.81f);
            check(counter.count() == shake, "Only the fresh outward and return pair counts");
        }
    }

    private static void countsThirtyCompleteCycles() {
        ShakeCounter counter = new ShakeCounter();
        long at = 0;
        counter.sample(at, 0, 0, 9.81f);
        for (int shake = 1; shake <= 30; shake++) {
            for (int i = 0; i < 6; i++) {
                counter.sample(at += 20 * MS, 0, 0, 9.81f);
            }
            check(!counter.sample(at += 20 * MS, 22, 0, 9.81f), "First peak is not a shake");
            for (int i = 0; i < 6; i++) {
                counter.sample(at += 20 * MS, 0, 0, 9.81f);
            }
            check(counter.sample(at += 20 * MS, -22, 0, 9.81f), "Opposing second peak counts");
            check(counter.count() == shake, "Recorded shakes must match completed pairs");
        }
        check(counter.count() == ShakeCounter.REQUIRED, "Required threshold is exactly 30");
        check(!counter.sample(at + 200 * MS, 30, 0, 9.81f), "Completed episode cannot record more");
    }

    private static void ignoresTiltAndTransportNoise() {
        ShakeCounter counter = new ShakeCounter();
        for (int i = 0; i < 400; i++) {
            double angle = i * Math.PI / 400;
            float x = (float) Math.sin(angle) * 9.81f;
            float z = (float) Math.cos(angle) * 9.81f;
            counter.sample(i * 20 * MS, x + (i % 2 == 0 ? 3 : -3), 0, z);
        }
        check(counter.count() == 0, "Slow rotation, gravity and light bumps must not count");
    }

    private static void ignoresIncompleteAndImplausiblyFastPairs() {
        ShakeCounter counter = new ShakeCounter();
        counter.sample(0, 0, 0, 9.81f);
        counter.sample(20 * MS, 24, 0, 9.81f);
        counter.sample(40 * MS, -24, 0, 9.81f);
        counter.sample(200 * MS, 0, 24, 9.81f);
        counter.sample(400 * MS, 24, 0, 9.81f);
        counter.sample(1_000 * MS, 0, 0, 9.81f);
        counter.sample(1_020 * MS, -24, 0, 9.81f);
        counter.sample(1_020 * MS, 24, 0, 9.81f);
        counter.sample(1_300 * MS, Float.NaN, 0, 0);
        check(counter.count() == 0, "Single impulses, orthogonal peaks, stale and bad samples must not count");
    }

    private static void check(boolean value, String message) {
        if (!value) throw new AssertionError(message);
    }
}
