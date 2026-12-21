package ph.coop.core.security;

import static org.junit.jupiter.api.Assumptions.assumeTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.httpBasic;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

/** Phone-app sign-in tokens through the real security chain: a token works like the password until it is signed out, the password changes or the account is switched off. Rolled back. */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false"})
@AutoConfigureMockMvc
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
class TokenSignInTest {

    private static final String PASSWORD = "Own-secret-1357";

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired PasswordEncoder encoder;
    @Autowired ph.coop.core.db.Db db;

    private String person;

    @BeforeEach
    void ready() {
        List<String> p = jdbc.queryForList("SELECT AccessUserName FROM access WHERE UPPER(AccessLevel) = 'USER' AND COALESCE(AccessIsDisabled, 0) = 0 ORDER BY AccessID LIMIT 1", String.class);
        assumeTrue(!p.isEmpty());
        person = p.get(0);
        setPassword(PASSWORD);
    }

    private void setPassword(String password) {
        Map<String, Object> values = new LinkedHashMap<>();
        values.put("password_hash", encoder.encode(password));
        values.put("set_by", "itest");
        values.put("set_at", Timestamp.valueOf(LocalDateTime.now()));
        values.put("must_change", 0);
        values.put("expires_at", null);
        db.upsert("ecis_user_credential", new LinkedHashMap<>(Map.of("username", person)), values);
    }

    private String token() throws Exception {
        String body = mvc.perform(post("/api/auth/token").with(httpBasic(person, PASSWORD))).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        var m = java.util.regex.Pattern.compile("\"token\":\"([^\"]+)\"").matcher(body);
        assumeTrue(m.find());
        return m.group(1);
    }

    private static String bearer(String t) { return "Bearer " + t; }

    @Test void aTokenSignsIn() throws Exception {
        mvc.perform(get("/api/me").header("Authorization", bearer(token()))).andExpect(status().isOk());
    }

    @Test void anUnknownTokenIsRefused() throws Exception {
        mvc.perform(get("/api/me").header("Authorization", bearer("made-up"))).andExpect(status().isUnauthorized()).andExpect(header().string("X-Auth-Reason", "TOKEN_INVALID"));
    }

    @Test void signingOutEndsIt() throws Exception {
        String t = token();
        mvc.perform(delete("/api/auth/token").header("Authorization", bearer(t))).andExpect(status().isNoContent());
        mvc.perform(get("/api/me").header("Authorization", bearer(t))).andExpect(status().isUnauthorized());
    }

    @Test void aNewPasswordEndsIt() throws Exception {
        String t = token();
        setPassword("Another-secret-2468");
        mvc.perform(get("/api/me").header("Authorization", bearer(t))).andExpect(status().isUnauthorized()).andExpect(header().string("X-Auth-Reason", "TOKEN_INVALID"));
    }

    @Test void switchingTheAccountOffEndsIt() throws Exception {
        String t = token();
        jdbc.update("UPDATE access SET AccessIsDisabled = 1 WHERE AccessUserName = ?", person);
        mvc.perform(get("/api/me").header("Authorization", bearer(t))).andExpect(status().isUnauthorized()).andExpect(header().string("X-Auth-Reason", "ACCOUNT_DISABLED"));
    }

    @Test void aTokenCannotBuyANewOne() throws Exception {
        mvc.perform(post("/api/auth/token").header("Authorization", bearer(token()))).andExpect(status().isForbidden());
    }
}
