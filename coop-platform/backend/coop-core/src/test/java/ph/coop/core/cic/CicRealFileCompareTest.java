package ph.coop.core.cic;

import java.io.PrintWriter;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

/**
 * Compares the records this build makes with a real CIC file, by contract number, and writes only totals and agreement counts per column (no member
 * details) to {@code CIC_COMPARE_OUT}. Runs only when {@code CIC_REAL_FILE} names the file (git-ignored, kept on this machine); {@code CIC_AGE_AT} ages
 * the loans on another day, {@code CIC_CUT_OFF} sets the cut-off (31 December 2024 by default). Used to check mapping CSDF-1 against the November 2025 file (cic-submission note).
 */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false", "coop.audit.seal.enabled=false"})
@EnabledIfEnvironmentVariable(named = "CIC_REAL_FILE", matches = ".+")
class CicRealFileCompareTest {

    @Autowired CicSource source;

    private static double num(String v) {
        try { return v == null || v.isBlank() ? Double.NaN : Double.parseDouble(v); } catch (NumberFormatException e) { return Double.NaN; }
    }

    @Test
    void compare() throws Exception {
        LocalDate cut = System.getenv("CIC_CUT_OFF") == null ? LocalDate.of(2024, 12, 31) : LocalDate.parse(System.getenv("CIC_CUT_OFF"));
        Map<String, String[]> file = new HashMap<>();
        for (String line : Files.readAllLines(Path.of(System.getenv("CIC_REAL_FILE")), StandardCharsets.ISO_8859_1)) {
            String[] f = Csdf.parse(line);
            if (f[0].equals("CI") || f[0].equals("CN")) file.put(f[0] + f[Csdf.col("G") - 1], f);
        }
        List<Csdf1.Loan> open = source.loans(cut, 0);
        List<Csdf1.Loan> closed = source.paidOff(cut.withDayOfMonth(1).minusDays(1), cut, 0);
        List<Csdf1.Loan> all = new ArrayList<>(open);
        all.addAll(closed);
        all = source.withSchedules(all, System.getenv("CIC_AGE_AT") == null ? cut : LocalDate.parse(System.getenv("CIC_AGE_AT")));
        Map<String, String[]> ours = new HashMap<>();
        int noSchedule = 0;
        for (Csdf1.Loan l : all) {
            if (l.standing() == null) noSchedule++;
            Csdf.Rec r = Csdf1.contract(l, "X", cut);
            ours.put(r.type + r.get("G"), r.fields);
        }
        try (PrintWriter out = new PrintWriter(Files.newBufferedWriter(Path.of(System.getenv("CIC_COMPARE_OUT"))))) {
            out.printf("ours: %d open, %d paid off in Dec 2024, %d without a schedule; file: %d contracts%n", open.size(), closed.size(), noSchedule, file.size());
            int matched = 0, closedInFile = 0, typeDiff = 0;
            for (var e : file.entrySet()) {
                if (ours.containsKey(e.getKey())) matched++;
                else {
                    String other = (e.getKey().startsWith("CI") ? "CN" : "CI") + e.getKey().substring(2);
                    if (ours.containsKey(other)) typeDiff++;
                }
            }
            for (Csdf1.Loan l : closed) if (file.containsKey("CI" + Csdf1.contractNo(l.branch(), l.typeCode(), l.refNo())) || file.containsKey("CN" + Csdf1.contractNo(l.branch(), l.typeCode(), l.refNo()))) closedInFile++;
            out.printf("file contracts matched to ours: %d (another record type: %d); our paid-off loans present in the file: %d%n%n", matched, typeDiff, closedInFile);
            for (String type : List.of("CI", "CN")) {
                String[] cols = type.equals("CI") ? new String[] {"I", "J", "T", "U", "X", "Z", "AA", "AB", "AC", "AD", "AE", "AF", "AG", "AH", "AI"} : new String[] {"I", "J", "T", "W", "X", "Y"};
                Map<String, int[]> agree = new TreeMap<>((a, b) -> Csdf.col(a) - Csdf.col(b));
                Map<String, Integer> aiCross = new TreeMap<>(), jCross = new TreeMap<>();
                List<Double> afRatio = new ArrayList<>(), ahRatio = new ArrayList<>();
                int n = 0;
                for (var e : file.entrySet()) {
                    if (!e.getKey().startsWith(type)) continue;
                    String[] o = ours.get(e.getKey());
                    if (o == null) continue;
                    String[] f = e.getValue();
                    n++;
                    for (String c : cols) {
                        String a = o[Csdf.col(c) - 1], b = f[Csdf.col(c) - 1];
                        double x = num(a), y = num(b);
                        boolean same = a.equals(b) || (!Double.isNaN(x) && !Double.isNaN(y) && Math.abs(x - y) <= 1);
                        int[] k = agree.computeIfAbsent(c, (z) -> new int[3]);
                        k[0] += same ? 1 : 0;
                        k[1] += a.isEmpty() ? 1 : 0;
                        k[2] += b.isEmpty() ? 1 : 0;
                    }
                    if (type.equals("CI")) {
                        aiCross.merge("file " + f[Csdf.col("AI") - 1] + " / ours " + o[Csdf.col("AI") - 1], 1, Integer::sum);
                        jCross.merge("file '" + f[Csdf.col("J") - 1] + "' / ours '" + o[Csdf.col("J") - 1] + "'", 1, Integer::sum);
                        double fa = num(f[Csdf.col("AF") - 1]), oa = num(o[Csdf.col("AF") - 1]), fh = num(f[Csdf.col("AH") - 1]), oh = num(o[Csdf.col("AH") - 1]);
                        if (oa > 0 && !Double.isNaN(fa)) afRatio.add(fa / oa);
                        if (oh > 0 && !Double.isNaN(fh)) ahRatio.add(fh / oh);
                    }
                }
                out.printf("%s matched: %d%n  column: same / ours empty / file empty%n", type, n);
                for (var e : agree.entrySet()) out.printf("  %-3s %6d %6d %6d%n", e.getKey(), e.getValue()[0], e.getValue()[1], e.getValue()[2]);
                if (type.equals("CI")) {
                    out.println("  overdue bucket AI (file / ours):");
                    aiCross.forEach((k, v) -> out.printf("    %-20s %6d%n", k, v));
                    out.println("  status J (file / ours):");
                    jCross.forEach((k, v) -> out.printf("    %-24s %6d%n", k, v));
                    out.println("  file AF / our AF ratio quartiles: " + quartiles(afRatio));
                    out.println("  file AH / our AH ratio quartiles (where ours > 0): " + quartiles(ahRatio));
                }
                out.println();
            }
        }
    }

    private static String quartiles(List<Double> v) {
        if (v.isEmpty()) return "none";
        v.sort(Double::compare);
        return String.format("n=%d p25=%.3f median=%.3f p75=%.3f", v.size(), v.get(v.size() / 4), v.get(v.size() / 2), v.get(v.size() * 3 / 4));
    }
}
