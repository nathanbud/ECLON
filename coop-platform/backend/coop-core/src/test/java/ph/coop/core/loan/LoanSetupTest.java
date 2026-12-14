package ph.coop.core.loan;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.math.BigDecimal;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.db.Db;

/** The loan setup screen's rules: only administrators, a reason for each change, a new type copies its ledger accounts and deductions, and every change is audited. Rolled back. */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
@WithMockUser(username = "tester", roles = "ADMIN")
class LoanSetupTest {

    @Autowired LoanSetupController setup;
    @Autowired JdbcTemplate jdbc;
    @Autowired Db db;

    private int source;

    @BeforeEach
    void grants() {
        assumeTrue(db.canInsertInto("sltype", "glcontrol", "loansldeduc", "loanpurpose", "collateraltype"), "V020 has not been applied");
        assumeTrue(!jdbc.queryForList("SELECT 1 FROM access WHERE AccessUserName = 'tester'").isEmpty(), "no tester account");
        // a type that has ledger accounts, so the copy can be checked
        source = jdbc.queryForObject("SELECT MIN(SLTypeSLT_CODE) FROM sltype WHERE SLTypeSLC_CODE = 12 AND SLTypeSLT_CODE IN (SELECT GLControlSLT_CODE FROM glcontrol WHERE GLControlSLC_CODE = 12)", Integer.class);
    }

    private Authentication me() {
        return SecurityContextHolder.getContext().getAuthentication();
    }

    private LoanSetupController.TypeForm form(String name, String reason) {
        return new LoanSetupController.TypeForm(name, null, 12, 4, 4, 4, 1, new BigDecimal("9.50"), new BigDecimal("36.00"), new BigDecimal("1.00"), 2, true, 50, 365, false, reason);
    }

    @Test void aNewTypeCopiesTheLedgerAccountsAndDeductionsAndIsAudited() {
        var made = setup.create(form("ZZ Test Loan", "pilot product"), source, me());
        assertEquals("ZZ Test Loan", made.name());
        assertEquals(0, new BigDecimal("9.50").compareTo(made.interestRate()));
        assertTrue(made.requireCollateral());
        long srcGl = jdbc.queryForObject("SELECT COUNT(*) FROM glcontrol WHERE GLControlSLC_CODE = 12 AND GLControlSLT_CODE = ?", Long.class, source);
        long newGl = jdbc.queryForObject("SELECT COUNT(*) FROM glcontrol WHERE GLControlSLC_CODE = 12 AND GLControlSLT_CODE = ?", Long.class, made.code());
        assertEquals(srcGl, newGl);
        assertEquals(setup.types(me()).stream().filter((t) -> t.code() == source).findFirst().orElseThrow().missingLinks(), made.missingLinks(), "a copy is as complete as its source");
        long srcDed = jdbc.queryForObject("SELECT COUNT(*) FROM loansldeduc WHERE SLC_CODE = 12 AND SLT_CODE = ?", Long.class, source);
        assertEquals(srcDed, jdbc.queryForObject("SELECT COUNT(*) FROM loansldeduc WHERE SLC_CODE = 12 AND SLT_CODE = ?", Long.class, made.code()));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'loan.type.create' AND entity = 'loan_type' AND reason = 'pilot product' AND username = 'tester'", Integer.class));
        // each copied link says whether the type copied is the only other one posting there (its own account: the copy is marked to check)
        String srcName = jdbc.queryForObject("SELECT SLTypeM_DESC FROM sltype WHERE SLTypeBR_CODE = 1 AND SLTypeSLC_CODE = 12 AND SLTypeSLT_CODE = ?", String.class, source);
        for (var l : setup.accounts(made.code(), me())) {
            var with = new java.util.TreeSet<>(jdbc.queryForList("SELECT DISTINCT GLControlSLT_CODE FROM glcontrol WHERE GLControlBR_CODE = 1 AND GLControlSLC_CODE = 12 AND GLControlACCT_CODE = ? AND GLControlSLT_CODE <> ?",
                Integer.class, l.account(), made.code()));
            assertEquals(with.size(), l.sharedWith(), l.what());
            assertEquals(with.equals(java.util.Set.of(source)) ? srcName : null, l.copiedFromAlone(), l.what());
            assertTrue(with.contains(source), "a copy posts where its source does");
        }
    }

