package ph.coop.cic.security;

import java.nio.charset.StandardCharsets;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.DisabledException;
import org.springframework.security.authentication.LockedException;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;

/**
 * HTTP Basic on every request, no session: the person's role, and whether they may still sign in, are read again each time ({@link CicAuthentication}).
 * Open without signing in: the first-run setup and the health check. A 401 says why in words, with a code the desktop app acts on.
 */
@Configuration
@EnableMethodSecurity
public class SecurityConfig {

    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    SecurityFilterChain chain(HttpSecurity http) throws Exception {
        http.csrf((c) -> c.disable())
            .sessionManagement((s) -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            // CicAuthentication is found as a bean; naming it here too would check, and count, each wrong password twice
            .authorizeHttpRequests((a) -> a
                .requestMatchers("/actuator/health", "/api/version").permitAll()
                .requestMatchers(HttpMethod.GET, "/api/setup").permitAll()
                .requestMatchers(HttpMethod.POST, "/api/setup").permitAll()
                .anyRequest().authenticated())
            .httpBasic((b) -> b.authenticationEntryPoint((req, res, e) -> {
                boolean off = e instanceof DisabledException;
                boolean paused = e instanceof LockedException;
                String code = off ? "ACCOUNT_DISABLED" : paused ? "TOO_MANY_TRIES" : "SIGN_IN_FAILED";
                String message = off ? "Your account is switched off. Ask an administrator of the CIC app to switch it on."
                    : paused ? "Too many wrong passwords. Wait 5 minutes, then sign in again. Nothing was opened."
                    : "The user name or password is not right. Nothing was opened.";
                res.setStatus(401);
                res.setContentType(MediaType.APPLICATION_JSON_VALUE);
                res.setCharacterEncoding(StandardCharsets.UTF_8.name());
                // no WWW-Authenticate header: the web view would show its own sign-in pop-up
                res.getOutputStream().write(("{\"code\":\"" + code + "\",\"message\":\"" + escapeJson(message) + "\"}").getBytes(StandardCharsets.UTF_8));
            }));
        return http.build();
    }

    private static String escapeJson(String s) {
        return s.replace("\\", "\\\\").replace("\"", "\\\"");
    }
}
