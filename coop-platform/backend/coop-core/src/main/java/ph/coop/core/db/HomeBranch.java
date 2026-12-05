package ph.coop.core.db;

import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import ph.coop.core.connection.OnConnectionSwitch;

/**
 * The branch code of the connected database. Each database is one cooperative with one branch code (its units are departments), so the code is read from
 * the database itself (its chart of accounts, else its users) instead of being assumed; 1 only for an empty database, where nothing exists yet to belong to
 * another code. Read once per connection; {@link #code()} is static so the rules and reports that used a fixed branch 1 can ask it without being rewired.
 */
@Component
public class HomeBranch implements OnConnectionSwitch {

    private static volatile HomeBranch instance;
    private volatile Integer cached;
    private final JdbcTemplate jdbc;

    HomeBranch(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
        instance = this;
    }

    /** The connected database's branch code (1 before the server has started, as in unit tests that need no database). */
    public static int code() {
        HomeBranch h = instance;
        return h == null ? 1 : h.read();
    }

    int read() {
        Integer c = cached;
        if (c != null) return c;
        c = first("SELECT MIN(COABR_CODE) FROM coa");
        if (c == null) c = first("SELECT MIN(AccessBR_CODE) FROM access");
        if (c == null) return 1;
        cached = c;
        return c;
    }

    private Integer first(String sql) {
        try {
            List<Integer> v = jdbc.queryForList(sql, Integer.class);
            return v.isEmpty() ? null : v.get(0);
        } catch (RuntimeException e) {
            return null;
        }
    }

    @Override
    public void connectionSwitched() {
        cached = null;
    }
}
