package ph.coop.core.config;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.db.Db;
import ph.coop.core.db.HomeBranch;

/**
 * The cooperative's own policies: the accounts, fees, limits and switches the system used to have written into it, each chosen per database in Settings >
 * Settings > Policies and kept in {@code ecis_setting} (one row per key). Every policy has a kind, a range and a starting value; a ledger account or account
 * type has no starting value, since nothing is assumed from another cooperative's chart, and what needs it is refused until it is chosen. Policies that move
 * money (accounts, account types, fees and rates) are changed by one administrator and applied only when another approves ({@link PolicyController}); a
 * system switch is changed only by a super administrator. A server switch that the configuration file still sets (a test run turning the business day off)
 * gives the starting value; a value chosen in the application wins over it.
 */
@Component
public class Policies {

    public enum Kind { ACCOUNT, PAYABLE_TYPE, SHARE_TYPE, TD_TYPES, LOAN_TYPES, MONEY, PERCENT, NUMBER, DECIMAL, SWITCH, TEXT }

    /**
     * One policy. {@code start} is the value used until one is chosen (null: must be chosen); {@code property} a server setting that gives the start instead;
     * {@code approval}: applied only once a second administrator approves; {@code superAdmin}: changed only by a super administrator.
     */
    public record Def(String key, String group, String label, Kind kind, String start, String property, BigDecimal min, BigDecimal max, boolean approval,
            boolean superAdmin, String help) {}

