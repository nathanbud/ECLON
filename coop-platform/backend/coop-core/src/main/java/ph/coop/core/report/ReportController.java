package ph.coop.core.report;


import ph.coop.core.audit.AuditLog;import java.sql.Timestamp;
import java.time.Clock;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.report.Reports.Info;
import ph.coop.core.report.Reports.Provider;
import ph.coop.core.report.Reports.Report;
import ph.coop.core.report.Reports.Table;

/**
 * Lists and runs the reports (guide phase 20). Which reports a person sees depends on their roles; every run is written to the audit log with its parameters, because the
 * member and loan reports show personal and financial information. Reports only read.
 */
@RestController
@RequestMapping("/api/reports")
class ReportController {

    record Result(Info info, Table table, LocalDateTime ranAt, String ranBy) {}

    private final Map<String, Report> reports = new LinkedHashMap<>();
    private final JdbcTemplate jdbc;
    private final Clock clock;

    ReportController(List<Provider> providers, JdbcTemplate jdbc, Clock clock) {
        for (Provider p : providers) for (Report r : p.reports()) reports.put(r.info().id(), r);
        this.jdbc = jdbc;
        this.clock = clock;
    }

    private static boolean may(Authentication auth, Report r) {
        for (var a : auth.getAuthorities()) {
            String name = a.getAuthority().startsWith("ROLE_") ? a.getAuthority().substring(5) : a.getAuthority();
            if (name.equals("ADMIN") || name.equals("ACCOUNTANT") || name.equals("AUDITOR") || name.equals("BOOKKEEPER") || r.roles().contains(name)) return true;
        }
        return false;
    }

    /** The reports this person may run, in the guide's order. */
    @GetMapping
    List<Info> list(Authentication auth) {
        List<Info> out = new ArrayList<>();
        for (Report r : reports.values()) if (may(auth, r)) out.add(r.info());
        return out;
    }

    record Person(String username, String name) {}

    /** The system users, for a report that asks for one (a "user" parameter): for whoever may run such a report, sign-in name and name only. */
    @GetMapping("/people")
    List<Person> people(Authentication auth) {
        boolean asks = reports.values().stream().anyMatch((r) -> may(auth, r) && r.info().params().stream().anyMatch((p) -> "user".equals(p.type())));
        if (!asks) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "None of the reports you may run asks for a person, so the list of users is not shown.");
        Map<String, Person> out = new LinkedHashMap<>(); // a person set up in more than one branch is listed once
        jdbc.query("SELECT AccessUserName, CONCAT_WS(' ', AccessFName, AccessLName) FROM access WHERE AccessUserName IS NOT NULL AND AccessUserName <> '' ORDER BY AccessUserName, AccessBR_CODE",
            (rs) -> { out.putIfAbsent(rs.getString(1).trim().toLowerCase(), new Person(rs.getString(1).trim(), rs.getString(2) == null ? "" : rs.getString(2).trim())); });
        return new ArrayList<>(out.values());
    }

    @GetMapping("/{id}")
    Result run(@PathVariable String id, @RequestParam Map<String, String> params, Authentication auth) {
        Report r = reports.get(id);
        if (r == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No such report.");
        if (!may(auth, r)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You cannot run this report.");
        Table t = r.run(new Reports.Args(params));
        LocalDateTime now = LocalDateTime.now(clock).withNano(0);
        AuditLog.write(jdbc, auth.getName(), "report.run", "report", id, null, params.toString() + " -> " + t.rows().size() + " rows", null);
        return new Result(r.info(), t, now, auth.getName());
    }
}
