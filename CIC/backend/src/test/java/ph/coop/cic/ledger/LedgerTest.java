package ph.coop.cic.ledger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.cic.cic.CicController;
import ph.coop.cic.imports.ImportController;

/**
 * A month in the loan ledger: start from the sample import (as at 2025-11-30), add a schedule, record and reverse payments, change a status, add a member and a loan,
 * upload payments, make December's import from the ledger, send it, and find December closed. Rolled back.
 */
@SpringBootTest
@ActiveProfiles("test")
@EnabledIfEnvironmentVariable(named = "CIC_DB_PASSWORD", matches = ".+")
@Transactional
class LedgerTest {

    @Autowired LedgerController ledger;
    @Autowired ImportController imports;
    @Autowired CicController cic;
    @Autowired JdbcTemplate jdbc;
    @Autowired javax.sql.DataSource db;

    private final Authentication officer = new TestingAuthenticationToken("officer", "x", "ROLE_CIC_OFFICER");
    private final Authentication admin = new TestingAuthenticationToken("boss", "x", "ROLE_ADMIN");

    @BeforeEach
    void ready() {
        SecurityContextHolder.getContext().setAuthentication(admin);
        jdbc.update("UPDATE cic_setting SET value = 'CO008840' WHERE key = 'provider_code'");
        jdbc.update("UPDATE cic_setting SET value = 'true' WHERE key = 'mapping_confirmed'");
        // the test database may hold earlier work; this test starts its own ledger (rolled back with it)
        jdbc.update("DELETE FROM cic_ledger_start");
    }

    private long importSamples() throws Exception {
        Map<String, Object> r = imports.upload("2025-11-30", null, file("borrowers", "borrowers.csv"), file("loans", "loans.csv"), "test", officer);
        assertEquals(true, r.get("imported"), r.toString());
        return ((Number) ((Map<?, ?>) r.get("import")).get("id")).longValue();
    }

    private static MockMultipartFile file(String part, String name) throws Exception {
        return new MockMultipartFile(part, name, "text/csv", Files.readAllBytes(Path.of("../samples", name)));
    }

    private long loanId(int type, long ref) {
        return jdbc.queryForObject("SELECT id FROM cic_loan WHERE branch = 1 AND loan_type = ? AND reference_no = ?", Long.class, type, ref);
    }

    /** 24 monthly instalments adding up to 50,000, the first due 2025-04-01. */
    private static List<LedgerController.InstalmentIn> schedule4321() {
        List<LedgerController.InstalmentIn> s = new ArrayList<>();
        for (int i = 1; i <= 24; i++) {
            s.add(new LedgerController.InstalmentIn(i, LocalDate.of(2025, 4, 1).plusMonths(i - 1).toString(), new BigDecimal(i == 24 ? "2083.41" : "2083.33"), new BigDecimal("716.67")));
        }
        return s;
    }

