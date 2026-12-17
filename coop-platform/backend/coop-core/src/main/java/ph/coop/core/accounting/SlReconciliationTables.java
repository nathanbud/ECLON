package ph.coop.core.accounting;

import static ph.coop.core.report.Reports.money;
import static ph.coop.core.report.Reports.row;
import static ph.coop.core.report.Reports.text;

import java.util.ArrayList;
import java.util.List;
import ph.coop.core.report.Reports.Table;

/** An SL reconciliation run as the table of its Excel and PDF files: a line per group, differences first, then its member account types and control accounts under it. */
final class SlReconciliationTables {

    private SlReconciliationTables() {}

    static Table of(SlReconciliationController.Response r) {
        List<List<Object>> rows = new ArrayList<>();
        for (SlReconciliation.Group g : r.groups()) {
            rows.add(row(g.title(), "", g.members(), g.ledger(), g.difference(), g.reconciled() ? "Yes" : "No"));
            for (SlReconciliation.TypeTotal t : g.types()) rows.add(row("", "Members' accounts · type " + t.slc() + "/" + t.slt() + " " + t.name(), t.total(), null, null, null));
            for (SlReconciliation.AccountTotal a : g.accounts()) rows.add(row("", "Control account · " + a.account() + " " + a.name(), null, a.balance(), null, null));
        }
        String note = r.groups().isEmpty() ? "No member account type of this branch posts to the chart, so there is nothing to reconcile."
            : "Liabilities and equity (savings, share capital, payables) are shown as positive credit balances. Difference = ledger less members. "
              + (r.unreconciled() == 0 ? "Every group reconciles." : r.unreconciled() + " of " + r.groups().size() + " groups do not reconcile.");
        return new Table(List.of(text("group", "Group"), text("detail", "Account or type"), money("members", "Members (SL)"), money("ledger", "Ledger (GL)"),
            money("difference", "Difference"), text("reconciled", "Reconciled")),
            rows, r.groups().isEmpty() ? null : row("Total difference", "", null, null, r.totalDifference(), null), note);
    }
}
