import { expect, it } from 'vitest'
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import { Engine, evidence, returnTreatment } from '../src/engine/engine'
import { firstVisitDoses } from '../src/engine/dosing'
import { buildReport } from '../src/export/model'
import { buildDocx } from '../src/export/docx'
import { buildPptx } from '../src/export/pptx'
import { buildXlsx } from '../src/export/xlsx'
import { providerFact, providerQuestion } from '../src/ai/providerProjection'
import { filterQuestion } from '../src/ai/questionFilter'
import { askFacts } from '../src/ai/askFacts'
import { factProblem } from '../src/ai/outbound'
import { DEFS } from '../src/ui/definitions'
import { makeDataset, med, per, test, UNITS } from './helpers'

const months = ['202607', '202608']
const all = per(months)
const chain = new Engine(makeDataset(UNITS, [
    test('Synthetic', '2026-07-25', 'pos', { v: 'a' }),
    test('Synthetic', '2026-07-26', 'pos', { v: 'b', m: 'bs' }),
    test('Synthetic', '2026-08-14', 'pos', { v: 'c', m: 'bs', ou: 'F2' }),
], [
    med('Synthetic', '2026-07-25', 'a'),
    med('Synthetic', '2026-07-26', 'unlinked', undefined, { v: null }),
    med('Synthetic', '2026-08-15', 'c', undefined, { ou: 'F2' }),
]))

it('uses consecutive positives and selects the dose by retest scope', () => {
    expect(chain.repeats.map(r => [r.gap, evidence(r), returnTreatment(r)])).toEqual([[1, 2, 'none'], [19, 3, 'firstNone']])
    expect(chain.drugOutcomes('D', all)?.rows.filter(r => r.repeats).map(r => [r.id, r.visits, r.repeats]))
        .toEqual([['al', 2, 1], ['none', 1, 1]])
    const dose = (m: string[]) => firstVisitDoses(chain, 'D', per(m), () => undefined, () => undefined).people[0].from.v
    expect([dose(months), dose(['202608'])]).toEqual(['a', 'b'])
    for (const [u, m] of [['F1', '202607'], ['F2', '202608'], ['D', 'all']]) {
        expect(chain.patients(u, m === 'all' ? all : per([m]))).toMatchObject({ slidePositive: 1, slideRetested: 1 })
    }
})

it('includes slides without a mapped result only in coverage', () => {
    const eng = new Engine(makeDataset(UNITS, [test('X', '2026-07-01', 'pos'),
        test('X', '2026-07-02', 'nr', { m: 'bs' }), test('X', '2026-07-03', 'unm', { m: 'bs' })]))
    expect(eng.patients('D', all)).toMatchObject({ slideRetested: 1, slidePositive: 0, retestedNoResult: 1 })
    expect(DEFS['Retested by slide (B/s)'].what).toContain('missing')
})

it('preserves return medicine and retest intent through the question filter', () => {
    const topic = (s: string) => providerQuestion(filterQuestion(s, new Set()))
    expect(topic('Which antimalarials at return?')).toContain('medicines at the return visit')
    expect(topic('B/s among people retested')).toContain('slides among people retested')
})

it('keeps both summaries local, with their units and limitations', () => {
    const facts = askFacts(chain, 'D', all, months)
    const selected = facts.filter(f => /^(Of .* people retested,|At the return visit of the )/.test(f))
    expect(selected.map(f => providerFact(f, 'District', all.label, new Set()))).toEqual([
        'Slide (B/s) results among people retested.', 'Antimalarials recorded at the return visit.',
    ])
    expect(selected.map(f => factProblem(f, new Set()))).toEqual([null, null])
    expect(selected.join(' ')).not.toMatch(/Synthetic|2026-|F2/)
    expect(selected[0]).toContain('not a treatment failure rate')
    expect(selected[1]).toContain('previous positive')
})

it('exports the KPI, pair categories and matrix across Office formats', async () => {
    const report = buildReport(chain, 'D', all, months, 'Synthetic')
    const label = 'Positive by slide (B/s) on return'
    const book = new ExcelJS.Workbook()
    await book.xlsx.load(await (await buildXlsx(report)).arrayBuffer())
    const categories = book.worksheets.find(s => s.name.startsWith('Antimalarial at'))!
    expect.soft(categories.getCell('A3').alignment?.wrapText).toBe(true)
    expect.soft(JSON.stringify(book.getWorksheet('README')!.getSheetValues())).toContain(label)
    expect(book.worksheets.find(s => s.name.startsWith('Drug at'))?.columnCount).toBe(6)
    for (const blob of [await buildDocx(report, []), await buildPptx(report)]) {
        const zip = await JSZip.loadAsync(await blob.arrayBuffer())
        const xml = (await Promise.all(zip.file(/^(word\/document|ppt\/slides\/slide\d+)\.xml$/).map(f => f.async('text')))).join('')
        for (const phrase of [label, 'Antimalarial at the return visit', 'Drug at the previous positive', 'Same antimalarial as before', 'Switched to a different antimalarial'])
            expect.soft(xml.includes(phrase), phrase).toBe(true)
        expect.soft(xml.includes('Most repeats are by RDT')).toBe(false)
        expect.soft(/<a:t>\s*[\r\n]+\s*<\/a:t>/.test(xml)).toBe(false)
        expect.soft(/WHO advises|first positive/i.test(xml)).toBe(false)
    }
}, 20000)
