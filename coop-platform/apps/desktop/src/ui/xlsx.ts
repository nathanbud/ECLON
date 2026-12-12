/**
 * A small Excel workbook writer for the data grid's Excel button: one sheet, real numbers and dates (not text), amounts as #,##0.00, percents as
 * 0.00"%", the header bold, frozen and filtered, the totals row bold, column widths as on screen, and optional title lines above. An .xlsx file is a
 * zip of a few XML parts; they are stored (not compressed), which every spreadsheet opens. No library: nothing else is shipped for it.
 */

export type XlsxKind = 'text' | 'number' | 'money' | 'percent' | 'date'
export type XlsxCell = string | number | null | undefined

export interface XlsxSheet {
  /** The sheet's tab name (cut to Excel's 31 characters, without the characters it refuses). */
  name: string
  columns: { label: string; kind?: XlsxKind; /** in px, as on screen */ width?: number }[]
  rows: XlsxCell[][]
  /** A bold last row; blank cells stay blank. */
  totals?: XlsxCell[] | null
  /** Lines above the table: the first bold (the report's name), the others plain (date, choices). */
  title?: string[]
}

// ---- zip (stored) --------------------------------------------------------------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** A zip of the files given, stored without compression, names in UTF-8. */
export function zipStored(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder()
  const parts: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const f of files) {
    const name = enc.encode(f.name)
    const crc = crc32(f.data)
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(4, 20, true) // version needed
    local.setUint16(6, 0x0800, true) // names in UTF-8
    local.setUint16(8, 0, true) // stored
    local.setUint16(10, 0, true) // time
    local.setUint16(12, 0x21, true) // date 1980-01-01
    local.setUint32(14, crc, true)
    local.setUint32(18, f.data.length, true)
    local.setUint32(22, f.data.length, true)
    local.setUint16(26, name.length, true)
    local.setUint16(28, 0, true)
    parts.push(new Uint8Array(local.buffer), name, f.data)

    const dir = new DataView(new ArrayBuffer(46))
    dir.setUint32(0, 0x02014b50, true)
    dir.setUint16(4, 20, true)
    dir.setUint16(6, 20, true)
    dir.setUint16(8, 0x0800, true)
    dir.setUint16(10, 0, true)
    dir.setUint16(12, 0, true)
    dir.setUint16(14, 0x21, true)
    dir.setUint32(16, crc, true)
    dir.setUint32(20, f.data.length, true)
    dir.setUint32(24, f.data.length, true)
    dir.setUint16(28, name.length, true)
    dir.setUint32(42, offset, true)
    central.push(new Uint8Array(dir.buffer), name)
    offset += 30 + name.length + f.data.length
  }
  const centralSize = central.reduce((s, p) => s + p.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, files.length, true)
  end.setUint16(10, files.length, true)
  end.setUint32(12, centralSize, true)
  end.setUint32(16, offset, true)
  const all = [...parts, ...central, new Uint8Array(end.buffer)]
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0))
  let at = 0
  for (const p of all) { out.set(p, at); at += p.length }
  return out
}

// ---- the workbook ------------------------------------------------------------------------------------------------------------------------------

/** Excel's column letters: 0 -> A, 25 -> Z, 26 -> AA. */
export function columnName(i: number): string {
  let s = ''
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

/** A yyyy-mm-dd date as Excel's day number (days since 1899-12-30); null when it is not such a date. */
export function excelDate(s: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim())
  if (!m) return null
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return Number.isNaN(t) ? null : (t - Date.UTC(1899, 11, 30)) / 86_400_000
}

