package app.baytna.life;

/** Counts one shake for each pair of strong, opposed acceleration peaks. */
final class ShakeCounter {
    static final int REQUIRED = 30;
    private static final float MIN_PEAK = 11.5f;
    private static final float RELEASE = 5.0f;
    private static final float MAX_OPPOSITE_DOT = -0.65f;
    private static final long MIN_PEAK_GAP_NS = 90_000_000L;
    private static final long MAX_PEAK_GAP_NS = 850_000_000L;
    private static final float GRAVITY_TIME_SECONDS = 0.28f;

    private long lastSample = -1;
    private long firstPeak = -1;
    private float gravityX, gravityY, gravityZ;
    private float peakX, peakY, peakZ;
    private boolean leavingConsumedPeak;
    private float consumedX, consumedY, consumedZ;
    private int count;

    int count() { return count; }

    boolean sample(long ns, float x, float y, float z) {
        if (count >= REQUIRED || ns < 0 || ns <= lastSample ||
                !Float.isFinite(x) || !Float.isFinite(y) || !Float.isFinite(z)) return false;
        if (lastSample < 0 || ns - lastSample > MAX_PEAK_GAP_NS) {
            gravityX = x; gravityY = y; gravityZ = z;
            firstPeak = -1;
            leavingConsumedPeak = false;
            lastSample = ns;
            return false;
        }
        float seconds = (ns - lastSample) / 1_000_000_000f;
        float weight = seconds / (GRAVITY_TIME_SECONDS + seconds);
        gravityX += (x - gravityX) * weight;
        gravityY += (y - gravityY) * weight;
        gravityZ += (z - gravityZ) * weight;
        lastSample = ns;
        float dx = x - gravityX, dy = y - gravityY, dz = z - gravityZ;
        float magnitude = (float) Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (magnitude < RELEASE) leavingConsumedPeak = false;
        if (magnitude < MIN_PEAK) return false;
        float nx = dx / magnitude, ny = dy / magnitude, nz = dz / magnitude;
        // Sampling a held return stroke again must not count it as the start of a new shake.
        if (leavingConsumedPeak && nx * consumedX + ny * consumedY + nz * consumedZ > MAX_OPPOSITE_DOT) return false;
        leavingConsumedPeak = false;
        if (firstPeak < 0 || ns - firstPeak > MAX_PEAK_GAP_NS) {
            firstPeak = ns;
            peakX = nx; peakY = ny; peakZ = nz;
            return false;
        }
        if (ns - firstPeak < MIN_PEAK_GAP_NS ||
                nx * peakX + ny * peakY + nz * peakZ > MAX_OPPOSITE_DOT) return false;
        firstPeak = -1;
        leavingConsumedPeak = true;
        consumedX = nx; consumedY = ny; consumedZ = nz;
        count++;
        return true;
    }
}
