package app.baytna.life;

import java.util.Collections;
import java.util.HashSet;
import java.util.Set;

/** The active work window ends at the earlier of the wall-clock deadline and its elapsed equivalent. */
final class FocusBlockingWindow {
    private static final long DAY_MS = 24 * 60 * 60_000L;
    private static final long MAX_SESSION_MS = 2 * DAY_MS;
    private final Set<String> packages;
    private final long until;
    private final long elapsedUntil;
    private final long elapsedStart;
    private final long work;
    private final long cycle;

    private FocusBlockingWindow(Set<String> packages, long until, long startsAt, long work, long rest, long now, long elapsed) {
        this.packages = Collections.unmodifiableSet(new HashSet<>(packages));
        this.until = until;
        elapsedUntil = elapsed + (until - now);
        elapsedStart = elapsed + (startsAt - now);
        this.work = work;
        cycle = work + rest;
    }

    static FocusBlockingWindow create(Set<String> packages, long until, long startsAt, long work, long rest,
                                      long now, long elapsed) {
        if (until <= now || until > now + MAX_SESSION_MS ||
            startsAt < now - MAX_SESSION_MS || startsAt >= until || work < 0 || work > DAY_MS || rest < 0 || rest > DAY_MS ||
            work == 0 && rest != 0) return null;
        return new FocusBlockingWindow(packages, until, startsAt, work, rest, now, elapsed);
    }

    boolean watches(String packageName) {
        return packages.contains(packageName);
    }

    boolean isWork(long now, long elapsed) {
        if (remaining(now, elapsed) <= 0 || elapsed < elapsedStart) return false;
        return cycle == 0 || (elapsed - elapsedStart) % cycle < work;
    }

    long nextTransition(long now, long elapsed) {
        long remaining = remaining(now, elapsed);
        if (remaining <= 0) return 0;
        if (elapsed < elapsedStart) return Math.min(remaining, elapsedStart - elapsed);
        if (cycle == work) return remaining;
        long phase = (elapsed - elapsedStart) % cycle;
        return Math.min(remaining, (phase < work ? work : cycle) - phase);
    }

    private long remaining(long now, long elapsed) {
        return Math.min(until - now, elapsedUntil - elapsed);
    }
}