    // ---- the keys -----------------------------------------------------------------------------------------------------------------------------------------
    public static final String DIVIDEND_FUND = "gl.dividend_fund";
    public static final String TD_INTEREST_EXPENSE = "gl.td_interest_expense";
    public static final String TD_EARLY_CLOSING_INCOME = "gl.td_early_closing_income";
    public static final String TD_CERTIFICATE_INCOME = "gl.td_certificate_income";
    public static final String SAVINGS_INTEREST_EXPENSE = "gl.savings_interest_expense";
    public static final String ASSET_DISPOSAL_LOSS = "gl.asset_disposal_loss";
    public static final String LOAN_LOSS_ALLOWANCE = "gl.loan_loss_allowance";
    public static final String SUSPENSE = "gl.suspense";
    public static final String SUSPENSE_DAYS = "accounting.suspense_days";
    public static final String YEAR_END_SURPLUS = "gl.year_end_surplus";
    public static final String PERIOD_SURPLUS = "gl.period_surplus";
    public static final String PAID_UP_SHARE_TYPE = "product.paid_up_share_type";
    public static final String MUTUAL_BENEFIT_TYPE = "product.mutual_benefit_type";
    public static final String HOSPITALIZATION_TYPE = "product.hospitalization_type";
    public static final String TD_LOCK_IN_TYPES = "td.lock_in_types";
    public static final String TD_SHORT_TERM_TYPES = "td.short_term_types";
    public static final String TD_PRETERM_RATE = "td.preterm_rate";
    public static final String TD_LOCK_IN_FEE_FIRST_YEAR = "td.lock_in_preterm_fee_first_year";
    public static final String TD_LOCK_IN_FEE_LATER = "td.lock_in_preterm_fee_later";
    public static final String TD_CERTIFICATE_FEE = "td.certificate_fee";
    public static final String TD_ROLLOVER_FEE = "td.rollover_fee";
    public static final String TD_EARLY_CLOSING_FEE = "td.early_closing_fee";
    public static final String TD_MAX_RATE = "td.max_rate";
    public static final String SAVINGS_MIN_ADB = "savings.interest_min_adb";
    public static final String SAVINGS_CHECK_ABOVE = "savings.interest_check_above";
    public static final String CHEQUE_MAX_AGE_DAYS = "cheque.max_age_days";
    public static final String CHEQUE_MAX_AHEAD_DAYS = "cheque.max_ahead_days";
    public static final String VOUCHER_UNCOLLECTED_DAYS = "vouchers.uncollected_days";
    public static final String VOUCHER_LOOKBACK_DAYS = "vouchers.payout_lookback_days";
    public static final String LOAN_RELEASE_WAIT_DAYS = "loans.release_wait_days";
    public static final String LOAN_RELEASED_SHOWN_DAYS = "loans.released_shown_days";
    /** The limits of CDA MC 2024-07 on a loan (LendingRules); 0 switches one off. */
    public static final String LOAN_MAX_MONTHLY_RATE = "loans.max_monthly_rate";
    public static final String LOAN_MAX_TERM_MONTHS = "loans.max_term_months";
    public static final String LOAN_UNSECURED_COMAKERS = "loans.unsecured_min_comakers";
    public static final String LOAN_LTV_REAL_ESTATE = "loans.ltv_real_estate";
    public static final String LOAN_LTV_CHATTEL = "loans.ltv_chattel";
    public static final String LOAN_SINGLE_BORROWER = "loans.single_borrower_percent";
    public static final String LOAN_RENEWAL_PAID = "loans.renewal_min_paid_percent";
    /** Approval waits for these records on the application (CDA MC 2024-07 Art. II sec. 4, Art. V sec. 2; LoanReviews). */
    public static final String LOAN_REQUIRE_CI = "loans.require_credit_investigation";
    public static final String LOAN_REQUIRE_COUNSELLING = "loans.require_counselling";
    /** The release voucher waits for these records (CDA MC 2024-07 Art. II sec. 1 and 4; LoanSecurities). */
    public static final String LOAN_REQUIRE_LIEN = "loans.require_lien";
    public static final String LOAN_PREPAYMENT_TERMS = "loans.prepayment_terms";
    public static final String LOAN_REQUIRE_INSURANCE = "loans.require_insurance";
    /** Loan types whose schedule carries yearly insurance on the year-end balance (docs/loans/calamity_loan.xlsx), and its rate a month per 1,000. */
    public static final String LOAN_YEARLY_INSURANCE_TYPES = "loans.yearly_insurance_types";
    public static final String LOAN_YEARLY_INSURANCE_RATE = "loans.yearly_insurance_rate";
    /** End Day moves a current loan to past due once it is overdue longer than {@link #LOAN_PAST_DUE_DAYS} (posted as an automatic reclassification). */
    public static final String LOAN_AUTO_PAST_DUE = "loans.auto_past_due";
    public static final String LOAN_PAST_DUE_DAYS = "loans.past_due_days";
    /** End Day moves a past-due loan back to current once nothing on it is overdue. */
    public static final String LOAN_AUTO_CURRENT = "loans.auto_current";
    /** End Day moves interest taken in advance from Unearned interest to Interest earned as it is earned, and rebates it on early payoff. */
    public static final String LOAN_EARN_UNEARNED = "loans.earn_unearned_interest";
    /** Allowance for probable losses on loans (CDA MC 2024-07 Art. V sec. 4): the share of each PAR age's outstanding balance to set aside, keyed by bucket. */
    public static final Map<String, String> APLL_RATES = new LinkedHashMap<>();
    static {
        for (String b : List.of("1-30", "31-60", "61-90", "91-180", "181-365", "OVER-365")) APLL_RATES.put(b, "loans.apll_rate_" + b.toLowerCase().replace('-', '_'));
    }
    public static final String MEMBER_MIN_AGE = "membership.min_age";
    public static final String MAX_FAILED_SIGN_INS = "security.max_failed_sign_ins";
    public static final String LOCK_MINUTES = "security.lock_minutes";
    public static final String PASSWORD_MIN_LENGTH = "security.password_min_length";
    public static final String TOKEN_HOURS = "security.token_hours";
    public static final String BREACH_NOTIFY_HOURS = "privacy.breach_notify_hours";
    public static final String PRIVACY_REQUEST_DAYS = "privacy.request_days";
    public static final String FINGERPRINT_MIN_QUALITY = "biometric.min_quality";
    public static final String FINGERPRINT_MATCH = "biometric.match_threshold";
    public static final String PROFILE_EDITS = "system.profile_edits";
    public static final String OFFICER_DIRECT_EDIT = "system.officer_direct_edit";
    public static final String BUSINESS_DAY_REQUIRED = "system.business_day_required";
    public static final String AUDIT_SEAL = "system.audit_seal";
    public static final String CIC_MAPPING_CONFIRMED = "system.cic_mapping_confirmed";
    public static final String REPORT_NAME = "system.report_name";
    public static final String CIC_PROVIDER_CODE = "cic.provider_code";
    /** Values an outside body assigns to the cooperative (the CIC's provider code): no starting value, never assumed; what needs one is refused until it is set. */
    public static final java.util.Set<String> ASSIGNED = java.util.Set.of(CIC_PROVIDER_CODE);

    /** The CIC's provider codes have 8 capital letters and digits (its data submission manual 1.6). */
    public static boolean isCicProviderCode(String v) {
        return v != null && v.matches("[A-Z0-9]{8}");
    }

    private static BigDecimal n(String v) {
        return v == null ? null : new BigDecimal(v);
    }

