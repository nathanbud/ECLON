package ph.coop.core.frontoffice;


import ph.coop.core.audit.AuditLog;import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.db.Db;
import ph.coop.core.frontoffice.FrontOfficeAccess.Perms;
import ph.coop.core.frontoffice.HandoverRules.Drawer;
import ph.coop.core.frontoffice.MemberLedgerPoster.Person;

/**
 * Moves cash between the vault and a bank account, as the old system's Bank Deposit (module 5, type 33) and Bank Withdrawal (type 35) did; see
 * documentation/bank-cash-posting-map.md. Only the head cashier does it, it posts at once, and each posting is two transdt lines (vault, bank), two gltrans
 * lines and the count by note and coin in denomsum / denomdtl. A deposit of cheques takes them from the vault's cheque account (100111, sub-ledger type 3, event 51) with no count.
 */
@RestController
@RequestMapping("/api/front-office/bank-cash")
class BankCashController {

    static final int MODULE = 5, DEPOSIT = 33, WITHDRAWAL = 35, BANK_CLASS = 11, BANK_TYPE = 2;

    record BankRow(int bankId, String name, String ledgerAccount, int event) {}

    /** cheques: the deposit takes the cheques the vault holds (100111, event 51) instead of cash; no count by note and coin is needed. */
    record Request(int bankId, BigDecimal amount, Map<Integer, Integer> counts, String remarks, boolean cheques) {
        Request(int bankId, BigDecimal amount, Map<Integer, Integer> counts, String remarks) { this(bankId, amount, counts, remarks, false); }
    }

    record Posted(int year, long controlNo, String documentNo, String bank, BigDecimal amount, BigDecimal vaultAfter) {}

    private final FrontOfficeAccess access;

    private final ph.coop.core.businessday.BusinessDay businessDay;
    private final MemberLedgerPoster poster;
    private final JdbcTemplate jdbc;
    private final Db db;
    private final Clock clock;
    private final DrawerBalances balances;
    private final TransactionTemplate tx;

    @org.springframework.beans.factory.annotation.Autowired
    CashAccounts cashAccounts;

    private final ph.coop.core.accounting.ledger.Ledger ledger;

    BankCashController(FrontOfficeAccess access, MemberLedgerPoster poster, JdbcTemplate jdbc, Db db, Clock clock, DrawerBalances balances, PlatformTransactionManager txm, ph.coop.core.businessday.BusinessDay businessDay,
                       ph.coop.core.accounting.ledger.Ledger ledger) {
        this.ledger = ledger;

        this.businessDay = businessDay;
        this.access = access;
        this.poster = poster;
        this.jdbc = jdbc;
        this.db = db;
        this.clock = clock;
        this.balances = balances;
        this.tx = new TransactionTemplate(txm);
    }

    /** The bank accounts the ledger knows: glcontrol rows of class 11 type 2 with event 61 (current) or 62 (savings), the number being the bank's id in bankcode. */
    @GetMapping("/banks")
    List<BankRow> banks(Authentication auth) {
        Perms perms = access.of(auth);
        return banksOf(perms.branch());
    }

    private List<BankRow> banksOf(int branch) {
        return jdbc.query("""
                SELECT g.GLControlCTS_NUM, COALESCE(NULLIF(b.BCDesc, ''), CONCAT('Bank ', g.GLControlCTS_NUM)), g.GLControlACCT_CODE, g.GLControlSLE_CODE
                FROM glcontrol g LEFT JOIN bankcode b ON b.BCBR_CODE = g.GLControlBR_CODE AND b.BCID = g.GLControlCTS_NUM
                WHERE g.GLControlBR_CODE = ? AND g.GLControlSLC_CODE = ? AND g.GLControlSLT_CODE = ? AND g.GLControlSLE_CODE IN (61, 62)
                ORDER BY 2, 1
                """, (rs, i) -> new BankRow(rs.getInt(1), rs.getString(2), rs.getString(3), rs.getInt(4)), branch, BANK_CLASS, BANK_TYPE);
    }

    @PostMapping("/deposits")
    Posted deposit(@RequestBody Request req, Authentication auth) {
        return post(req, auth, DEPOSIT);
    }

    @PostMapping("/withdrawals")
    Posted withdraw(@RequestBody Request req, Authentication auth) {
        return post(req, auth, WITHDRAWAL);
    }

