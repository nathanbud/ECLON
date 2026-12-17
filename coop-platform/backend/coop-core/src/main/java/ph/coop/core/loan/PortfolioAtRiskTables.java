package ph.coop.core.loan;

import static ph.coop.core.report.Reports.money;
import static ph.coop.core.report.Reports.number;
import static ph.coop.core.report.Reports.percent;
import static ph.coop.core.report.Reports.row;
import static ph.coop.core.report.Reports.text;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import ph.coop.core.report.Reports;
import ph.coop.core.report.Reports.Table;
import ph.coop.core.report.TableDocuments.Section;

/** A Portfolio at Risk run as the tables of its Excel and PDF files: the summary, the ages, the loan types, DOSRI loans over 60 days and the past-due loans. */
final class PortfolioAtRiskTables {

    private PortfolioAtRiskTables() {}

    static List<Section> of(PortfolioAtRiskController.Response r) {
        PortfolioAtRisk.Result x = r.result();
        List<List<Object>> summary = new ArrayList<>();
        summary.add(row("Loans outstanding", x.total().outstanding(), x.total().loans(), null));
        summary.add(row("Portfolio at risk (PAR)", x.total().par1(), x.total().pastDueLoans(), x.total().par1Ratio()));
        summary.add(row("PAR beyond 30 days", x.total().par30(), null, x.total().par30Ratio()));
        summary.add(row("Past-due principal", x.pastDuePrincipal(), null, null));
        summary.add(row(x.ratesChosen() ? "Allowance needed" : "Allowance needed (rates not chosen yet)", x.ratesChosen() ? x.allowanceRequired() : null, null, null));
        if (r.booked().balance() != null) {
            summary.add(row("Allowance booked (" + r.booked().account() + ")", r.booked().balance(), null, null));
            if (x.ratesChosen()) summary.add(row(r.booked().difference().signum() < 0 ? "Short by" : "Excess of", r.booked().difference().abs(), null, null));
        }
        BigDecimal over60 = x.dosri().over60().stream().map(PortfolioAtRisk.Loan::outstanding).reduce(BigDecimal.ZERO, BigDecimal::add);
        summary.add(row("DOSRI loans", x.dosri().ratio().outstanding(), x.dosri().ratio().loans(), null));
        summary.add(row("DOSRI PAR", x.dosri().ratio().par1(), x.dosri().ratio().pastDueLoans(), x.dosri().ratio().par1Ratio()));
        summary.add(row("DOSRI loans more than 60 days late", over60, x.dosri().over60().size(), null));
        Table head = new Table(List.of(text("figure", "Figure"), money("amount", "Amount"), number("loans", "Loans"), percent("ratio", "Ratio")), summary, null, null);

        List<List<Object>> ages = new ArrayList<>();
        int loans = 0;
        BigDecimal out = BigDecimal.ZERO, allowance = BigDecimal.ZERO;
        for (PortfolioAtRisk.Bucket b : x.buckets()) {
            ages.add(row(b.label(), b.loans(), b.outstanding(), b.share(), b.rate(), b.allowance()));
            loans += b.loans();
            out = out.add(b.outstanding());
            if (b.allowance() != null) allowance = allowance.add(b.allowance());
        }
        Table age = new Table(List.of(text("age", "Age"), number("loans", "Loans"), money("outstanding", "Outstanding"), percent("share", "Share"),
            percent("rate", "Allowance rate"), money("allowance", "Allowance")), ages, row("Total", loans, out, null, null, allowance), null);

        List<List<Object>> types = new ArrayList<>();
        for (PortfolioAtRisk.ByType t : x.types()) types.add(ratioRow(t.name(), t.ratio()));
        Table byType = new Table(ratioColumns("Loan type"), types, ratioRow("Total", x.total()), null);

        Table dosri = loanTable(x.dosri().over60(), "No DOSRI loan is more than 60 days late.");
        Table pastDue = loanTable(x.pastDue(), "No loan is past due.");
        return List.of(new Section("Summary", head), new Section("By age", age), new Section("By loan type", byType),
            new Section("DOSRI over 60 days", dosri), new Section("Past-due loans", pastDue));
    }

    private static List<Reports.Column> ratioColumns(String first) {
        return List.of(text("name", first), number("loans", "Loans"), money("outstanding", "Outstanding"), number("late", "Past-due loans"), money("par", "PAR"),
            percent("parPct", "PAR %"), money("par30", "PAR 30"), percent("par30Pct", "PAR 30 %"));
    }

    private static List<Object> ratioRow(String name, PortfolioAtRisk.Ratio r) {
        return row(name, r.loans(), r.outstanding(), r.pastDueLoans(), r.par1(), r.par1Ratio(), r.par30(), r.par30Ratio());
    }

    private static Table loanTable(List<PortfolioAtRisk.Loan> list, String none) {
        List<List<Object>> rows = new ArrayList<>();
        BigDecimal out = BigDecimal.ZERO, late = BigDecimal.ZERO;
        for (PortfolioAtRisk.Loan l : list) {
            rows.add(row(l.clientId(), l.name(), l.typeName(), l.refNo(), l.outstanding(), l.pastDuePrincipal(), l.daysPastDue(),
                l.pastDueSince() == null ? null : l.pastDueSince().toString(), l.bucket(), l.dosri()));
            out = out.add(l.outstanding());
            late = late.add(l.pastDuePrincipal());
        }
        return new Table(List.of(text("member", "Member no."), text("name", "Name"), text("type", "Loan type"), text("ref", "Ref no."), money("outstanding", "Outstanding"),
            money("late", "Past-due principal"), number("days", "Days late"), Reports.date("since", "Past due since"), text("age", "Age"), text("dosri", "DOSRI")),
            rows, rows.isEmpty() ? null : row("Total (" + rows.size() + ")", null, null, null, out, late, null, null, null, null), rows.isEmpty() ? none : null);
    }
}