    private static Def def(String key, String group, String label, Kind kind, String start, String min, String max, boolean approval, String help) {
        return new Def(key, group, label, kind, start, null, n(min), n(max), approval, false, help);
    }

    private static Def system(String key, String label, Kind kind, String start, String property, String help) {
        return new Def(key, "System switches", label, kind, start, property, null, null, false, true, help);
    }

    private static Def apll(String bucket, String days) {
        return def(APLL_RATES.get(bucket), LOANS, "Allowance for probable losses: loans " + days + " late (percent)", Kind.PERCENT, "0", "0", "100", true,
            "The share of the outstanding balance of loans this late that the Portfolio at Risk report counts as the allowance needed (CDA MC 2024-07, "
                + "Article V section 4: not lower than the Authority's allocation percentages). 0 until the cooperative chooses its rates.");
    }

    static final String ACCOUNTS = "Ledger accounts", TYPES = "Account types", FEES = "Fees and rates", FRONT = "Front office", LOANS = "Loans",
            MEMBERS = "Membership", SIGN_IN = "Sign-in", PRIVACY = "Data privacy", FINGERS = "Fingerprints", CIC = "CIC";

    /** Every policy, in the order the screen lists them. */
    public static final List<Def> ALL = List.of(
        def(DIVIDEND_FUND, ACCOUNTS, "Interest on share capital and patronage refund payable", Kind.ACCOUNT, null, null, null, true,
            "Dividends and the net surplus appropriation credit the members' interest and patronage refund here, and their vouchers are paid from it."),
        def(TD_INTEREST_EXPENSE, ACCOUNTS, "Interest expense on time deposits", Kind.ACCOUNT, null, null, null, true,
            "The monthly accrual and the closing of a time deposit charge its interest here."),
        def(SAVINGS_INTEREST_EXPENSE, ACCOUNTS, "Interest expense on savings", Kind.ACCOUNT, null, null, null, true,
            "The quarterly savings interest run charges the members' interest here."),
        def(TD_EARLY_CLOSING_INCOME, ACCOUNTS, "Income from early closing of time deposits", Kind.ACCOUNT, null, null, null, true,
            "The fee for closing a time deposit before it matures is credited here."),
        def(TD_CERTIFICATE_INCOME, ACCOUNTS, "Income from time deposit certificates", Kind.ACCOUNT, null, null, null, true,
            "The certificate fee taken when a time deposit is placed is credited here."),
        def(ASSET_DISPOSAL_LOSS, ACCOUNTS, "Loss on disposal of property and equipment", Kind.ACCOUNT, null, null, null, true,
            "A fixed asset sold or scrapped for less than its book value is charged here."),
        def(LOAN_LOSS_ALLOWANCE, ACCOUNTS, "Allowance for credit losses (loan write-offs)", Kind.ACCOUNT, null, null, null, true,
            "A loan written off (Back Office > Loan Adjustment) is charged here: the allowance set aside for loans that may not be collected."),
        def(SUSPENSE, ACCOUNTS, "Suspense account (amounts not yet identified)", Kind.ACCOUNT, null, null, null, true,
            "Money received or paid that cannot be placed yet (an unidentified deposit, a payment with no member named) is posted here with a General Journal and moved to the right account once known. End Day lists what has waited too long."),
        def(SUSPENSE_DAYS, FRONT, "Suspense items cleared within (days)", Kind.NUMBER, "30", "1", "365", false,
            "End Day lists what has stayed in the suspense account longer than this, for the accountant to clear."),
        def(YEAR_END_SURPLUS, ACCOUNTS, "Net surplus the year-end close moves income and expenses to", Kind.ACCOUNT, null, null, null, true,
            "The closing entry brings every income and expense account to zero against this account; the net surplus appropriation starts from it."),
        def(PERIOD_SURPLUS, ACCOUNTS, "Net surplus for the period (running profit and loss)", Kind.ACCOUNT, null, null, null, true,
            "The account the old system kept a running profit and loss on. Left out wherever the ledger must balance. Leave it unset if the cooperative never used one."),
        def(PAID_UP_SHARE_TYPE, TYPES, "Paid-up share capital", Kind.SHARE_TYPE, null, null, null, true,
            "The share capital type the dividend run averages, and credits a member's interest to when they have no savings account."),
        def(MUTUAL_BENEFIT_TYPE, TYPES, "Mutual benefit fund", Kind.PAYABLE_TYPE, null, null, null, true,
            "The fund and payable type the dividend run credits a member's mutual benefit share to."),
        def(HOSPITALIZATION_TYPE, TYPES, "Hospitalization fund", Kind.PAYABLE_TYPE, null, null, null, true,
            "The fund and payable type the dividend run credits a member's hospitalization share to."),
        def(TD_LOCK_IN_TYPES, TYPES, "Lock In time deposits", Kind.TD_TYPES, null, null, null, true,
            "Time deposit types that pay interest a year at a time, may pay it out before maturity, and accrue it monthly."),
        def(TD_SHORT_TERM_TYPES, TYPES, "Short term time deposits", Kind.TD_TYPES, null, null, null, true,
            "Time deposit types that pay all their interest at maturity and accrue it at the end of the period."),
        def(TD_PRETERM_RATE, FEES, "Short term: interest rate when closed early", Kind.PERCENT, "1", "0", "100", true,
            "The yearly rate a short term time deposit earns when it is closed before it matures, unless another is typed."),
        def(TD_LOCK_IN_FEE_FIRST_YEAR, FEES, "Lock In: early closing fee in the first year (percent)", Kind.PERCENT, "1", "0", "100", true,
            "Percent of the balance charged when a Lock In is closed within its first year."),
        def(TD_LOCK_IN_FEE_LATER, FEES, "Lock In: early closing fee after the first year (percent)", Kind.PERCENT, "5", "0", "100", true,
            "Percent of the balance charged when a Lock In is closed early after its first year."),
        def(TD_CERTIFICATE_FEE, FEES, "Time deposit certificate fee", Kind.MONEY, "25.00", "0", "100000", true,
            "Taken from the deposit when a certificate is asked for at placement."),
        def(TD_ROLLOVER_FEE, FEES, "Time deposit rollover fee", Kind.MONEY, "10.00", "0", "100000", true,
            "Taken from the interest when a time deposit is rolled over with a charge."),
        def(TD_EARLY_CLOSING_FEE, FEES, "Short term: early closing fee", Kind.MONEY, "100.00", "0", "100000", true,
            "Charged when a short term time deposit is closed before it matures."),
        def(TD_MAX_RATE, FEES, "Highest time deposit interest rate", Kind.PERCENT, "20", "0", "100", true,
            "A placement or rollover above this yearly rate is refused, to catch a mistyped rate."),
        def(SAVINGS_MIN_ADB, FEES, "Savings interest: lowest average daily balance", Kind.MONEY, "500", "0", "100000000", true,
            "An account whose average daily balance is below this earns no interest in the run."),
        def(SAVINGS_CHECK_ABOVE, FEES, "Savings interest: amount held for checking", Kind.MONEY, "100000", "1", "100000000", true,
            "Interest of this much or more for one account is held back in the run for a person to check."),
        def(CHEQUE_MAX_AGE_DAYS, FRONT, "Oldest cheque accepted (days)", Kind.NUMBER, "180", "1", "3650", false,
            "A cheque dated longer ago than this is stale and refused at the window."),
        def(CHEQUE_MAX_AHEAD_DAYS, FRONT, "Furthest post-dated cheque accepted (days)", Kind.NUMBER, "30", "0", "3650", false,
            "A cheque dated further ahead than this is refused at the window."),
        def(VOUCHER_UNCOLLECTED_DAYS, FRONT, "Vouchers payable uncollected after (days)", Kind.NUMBER, "30", "1", "3650", false,
            "End Day lists the vouchers payable not collected after this many days for review."),
        def(VOUCHER_LOOKBACK_DAYS, FRONT, "Voucher payout looks back (days)", Kind.NUMBER, "45", "1", "3650", false,
            "How far back posted vouchers are looked for when listing who is waiting to be paid."),
        def(LOAN_RELEASE_WAIT_DAYS, LOANS, "Approved loans wait for release (days)", Kind.NUMBER, "60", "1", "3650", false,
            "An approved application stays on the Loan Module's list this long while its release is not posted."),
        def(LOAN_RELEASED_SHOWN_DAYS, LOANS, "Released loans stay listed (days)", Kind.NUMBER, "30", "0", "3650", false,
            "A released application stays on the Loan Module's list this long after its release."),
        def(LOAN_MAX_MONTHLY_RATE, LOANS, "Highest effective rate a month, interest and charges (percent)", Kind.PERCENT, "3", "0", "100", true,
            "A loan whose effective rate (interest and the charges taken from it, as its disclosure statement works out) is above this cannot be approved, and a loan type's "
                + "yearly rate may not pass twelve times it (CDA MC 2024-07, Article II section 7: not more than 3% a month). 0 switches the check off."),
        def(LOAN_MAX_TERM_MONTHS, LOANS, "Longest term of a loan without collateral (months)", Kind.NUMBER, "60", "0", "600", true,
            "A longer loan is saved only when it has collateral (CDA MC 2024-07, Article III section 2: at most five years unless adequately secured). 0 switches the check off."),
        def(LOAN_UNSECURED_COMAKERS, LOANS, "Co-makers a loan without collateral needs", Kind.NUMBER, "1", "0", "10", true,
            "A loan without collateral is saved only with at least this many co-makers, who are members and not the borrower's spouse (CDA MC 2024-07, Article II section 9). "
                + "A loan type may ask for more."),
        def(LOAN_LTV_REAL_ESTATE, LOANS, "Most a loan may be of its real estate collateral's value (percent)", Kind.PERCENT, "80", "0", "100", true,
            "CDA MC 2024-07, Article II section 8: at most 80% of the appraised value. 0 switches the check off."),
        def(LOAN_LTV_CHATTEL, LOANS, "Most a loan may be of its chattel collateral's value (percent)", Kind.PERCENT, "50", "0", "100", true,
            "Chattels, vehicles, appliances and other personal property (CDA MC 2024-07, Article II section 8: at most 50% of the fair market value). 0 switches the check off."),
        def(LOAN_SINGLE_BORROWER, LOANS, "Most one member may owe on loans, of the cooperative's net worth (percent)", Kind.PERCENT, "10", "0", "100", true,
            "A loan that would take what the member owes on loans above this share of the cooperative's net worth (its equity and this year's surplus) cannot be approved "
                + "(CDA MC 2024-07, Article III section 1: 10% for one member). 0 switches the check off."),
        def(LOAN_REQUIRE_CI, LOANS, "A loan is approved only after its credit investigation is recorded", Kind.SWITCH, "true", null, null, true,
            "The credit investigation (who did it, when, what they found and recommend) is recorded on the application's Verification or Approval step, "
                + "and Approve waits for it (CDA MC 2024-07, Article II section 4: no approval without a prior credit investigation)."),
        def(LOAN_REQUIRE_COUNSELLING, LOANS, "A loan is approved only after the borrower's counselling is recorded", Kind.SWITCH, "true", null, null, true,
            "Who counselled the borrower, when, and what was discussed, recorded on the Verification or Approval step; Approve waits for it "
                + "(CDA MC 2024-07, Article V section 2: counselling before release or restructuring)."),
        def(LOAN_REQUIRE_LIEN, LOANS, "A loan on real estate or a chattel is released only after its mortgage is inscribed", Kind.SWITCH, "true", null, null, true,
            "The inscription (registry, entry number, day) is recorded on the loan application, and the release voucher waits for it when the loan's collateral is "
                + "real estate or a chattel (CDA MC 2024-07, Article II section 4: no release before the mortgage is inscribed)."),
        def(LOAN_REQUIRE_INSURANCE, LOANS, "A loan is released only when insurance or a Loan Protection Plan covers it", Kind.SWITCH, "true", null, null, true,
            "The insurer, policy or certificate number, amount covered and the days it is in force are recorded on the loan application; the release voucher waits "
                + "until a record covers the loan amount on the day of release (CDA MC 2024-07, Article II section 1)."),
        def(LOAN_YEARLY_INSURANCE_TYPES, LOANS, "Loan types that collect insurance with each payment", Kind.LOAN_TYPES, null, null, null, true,
            "Each payment of these loan types carries insurance: the balance left at the end of that loan year, rounded down to the thousand, times the rate "
                + "below a month; the last year carries none. It is collected at the teller window with the payment and credited to the loan type's Insurance link."),
        def(LOAN_YEARLY_INSURANCE_RATE, LOANS, "Insurance with each payment, a month per 1,000 of balance", Kind.DECIMAL, "0", "0", "100", true,
            "For example 0.90: a year-end balance of 20,592 is 20 thousands, so 18.00 a month that year. Applies to the loan types chosen above, "
                + "on applications made after the change."),
        def(LOAN_AUTO_PAST_DUE, LOANS, "End Day moves an overdue current loan to past due", Kind.SWITCH, "false", null, null, true,
            "At End Day, a current loan overdue longer than the days below has its principal moved to the Past Due receivable of its loan type, posted as an "
                + "automatic loan reclassification (Back Office > Loan Adjustment, made by SYSTEM; Reverse undoes one). Loans in litigation or restructured are never moved."),
        def(LOAN_PAST_DUE_DAYS, LOANS, "A loan is past due when overdue longer than (days)", Kind.NUMBER, "30", "1", "365", true,
            "Counted from the oldest amortization left unpaid (End Day's loan aging). Confirm the number with the accountant against the CDA's rules before "
                + "switching the move on."),
        def(LOAN_AUTO_CURRENT, LOANS, "End Day returns a past-due loan to current once it is caught up", Kind.SWITCH, "false", null, null, true,
            "At End Day, a past-due loan with nothing overdue (no unpaid amortization, no principal past due) moves back to the Current receivable, posted as an "
                + "automatic loan reclassification. Restructured loans and loans in litigation stay where they are."),
        def(LOAN_EARN_UNEARNED, LOANS, "End Day earns interest taken in advance, and rebates it on early payoff", Kind.SWITCH, "true", null, null, true,
            "Interest taken when a loan is released waits in Unearned interest. At End Day it moves to Interest earned day by day along the loan's schedule, "
                + "up to the last month-end (the old system's computer-generated Unearned Amortization). When a loan is paid off early, the interest of the "
                + "time not yet run goes back to the member's vouchers payable. Switch it off only if the accountant moves it by hand."),
        def(LOAN_PREPAYMENT_TERMS, LOANS, "Paying ahead, as the disclosure statement says it", Kind.TEXT,
            "May be paid ahead in full or in part at any time, with no prepayment fee.", null, null, true,
            "Printed as item 8 of the Truth in Lending disclosure statement. A member may always pay ahead; any fee for it must be reasonable and stated here "
                + "before the member signs (CDA MC 2024-07, Article II section 7). Change it only if the cooperative charges for paying ahead."),
        def(LOAN_RENEWAL_PAID, LOANS, "Share of a loan paid before it may be renewed (percent)", Kind.PERCENT, "50", "0", "100", true,
            "A renewal (borrower class Renewal) is saved only when the loan it pays off is at least this much paid (CDA MC 2024-07, Article V section 6). 0 switches the check off."),
        apll("1-30", "1 to 30 days"), apll("31-60", "31 to 60 days"), apll("61-90", "61 to 90 days"), apll("91-180", "91 to 180 days"),
        apll("181-365", "181 to 365 days"), apll("OVER-365", "over 365 days"),
        def(MEMBER_MIN_AGE, MEMBERS, "Youngest age to register a member", Kind.NUMBER, "18", "0", "120", false,
            "A person younger than this cannot be registered."),
        def(MAX_FAILED_SIGN_INS, SIGN_IN, "Wrong passwords before an account is locked", Kind.NUMBER, "10", "3", "100", false,
            "Counted within the lock time; the sign-in screen counts down the tries left from the last five."),
        def(LOCK_MINUTES, SIGN_IN, "Lock time (minutes)", Kind.NUMBER, "15", "1", "1440", false,
            "How long the wrong passwords are counted, and how long a locked account stays locked unless an administrator unlocks it."),
        def(TOKEN_HOURS, SIGN_IN, "Phone app sign-in lasts (hours)", Kind.NUMBER, "12", "1", "720", false,
            "After signing in with a password, a phone app may work this long before it must sign in again."),
        def(PASSWORD_MIN_LENGTH, SIGN_IN, "Shortest password", Kind.NUMBER, "8", "8", "64", false,
            "At least 8 (the NIST minimum); a longer minimum makes passwords harder to guess."),
        def(BREACH_NOTIFY_HOURS, PRIVACY, "Breach notice due within (hours)", Kind.NUMBER, "72", "1", "720", false,
            "A recorded breach must be notified within this many hours of being found. Confirm against the Data Privacy Act."),
        def(PRIVACY_REQUEST_DAYS, PRIVACY, "Data subject request due within (days)", Kind.NUMBER, "30", "1", "365", false,
            "A data subject's request is due this many days after it is received. Confirm against the Data Privacy Act."),
        def(CIC_PROVIDER_CODE, CIC, "Provider code the CIC assigned", Kind.TEXT, null, null, null, false,
            "The code the Credit Information Corporation gave the cooperative as a submitting entity (for example CO008840). It heads every CIC file and names it; "
                + "a CIC batch cannot be made until it is set. Set it in Settings > Compliance and Audit > CIC settings."),
        def(FINGERPRINT_MIN_QUALITY, FINGERS, "Lowest scan quality", Kind.NUMBER, "50", "1", "100", false,
            "A fingerprint scan below this quality is refused."),
        def(FINGERPRINT_MATCH, FINGERS, "Match score", Kind.DECIMAL, "0.80", "0.50", "0.99", false,
            "Two fingerprints scoring this or more are the same finger. Higher refuses more look-alikes, lower accepts more poor scans."),
        system(PROFILE_EDITS, "Member records may be changed", Kind.SWITCH, "false", "coop.edit.enabled",
            "Off: member profiles, registration and closing are read only."),
        system(OFFICER_DIRECT_EDIT, "A Membership Officer's own edit needs no approval", Kind.SWITCH, "true", "coop.edit.officer-direct",
            "Off: every profile edit waits for a second person."),
        system(BUSINESS_DAY_REQUIRED, "Postings need an open business day", Kind.SWITCH, "true", "coop.business-day.required",
            "Off: teller and money postings are taken without a business day (for trials only)."),
        system(AUDIT_SEAL, "Seal the audit log every night", Kind.SWITCH, "true", "coop.audit.seal.enabled",
            "Off: the audit log is sealed only when someone asks for it."),
        system(CIC_MAPPING_CONFIRMED, "The CIC file layout is confirmed", Kind.SWITCH, "false", "coop.cic.mapping-confirmed",
            "On only once the Credit Information Corporation has accepted a test file; until then a batch's file can be previewed but not made final."),
        system(REPORT_NAME, "Application name on printed reports", Kind.TEXT, "Coop Platform", "coop.report.app-name",
            "Printed in the foot of reports and schedules."));

