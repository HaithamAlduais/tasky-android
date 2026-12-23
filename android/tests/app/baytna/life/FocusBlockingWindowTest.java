package app.baytna.life;

import java.util.Collections;
import java.util.Set;

public final class FocusBlockingWindowTest {
    public static void main(String[] args) {
        long now = 1_796_000_000_000L;
        long elapsed = 100_000L;
        Set<String> apps = Collections.singleton("test.distraction");
        FocusBlockingWindow plain = FocusBlockingWindow.create(apps, now + 15_000L, now, 0, 0, now, elapsed);
        check(plain.watches("test.distraction") && !plain.watches("test.allowed"), "only selected apps");
        check(plain.isWork(now, elapsed) && plain.nextTransition(now, elapsed) == 15_000L, "continuous focus");
        check(!plain.isWork(now + 15_000L, elapsed + 15_000L), "expired on the deadline");
        check(!plain.isWork(now - 20_000L, elapsed + 15_000L), "backward clock change cannot prolong blocking");
        check(!plain.isWork(now + 15_000L, elapsed + 1_000L), "forward clock change fails open");
        FocusBlockingWindow everyoneAllowed = FocusBlockingWindow.create(Collections.emptySet(), now + 1_000L, now, 0, 0, now, elapsed);
        check(everyoneAllowed != null && !everyoneAllowed.watches("test.distraction"), "allowing every app is valid without blocking");
        check(FocusBlockingWindow.create(apps, now, now, 0, 0, now, elapsed) == null, "do not arm an expired session");
        check(FocusBlockingWindow.create(apps, now + 29 * 60 * 60_000L, now, 50 * 60_000L, 10 * 60_000L, now, elapsed) != null,
            "accept a long session including Pomodoro breaks");
        check(FocusBlockingWindow.create(apps, now + 48 * 60 * 60_000L + 1, now, 0, 0, now, elapsed) == null,
            "reject windows longer than two days");

        FocusBlockingWindow cycles = FocusBlockingWindow.create(apps, now + 27_000L, now - 5_000L, 5_000L, 10_000L, now, elapsed);
        check(!cycles.isWork(now, elapsed), "first check is on a break");
        check(cycles.nextTransition(now, elapsed) == 10_000L, "native timer waits for work to resume");
        check(cycles.isWork(now + 10_000L, elapsed + 10_000L), "work starts at boundary");
        check(!cycles.isWork(now + 15_000L, elapsed + 15_000L), "next break begins precisely");
        check(cycles.isWork(now + 26_000L, elapsed + 26_000L), "next work resumes");
        check(cycles.nextTransition(now + 26_000L, elapsed + 26_000L) == 1_000L, "session ends during a work interval");
        check(!cycles.isWork(now + 27_000L, elapsed + 27_000L), "no late blocking after session");
        FocusBlockingWindow scheduled = FocusBlockingWindow.create(apps, now + 4_000L, now + 2_000L, 1_000L, 1_000L, now, elapsed);
        check(!scheduled.isWork(now, elapsed) && scheduled.nextTransition(now, elapsed) == 2_000L, "future work stays open");
        check(scheduled.isWork(now + 2_000L, elapsed + 2_000L), "future work starts at the correct boundary");
        System.out.println("Passed focus blocker clock and phase tests");
    }

    private static void check(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }
}
