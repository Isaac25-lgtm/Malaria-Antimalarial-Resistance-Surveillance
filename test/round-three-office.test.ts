import { expect, it } from 'vitest'
import JSZip from 'jszip'
import { buildDocx } from '../src/export/docx'
import { buildPptx } from '../src/export/pptx'
import { buildXlsx } from '../src/export/xlsx'
import { buildReport } from '../src/export/model'
import { Engine } from '../src/engine/engine'
import { med, makeDataset, per, test, UNITS } from './helpers'
import ExcelJS from 'exceljs'

it('paginates the wide repeat list and retains readable cells across Office formats', async () => {
    const patients = Array.from({ length: 18 }, (_,i) => 'synthetic' + i)
    const labs = patients.flatMap(p => [test(p,'2026-07-01','pos',{v:'first'+p}),test(p,'2026-07-12','pos',{m:'bs',sp:'Plasmodium falciparum'})])
    const engine = new Engine(makeDataset(UNITS,labs,patients.map(p=>med(p,'2026-07-01','first'+p))))
    const model = buildReport(engine,'D',per(['202607']),['202607'],'Synthetic')
    model.tables = model.tables.filter(t => t.head.length === 12)
    const [ppt, doc, xls] = await Promise.all([buildPptx(model), buildDocx(model,[]), buildXlsx(model)])
    const deck = await JSZip.loadAsync(await ppt.arrayBuffer())
    const slides = await Promise.all(deck.file(/^ppt\/slides\/slide\d+\.xml$/).map(f => f.async('text')))
    const tables = slides.filter(s => (s.match(/<a:gridCol /g) || []).length === 12)
    expect(tables.length).toBeGreaterThanOrEqual(3)
    for (const row of model.tables[0].rows) expect(tables.join('').replace(/<[^>]+>/g, '')).toContain(row[1].v)
    const word = await JSZip.loadAsync(await doc.arrayBuffer())
    const xml = await word.file('word/document.xml')!.async('text')
    expect(xml).toContain('w:orient="landscape"')
    expect(xml).not.toContain('<w:sz w:val="13"/>')
    const book = new ExcelJS.Workbook()
    await book.xlsx.load(await xls.arrayBuffer())
    expect(book.worksheets.find(s => s.columnCount === 12)?.getCell('C3').alignment.wrapText).toBe(true)
})