    private static final Map<String, Def> BY_KEY = new LinkedHashMap<>();

    static {
        for (Def d : ALL) BY_KEY.put(d.key(), d);
    }

    /** The policy with this key, or null when there is none (an old row after a policy was retired). */
    public static Def find(String key) {
        return BY_KEY.get(key);
    }

    public static Def def(String key) {
        Def d = BY_KEY.get(key);
        if (d == null) throw new IllegalArgumentException("No policy " + key);
        return d;
    }

    private final JdbcTemplate jdbc;
    private final Db db;
    private final Environment env;

    Policies(JdbcTemplate jdbc, Db db, Environment env) {
        this.jdbc = jdbc;
        this.db = db;
        this.env = env;
        current = this;
    }

    /** The value chosen in the application, or null when none is. */
    String chosen(String key) {
        if (!db.tableExists("ecis_setting")) return null;
        List<String> v = jdbc.queryForList("SELECT setting_value FROM ecis_setting WHERE setting_key = ?", String.class, key);
        return v.isEmpty() || v.get(0) == null || v.get(0).isBlank() ? null : v.get(0).trim();
    }

    /** The starting value: the server setting when it sets one, else the built-in start (null for an account or type). */
    String start(Def d) {
        if (d.property() != null) {
            String p = env.getProperty(d.property());
            if (p != null && !p.isBlank()) return p.trim();
        }
        return d.start();
    }

