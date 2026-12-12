package ph.coop.core.deposit;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import ph.coop.core.db.Db;

/**
 * The terms a time deposit type offers and the rates for each (owner's request 2026-12-06). A type's own terms are set up in Settings > Products (table
 * {@code ecis_td_term}): each with a standard rate and the lowest and highest a cashier may give without a supervisor. A type with none set up offers what its
 * certificates used in the last year (a rate counts when at least three certificates have it), as before, so nothing changes until terms are set up.
 */
@Component
public class TimeDepositTerms {

    public static final String TABLE = "ecis_td_term";
    static final int CLASS_TD = 24;
    public static final int MAX_TERM_DAYS = 3660;

    /** One term a type offers: its days, its standard rate and the range a cashier may give without a supervisor. */
    public record Rates(int termDays, BigDecimal min, BigDecimal max, BigDecimal usual) {}
    /** A set-up term as kept, switched off ones included. */
    public record Term(int termDays, BigDecimal standard, BigDecimal min, BigDecimal max, boolean disabled, String updatedBy, String updatedAt) {}

    private final JdbcTemplate jdbc;
    private final Db db;
    private final Clock clock;

    public TimeDepositTerms(JdbcTemplate jdbc, Db db, Clock clock) {
        this.jdbc = jdbc;
        this.db = db;
        this.clock = clock;
    }

    /** Whether this database has the table for set-up terms. */
    public boolean ready() {
        return db.tableExists(TABLE);
    }

    /** The terms set up for a type, switched off ones included, shortest first. */
    public List<Term> setUp(int branch, int typeCode) {
        if (!ready()) return List.of();
        return jdbc.query("SELECT term_days, rate_standard, rate_min, rate_max, disabled, updated_by, updated_at FROM " + TABLE
                + " WHERE branch_code = ? AND type_code = ? ORDER BY term_days",
            (rs, i) -> new Term(rs.getInt(1), rs.getBigDecimal(2).stripTrailingZeros(), rs.getBigDecimal(3).stripTrailingZeros(), rs.getBigDecimal(4).stripTrailingZeros(), rs.getBoolean(5),
                rs.getString(6), rs.getTimestamp(7).toLocalDateTime().toString()), branch, typeCode);
    }

    /** What a type offers: its set-up terms that are on when it has any set up, otherwise what its certificates used in the last year. */
    public Map<Integer, Rates> offered(int branch, int typeCode) {
        List<Term> own = setUp(branch, typeCode);
        if (!own.isEmpty()) {
            Map<Integer, Rates> out = new LinkedHashMap<>();
            for (Term t : own) if (!t.disabled()) out.put(t.termDays(), new Rates(t.termDays(), t.min(), t.max(), t.standard()));
            return out;
        }
        return used(branch, typeCode);
    }

    /** Whether a type's terms come from its own setup (true) or from what its certificates used (false). */
    public boolean hasOwn(int branch, int typeCode) {
        return !setUp(branch, typeCode).isEmpty();
    }

    /** The terms used for a type in the year up to the latest placement, with the rates used for each (a rate counts when at least three certificates have it). */
    public Map<Integer, Rates> used(int branch, int typeCode) {
        // one old certificate is dated in 2027, so only dates up to today count as the latest placement
        java.sql.Date last = jdbc.queryForObject("SELECT MAX(TDTR_DATE) FROM td WHERE TDBR_CODE = ? AND TDTR_DATE <= ?", java.sql.Date.class, branch, java.sql.Date.valueOf(LocalDate.now(clock)));
        LocalDate latest = last == null ? null : last.toLocalDate();
        LocalDate from = (latest == null ? LocalDate.now(clock) : latest).minusDays(365);
        Map<Integer, List<Object[]>> byTerm = new LinkedHashMap<>();
        jdbc.query("""
                SELECT TDTERMS, TDINT_RATE, COUNT(*) FROM td WHERE TDBR_CODE = ? AND TDSLC_CODE = ? AND TDSLT_CODE = ? AND TDTR_DATE >= ? AND TDTR_DATE <= ? AND TDINT_RATE > 0
                GROUP BY TDTERMS, TDINT_RATE HAVING COUNT(*) >= 3 ORDER BY TDTERMS, TDINT_RATE
                """, (rs) -> { byTerm.computeIfAbsent(rs.getInt(1), (k) -> new ArrayList<>()).add(new Object[] {rs.getBigDecimal(2), rs.getLong(3)}); },
            branch, CLASS_TD, typeCode, java.sql.Date.valueOf(from), java.sql.Date.valueOf(latest == null ? LocalDate.now(clock) : latest));
        Map<Integer, Rates> out = new LinkedHashMap<>();
        byTerm.forEach((days, rates) -> {
            BigDecimal min = rates.get(0)[0] == null ? BigDecimal.ZERO : (BigDecimal) rates.get(0)[0], max = (BigDecimal) rates.get(rates.size() - 1)[0], usual = min;
            long most = -1;
            for (Object[] r : rates) if ((Long) r[1] > most) { most = (Long) r[1]; usual = (BigDecimal) r[0]; }
            out.put(days, new Rates(days, min, max, usual));
        });
        return out;
    }

    /** What is wrong with a term as typed, empty when it can be kept. {@code maxRate} is the highest rate the cooperative allows (Policies). */
    public static List<String> problems(int termDays, BigDecimal standard, BigDecimal min, BigDecimal max, BigDecimal maxRate) {
        List<String> p = new ArrayList<>();
        if (termDays < 1 || termDays > MAX_TERM_DAYS) p.add("The term must be from 1 to " + MAX_TERM_DAYS + " days.");
        if (standard == null || min == null || max == null) {
            p.add("Give the standard rate and the lowest and highest rate allowed.");
            return p;
        }
        for (BigDecimal r : List.of(standard, min, max)) {
            if (r.signum() <= 0) { p.add("Rates must be more than 0% a year."); break; }
            if (r.stripTrailingZeros().scale() > 5) { p.add("A rate can have at most 5 decimal places."); break; }
        }
        if (min.compareTo(standard) > 0 || standard.compareTo(max) > 0) p.add("The standard rate must be from the lowest to the highest rate allowed.");
        if (maxRate != null && max.compareTo(maxRate) > 0) p.add("The highest rate cannot be above " + maxRate.stripTrailingZeros().toPlainString() + "% a year, the cooperative's limit (Settings > System > Policies).");
        return p;
    }
}