    @Test
    void aMonthInTheLedger() throws Exception {
        long imp = importSamples();
        Map<String, Object> st = ledger.start(new LedgerController.Start(imp), admin);
        assertEquals(true, st.get("started"));
        assertEquals(3L, st.get("members"));
        assertEquals(3L, st.get("loans"), "the open loans; the one paid off stays with the import");
        assertThrows(ResponseStatusException.class, () -> ledger.start(new LedgerController.Start(imp), admin), "it starts once");
        assertThrows(ResponseStatusException.class, () -> imports.remove(imp, new ImportController.Removal("test"), admin), "the starting import is kept");

        long l = loanId(21, 4321);
        Map<String, Object> opened = ledger.loan(l, "2025-11-30");
        assertEquals(0, new BigDecimal("30123.50").compareTo((BigDecimal) opened.get("balance")), "opened at the import's balance");
        assertNull(opened.get("figures"), "no schedule yet");

        // the schedule must add up to the amount granted
        List<LedgerController.InstalmentIn> wrong = new ArrayList<>(schedule4321());
        wrong.remove(23);
        assertThrows(ResponseStatusException.class, () -> ledger.schedule(l, new LedgerController.ScheduleIn(wrong, null), officer));
        ledger.schedule(l, new LedgerController.ScheduleIn(schedule4321(), null), officer);
        assertThrows(ResponseStatusException.class, () -> ledger.schedule(l, new LedgerController.ScheduleIn(schedule4321(), " "), officer), "replacing needs a reason");

        // payments: before the start and above the balance are refused
        assertThrows(ResponseStatusException.class, () -> ledger.pay(l, new LedgerController.PaymentIn("2025-11-20", new BigDecimal("100"), null, null, null), officer));
        assertThrows(ResponseStatusException.class, () -> ledger.pay(l, new LedgerController.PaymentIn("2025-12-10", new BigDecimal("40000"), null, null, null), officer));
        ledger.pay(l, new LedgerController.PaymentIn("2025-12-01", new BigDecimal("2000.00"), new BigDecimal("800.00"), "OR-1", null), officer);
        assertThrows(ResponseStatusException.class, () -> ledger.pay(l, new LedgerController.PaymentIn("2025-12-02", new BigDecimal("1"), null, "OR-1", null), officer), "same receipt");
        ledger.pay(l, new LedgerController.PaymentIn("2025-12-05", new BigDecimal("500.00"), null, "OR-2", null), officer);
        long wrongPayment = jdbc.queryForObject("SELECT id FROM cic_loan_entry WHERE loan_id = ? AND receipt_no = 'OR-2'", Long.class, l);
        assertThrows(ResponseStatusException.class, () -> ledger.reverse(wrongPayment, new LedgerController.Reason(""), officer), "a reason");
        ledger.reverse(wrongPayment, new LedgerController.Reason("keyed on the wrong loan"), officer);
        assertThrows(ResponseStatusException.class, () -> ledger.reverse(wrongPayment, new LedgerController.Reason("again"), officer), "once");
        Map<String, Object> dec = ledger.loan(l, "2025-12-31");
        assertEquals(0, new BigDecimal("28123.50").compareTo((BigDecimal) dec.get("balance")));
        assertEquals("2025-12-01", dec.get("last_payment_on"), "the reversed one does not count");
        assertThrows(Exception.class, () -> jdbc.update("UPDATE cic_loan_entry SET principal = 0 WHERE id = ?", wrongPayment), "insert-only");
    }

    @Test
    void aFeeIsOwedUntilPaidAndGoesInTheFile() throws Exception {
        ledger.start(new LedgerController.Start(importSamples()), admin);
        long l = loanId(21, 4321);
        ledger.schedule(l, new LedgerController.ScheduleIn(schedule4321(), null), officer);
        // 19,876.50 of principal paid when the ledger started covers 9 instalments (to December 1), so no interest is owed: only the fee
        ledger.fee(l, new LedgerController.FeeIn("2025-12-02", new BigDecimal("150.00"), "late payment"), officer);
        assertEquals("150.00", charges(l));
        assertThrows(ResponseStatusException.class, () -> ledger.fee(l, new LedgerController.FeeIn("2025-11-02", new BigDecimal("1"), null), officer), "before the start");
        assertThrows(ResponseStatusException.class, () -> ledger.fee(l, new LedgerController.FeeIn("2025-12-02", BigDecimal.ZERO, null), officer));
        ledger.pay(l, new LedgerController.PaymentIn("2025-12-03", null, new BigDecimal("60.00"), "OR-1", null), officer);
        assertEquals("90.00", charges(l));
        long made = ((Number) ((Map<?, ?>) ledger.snapshot(new LedgerController.SnapshotIn("2025-12-31", null), officer).get("import")).get("id")).longValue();
        assertEquals(0, new BigDecimal("90").compareTo(jdbc.queryForObject("SELECT unpaid_charges FROM cic_import_loan WHERE import_id = ? AND reference_no = 4321", BigDecimal.class, made)));
        long fee = jdbc.queryForObject("SELECT id FROM cic_loan_entry WHERE loan_id = ? AND kind = 'FEE'", Long.class, l);
        ledger.reverse(fee, new LedgerController.Reason("waived"), officer);
        assertEquals("0.00", charges(l));
        // paying a leftover charge after the principal does not move the date the loan was paid off
        ledger.pay(l, new LedgerController.PaymentIn("2025-12-10", new BigDecimal("30123.50"), null, "OR-2", null), officer);
        ledger.pay(l, new LedgerController.PaymentIn("2025-12-12", null, new BigDecimal("5.00"), "OR-3", null), officer);
        assertEquals("2025-12-10", ledger.loan(l, "2025-12-31").get("paid_off_on"));
        assertThrows(ResponseStatusException.class, () -> ledger.fee(l, new LedgerController.FeeIn("2025-12-13", BigDecimal.TEN, null), officer), "paid off");
    }