    /** The value in force: the one chosen, else the start; a chosen value that no longer fits its kind falls back to the start. */
    public String value(String key) {
        Def d = def(key);
        String v = chosen(key);
        return v != null && PolicyRules.problem(d, v) == null ? v : start(d);
    }

    public int number(String key) {
        return new BigDecimal(value(key)).intValue();
    }

    public BigDecimal decimal(String key) {
        return new BigDecimal(value(key));
    }

    public boolean on(String key) {
        return "true".equalsIgnoreCase(value(key));
    }

    /** A ledger account or account type chosen, or null when none is (or it is no longer in this database's chart or types). */
    public String chosenAccount(String key) {
        Def d = def(key);
        String v = chosen(key);
        if (v == null) return null;
        if (d.kind() == Kind.ACCOUNT) {
            Integer c = jdbc.queryForObject("SELECT COUNT(*) FROM coa WHERE COABR_CODE = ? AND COAID = ?", Integer.class, HomeBranch.code(), v);
            return c != null && c > 0 ? v : null;
        }
        if (isType(d)) {
            Integer c = jdbc.queryForObject("SELECT COUNT(*) FROM sltype WHERE SLTypeBR_CODE = ? AND SLTypeSLC_CODE = ? AND SLTypeSLT_CODE = ?", Integer.class,
                HomeBranch.code(), typeClass(d), Integer.parseInt(v));
            return c != null && c > 0 ? v : null;
        }
        return v;
    }

