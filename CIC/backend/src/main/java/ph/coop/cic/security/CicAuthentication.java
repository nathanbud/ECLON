package ph.coop.cic.security;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.AuthenticationProvider;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.DisabledException;
import org.springframework.security.authentication.LockedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.authentication.WebAuthenticationDetails;
import org.springframework.stereotype.Component;

/**
 * Checks the user name and password against {@code cic_user} on every request. The password is checked first, so a switched-off account is told so only to someone who
 * knows its password. After {@link #MAX_FAILURES} wrong passwords for a name from one address, that pair is refused for a while. While a temporary password has not been changed the person holds no role: they can only read who they are and change it.
 */
@Component
public class CicAuthentication implements AuthenticationProvider {

    static final int MAX_FAILURES = 10;
    private static final Duration PAUSE = Duration.ofMinutes(5);

    private record Failures(int count, Instant until) {}

    // shortcut: kept in memory, so a restart forgets them; move to the database if there is ever more than one server
    private final Map<String, Failures> failures = new ConcurrentHashMap<>();

    /** A hash to compare against when the user does not exist, so a wrong name takes as long as a wrong password. */
    private final String dummy;

    private final JdbcTemplate jdbc;
    private final PasswordEncoder encoder;

    CicAuthentication(JdbcTemplate jdbc, PasswordEncoder encoder) {
        this.jdbc = jdbc;
        this.encoder = encoder;
        this.dummy = encoder.encode("no such user, only for timing");
    }

    @Override
    public Authentication authenticate(Authentication a) {
        String name = a.getName() == null ? "" : a.getName().trim();
        String password = a.getCredentials() == null ? "" : a.getCredentials().toString();
        String key = name.toLowerCase(Locale.ROOT) + "|" + (a.getDetails() instanceof WebAuthenticationDetails d ? d.getRemoteAddress() : "");
        Failures f = failures.get(key);
        if (f != null && f.count() >= MAX_FAILURES && Instant.now().isBefore(f.until())) throw new LockedException("too many tries");
        List<Map<String, Object>> rows = jdbc.queryForList("SELECT username, password_hash, role, enabled, must_change_password FROM cic_user WHERE lower(username) = lower(?)", name);
        if (rows.isEmpty()) {
            encoder.matches(password, dummy);
            throw failed(key);
        }
        Map<String, Object> u = rows.get(0);
        if (!encoder.matches(password, String.valueOf(u.get("password_hash")))) throw failed(key);
        failures.remove(key);
        if (!Boolean.TRUE.equals(u.get("enabled"))) throw new DisabledException("off");
        boolean mustChange = Boolean.TRUE.equals(u.get("must_change_password"));
        var roles = mustChange ? List.<SimpleGrantedAuthority>of() : List.of(new SimpleGrantedAuthority("ROLE_" + u.get("role")));
        return new UsernamePasswordAuthenticationToken(String.valueOf(u.get("username")), null, roles);
    }

    private BadCredentialsException failed(String key) {
        Instant now = Instant.now();
        failures.values().removeIf((f) -> now.isAfter(f.until()));
        failures.merge(key, new Failures(1, now.plus(PAUSE)), (old, one) -> new Failures(old.count() + 1, one.until()));
        return new BadCredentialsException("bad");
    }

    @Override
    public boolean supports(Class<?> type) {
        return UsernamePasswordAuthenticationToken.class.isAssignableFrom(type);
    }
}
