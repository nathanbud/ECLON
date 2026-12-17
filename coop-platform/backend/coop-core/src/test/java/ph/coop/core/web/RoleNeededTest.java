package ph.coop.core.web;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;

/** Through the real security chain: a role check's refusal names the roles that allow it, so the pop-up offers Request access; an administrators-only one does not. */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false"})
@AutoConfigureMockMvc
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
class RoleNeededTest {

    @Autowired MockMvc mvc;

    @Test void aRoleRefusalCarriesTheRolesToRequest() throws Exception {
        mvc.perform(get("/api/accounting/chart").with(user("itest_clerk").roles("USER")))
            .andExpect(status().isForbidden())
            .andExpect(jsonPath("$.need.kind").value("ROLE"))
            .andExpect(jsonPath("$.need.roles[0]").value("ACCOUNTANT"))
            .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("Accountant, Auditor or Bookkeeper")));
    }

    @Test void anAdministratorsOnlyRefusalOffersNoRequest() throws Exception {
        mvc.perform(get("/api/admin/access-requests").with(user("itest_clerk").roles("USER")))
            .andExpect(status().isForbidden())
            .andExpect(jsonPath("$.need").doesNotExist());
    }
}
