package ph.coop.cic.backup;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.web.server.ResponseStatusException;

class BackupControllerTest {

    @TempDir Path dir;

    private BackupController backups(String d) {
        return new BackupController(mock(JdbcTemplate.class), d);
    }

    private static String name(LocalDateTime at) {
        return "cic-" + at.format(DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss")) + ".dump";
    }

    @Test
    @SuppressWarnings("unchecked")
    void listsOnlyFinishedBackupsNewestFirstAndSaysWhenTheNewestIsLate() throws Exception {
        assertThat(backups("").list()).containsEntry("setUp", false).containsEntry("late", false);
        assertThat(backups(dir.toString()).list()).containsEntry("late", true);
        LocalDateTime now = LocalDateTime.now();
        String old = name(now.minusHours(30)), fresh = name(now.minusHours(2));
        Files.writeString(dir.resolve(old), "x");
        assertThat(backups(dir.toString()).list()).containsEntry("late", true);
        Files.writeString(dir.resolve(fresh), "xyz");
        Files.writeString(dir.resolve(fresh + ".part"), "half");
        Map<String, Object> out = backups(dir.toString()).list();
        assertThat(out).containsEntry("late", false);
        assertThat((List<Map<String, Object>>) out.get("items")).extracting((m) -> m.get("name")).containsExactly(fresh, old);
    }

    @Test
    void servesABackupAndNothingElse() throws Exception {
        var me = new UsernamePasswordAuthenticationToken("admin", null);
        Path folder = Files.createDirectory(dir.resolve("backups"));
        Files.writeString(dir.resolve("secret.txt"), "no");
        Files.writeString(folder.resolve("cic-20261225-013008.dump"), "dump");
        BackupController b = backups(folder.toString());
        assertThat(b.file("cic-20261225-013008.dump", me).getBody().contentLength()).isEqualTo(4);
        for (String bad : List.of("../secret.txt", "cic-20261225-013008.dump.part", "cic-20200101-000000.dump"))
            assertThatThrownBy(() -> b.file(bad, me)).isInstanceOf(ResponseStatusException.class);
    }
}
