package ph.coop.cic.security;

import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.AuthenticationProvider;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.DisabledException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

/**
 * Checks the user name and password against {@code cic_user} on every request. The password is checked first, so a switched-off account is told so only to someone who
 * knows its password. While a temporary password has not been changed the person holds no role: they can only read who they are and change it.
 */
@Component
public class CicAuthentication implements AuthenticationProvider {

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
        List<Map<String, Object>> rows = jdbc.queryForList("SELECT username, password_hash, role, enabled, must_change_password FROM cic_user WHERE lower(username) = lower(?)", name);
        if (rows.isEmpty()) {
            encoder.matches(password, dummy);
            throw new BadCredentialsException("bad");
        }
        Map<String, Object> u = rows.get(0);
        if (!encoder.matches(password, String.valueOf(u.get("password_hash")))) throw new BadCredentialsException("bad");
        if (!Boolean.TRUE.equals(u.get("enabled"))) throw new DisabledException("off");
        boolean mustChange = Boolean.TRUE.equals(u.get("must_change_password"));
        var roles = mustChange ? List.<SimpleGrantedAuthority>of() : List.of(new SimpleGrantedAuthority("ROLE_" + u.get("role")));
        return new UsernamePasswordAuthenticationToken(String.valueOf(u.get("username")), null, roles);
    }

    @Override
    public boolean supports(Class<?> type) {
        return UsernamePasswordAuthenticationToken.class.isAssignableFrom(type);
    }
}
