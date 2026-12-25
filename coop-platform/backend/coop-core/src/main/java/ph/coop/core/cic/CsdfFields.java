package ph.coop.core.cic;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The columns of the CIC's Excel template for the records this app makes, in order: letter, whether the template marks it mandatory (blue) and its name. Taken from the
 * {@code template} sheet of "Fields in Excel v1.7" into {@code cic/csdf-fields.tsv} (record type, letter, M or O, name); when the CIC sends a new one, replace that file.
 */
final class CsdfFields {

    record Field(String letter, boolean mandatory, String name) {}

    private static final Map<String, List<Field>> FIELDS = load();

    private CsdfFields() {}

    static List<Field> of(String type) {
        return FIELDS.getOrDefault(type, List.of());
    }

    static String name(String type, String letter) {
        return of(type).get(Csdf.col(letter) - 1).name();
    }

    private static Map<String, List<Field>> load() {
        Map<String, List<Field>> out = new LinkedHashMap<>();
        try (InputStream in = CsdfFields.class.getResourceAsStream("/cic/csdf-fields.tsv")) {
            if (in == null) throw new IllegalStateException("The CIC template's columns (cic/csdf-fields.tsv) are missing from the application.");
            new String(in.readAllBytes(), StandardCharsets.UTF_8).lines().map((l) -> l.split("\t")).forEach((p) ->
                out.computeIfAbsent(p[0], (k) -> new ArrayList<>()).add(new Field(p[1], "M".equals(p[2]), p[3])));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return out;
    }
}
