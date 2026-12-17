package ph.coop.core.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

/** What may be asked, who may decide it, and what approving a cash drawer changes. */
class AccessRequestRulesTest {

    @Test void aRequestNamesWhatItAsksForAndWhy() {
        assertNull(AccessRequestRules.requestProblem("TRANSACTION", 10, null, "I take loan payments"));
        assertNull(AccessRequestRules.requestProblem("DRAWER", null, null, "New teller at the window"));
        assertNotNull(AccessRequestRules.requestProblem("TRANSACTION", null, null, "I take loan payments"));
        assertNotNull(AccessRequestRules.requestProblem("ADMIN", null, null, "make me an administrator"));
        assertTrue(AccessRequestRules.requestProblem("DRAWER", null, null, "pls").contains("at least 5 letters"));
    }

    @Test void nobodyDecidesTheirOwnAndOnlyASuperAdministratorChangesAnAdministrator() {
        assertTrue(AccessRequestRules.deciderProblem("ana", "ADMIN", "ana", "ADMIN").startsWith("You cannot decide your own request"));
        assertNull(AccessRequestRules.deciderProblem("ana", "ADMIN", "ben", "USER"));
        assertNotNull(AccessRequestRules.deciderProblem("ana", "ADMIN", "cy", "ADMIN"));
        assertNull(AccessRequestRules.deciderProblem("root", "SUPERADMIN", "cy", "ADMIN"));
    }

    @Test void aRejectionSaysWhy() {
        assertNotNull(AccessRequestRules.rejectProblem(" "));
        assertNull(AccessRequestRules.rejectProblem("Not a teller"));
    }

    @Test void approvingADrawerAddsTellerOnceAndNeedsAFreeNumber() {
        assertEquals("Clerk,Teller", AccessRequestRules.withTeller("Clerk"));
        assertEquals("Teller", AccessRequestRules.withTeller(null));
        assertEquals("Cashier,Clerk", AccessRequestRules.withTeller("Cashier, Clerk"));
        assertNotNull(AccessRequestRules.numberProblem(0, true, false));
        assertNotNull(AccessRequestRules.numberProblem(31, true, true));
        assertNotNull(AccessRequestRules.numberProblem(1, false, false), "a number that is not a cash drawer of the cooperative");
        assertNull(AccessRequestRules.numberProblem(31, true, false));
    }

    @Test void aDepartmentMustBeOneThatIsSwitchedOn() {
        org.junit.jupiter.api.Assertions.assertNull(AccessRequestRules.requestProblem("DEPARTMENT", null, null, "no department on my account"));
        org.junit.jupiter.api.Assertions.assertNull(AccessRequestRules.requestProblem("FRONT_OFFICE", null, null, "I work at the window"));
        org.junit.jupiter.api.Assertions.assertNotNull(AccessRequestRules.departmentProblem(null, false));
        org.junit.jupiter.api.Assertions.assertNotNull(AccessRequestRules.departmentProblem(3, null));
        org.junit.jupiter.api.Assertions.assertNotNull(AccessRequestRules.departmentProblem(3, true));
        org.junit.jupiter.api.Assertions.assertNull(AccessRequestRules.departmentProblem(3, false));
    }

    @Test void aRoleIsOneTheRefusalNamedAndTheAdministratorGivesOneOfThem() {
        assertNull(AccessRequestRules.requestProblem("ROLE", null, java.util.List.of("ACCOUNTANT", "BOOKKEEPER"), "I encode the journals"));
        assertNotNull(AccessRequestRules.requestProblem("ROLE", null, null, "I encode the journals"));
        assertNotNull(AccessRequestRules.requestProblem("ROLE", null, java.util.List.of("ADMIN"), "make me an administrator"), "a level is not a role");
        assertNull(AccessRequestRules.roleProblem("BOOKKEEPER", java.util.List.of("ACCOUNTANT", "BOOKKEEPER")));
        assertNotNull(AccessRequestRules.roleProblem("AUDITOR", java.util.List.of("ACCOUNTANT", "BOOKKEEPER")));
        assertNotNull(AccessRequestRules.roleProblem(null, java.util.List.of("ACCOUNTANT")));
    }
}
