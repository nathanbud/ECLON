package ph.coop.core.frontoffice;

import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

/** The refusal says which drawer setting is missing and where an administrator sets it. */
class DrawerProblemTest {

    @Test void aTellerWithANumberHasADrawer() {
        assertNull(HandoverController.drawerProblem(1, false, "Teller"));
        assertNull(HandoverController.drawerProblem(31, true, "Manager"));
    }

    @Test void namesTheAssignmentThatIsNotTellerOrCashier() {
        String m = HandoverController.drawerProblem(1, false, "Clerk");
        assertTrue(m.contains("current assignment (Clerk) is not Teller or Cashier"), m);
        assertTrue(m.contains("General > Assignment"), m);
    }

    @Test void namesTheMissingNumber() {
        assertTrue(HandoverController.drawerProblem(0, false, "Teller").contains("no teller or cashier number"));
        String both = HandoverController.drawerProblem(0, false, null);
        assertTrue(both.contains("no teller or cashier number") && both.contains("(none)"), both);
    }
}