    /** Whether the policy names an account type (rather than a ledger account or a value). */
    public static boolean isType(Def d) {
        return d.kind() == Kind.PAYABLE_TYPE || d.kind() == Kind.SHARE_TYPE;
    }

    /** Whether the policy names something of the chart or the account types, which has no starting value. */
    public static boolean isChoice(Def d) {
        return d.kind() == Kind.ACCOUNT || isType(d) || isTypeList(d);
    }

    /** Whether the policy is a list of account types (time deposit or loan types). */
    public static boolean isTypeList(Def d) {
        return d.kind() == Kind.TD_TYPES || d.kind() == Kind.LOAN_TYPES;
    }

    /** The account class a type policy's types belong to: 29 (fund and payable), 31 (share capital), 24 (time deposits) or 12 (loans). */
    public static int typeClass(Def d) {
        return d.kind() == Kind.SHARE_TYPE ? 31 : d.kind() == Kind.TD_TYPES ? 24 : d.kind() == Kind.LOAN_TYPES ? 12 : 29;
    }

    /** The time deposit (or loan) types listed for {@code key} that this database has; empty when none is chosen. */
    public List<Integer> tdTypes(String key) {
        String v = chosen(key);
        if (v == null || PolicyRules.problem(def(key), v) != null) return List.of();
        List<Integer> have = jdbc.queryForList("SELECT SLTypeSLT_CODE FROM sltype WHERE SLTypeBR_CODE = ? AND SLTypeSLC_CODE = ?", Integer.class, HomeBranch.code(), typeClass(def(key)));
        return PolicyRules.codes(v).stream().filter(have::contains).toList();
    }

