-- Clean-name views over the old IACCS tables (2026-12-10, the owner's choice instead of renaming columns): schema "app" holds read-only views with
-- plain names (member, savings_account, loan_account, ...) over legacy.client, legacy.sd, legacy.loan and the rest. Nothing is copied: each view reads
-- the old table as it is, so postings and the existing code are untouched. New queries and reports may read these instead of the old names.
-- PostgreSQL only (the MySQL copy has no such views). Codes stay codes (status, type, class); balances are given the way a person reads them
-- (a deposit or share balance as a positive figure). Applied with scripts/migrate-postgres.ps1, or from the application.
CREATE SCHEMA IF NOT EXISTS app;

-- Members (legacy.client): the main details; the old table keeps every other column.
CREATE VIEW app.member AS
SELECT clientidbrcode    AS branch_code,
       clientid          AS member_id,
       clientidchkdgt    AS check_digit,
       fname             AS first_name,
       mname             AS middle_name,
       lname             AS last_name,
       sname             AS suffix,
       accountname       AS display_name,
       clienttype        AS member_type_code,
       accountstatus     AS status_code,
       accounttype       AS account_type_code,
       clientdept        AS department_id,
       dateopened        AS joined_at,
       dateofbirth       AS birth_date,
       gender            AS gender_code,
       civilstatus       AS civil_status_code,
       tinnum            AS tin,
       sssgsisnum        AS sss_gsis_no,
       philhealthnum     AS philhealth_no,
       pagibignum        AS pagibig_no,
       philsysnum        AS philsys_no,
       cellnum           AS mobile_no,
       restelnum         AS home_phone,
       emailaddress      AS email,
       resaddhouseno     AS home_house_no,
       resaddstreet      AS home_street,
       resaddsubdivision AS home_subdivision,
       resaddbarangay    AS home_barangay,
       resaddcity        AS home_city,
       resaddprovince    AS home_province,
       resaddzipcode     AS home_zip_code,
       busname           AS employer,
       busjobtitle       AS job_title,
       busempid          AS employee_id,
       closeddate        AS closed_at,
       closedreason      AS closed_reason_code,
       datedeceased      AS death_date,
       encdby            AS encoded_by,
       encddatetime      AS encoded_at,
       upduser           AS updated_by,
       upddatetime       AS updated_at
FROM legacy.client;

-- Departments (legacy.dept).
CREATE VIEW app.department AS
SELECT deptid         AS department_id,
       deptdesc       AS name,
       deptparentid   AS parent_id,
       depttin        AS tin,
       deptaddress    AS address,
       deptisdisabled <> 0 AS disabled
FROM legacy.dept;

-- Ledger accounts (legacy.coa, the chart of accounts).
CREATE VIEW app.gl_account AS
SELECT coabr_code      AS branch_code,
       coaid           AS account_code,
       coadesc         AS title,
       coaacct_type    AS account_type_code,
       coaacct_lvl     AS level,
       coaacct_sum     AS summary_account,
       coabaltype      AS balance_type_code,
       coadept         AS department,
       coaisdisabled <> 0 AS disabled,
       coacanglonly  <> 0 AS gl_only,
       coaupduser      AS updated_by,
       coaupddatetime  AS updated_at
FROM legacy.coa;

-- Member account movements (legacy.sldtl, the subledger): amount as stored, + debit and - credit.
CREATE VIEW app.sl_entry AS
SELECT sl_brcode   AS branch_code,
       sl_clientid AS member_id,
       slc_code    AS class_code,
       slt_code    AS type_code,
       ref_no      AS account_no,
       sle_code    AS event_code,
       tr_date     AS entry_date,
       gl_date     AS ledger_date,
       seqno       AS seq_no,
       tr_code     AS entry_type_code,
       tr_ctlno    AS entry_no,
       tr_ctlno2   AS entry_no_2,
       tr_docno    AS document_no,
       amt         AS amount,
       adj_flag    AS adjustment_flag,
       coci_type   AS cash_or_check_code,
       clrg_days   AS clearing_days,
       checkno     AS check_no,
       bank_code   AS bank_code
FROM legacy.sldtl;

-- Savings accounts (legacy.sd); balance = what the member has (event 11, credits are the member's money).
CREATE VIEW app.savings_account AS
SELECT a.sdbr_code   AS branch_code,
       a.clientidsd  AS member_id,
       a.sdslc_code  AS class_code,
       a.sdslt_code  AS type_code,
       a.sdref_no    AS account_no,
       a.sdref_nox   AS old_account_no,
       a.sdtr_date   AS opened_on,
       a.sdstatus    AS status_code,
       a.sdmin_bal   AS minimum_balance,
       a.sdint_rate  AS interest_rate,
       a.sdsavclass  AS savings_class_code,
       a.sdremarks   AS remarks,
       COALESCE((SELECT -SUM(e.amt) FROM legacy.sldtl e
                 WHERE e.sl_brcode = a.sdbr_code AND e.slc_code = a.sdslc_code AND e.slt_code = a.sdslt_code
                   AND e.ref_no = a.sdref_no AND e.sl_clientid = a.clientidsd AND e.sle_code = 11), 0) AS balance,
       COALESCE((SELECT SUM(h.hheld_amt) FROM legacy.hold h
                 WHERE h.hbr_code = a.sdbr_code AND h.hslc_code = a.sdslc_code AND h.hslt_code = a.sdslt_code
                   AND h.href_no = a.sdref_no AND h.clientidh = a.clientidsd), 0) AS held,
       a.sdupduser   AS updated_by,
       a.sdupddatetime AS updated_at
FROM legacy.sd a;

-- Holds on savings (legacy.hold).
CREATE VIEW app.savings_hold AS
SELECT hbr_code    AS branch_code,
       clientidh   AS member_id,
       hslc_code   AS class_code,
       hslt_code   AS type_code,
       href_no     AS account_no,
       hheld_amt   AS amount,
       hhold_code  AS hold_code,
       hholddescr  AS description,
       hholddate   AS held_on,
       hol_refno   AS reference
FROM legacy.hold;

-- Share capital accounts (legacy.sc); balance as the member's paid-up shares (event 11).
CREATE VIEW app.share_account AS
SELECT a.scbr_code  AS branch_code,
       a.clientidsc AS member_id,
       a.scslc_code AS class_code,
       a.scslt_code AS type_code,
       a.scref_no   AS account_no,
       a.scref_nox  AS old_account_no,
       a.sctr_date  AS opened_on,
       a.scstatus   AS status_code,
       a.scmin_bal  AS minimum_balance,
       a.scmax_bal  AS maximum_balance,
       a.scremarks  AS remarks,
       COALESCE((SELECT -SUM(e.amt) FROM legacy.sldtl e
                 WHERE e.sl_brcode = a.scbr_code AND e.slc_code = a.scslc_code AND e.slt_code = a.scslt_code
                   AND e.ref_no = a.scref_no AND e.sl_clientid = a.clientidsc AND e.sle_code = 11), 0) AS balance,
       a.scupduser  AS updated_by,
       a.scupddatetime AS updated_at
FROM legacy.sc a;

-- Time deposit certificates (legacy.td).
CREATE VIEW app.time_deposit AS
SELECT tdbr_code      AS branch_code,
       clientidtd     AS member_id,
       tdslc_code     AS class_code,
       tdslt_code     AS type_code,
       tdref_no       AS account_no,
       tdref_nox      AS old_account_no,
       tdcert_num     AS certificate_no,
       tdpamt         AS principal,
       tdtr_date      AS placed_on,
       tdmat_date     AS matures_on,
       tdterms        AS term,
       tdterm_perd    AS term_unit_code,
       tdint_rate     AS interest_rate,
       tdpint_rate    AS pretermination_rate,
       tdstatus       AS status_code,
       tdai_frequency AS interest_frequency_code,
       tdremarks      AS remarks,
       tdupduser      AS updated_by,
       tdupddatetime  AS updated_at
FROM legacy.td;

-- Loans (legacy.loan); principal_balance = principal still owed (event 11, plain sum).
CREATE VIEW app.loan_account AS
SELECT a.loanbr_code      AS branch_code,
       a.clientidloan     AS member_id,
       a.loanslc_code     AS class_code,
       a.loanslt_code     AS type_code,
       a.loanref_no       AS account_no,
       a.loanstatus       AS status_code,
       a.loanpamt         AS principal,
       a.loantr_date      AS released_on,
       a.loanfpd_date     AS first_payment_on,
       a.loanmat_date     AS matures_on,
       a.loanterms        AS term,
       a.loanterm_perd    AS term_unit_code,
       a.loanint_rate     AS interest_rate,
       a.loanpen_rate     AS penalty_rate,
       a.loanamortype     AS amortization_type_code,
       a.loanppmt_mode    AS payment_mode_code,
       a.loanpurpose      AS purpose_code,
       a.loanpurpose2     AS purpose,
       a.loanservicecharge AS service_charge,
       a.loanprin_amort   AS principal_amortization,
       a.loantotal_amort  AS total_amortization,
       a.loanrestruct     AS restructured_flag,
       a.loanrenewcount   AS renewal_count,
       a.loanremarks      AS remarks,
       COALESCE((SELECT SUM(e.amt) FROM legacy.sldtl e
                 WHERE e.sl_brcode = a.loanbr_code AND e.slc_code = a.loanslc_code AND e.slt_code = a.loanslt_code
                   AND e.ref_no = a.loanref_no AND e.sl_clientid = a.clientidloan AND e.sle_code = 11), 0) AS principal_balance,
       a.loanupduser      AS updated_by,
       a.loanupddatetime  AS updated_at
FROM legacy.loan a;

-- Posted entries: the head (legacy.transsum) and its lines (legacy.transdt, + debit and - credit).
CREATE VIEW app.posted_entry AS
SELECT tr_brcode      AS branch_code,
       tr_year        AS entry_year,
       tr_module      AS module_code,
       tr_code        AS entry_type_code,
       tr_ctlno       AS entry_no,
       tr_docno       AS document_no,
       tr_refno       AS reference,
       tr_date        AS entry_date,
       tr_time        AS entry_time,
       tr_clientid    AS member_id,
       clientname     AS member_name,
       explanation    AS explanation,
       batch_no       AS batch_no,
       is_fo <> 0     AS from_front_office,
       datetimeadded  AS added_at
FROM legacy.transsum;

CREATE VIEW app.posted_entry_line AS
SELECT dttr_brcode  AS branch_code,
       dttr_year    AS entry_year,
       dttr_module  AS module_code,
       dttr_code    AS entry_type_code,
       dttr_ctlno   AS entry_no,
       dtseq_no     AS line_no,
       dtacct_code  AS account_code,
       dtdept       AS department_id,
       clientiddt   AS member_id,
       dtslc_code   AS class_code,
       dtslt_code   AS type_code,
       dtref_no     AS account_no,
       dtsle_code   AS event_code,
       dtcts_num    AS link_no,
       dtsl_date    AS sl_date,
       dtamt        AS amount,
       dtamtdue     AS amount_due,
       dtreference  AS reference,
       dtcoci_type  AS cash_or_check_code,
       dtadj_flag   AS adjustment_flag,
       dtupd_tag    AS update_tag,
       dtencdby     AS encoded_by,
       dtapprvby    AS approved_by,
       dtpostby     AS posted_by
FROM legacy.transdt;

-- General ledger daily totals per account (legacy.gltrans).
CREATE VIEW app.gl_daily AS
SELECT gltransbr_code     AS branch_code,
       gltransacct_code   AS account_code,
       gltranstr_date     AS entry_date,
       gltranstr_code     AS entry_type_code,
       gltransdept        AS department_id,
       gltransdr_amt      AS debit,
       gltranscr_amt      AS credit,
       gltransdr_balb4    AS debit_before,
       gltranscr_balb4    AS credit_before,
       gltranssum_balb4   AS balance_before,
       gltransid          AS id
FROM legacy.gltrans;

GRANT USAGE ON SCHEMA app TO coop_app;
GRANT SELECT ON ALL TABLES IN SCHEMA app TO coop_app;