// characters XML 1.0 refuses (control characters other than tab and line breaks)
// eslint-disable-next-line no-control-regex
const INVALID = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g
const xml = (s: string) => s.replace(INVALID, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// cellXfs: 0 plain, 1 header, 2 money, 3 whole number, 4 decimal, 5 percent, 6 date, 7 title; 8-13 the same, bold, for the totals row
const STYLE = { plain: 0, header: 1, money: 2, int: 3, dec: 4, percent: 5, date: 6, title: 7 } as const
const BOLD = 7 // the totals row: kinds 2..6 bold are 9..13; bold text is 8

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3"><numFmt numFmtId="164" formatCode="0.00&quot;%&quot;"/><numFmt numFmtId="165" formatCode="yyyy-mm-dd"/><numFmt numFmtId="166" formatCode="#,##0.###"/></numFmts>
<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="13"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEEF3EF"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color auto="1"/></bottom><diagonal/></border><border><left/><right/><top style="double"><color auto="1"/></top><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="14">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment wrapText="1" vertical="top"/></xf>
<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1"/>
<xf numFmtId="4" fontId="1" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>
<xf numFmtId="3" fontId="1" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>
<xf numFmtId="166" fontId="1" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>
<xf numFmtId="164" fontId="1" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>
<xf numFmtId="165" fontId="1" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`

function cell(ref: string, v: XlsxCell, kind: XlsxKind | undefined, bold: boolean): string {
  if (v === null || v === undefined || v === '') return bold ? `<c r="${ref}" s="8"/>` : ''
  const lift = (s: number) => (bold ? s + BOLD : s)
  if (typeof v === 'number' && Number.isFinite(v)) {
    const s = kind === 'money' ? STYLE.money : kind === 'percent' ? STYLE.percent : Number.isInteger(v) ? STYLE.int : STYLE.dec
    return `<c r="${ref}" s="${lift(s)}"><v>${v}</v></c>`
  }
  const text = String(v)
  if (kind === 'date') {
    const d = excelDate(text)
    if (d !== null) return `<c r="${ref}" s="${lift(STYLE.date)}"><v>${d}</v></c>`
  }
  return `<c r="${ref}" t="inlineStr"${bold ? ' s="8"' : ''}><is><t xml:space="preserve">${xml(text)}</t></is></c>`
}

/** Excel's width unit is about a character of its default font: 7 px. */
const widthOf = (px: number | undefined) => Math.max(6, Math.min(80, Math.round(((px ?? 120) - 10) / 7 + 1)))

const safeSheetName = (s: string) => (s.replace(/[[\]:*?/\\]/g, ' ').trim() || 'Sheet1').slice(0, 31)

function sheetXml(sh: XlsxSheet, selected: boolean): string {
  const title = sh.title ?? []
  const headerRow = title.length ? title.length + 2 : 1 // a blank line between the title and the table
  const lastCol = columnName(Math.max(0, sh.columns.length - 1))
  const rows: string[] = []
  title.forEach((t, i) => rows.push(`<row r="${i + 1}"><c r="A${i + 1}" t="inlineStr" s="${i === 0 ? STYLE.title : STYLE.plain}"><is><t xml:space="preserve">${xml(t)}</t></is></c></row>`))
  rows.push(`<row r="${headerRow}">${sh.columns.map((c, j) => `<c r="${columnName(j)}${headerRow}" t="inlineStr" s="${STYLE.header}"><is><t xml:space="preserve">${xml(c.label)}</t></is></c>`).join('')}</row>`)
  sh.rows.forEach((r, i) => {
    const n = headerRow + 1 + i
    rows.push(`<row r="${n}">${sh.columns.map((c, j) => cell(`${columnName(j)}${n}`, r[j], c.kind, false)).join('')}</row>`)
  })
  const lastData = headerRow + sh.rows.length
  if (sh.totals) {
    const n = lastData + 1
    rows.push(`<row r="${n}">${sh.columns.map((c, j) => cell(`${columnName(j)}${n}`, sh.totals![j], c.kind, true)).join('')}</row>`)
  }
  const cols = sh.columns.map((c, j) => `<col min="${j + 1}" max="${j + 1}" width="${widthOf(c.width)}" customWidth="1"/>`).join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetViews><sheetView${selected ? ' tabSelected="1"' : ''} workbookViewId="0"><pane ySplit="${headerRow}" topLeftCell="A${headerRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>${cols}</cols>
<sheetData>${rows.join('')}</sheetData>
${sh.rows.length ? `<autoFilter ref="A${headerRow}:${lastCol}${lastData}"/>` : ''}
<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>
<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`
}

/** The workbook's bytes: one sheet, or several (tab names made unique). */
export function xlsxBytes(book: XlsxSheet | XlsxSheet[]): Uint8Array {
  const sheets = Array.isArray(book) ? book : [book]
  const enc = new TextEncoder()
  const used = new Set<string>()
  const names = sheets.map((sh) => {
    const base = safeSheetName(sh.name)
    let n = base
    for (let i = 2; used.has(n.toLowerCase()); i++) n = `${base.slice(0, 31 - String(i).length - 1)} ${i}`
    used.add(n.toLowerCase())
    return n
  })
  const filters = sheets.map((sh, i) => {
    if (!sh.rows.length) return ''
    const headerRow = sh.title?.length ? sh.title.length + 2 : 1
    return `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${xml(names[i].replace(/'/g, "''"))}'!$A$${headerRow}:$${columnName(Math.max(0, sh.columns.length - 1))}$${headerRow + sh.rows.length}</definedName>`
  }).join('')
  const files: [string, string][] = [
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('\n')}
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${filters ? `<definedNames>${filters}</definedNames>` : ''}</workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STYLES],
    ...sheets.map((sh, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(sh, i === 0)]),
  ]
  return zipStored(files.map(([n, x]) => ({ name: n, data: enc.encode(x) })))
}

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