    private String charges(long loan) {
        return ((LoanStanding.Figures) ledger.loan(loan, "2025-12-31").get("figures")).unpaidCharges().toPlainString();
    }

    @Test
    void generatingTakesTheLedgerAsItStands() throws Exception {
        ledger.start(new LedgerController.Start(importSamples()), admin);
        long l = loanId(21, 4321);
        ledger.pay(l, new LedgerController.PaymentIn("2025-12-01", new BigDecimal("2000.00"), new BigDecimal("800.00"), "OR-1", null), officer);
        long batch = ((Number) cic.create(new CicController.NewBatch("Standard", "2025-12-29", "1.0", "test"), officer).get("id")).longValue();

        assertEquals("VALIDATED", cic.generate(batch, 0, officer).get("status"), "no import was made by hand");
        assertEquals(1, scheduleErrors(batch, 4321), "whether it is past due is not known");
        ledger.schedule(l, new LedgerController.ScheduleIn(schedule4321(), null), officer);
        cic.generate(batch, 0, officer);
        assertEquals(0, scheduleErrors(batch, 4321), "the schedule uploaded since is used");
        assertEquals(0, new BigDecimal("28123.50").compareTo(sentBalance(batch)), "the payment counts");
        long first = importOf(batch);
        cic.generate(batch, 0, officer);
        assertEquals(first, importOf(batch), "nothing changed in the ledger: the same import");

        ledger.pay(l, new LedgerController.PaymentIn("2025-12-05", new BigDecimal("123.50"), null, "OR-2", null), officer);
        cic.generate(batch, 0, officer);
        assertEquals(0, new BigDecimal("28000.00").compareTo(sentBalance(batch)), "a payment recorded later counts when generated again");
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM cic_import WHERE id = ?", Integer.class, first), "the copy it replaced is not kept");
        assertChangesWait();

        // an uploaded import of the date is used as it is, whatever the ledger says
        Map<String, Object> up = imports.upload("2025-12-29", null, file("borrowers", "borrowers.csv"), file("loans", "loans.csv"), "test", officer);
        ledger.pay(l, new LedgerController.PaymentIn("2025-12-06", new BigDecimal("1.00"), null, "OR-3", null), officer);
        cic.generate(batch, 0, officer);
        assertEquals(((Number) ((Map<?, ?>) up.get("import")).get("id")).longValue(), importOf(batch));
    }

    /** While an import is being made from the ledger, another person's change (its audit entry) waits until it is saved. */
    private void assertChangesWait() throws Exception {
        try (var other = db.getConnection()) {
            other.setAutoCommit(false);
            try (var s = other.createStatement()) {
                s.execute("SET LOCAL lock_timeout = '300ms'");
                assertThrows(java.sql.SQLException.class, () -> s.execute("LOCK TABLE cic_audit_log IN ROW EXCLUSIVE MODE"));
            } finally {
                other.rollback();
                other.setAutoCommit(true);
            }
        }
    }

