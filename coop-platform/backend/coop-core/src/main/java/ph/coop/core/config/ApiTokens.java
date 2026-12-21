package ph.coop.core.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Sign-in tokens for clients that should not keep a password, such as a phone app: one is issued after a normal password sign-in and sent as
 * {@code Authorization: Bearer <token>}. Each request checks the person again, so switching the account off, resetting the password or switching
 * the database ends the token at once; it also ends after {@link Policies#TOKEN_HOURS}. Only a hash of the token is kept.
 */
@Component
public class ApiTokens {

    // shortcut: kept in memory, so a server restart signs phones out and two servers would not share tokens; move to a table before running more than one.
    private final Map<String, Entry> byHash = new ConcurrentHashMap<>();
    private final SecureRandom random = new SecureRandom();
    private final Clock clock;

    record Entry(String username, String passwordHash, Instant expires) {}

    public record Issued(String token, String username, Instant expiresAt) {}

    public ApiTokens(Clock clock) {
        this.clock = clock;
    }

    /** A new token for someone just signed in with their password; {@code user} must be freshly loaded, so its password hash is there. */
    public Issued issue(UserDetails user) {
        Instant now = clock.instant();
        byHash.values().removeIf((e) -> !e.expires.isAfter(now));
        byte[] raw = new byte[32];
        random.nextBytes(raw);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
        Instant expires = now.plus(Duration.ofHours(Policies.numberNow(Policies.TOKEN_HOURS)));
        byHash.put(hash(token), new Entry(user.getUsername(), user.getPassword(), expires));
        return new Issued(token, user.getUsername(), expires);
    }

    /** Ends a token (signing out). */
    public void revoke(String token) {
        byHash.remove(hash(token));
    }

    /** The token in a request's Authorization header, or null. */
    public static String bearer(HttpServletRequest req) {
        String h = req.getHeader("Authorization");
        return h != null && h.regionMatches(true, 0, "Bearer ", 0, 7) ? h.substring(7).trim() : null;
    }

    /** The person a token signs in, or why it is refused. */
    record Check(UserDetails user, String refusal) {
        static Check no(String why) { return new Check(null, why); }
    }

    Check check(String token, UserDetailsService users) {
        Entry e = byHash.get(hash(token));
        if (e == null || !e.expires.isAfter(clock.instant())) return Check.no("TOKEN_INVALID");
        UserDetails u;
        try {
            u = users.loadUserByUsername(e.username);
        } catch (UsernameNotFoundException gone) {
            return Check.no("TOKEN_INVALID");
        }
        // a new password (or another database where the name means someone else) ends the tokens of the old one
        if (u.getPassword() == null || !u.getPassword().equals(e.passwordHash)) return Check.no("TOKEN_INVALID");
        if (!u.isEnabled()) return Check.no("ACCOUNT_DISABLED");
        if (!u.isCredentialsNonExpired()) return Check.no("TEMPORARY_PASSWORD_EXPIRED");
        return new Check(u, null);
    }

    static String hash(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Signs in a request that carries a token; a request without one goes on to the password check. */
    static final class BearerFilter extends OncePerRequestFilter {
        private final ApiTokens tokens;
        private final UserDetailsService users;

        BearerFilter(ApiTokens tokens, UserDetailsService users) {
            this.tokens = tokens;
            this.users = users;
        }

        @Override
        protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain) throws ServletException, IOException {
            String token = bearer(req);
            if (token == null) {
                chain.doFilter(req, res);
                return;
            }
            Check c = tokens.check(token, users);
            String why = c.refusal();
            if (why != null) {
                res.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                res.setHeader("X-Auth-Reason", why);
                res.setContentType("application/json");
                res.getWriter().write("{\"message\":\"The server no longer accepts this sign-in: it ran out, was signed out, or the account was switched off or given a new password."
                    + " Nothing was saved. Sign in again with your password.\",\"code\":\"" + why + "\"}");
                return;
            }
            var auth = new UsernamePasswordAuthenticationToken(c.user(), null, c.user().getAuthorities());
            var context = SecurityContextHolder.createEmptyContext();
            context.setAuthentication(auth);
            SecurityContextHolder.setContext(context);
            chain.doFilter(req, res);
        }
    }
}