    private Posted post(Request req, Authentication auth, int code) {
        Perms perms = access.of(auth);
        access.requireNew(perms, code);
        Person p = poster.person(auth.getName());
        if (!p.head()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the head cashier moves cash between the vault and a bank.");
        if (p.dept() <= 0) throw ph.coop.core.web.AccessNeeded.department("Your account has no department set, so this cannot be posted (every entry carries the department of the person who makes it). Request it here, or ask an administrator to set your department in Settings > Users, then try again.");
        if (req.amount() == null || req.amount().signum() <= 0) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter an amount above zero.");
        if (req.amount().stripTrailingZeros().scale() > 2) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "An amount can have at most 2 decimal places (centavos). Round it and try again.");
        BigDecimal amount = req.amount().setScale(2, java.math.RoundingMode.UNNECESSARY);
        Map<Integer, Integer> counts = req.counts() == null ? Map.of() : req.counts();
        Map<Integer, BigDecimal> faces = new LinkedHashMap<>();
        jdbc.query("SELECT ID, AMOUNT FROM denomtype ORDER BY ID", (rs) -> { faces.put(rs.getInt(1), rs.getBigDecimal(2)); });
        List<String> problems = new java.util.ArrayList<>();
        boolean cheques = req.cheques();
        if (cheques && code != DEPOSIT) problems.add("Cheques can only be deposited, not withdrawn.");
        if (cheques) {
            // cheques are an amount only; there is nothing to count
        } else if (counts.isEmpty()) problems.add("Count the notes and coins.");
        else {
            BigDecimal counted = HandoverRules.total(counts, faces);
            if (counted.compareTo(amount) != 0) problems.add("The notes and coins add up to " + counted.setScale(2, java.math.RoundingMode.HALF_UP).toPlainString() + ", not " + amount.toPlainString() + ".");
            if (counts.keySet().stream().anyMatch((k) -> !faces.containsKey(k)) || counts.values().stream().anyMatch((v) -> v < 0)) problems.add("The count has an unknown note or a negative number.");
        }
        if (!problems.isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, String.join(" ", problems));

        return tx.execute((st) -> {
            int branch = p.branch();
            BankRow bank = banksOf(branch).stream().filter((b) -> b.bankId() == req.bankId()).findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "That bank account is not set up in the ledger."));
            Drawer vault = new Drawer(HandoverRules.VAULT, HandoverRules.VAULT_NUMBER);
            BigDecimal vaultBefore = cheques ? balances.chequesOf(branch, vault) : balances.of(branch, vault);
            boolean in = code == DEPOSIT; // a deposit takes cash (or cheques) out of the vault
            if (in && vaultBefore.compareTo(amount) < 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The vault holds only " + vaultBefore.setScale(2, java.math.RoundingMode.HALF_UP).toPlainString() + (cheques ? " in cheques." : "."));
            }
            if (!in) {
                BigDecimal book = jdbc.queryForObject("SELECT COALESCE(SUM(GLTransDR_AMT) + SUM(GLTransCR_AMT), 0) FROM gltrans WHERE GLTransBR_CODE = ? AND GLTransACCT_CODE = ?", BigDecimal.class, branch, bank.ledgerAccount());
                if (book.compareTo(amount) < 0) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The ledger shows only " + book.setScale(2, java.math.RoundingMode.HALF_UP).toPlainString() + " in " + bank.name() + ".");
            }
            LocalDate day = businessDay.postingDate(branch);
            String explanation = ((in ? "CIB-" : "BW ") + bank.name() + (req.remarks() == null || req.remarks().isBlank() ? "" : " " + req.remarks().trim()));
            String vaultAccount = cheques ? cashAccounts.cheques(branch, HandoverRules.VAULT, HandoverRules.VAULT_NUMBER) : cashAccounts.cash(branch, HandoverRules.VAULT, HandoverRules.VAULT_NUMBER);
            int vaultType = cheques ? 3 : 1, vaultEvent = cheques ? HandoverRules.chequeEvent(HandoverRules.VAULT) : HandoverRules.VAULT;
            // deposit: the vault is credited and the bank debited; withdrawal: the other way round. The posting engine writes it.
            BigDecimal vaultAmount = in ? amount.negate() : amount;
            String key = ph.coop.core.accounting.ledger.RequestKeys.current("bank-cash", auth.getName());
            var written = ledger.write(new ph.coop.core.accounting.ledger.Voucher(key == null ? "bank-cash/" + java.util.UUID.randomUUID() : key, auth.getName(), branch, MODULE, code, day,
                explanation, ph.coop.core.accounting.ledger.Voucher.Style.CASH_POSITION, new ph.coop.core.accounting.ledger.Voucher.People(p.id(), 0, p.id()),
                List.of(new ph.coop.core.accounting.ledger.Voucher.Line(vaultAccount, p.dept(), ph.coop.core.accounting.ledger.Money.of(vaultAmount),
                        ph.coop.core.accounting.ledger.Voucher.Member.cashPosition(vaultType, vaultEvent, HandoverRules.VAULT_NUMBER)),
                    new ph.coop.core.accounting.ledger.Voucher.Line(bank.ledgerAccount(), p.dept(), ph.coop.core.accounting.ledger.Money.of(vaultAmount.negate()),
                        ph.coop.core.accounting.ledger.Voucher.Member.cashPosition(BANK_TYPE, bank.event(), bank.bankId()))), null));
            if (written.repeated()) return new Posted(written.year(), written.controlNo(), written.documentNo(), bank.name(), amount, vaultBefore);
            int year = written.year();
            long ctl = written.controlNo();
            String docNo = written.documentNo();
            if (!cheques) {
            long denomSum = db.insertReturningId("INSERT INTO denomsum (BR_CODE, TR_CODE, TR_CTLNO, FROM_USERID, TO_USERID) VALUES (?, ?, ?, ?, ?)", "ID",
                branch, code, ctl, in ? null : p.id(), in ? p.id() : null);
            for (int typeId : faces.keySet()) jdbc.update("INSERT INTO denomdtl (DENOMSUMID, DENOMTYPEID, QTY) VALUES (?, ?, ?)", denomSum, typeId, counts.getOrDefault(typeId, 0));
            }
            balances.changed();
            AuditLog.write(jdbc, auth.getName(), in ? "bank.deposit.post" : "bank.withdrawal.post", "transsum", branch + "/" + year + "/" + MODULE + "/" + code + "/" + ctl, null, bank.name() + " " + amount.toPlainString() + (cheques ? " (cheques)" : "") + " doc " + docNo, null);
            return new Posted(year, ctl, docNo, bank.name(), amount, in ? vaultBefore.subtract(amount) : vaultBefore.add(amount));
        });
    }
}