    // ---- for the rules that are plain static methods ---------------------------------------------------------------------------------------------------

    private static volatile Policies current;

    /** The value in force for a number policy; its starting value where the server is not running (a plain unit test). */
    public static int numberNow(String key) {
        Policies p = current;
        return p == null ? new BigDecimal(def(key).start()).intValue() : p.number(key);
    }

    /** The loss on disposal account, or a refusal saying where it is chosen. */
    public static String lossOnDisposalNow() {
        return accountNow(ASSET_DISPOSAL_LOSS, "a disposal at a loss");
    }

    /** The ledger account chosen for {@code key}, or a refusal naming {@code what} cannot be done (also where the server is not running). */
    public static String accountNow(String key, String what) {
        Policies p = current;
        if (p == null) throw notChosen(key, what);
        return p.account(key, what);
    }

    /** The account chosen for {@code key}, or null when none is chosen (or the server is not running). */
    public static String chosenAccountNow(String key) {
        Policies p = current;
        return p == null ? null : p.chosenAccount(key);
    }

    /** Whether a switch policy is on; its starting value where the server is not running. */
    public static boolean onNow(String key) {
        Policies p = current;
        return p == null ? "true".equalsIgnoreCase(def(key).start()) : p.on(key);
    }

    /** The insurance a month per 1,000 collected with each payment of loan type {@code loanType}; zero when the type is not chosen (or the server is not running). */
    public static BigDecimal yearlyInsuranceNow(int loanType) {
        Policies p = current;
        if (p == null || !p.tdTypes(LOAN_YEARLY_INSURANCE_TYPES).contains(loanType)) return BigDecimal.ZERO;
        return p.decimal(LOAN_YEARLY_INSURANCE_RATE);
    }

