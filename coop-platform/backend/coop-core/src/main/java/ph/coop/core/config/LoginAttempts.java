package ph.coop.core.config;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Component;

/**
 * Counts wrong passwords for each username. {@link #maxFailures()} wrong passwords within the lock time lock the account for that time (both are policies,
 * Settings > System > Policies); a right password
 * (or an administrator) clears it. Kept in memory, so a restart of the app clears every lock; each lock is written to the audit log by the caller. The key is
 * the typed name in lower case, and unknown names are counted too, so a lock does not reveal which names exist.
 */
@Component
public class LoginAttempts {

    /** Wrong passwords that lock an account. */
    public static int maxFailures() {
        return ph.coop.core.config.Policies.numberNow(ph.coop.core.config.Policies.MAX_FAILED_SIGN_INS);
    }

    /** The sign-in screen counts the tries left only once this many are left; before that it just says the password is wrong. */
    public static final int SHOW_COUNT_FROM = 5;

    /** How long wrong passwords are counted, and how long a lock lasts. */
    public static Duration lockTime() {
        return Duration.ofMinutes(ph.coop.core.config.Policies.numberNow(ph.coop.core.config.Policies.LOCK_MINUTES));
    }

    private final Clock clock;
    private final Map<String, Deque<Instant>> failures = new ConcurrentHashMap<>();
    private final Map<String, Instant> lockedUntil = new ConcurrentHashMap<>();

    public LoginAttempts(Clock clock) {
        this.clock = clock;
    }

    private static String key(String username) {
        return username == null ? "" : username.trim().toLowerCase();
    }

    /** Records a wrong password. Returns true when this one locked the account. */
    public boolean failed(String username) {
        String k = key(username);
        Instant now = clock.instant();
        if (isLocked(k)) return false;
        Deque<Instant> q = failures.computeIfAbsent(k, (x) -> new ArrayDeque<>());
        synchronized (q) {
            q.addLast(now);
            Duration lock = lockTime();
            while (!q.isEmpty() && q.peekFirst().isBefore(now.minus(lock))) q.pollFirst();
            if (q.size() >= maxFailures()) {
                q.clear();
                lockedUntil.put(k, now.plus(lock));
                return true;
            }
        }
        return false;
    }

    /** Wrong passwords left before the lock, counting those in the window; the full allowance for a name with none. */
    public int remaining(String username) {
        Deque<Instant> q = failures.get(key(username));
        int max = maxFailures();
        if (q == null) return max;
        Instant cutoff = clock.instant().minus(lockTime());
        synchronized (q) {
            long recent = q.stream().filter((t) -> !t.isBefore(cutoff)).count();
            return (int) Math.max(0, max - recent);
        }
    }

    /** A right password: forget the wrong ones. Does not lift a lock that is already on (that needs the lock to run out or an administrator). */
    public void succeeded(String username) {
        failures.remove(key(username));
    }

    public boolean isLocked(String username) {
        String k = key(username);
        Instant until = lockedUntil.get(k);
        if (until == null) return false;
        if (until.isAfter(clock.instant())) return true;
        lockedUntil.remove(k);
        return false;
    }

    /** Seconds left on the lock, 0 when none. */
    public long secondsLeft(String username) {
        Instant until = lockedUntil.get(key(username));
        if (until == null) return 0;
        return Math.max(0, Duration.between(clock.instant(), until).getSeconds());
    }

    /** An administrator lifts the lock. Returns true when there was one. */
    public boolean unlock(String username) {
        String k = key(username);
        failures.remove(k);
        return lockedUntil.remove(k) != null;
    }

    /** Who is locked now and for how many seconds, by name. */
    public Map<String, Long> locked() {
        Map<String, Long> out = new TreeMap<>();
        for (String k : lockedUntil.keySet()) if (isLocked(k)) out.put(k, secondsLeft(k));
        return out;
    }
}
