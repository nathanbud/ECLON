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

    @Test void aNumberThatIsNotOneOfTheCooperativesDrawers() {
        String m = DrawerSetup.problem(1, false, false, "Teller");
        assertTrue(m.contains("teller number, 1, is not one of this cooperative's cash drawers"), m);
        assertNull(DrawerSetup.problem(31, true, false, "Teller"));
    }

    @Test void onlyCodesKeptForCashAreDrawers() {
        assertTrue(DrawerSetup.forCash("11xx,1101,1102,1103"));
        assertTrue(!DrawerSetup.forCash("12xx,13xx,26xx,") && !DrawerSetup.forCash(null));
    }
}