    @Test void aNewTypePurposeOrCollateralTypeNeedsNoReasonAndTheAuditLogSaysWhatWasDone() {
        var made = setup.create(form("ZZ No Reason Loan", ""), null, me());
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'loan.type.create' AND entity_id LIKE ? AND reason = 'Added as a new loan type'", Integer.class, "%" + made.code()));
        setup.addPurpose(new LoanSetupController.Named("ZZ NO REASON PURPOSE", 1, null, null), me());
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'loan.purpose.create' AND reason = 'Added as a new loan purpose'", Integer.class));
        // a change still needs one
        assertThrows(ResponseStatusException.class, () -> setup.update(made.code(), form("ZZ No Reason Loan 2", " "), me()));
    }

    @Test void aFirstTypeCanBeMadeFromScratchWithTheTablesDefaultsAndNoLinks() {
        // only a name and the rates given: everything else takes the table's defaults (as on a new cooperative with no loan type to copy)
        var f = new LoanSetupController.TypeForm("ZZ Scratch Loan", null, null, null, null, null, null, new BigDecimal("12.00"), null, null, null, false, null, null, false, "first loan type");
        var made = setup.create(f, null, me());
        assertEquals("ZZ Scratch Loan", made.name());
        assertEquals(0, new BigDecimal("12.00").compareTo(made.interestRate()));
        assertEquals(360, jdbc.queryForObject("SELECT SLTypeNDAYS_1YEAR_INTLOAN FROM sltype WHERE SLTypeSLC_CODE = 12 AND SLTypeSLT_CODE = ?", Integer.class, made.code()), "the table's default");
        assertEquals(0L, jdbc.queryForObject("SELECT COUNT(*) FROM glcontrol WHERE GLControlSLC_CODE = 12 AND GLControlSLT_CODE = ?", Long.class, made.code()), "its accounts are set on COA Links");
        assertEquals(java.util.List.of("Principal · Current", "Interest paid", "Service fee", "Penalty"), made.missingLinks(), "Loan Setup leads to COA Links for these");
        // coop keeps members' vouchers payable on 29/1 (V043), so the type gets the line every type's deductions end with
        assertTrue(made.netProceeds());
        assertEquals(1L, jdbc.queryForObject("SELECT COUNT(*) FROM loansldeduc WHERE SLC_CODE = 12 AND SLT_CODE = ? AND SLBEHAVIOR = 6 AND DEDUCORDER = 99 AND DSLC_CODE = 29", Long.class, made.code()));
        // no deduction group: a cooperative's groups are its own list, empty in a new one, so a fixed number was refused there (coop_bgempc, 2026-12-12)
        assertEquals(0L, jdbc.queryForObject("SELECT COUNT(*) FROM loansldeduc WHERE SLC_CODE = 12 AND SLT_CODE = ? AND SLBEHAVIOR = 6 AND DEDUCGROUP IS NOT NULL", Long.class, made.code()));
        ResponseStatusException twice = assertThrows(ResponseStatusException.class, () -> setup.addNetProceedsLine(made.code(), me()));
        assertTrue(twice.getReason().contains("already has its net proceeds line"));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'loan.type.create' AND reason = 'first loan type' AND new_value LIKE '%started from scratch%'", Integer.class));
    }

