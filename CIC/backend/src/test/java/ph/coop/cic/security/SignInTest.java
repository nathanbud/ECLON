package ph.coop.cic.security;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.httpBasic;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.transaction.annotation.Transactional;

/** First-run setup, sign-in refusals in words, a switched-off account told so only with the right password, and a temporary password that must be changed first. Rolled back. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@EnabledIfEnvironmentVariable(named = "CIC_DB_PASSWORD", matches = ".+")
@Transactional
class SignInTest {

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired UserController users;

    private static final String PW = "first-admin-pass";

    @BeforeEach
    void empty() {
        jdbc.update("DELETE FROM cic_user");
    }

    private static RequestPostProcessor remoteAddress(String ip) {
        return (r) -> { r.setRemoteAddr(ip); return r; };
    }

    private void setUp() throws Exception {
        mvc.perform(post("/api/setup").contentType(MediaType.APPLICATION_JSON).content("{\"username\":\"admin\",\"fullName\":\"First Admin\",\"password\":\"" + PW + "\"}"))
            .andExpect(status().isOk());
    }

    @Test
    void theFirstAdministratorIsMadeOnceAndSignsIn() throws Exception {
        mvc.perform(get("/api/setup")).andExpect(jsonPath("$.needed").value(true));
        setUp();
        mvc.perform(get("/api/setup")).andExpect(jsonPath("$.needed").value(false));
        mvc.perform(post("/api/setup").contentType(MediaType.APPLICATION_JSON).content("{\"username\":\"other\",\"fullName\":\"X\",\"password\":\"another-password\"}"))
            .andExpect(status().isConflict());
        mvc.perform(get("/api/me").with(httpBasic("admin", PW))).andExpect(status().isOk()).andExpect(jsonPath("$.admin").value(true));
        mvc.perform(get("/api/me").with(httpBasic("admin", "wrong-password"))).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("SIGN_IN_FAILED"));
    }

    @Test
    void fromAnotherComputerTheFirstAdministratorNeedsTheSetupCode() throws Exception {
        String body = "{\"username\":\"admin\",\"fullName\":\"First Admin\",\"password\":\"" + PW + "\",\"setupCode\":\"%s\"}";
        mvc.perform(get("/api/setup").with(remoteAddress("172.18.0.1"))).andExpect(jsonPath("$.codeNeeded").value(true));
        mvc.perform(post("/api/setup").with(remoteAddress("172.18.0.1")).contentType(MediaType.APPLICATION_JSON).content(body.formatted("wrong"))).andExpect(status().isForbidden());
        mvc.perform(post("/api/setup").with(remoteAddress("172.18.0.1")).contentType(MediaType.APPLICATION_JSON).content(body.formatted(users.setupCode()))).andExpect(status().isOk());
    }

    @Test
    void tenWrongPasswordsPauseThatNameFromThatAddressOnly() throws Exception {
        setUp();
        for (int i = 0; i < CicAuthentication.MAX_FAILURES; i++)
            mvc.perform(get("/api/me").with(remoteAddress("10.0.0.9")).with(httpBasic("admin", "wrong-password"))).andExpect(jsonPath("$.code").value("SIGN_IN_FAILED"));
        mvc.perform(get("/api/me").with(remoteAddress("10.0.0.9")).with(httpBasic("ADMIN", PW))).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("TOO_MANY_TRIES"));
        mvc.perform(get("/api/me").with(remoteAddress("10.0.0.10")).with(httpBasic("admin", PW))).andExpect(status().isOk());
    }

    @Test
    void aSwitchedOffAccountIsToldSoOnlyWithTheRightPassword() throws Exception {
        setUp();
        String body = "{\"username\":\"clerk\",\"fullName\":\"Clerk\",\"role\":\"CIC_OFFICER\",\"temporaryPassword\":\"temporary-pass\"}";
        mvc.perform(post("/api/users").with(httpBasic("admin", PW)).contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isOk());
        // a temporary password: the person can read who they are, nothing else, until it is changed
        mvc.perform(get("/api/me").with(httpBasic("clerk", "temporary-pass"))).andExpect(jsonPath("$.mustChangePassword").value(true));
        mvc.perform(get("/api/cic/batches").with(httpBasic("clerk", "temporary-pass"))).andExpect(status().isForbidden());
        mvc.perform(post("/api/me/password").with(httpBasic("clerk", "temporary-pass")).contentType(MediaType.APPLICATION_JSON)
            .content("{\"current\":\"temporary-pass\",\"next\":\"my-own-password\"}")).andExpect(status().isOk());
        mvc.perform(get("/api/cic/batches").with(httpBasic("clerk", "my-own-password"))).andExpect(status().isOk());
        mvc.perform(get("/api/users").with(httpBasic("clerk", "my-own-password"))).andExpect(status().isForbidden());
        mvc.perform(get("/api/backups").with(httpBasic("clerk", "my-own-password"))).andExpect(status().isForbidden());
        mvc.perform(get("/api/backups/cic-20261225-013008.dump/file").with(httpBasic("clerk", "my-own-password"))).andExpect(status().isForbidden());
        mvc.perform(get("/api/backups").with(httpBasic("admin", PW))).andExpect(status().isOk());

        mvc.perform(post("/api/users/clerk/enabled").with(httpBasic("admin", PW)).contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":false,\"reason\":\"left\"}"))
            .andExpect(status().isOk());
        mvc.perform(get("/api/me").with(httpBasic("clerk", "wrong-password"))).andExpect(jsonPath("$.code").value("SIGN_IN_FAILED"));
        mvc.perform(get("/api/me").with(httpBasic("clerk", "my-own-password"))).andExpect(jsonPath("$.code").value("ACCOUNT_DISABLED"));
        // the last administrator cannot be switched off
        mvc.perform(post("/api/users/admin/enabled").with(httpBasic("admin", PW)).contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":false,\"reason\":\"x\"}"))
            .andExpect(status().isConflict());
    }
}
