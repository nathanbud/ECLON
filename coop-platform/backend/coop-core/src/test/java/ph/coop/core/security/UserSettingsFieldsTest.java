package ph.coop.core.security;

import static org.junit.jupiter.api.Assertions.assertFalse;

import org.junit.jupiter.api.Test;

/** Settings taken off Settings > Users stay off. */
class UserSettingsFieldsTest {

    @Test
    void thereIsNoEditSmsNumberPermission() {
        UserProfileController.TABS.values().forEach((sections) -> sections.values().forEach((specs) ->
            specs.forEach((s) -> assertFalse(s.column().equals("AccessCanEditClientSMSNumber"), "Edit SMS number is still in " + s.label()))));
    }
}