    @Test void setUpAccountsFollowsHowTheCooperativeSetsUpItsOtherTypesAndCompletesTheType() {
        var f = new LoanSetupController.TypeForm("ZZ Plan Loan", null, 12, 4, 4, 4, 1, new BigDecimal("12.00"), null, null, null, false, null, null, false, "plan test");
        var made = setup.create(f, null, me());
        var plan = setup.accountPlan(made.code(), me());
        assertEquals(7, plan.size());
        var current = plan.stream().filter((r) -> r.key().equals("11/11")).findFirst().orElseThrow();
        // principal: one account per type under the heading the others use, named as they are ("Salary loan - current")
        assertEquals("CREATE", current.action());
        String currentHeading = jdbc.queryForObject("""
            SELECT c.COAacct_sum FROM glcontrol g JOIN coa c ON c.COABR_CODE = g.GLControlBR_CODE AND c.COAID = g.GLControlACCT_CODE
            WHERE g.GLControlSLC_CODE = 12 AND g.GLControlSLE_CODE = 11 AND g.GLControlCTS_NUM = 11 GROUP BY c.COAacct_sum ORDER BY COUNT(*) DESC LIMIT 1""", String.class);
        assertEquals(currentHeading, current.heading());
        assertTrue(current.account().startsWith(currentHeading));
        assertEquals("Zz plan loan - current", current.accountName());
        // service fee: one account shared by most types, so it is used, not made
        assertEquals("SHARE", plan.stream().filter((r) -> r.key().equals("31/99")).findFirst().orElseThrow().action());
        assertTrue(plan.stream().noneMatch((r) -> r.action().equals("CHOOSE")), "every link is learned from the other types");

        var wired = setup.applyAccountPlan(made.code(), new LoanSetupController.PlanIn(Map.of(), "plan test"), me());
        assertEquals(7, wired.size());
        assertTrue(setup.types(me()).stream().filter((t) -> t.code() == made.code()).findFirst().orElseThrow().missingLinks().isEmpty(), "the type is complete");
        assertEquals("Zz plan loan - current", jdbc.queryForObject("SELECT COADesc FROM coa WHERE COABR_CODE = 1 AND COAID = ?", String.class, current.account()));
        assertTrue(jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'chart.account.create' AND entity_id = ?", Integer.class, "1/" + current.account()) == 1);
        assertTrue(setup.accountPlan(made.code(), me()).stream().allMatch((r) -> r.action().equals("LINKED")), "a second look finds nothing left to do");
    }

    @Test void principalCannotBeLinkedUnderTheHeadingOfAnotherStatus() {
        var made = setup.create(form("ZZ Guard Loan", "guard test"), source, me());
        // an account under the heading where the cooperative keeps restructured principal, offered for past-due principal
        String restructured = jdbc.queryForObject("""
            SELECT g.GLControlACCT_CODE FROM glcontrol g WHERE g.GLControlSLC_CODE = 12 AND g.GLControlSLE_CODE = 11 AND g.GLControlCTS_NUM = 14 AND g.GLControlSLT_CODE = ?""", String.class, source);
        ResponseStatusException e = assertThrows(ResponseStatusException.class,
            () -> setup.changeLink(made.code(), new LoanSetupController.LinkIn(11, 12, restructured, "guard test"), me()));
        assertTrue(e.getReason().contains("where this cooperative keeps principal restructured"), e.getReason());
    }

    @Test void aTypeShowsWhereItsPrincipalInterestAndPenaltyPostInTheChart() {
        var wired = setup.accounts(source, me());
        long expected = jdbc.queryForObject("SELECT COUNT(*) FROM glcontrol WHERE GLControlSLC_CODE = 12 AND GLControlSLT_CODE = ?", Long.class, source);
        assertEquals(expected, wired.size());
        assertTrue(wired.stream().anyMatch((a) -> a.event() == 11 && a.statusName() != null), "principal is shown per loan status");
        assertTrue(wired.stream().anyMatch((a) -> a.event() == 23 && a.what().startsWith("Interest paid")));
        assertTrue(wired.stream().allMatch((a) -> a.account() != null && !a.account().isBlank()));
    }

    @Test void ledgerLinksCanBeChangedRemovedAndAddedBackWithAReasonAndAnAuditRow() {
        int made = setup.create(form("ZZ Link Loan", "pilot"), source, me()).code();
        String other = jdbc.queryForObject("SELECT COAID FROM coa WHERE COABR_CODE = 1 AND COAacct_tag = 'D' AND COALESCE(COAisdisabled, 0) = 0 AND COAID NOT IN (SELECT GLControlACCT_CODE FROM glcontrol WHERE GLControlSLT_CODE = ?) LIMIT 1", String.class, made);

        var changed = setup.changeLink(made, new LoanSetupController.LinkIn(23, null, other, "Move interest income"), me());
        assertTrue(changed.stream().anyMatch((a) -> a.event() == 23 && a.account().equals(other)));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'loan.type.link.change' AND entity_id = ? AND reason = 'Move interest income'", Integer.class, String.valueOf(made)));

        var principal = setup.changeLink(made, new LoanSetupController.LinkIn(11, 12, other, "Past due principal"), me());
        assertTrue(principal.stream().anyMatch((a) -> a.event() == 11 && Integer.valueOf(12).equals(a.status()) && a.account().equals(other)));

        assertThrows(org.springframework.web.server.ResponseStatusException.class, () -> setup.removeLink(made, 23, null, "no", me()));
        var has42 = setup.accounts(made, me()).stream().anyMatch((a) -> a.event() == 42);
        if (has42) {
            var gone = setup.removeLink(made, 42, null, "Not used", me());
            assertTrue(gone.stream().noneMatch((a) -> a.event() == 42));
            var back = setup.addLink(made, new LoanSetupController.LinkIn(42, null, other, "Needed again"), me());
            assertTrue(back.stream().anyMatch((a) -> a.event() == 42 && a.account().equals(other)));
            assertThrows(org.springframework.web.server.ResponseStatusException.class, () -> setup.addLink(made, new LoanSetupController.LinkIn(42, null, other, "Twice"), me()));
        }
    }

    @Test void ledgerLinksRefuseUnknownHeadingOrSwitchedOffAccountsAndAMissingReason() {
        int made = setup.create(form("ZZ Link Guard", "pilot"), source, me()).code();
        String heading = jdbc.queryForObject("SELECT COAID FROM coa WHERE COABR_CODE = 1 AND COAacct_tag = 'S' LIMIT 1", String.class);
        assertThrows(org.springframework.web.server.ResponseStatusException.class, () -> setup.changeLink(made, new LoanSetupController.LinkIn(23, null, heading, "Heading"), me()));
        assertThrows(org.springframework.web.server.ResponseStatusException.class, () -> setup.changeLink(made, new LoanSetupController.LinkIn(23, null, "NOPE-1", "Unknown"), me()));
        String any = jdbc.queryForObject("SELECT COAID FROM coa WHERE COABR_CODE = 1 AND COAacct_tag = 'D' AND COALESCE(COAisdisabled, 0) = 0 LIMIT 1", String.class);
        assertThrows(org.springframework.web.server.ResponseStatusException.class, () -> setup.changeLink(made, new LoanSetupController.LinkIn(23, null, any, " "), me()));
        assertThrows(org.springframework.web.server.ResponseStatusException.class, () -> setup.changeLink(made, new LoanSetupController.LinkIn(11, null, any, "No status"), me()));
    }

    @Test void theDayCountIsSavedAndKeptWhenTheFormDoesNotSayAndRefusedWhenWrong() {
        var made = setup.create(form("ZZ Test Loan", "pilot"), source, me());
        var with = new LoanSetupController.TypeForm("ZZ Test Loan", null, 12, 4, 4, 4, 3, new BigDecimal("9.50"), new BigDecimal("36.00"), new BigDecimal("1.00"), 2, true, 50, 365, false, "annuity", 1);
        assertEquals(1, setup.update(made.code(), with, me()).dayCount());
        assertEquals(3, setup.update(made.code(), with, me()).amortization());
        var real = new LoanSetupController.TypeForm("ZZ Test Loan", null, 12, 4, 4, 4, 3, new BigDecimal("9.50"), new BigDecimal("36.00"), new BigDecimal("1.00"), 2, true, 50, 365, false, "real days", 2);
        assertEquals(2, setup.update(made.code(), real, me()).dayCount());
        // a form that does not carry it leaves it alone
        assertEquals(2, setup.update(made.code(), form("ZZ Test Loan", "no change to days"), me()).dayCount());
        var bad = new LoanSetupController.TypeForm("ZZ Test Loan", null, 12, 4, 4, 4, 3, new BigDecimal("9.50"), null, null, null, false, null, 365, false, "r", 3);
        assertThrows(ResponseStatusException.class, () -> setup.update(made.code(), bad, me()));
    }

    @Test void editingChangesOnlyWhatWasGivenAndRecordsBeforeAndAfter() {
        var made = setup.create(form("ZZ Test Loan", "pilot"), source, me());
        var f = new LoanSetupController.TypeForm("ZZ Test Loan", null, 12, 4, 4, 4, 1, new BigDecimal("11.00"), new BigDecimal("36.00"), new BigDecimal("1.00"), 2, true, 50, 365, false, "rate review");
        var changed = setup.update(made.code(), f, me());
        assertEquals(0, new BigDecimal("11.00").compareTo(changed.interestRate()));
        String prev = jdbc.queryForObject("SELECT prev_value FROM ecis_audit_log WHERE action = 'loan.type.update' ORDER BY id DESC LIMIT 1", String.class);
        String next = jdbc.queryForObject("SELECT new_value FROM ecis_audit_log WHERE action = 'loan.type.update' ORDER BY id DESC LIMIT 1", String.class);
        assertTrue(prev.contains("SLTypeINT_RATE") && prev.contains("9.5"), prev);
        assertTrue(next.contains("11"), next);
        assertFalse(next.contains("SLTypeM_DESC"), "the name did not change");
    }

    @Test void disablingHidesTheTypeFromNewApplications() {
        var made = setup.create(form("ZZ Test Loan", "pilot"), source, me());
        var off = new LoanSetupController.TypeForm("ZZ Test Loan", null, 12, 4, 4, 4, 1, new BigDecimal("9.50"), new BigDecimal("36.00"), new BigDecimal("1.00"), 2, true, 50, 365, true, "withdrawn");
        assertTrue(setup.update(made.code(), off, me()).disabled());
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'loan.type.disable'", Integer.class));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM sltype WHERE SLTypeSLC_CODE = 12 AND SLTypeSLT_CODE = ? AND SLTypeIsDisabled = 1", Integer.class, made.code()));
    }

    @Test void badValuesAreRefused() {
        assertThrows(ResponseStatusException.class, () -> setup.create(form("", "r"), source, me()));
        assertThrows(ResponseStatusException.class, () -> setup.create(form("N".repeat(101), "r"), source, me()));
        var rate = new LoanSetupController.TypeForm("ZZ Test Loan", null, 12, 4, 4, 4, 1, new BigDecimal("150"), null, null, null, false, null, 365, false, "r");
        assertThrows(ResponseStatusException.class, () -> setup.create(rate, source, me()));
        var days = new LoanSetupController.TypeForm("ZZ Test Loan", null, 12, 4, 4, 4, 1, new BigDecimal("5"), null, null, null, false, null, 300, false, "r");
        assertThrows(ResponseStatusException.class, () -> setup.create(days, source, me()));
        var half = new LoanSetupController.TypeForm("ZZ Test Loan", null, 12, null, 4, 4, 1, new BigDecimal("5"), null, null, null, false, null, 365, false, "r");
        assertThrows(ResponseStatusException.class, () -> setup.create(half, source, me()), "a term needs its unit");
        var weeks = new LoanSetupController.TypeForm("ZZ Test Loan", null, 12, 2, 4, 4, 1, new BigDecimal("5"), null, null, null, false, null, 365, false, "r");
        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> setup.create(weeks, source, me()), "a term counted in weeks");
        assertTrue(e.getReason().contains("months or years"));
        var years = new LoanSetupController.TypeForm("ZZ Years Loan", null, 3, 7, 4, 4, 1, new BigDecimal("5"), null, null, null, false, null, 365, false, "r");
        assertEquals("ZZ Years Loan", setup.create(years, source, me()).name());
    }

    @Test void twoTypesCannotShareAName() {
        setup.create(form("ZZ Test Loan", "r"), source, me());
        assertThrows(ResponseStatusException.class, () -> setup.create(form("zz test loan", "r"), source, me()));
    }

    @Test void purposesAndCollateralTypesCanBeAddedRenamedAndDeletedWhenUnused() {
        var p = setup.addPurpose(new LoanSetupController.Named("ZZ Purpose", 1, "new use"), me());
        assertEquals("ZZ Purpose 2", setup.renamePurpose(p.id(), new LoanSetupController.Named("ZZ Purpose 2", null, "typo"), me()).name());
        setup.deletePurpose(p.id(), "not needed", me());
        assertTrue(setup.purposes().stream().noneMatch((x) -> x.id() == p.id()));
        assertThrows(ResponseStatusException.class, () -> setup.addCollateralType(new LoanSetupController.Named("ZZ Collateral", null, "new"), me()), "its kind is required");
        var c = setup.addCollateralType(new LoanSetupController.Named("ZZ Collateral", null, "new", "CHATTEL"), me());
        assertEquals("C", jdbc.queryForObject("SELECT CollateralTypeOLDID FROM collateraltype WHERE CollateralTypeID = ?", String.class, c.id()));
        assertEquals("REAL_ESTATE", setup.renameCollateralType(c.id(), new LoanSetupController.Named("ZZ Collateral", null, "kind", "REAL_ESTATE"), me()).kind());
        assertEquals("REAL_ESTATE", setup.renameCollateralType(c.id(), new LoanSetupController.Named("ZZ Land", null, "name only"), me()).kind(), "a rename keeps the kind");
        setup.deleteCollateralType(c.id(), "not needed", me());
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'loan.purpose.delete'", Integer.class));
        assertThrows(ResponseStatusException.class, () -> setup.addPurpose(new LoanSetupController.Named("Business Capital", 1, "dup"), me()));
    }

    @Test void aPurposeInUseCannotBeDeleted() {
        Integer used = jdbc.queryForObject("SELECT MIN(LoanPURPOSE) FROM loan WHERE LoanPURPOSE IS NOT NULL", Integer.class);
        assumeTrue(used != null);
        assertThrows(ResponseStatusException.class, () -> setup.deletePurpose(used, "try", me()));
    }

    @Test @WithMockUser(username = "tester", roles = "USER") void onlyAdministratorsMayUseIt() {
        assertThrows(AccessDeniedException.class, () -> setup.types(me()));
        assertThrows(AccessDeniedException.class, () -> setup.create(form("ZZ Test Loan", "r"), source, me()));
    }
}
