package ph.coop.core.security;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.config.ApiTokens;

/**
 * Sign-in for a phone app: POST with the password (HTTP Basic) once, keep the token, send {@code Authorization: Bearer <token>} after that;
 * DELETE with the token signs out. A token cannot be traded for a new one, so it always ends when its time runs out.
 */
@RestController
@RequestMapping("/api/auth/token")
class TokenController {

    private final ApiTokens tokens;
    private final UserDetailsService users;

    TokenController(ApiTokens tokens, UserDetailsService users) {
        this.tokens = tokens;
        this.users = users;
    }

    @PostMapping
    ApiTokens.Issued issue(Authentication auth, HttpServletRequest req) {
        if (ApiTokens.bearer(req) != null) throw new ResponseStatusException(HttpStatus.FORBIDDEN,
            "A new sign-in token needs your password, not the token you have. Nothing was changed. Sign in again with your name and password.");
        // loaded again: Spring wipes the password hash from the signed-in user, and the token remembers it to end when the password changes
        return tokens.issue(users.loadUserByUsername(auth.getName()));
    }

    @DeleteMapping
    ResponseEntity<Void> revoke(HttpServletRequest req) {
        String token = ApiTokens.bearer(req);
        if (token != null) tokens.revoke(token);
        return ResponseEntity.noContent().build();
    }
}