    private int scheduleErrors(long batch, long reference) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM cic_validation v JOIN cic_record r ON r.id = v.record_id WHERE v.batch_id = ? AND v.field = 'Schedule' AND v.severity = 'ERROR' AND r.contract_no LIKE ?",
            Integer.class, batch, "%" + reference);
    }

    private long importOf(long batch) {
        return jdbc.queryForObject("SELECT import_id FROM cic_batch WHERE id = ?", Long.class, batch);
    }

    private BigDecimal sentBalance(long batch) {
        return jdbc.queryForObject("SELECT balance FROM cic_import_loan WHERE import_id = ? AND reference_no = 4321", BigDecimal.class, importOf(batch));
    }

    @Test
    void decemberIsMadeFromTheLedgerAndThenClosed() throws Exception {
        long imp = importSamples();
        ledger.start(new LedgerController.Start(imp), admin);
        long l = loanId(21, 4321);
        ledger.schedule(l, new LedgerController.ScheduleIn(schedule4321(), null), officer);

        // a new member and loan, a status change, and payments uploaded
        ledger.addMember(new LedgerController.MemberIn(1, 100009, Map.of("last_name", "Reyes", "first_name", "Ana", "gender", "F", "civil_status", "Single", "tin", "111-222-333"), null), officer);
        assertThrows(ResponseStatusException.class, () -> ledger.changeMember(1, 100009, new LedgerController.MemberIn(null, null, Map.of("last_name", "Reyes", "first_name", "Anna"), ""), officer));
        ledger.changeMember(1, 100009, new LedgerController.MemberIn(null, null, Map.of("last_name", "Reyes", "first_name", "Anna", "gender", "F", "tin", "111-222-333"), "spelling"), officer);
        ledger.addLoan(new LedgerController.LoanIn(1, 100009, 21, "Regular loan", 5000L, 15, new BigDecimal("12000.00"), "2025-12-10", "2026-12-10", "Monthly",
            List.of(new LedgerController.InstalmentIn(1, "2026-01-10", new BigDecimal("12000.00"), new BigDecimal("600.00")))), officer);
        ledger.status(loanId(30, 77), new LedgerController.StatusIn("Litigation", "2025-12-20", "filed in court"), officer);
        String csv = "branch,loan_type,reference_no,paid_on,principal,interest,receipt_no\n1,21,4321,2025-12-01,2000,800,OR-1\n1,21,4322,2025-12-15,1000,200,OR-9\n";
        Map<String, Object> up = ledger.uploadPayments(new MockMultipartFile("file", "dec.csv", "text/csv", csv.getBytes(StandardCharsets.UTF_8)), officer);
        assertEquals(2, up.get("saved"), up.toString());
        String bad = "branch,loan_type,reference_no,paid_on,principal\n1,21,4321,2025-12-02,10\n1,21,99999,2025-12-02,10\n";
        Map<String, Object> refused = ledger.uploadPayments(new MockMultipartFile("file", "bad.csv", "text/csv", bad.getBytes(StandardCharsets.UTF_8)), officer);
        assertEquals(0, refused.get("saved"), "all or nothing");
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM cic_loan_entry WHERE loan_id = ? AND kind = 'PAYMENT'", Integer.class, l));

        Map<String, Object> made = ledger.snapshot(new LedgerController.SnapshotIn("2025-12-31", null), officer);
        long decImport = ((Number) ((Map<?, ?>) made.get("import")).get("id")).longValue();
        Map<String, Object> row = jdbc.queryForMap("SELECT * FROM cic_import_loan WHERE import_id = ? AND reference_no = 4321", decImport);
        assertEquals(0, new BigDecimal("28123.50").compareTo((BigDecimal) row.get("balance")));
        assertEquals(24, row.get("instalments"));
        assertEquals(0, row.get("overdue_instalments"), "paid ahead of the schedule");
        assertEquals(java.sql.Date.valueOf("2026-01-01"), row.get("next_due_on"));
        assertEquals(14, jdbc.queryForObject("SELECT status FROM cic_import_loan WHERE import_id = ? AND reference_no = 77", Integer.class, decImport), "in litigation");
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM cic_import_borrower WHERE import_id = ? AND member_no = 100009 AND first_name = 'Anna'", Integer.class, decImport));
        assertEquals(4, jdbc.queryForObject("SELECT COUNT(*) FROM cic_import_loan WHERE import_id = ?", Integer.class, decImport), "three open and the new one");

        // the batch of December uses it, and once its file is generated December is closed
        long batch = ((Number) cic.create(new CicController.NewBatch("Standard", "2025-12-31", "1.0", "test"), officer).get("id")).longValue();
        assertEquals("VALIDATED", cic.generate(batch, 0, officer).get("status"));
        cic.approve(batch, new CicController.Approval(true, "ok"), officer);
        cic.submit(batch, officer);
        var closed = assertThrows(ResponseStatusException.class, () -> ledger.pay(l, new LedgerController.PaymentIn("2025-12-20", new BigDecimal("10"), null, null, null), officer));
        assertTrue(closed.getReason().contains("already generated"), closed.getReason());
        ledger.pay(l, new LedgerController.PaymentIn("2026-01-02", new BigDecimal("10"), null, null, null), officer);
    }
}
