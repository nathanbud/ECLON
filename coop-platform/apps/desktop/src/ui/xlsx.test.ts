import { describe, expect, it } from 'vitest'
import { columnName, crc32, excelDate, xlsxBytes, zipStored } from './xlsx'

const text = (b: Uint8Array) => new TextDecoder().decode(b)

/** The files of a stored zip, read back by walking its local headers. */
function unzip(z: Uint8Array): Record<string, string> {
  const v = new DataView(z.buffer, z.byteOffset, z.byteLength)
  const out: Record<string, string> = {}
  let at = 0
  while (v.getUint32(at, true) === 0x04034b50) {
    const size = v.getUint32(at + 18, true), nameLen = v.getUint16(at + 26, true), extra = v.getUint16(at + 28, true)
    const name = text(z.subarray(at + 30, at + 30 + nameLen))
    const data = z.subarray(at + 30 + nameLen + extra, at + 30 + nameLen + extra + size)
    expect(crc32(data)).toBe(v.getUint32(at + 14, true))
    out[name] = text(data)
    at += 30 + nameLen + extra + size
  }
  return out
}

describe('xlsx writer', () => {
  it('has the standard CRC-32, Excel column letters and day numbers', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
    expect([0, 25, 26, 51, 52, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'AZ', 'BA', 'ZZ', 'AAA'])
    expect(excelDate('2024-01-01')).toBe(45292)
    expect(excelDate('1900-03-01')).toBe(61)
    expect(excelDate('not a date')).toBeNull()
  })

  it('zips files with a central directory that points at each', () => {
    const z = zipStored([{ name: 'a.txt', data: new TextEncoder().encode('hello') }, { name: 'b/ç.txt', data: new Uint8Array() }])
    expect(unzip(z)).toEqual({ 'a.txt': 'hello', 'b/ç.txt': '' })
    const end = new DataView(z.buffer).getUint32(z.length - 22, true)
    expect(end).toBe(0x06054b50)
  })

  it('writes numbers as numbers, dates as dates, text escaped, a frozen filtered header and a bold totals row', () => {
    const files = unzip(xlsxBytes({
      name: 'Loans: past due?', title: ['Past-due loans', 'As of 2026-12-10'],
      columns: [{ label: 'Member' }, { label: 'Outstanding', kind: 'money', width: 150 }, { label: 'Since', kind: 'date' }, { label: 'PAR %', kind: 'percent' }],
      rows: [['Cruz & <Ana>', 1500.5, '2026-09-01', 25], ['Ben\u0007', null, '', 7.25]],
      totals: ['Total', 1500.5, null, null],
    }))
    expect(Object.keys(files).sort()).toEqual(['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml'])
    const sheet = files['xl/worksheets/sheet1.xml']
    expect(files['xl/workbook.xml']).toContain('<sheet name="Loans  past due" sheetId="1"')
    expect(sheet).toContain('<pane ySplit="4" topLeftCell="A5"')
    expect(sheet).toContain('<autoFilter ref="A4:D6"/>')
    expect(sheet).toContain('<c r="A5" t="inlineStr"><is><t xml:space="preserve">Cruz &amp; &lt;Ana&gt;</t></is></c>')
    expect(sheet).toContain('<c r="B5" s="2"><v>1500.5</v></c>')
    expect(sheet).toContain('<c r="C5" s="6"><v>46266</v></c>')
    expect(sheet).toContain('<c r="D6" s="5"><v>7.25</v></c>')
    expect(sheet).toContain('<t xml:space="preserve">Ben</t>') // the control character is dropped
    expect(sheet).toContain('<c r="B7" s="9"><v>1500.5</v></c>') // totals: bold money
  })

  it('makes several sheets with unique tab names', () => {
    const one = { name: 'Loans', columns: [{ label: 'A' }], rows: [['x']] }
    const files = unzip(xlsxBytes([one, one, { ...one, name: 'Summary' }]))
    expect(files['xl/workbook.xml']).toMatch(/name="Loans".*name="Loans 2".*name="Summary"/)
    expect(files['xl/worksheets/sheet3.xml']).toBeDefined()
    expect(files['xl/_rels/workbook.xml.rels']).toContain('Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles"')
  })
})
