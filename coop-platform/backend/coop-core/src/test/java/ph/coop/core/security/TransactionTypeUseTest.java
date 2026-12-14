package ph.coop.core.security;

import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;
import ph.coop.core.frontoffice.FrontOfficeAccess;

/** Settings > Users > Transaction types says where each type's rights are used: every type the Front Office checks must be listed there. */
class TransactionTypeUseTest {

    @Test void everyTypeTheFrontOfficeChecksSaysWhereItIsUsed() {
        for (int type : FrontOfficeAccess.ALL_TYPES)
            assertTrue(UserProfileController.USED_IN.containsKey(type), "type " + type + " is checked by the Front Office but has no 'used in' words");
    }

    @Test void everyOldModuleHasAGroup() {
        for (String m : new String[] {"1", "2", "3", "4", "5", "6", "7", "8", "9", "10"}) assertTrue(UserProfileController.TYPE_GROUPS.containsKey(m), m);
    }
}
