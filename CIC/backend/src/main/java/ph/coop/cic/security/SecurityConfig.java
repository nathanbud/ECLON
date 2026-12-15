package ph.coop.cic.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.DisabledException;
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
    SecurityFilterChain chain(HttpSecurity http, CicAuthentication auth, ObjectMapper json) throws Exception {
        http.csrf((c) -> c.disable())
            .sessionManagement((s) -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .authenticationProvider(auth)
            .authorizeHttpRequests((a) -> a
                .requestMatchers("/actuator/health", "/api/version").permitAll()
                .requestMatchers(HttpMethod.GET, "/api/setup").permitAll()
                .requestMatchers(HttpMethod.POST, "/api/setup").permitAll()
                .anyRequest().authenticated())
            .httpBasic((b) -> b.authenticationEntryPoint((req, res, e) -> {
                Map<String, Object> body = new LinkedHashMap<>();
                boolean off = e instanceof DisabledException;
                body.put("code", off ? "ACCOUNT_DISABLED" : "SIGN_IN_FAILED");
                body.put("message", off ? "Your account is switched off. Ask an administrator of the CIC app to switch it on."
                    : "The user name or password is not right. Nothing was opened.");
                res.setStatus(401);
                res.setContentType(MediaType.APPLICATION_JSON_VALUE);
                // no WWW-Authenticate header: the web view would show its own sign-in pop-up
                json.writeValue(res.getOutputStream(), body);
            }));
        return http.build();
    }
}
