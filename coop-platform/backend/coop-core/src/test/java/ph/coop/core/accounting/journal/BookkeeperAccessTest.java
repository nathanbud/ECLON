package ph.coop.core.accounting.journal;

import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** The Bookkeeper role (2026-12-12): encodes journals and sends them for review, reads them, but never approves or posts (that stays with accountants). */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
@WithMockUser(username = "tester", roles = "BOOKKEEPER")
class BookkeeperAccessTest {

    @Autowired JournalController journals;

    @Test void aBookkeeperReadsAndSendsForReviewButNeverApprovesOrPosts() {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        assertNotNull(journals.list(1, null));
        // let through the role check: a journal that does not exist is refused by the step itself, not for want of the role
        assertThrows(ResponseStatusException.class, () -> journals.submit(-1, auth));
        assertThrows(AccessDeniedException.class, () -> journals.approve(-1, auth));
        assertThrows(AccessDeniedException.class, () -> journals.post(-1, auth));
    }
}
