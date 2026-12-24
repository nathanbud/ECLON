package ph.coop.cic.backup;

import static ph.coop.cic.web.ApiErrors.notFound;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import ph.coop.cic.audit.AuditLog;

/** The database backups the backup container makes (docker-compose.yml), for administrators to see and to keep a copy elsewhere. Read only: nothing is made, removed or put back here. */
@RestController
@PreAuthorize("hasRole('ADMIN')")
public class BackupController {

    /** As the backup container names them; anything else in the folder is neither shown nor served. */
    private static final String NAME = "cic-\\d{8}-\\d{6}\\.dump";
    private static final DateTimeFormatter STAMP = DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss");
    /** One is made every 24 hours; the same limit as the container's health check. */
    private static final int LATE_HOURS = 26;

    private final JdbcTemplate jdbc;
    private final String dir;

    BackupController(JdbcTemplate jdbc, @Value("${cic.backup-dir}") String dir) {
        this.jdbc = jdbc;
        this.dir = dir;
    }

    @GetMapping("/api/backups")
    public Map<String, Object> list() throws IOException {
        List<Map<String, Object>> items = new ArrayList<>();
        boolean setUp = !dir.isBlank() && Files.isDirectory(Path.of(dir));
        LocalDateTime newest = null;
        if (setUp) {
            List<Path> files;
            try (Stream<Path> s = Files.list(Path.of(dir))) {
                files = s.filter((p) -> p.getFileName().toString().matches(NAME)).sorted(Comparator.reverseOrder()).toList();
            }
            for (Path p : files) {
                String name = p.getFileName().toString();
                LocalDateTime at = LocalDateTime.parse(name.substring(4, 19), STAMP);
                if (newest == null) newest = at;
                items.add(Map.of("name", name, "at", at.toString(), "size", Files.size(p)));
            }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("setUp", setUp);
        out.put("late", setUp && (newest == null || newest.isBefore(LocalDateTime.now().minusHours(LATE_HOURS))));
        out.put("items", items);
        return out;
    }

    @GetMapping("/api/backups/{name}/file")
    public ResponseEntity<FileSystemResource> file(@PathVariable String name, Authentication auth) {
        Path p = name.matches(NAME) && !dir.isBlank() ? Path.of(dir, name) : null;
        if (p == null || !Files.isReadable(p)) throw notFound("There is no backup " + name + " any more. Nothing was downloaded. Refresh the page and choose another.");
        AuditLog.write(jdbc, auth.getName(), "backup.downloaded", "backup", name, null, "whole database, not encrypted", null);
        return ResponseEntity.ok()
            .header("Content-Disposition", "attachment; filename=\"" + name + "\"")
            .header("X-Content-Type-Options", "nosniff")
            .contentType(MediaType.APPLICATION_OCTET_STREAM)
            .body(new FileSystemResource(p));
    }
}
