package ph.coop.core.security;

import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import org.junit.jupiter.api.Test;

/** The assignment list always offers the two that give a cash drawer, even on a new cooperative where nobody holds them yet. */
class StandardAssignmentsTest {

    @Test void offersTellerAndCashier() {
        assertTrue(UserProfileController.STANDARD_ASSIGNMENTS.containsAll(List.of("Teller", "Cashier")));
    }
}