    /** The text of a text policy; its starting value where the server is not running. */
    public static String textNow(String key) {
        Policies p = current;
        return p == null ? def(key).start() : p.value(key);
    }

    /** Like {@link #numberNow} for a decimal, money or percent policy. */
    public static BigDecimal decimalNow(String key) {
        Policies p = current;
        return p == null ? new BigDecimal(def(key).start()) : p.decimal(key);
    }

    /**
     * The ledger account chosen for {@code key}, or a refusal saying what could not be done and where it is chosen. {@code what} completes "so ... cannot be
     * done", for example "the time deposit's interest".
     */
    public String account(String key, String what) {
        String a = chosenAccount(key);
        if (a == null) throw notChosen(key, what);
        return a;
    }

    /** The account type chosen for {@code key}, or a refusal like {@link #account}. */
    public int type(String key, String what) {
        String a = chosenAccount(key);
        if (a == null) throw notChosen(key, what);
        return Integer.parseInt(a);
    }

    private static ResponseStatusException notChosen(String key, String what) {
        Def d = def(key);
        return new ResponseStatusException(HttpStatus.CONFLICT, "This cooperative has not chosen its " + (d.kind() == Kind.ACCOUNT ? "ledger account" : "account type")
            + " for \"" + d.label() + "\", so " + what + " cannot be done and nothing was saved. An administrator chooses it in Settings > Policies, and "
            + "another approves it.");
    }
}
