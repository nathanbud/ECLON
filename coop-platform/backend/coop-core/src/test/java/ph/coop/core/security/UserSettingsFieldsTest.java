package ph.coop.core.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;

/** Settings taken off Settings > Users stay off: the screen lists only what this application reads (2026-12-12). */
class UserSettingsFieldsTest {

    /** Old-system columns still on `access` that nothing here reads; a few from each tab that was trimmed. */
    private static final Set<String> OLD_SYSTEM_ONLY = Set.of(
        "AccessCanEditClientSMSNumber", "AccessSMSNumber", "AccessPassbookInitial", "AccessCanAccessConso", "AccessMaxLogins", "AccessRequireLoginOTP",
        "AccessCanReverse", "AccessCanBackDateFO", "AccessCanAccessBackOffice", "AccessDisbLimit", "AccessCanAccessPOS", "AccessCanAddNewClient",
        "AccessIsClientIDDefaultPrompt", "AccessCanAddHold", "AccessCanCreateLoanSetup", "AccessCanReleaseLoan", "AccessCanGenerateSOA",
        "AccessCanCreateNewSD", "AccessCanAddCheckBook", "AccessCanExportReport", "AccessCanSendSMS", "AccessCanOpenATMGW");

    @Test
    void oldSystemSettingsAreNotShown() {
        UserProfileController.TABS.values().forEach((sections) -> sections.values().forEach((specs) ->
            specs.forEach((s) -> assertFalse(OLD_SYSTEM_ONLY.contains(s.column()), s.column() + " is still shown as " + s.label()))));
    }

    @Test
    void onlyTheTabsThisApplicationUsesRemain() {
        assertEquals(List.of("general", "transactions", "client", "receivables"), List.copyOf(UserProfileController.TABS.keySet()));
    }

    @Test
    void transactionTypesShowFindAndNewButNewRowsFillEveryColumn() {
        assertEquals(List.of("CAN_FIND", "CAN_NEW"), UserProfileController.TRANSACTION_COLUMNS);
        assertEquals(UserProfileController.TRANSACTION_COLUMNS.size(), UserProfileController.TRANSACTION_LABELS.size());
        assertEquals(19, UserProfileController.STORED_TRANSACTION_COLUMNS.size());
    }
}
