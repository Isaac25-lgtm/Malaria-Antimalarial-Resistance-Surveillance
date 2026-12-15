// Editable PowerPoint: title slide, KPI cards, native tables (band colours, split across slides), native charts
// (line / bar with target), findings, map image and notes.
import PptxGenJS from 'pptxgenjs'
import { BAND_HEX, BAND_TEXT, fmtCell, type SectionModel } from './model'

const NAVY = '1F3864'
const GREEN = '173F3A'
const GOLD = 'D9B25F'
const plain = (s: string) => s.replace(/\*\*/g, '')
const runs = (s: string) => s.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((p) => (p.startsWith('**') ? { text: p.slice(2, -2), options: { bold: true } } : { text: p }))

export async function buildPptx(m: SectionModel, mapPng?: string): Promise<Blob> {
    const pptx = new PptxGenJS()
    pptx.layout = 'LAYOUT_WIDE' // 13.33 x 7.5 in
    pptx.author = m.generatedBy
    pptx.title = `${m.title} — ${m.unit}`
    pptx.defineSlideMaster({
        title: 'MOH',
        background: { color: 'FFFFFF' },
        objects: [
            { rect: { x: 0, y: 0, w: 13.33, h: 0.08, fill: { color: '000000' } } },
            { rect: { x: 4.44, y: 0, w: 4.45, h: 0.08, fill: { color: 'FCDC04' } } },
            { rect: { x: 8.89, y: 0, w: 4.44, h: 0.08, fill: { color: 'D90000' } } },
            { text: { text: `Ministry of Health Uganda · MARS · ${m.unit} · ${m.period}`, options: { x: 0.4, y: 7.1, w: 9, h: 0.3, fontSize: 9, color: '5B6B7D' } } },
        ],
        slideNumber: { x: 12.6, y: 7.1, fontSize: 9, color: '5B6B7D' },
    })
    const s0 = pptx.addSlide()
    s0.background = { color: GREEN }
    s0.addText('Ministry of Health · Uganda', { x: 0.7, y: 1.4, w: 12, h: 0.4, fontSize: 16, color: GOLD, bold: true })
    s0.addText(m.title, { x: 0.7, y: 2.0, w: 12, h: 1.1, fontSize: 36, color: 'FFFFFF', bold: true })
    s0.addText(`${m.unit} · ${m.period}${m.comparison ? ` · compared with ${m.comparison}` : ''}`, { x: 0.7, y: 3.2, w: 12, h: 0.5, fontSize: 18, color: 'E8EFEA' })
    s0.addText(`Source: eRegisters (DHIS2), live · generated ${m.generatedAt} by ${m.generatedBy}`, { x: 0.7, y: 6.3, w: 12, h: 0.4, fontSize: 11, color: 'CFE0D9' })
    if (m.kpis.length) {
        const s = pptx.addSlide({ masterName: 'MOH' })
        s.addText('Key indicators', { x: 0.4, y: 0.25, w: 12.5, h: 0.5, fontSize: 22, bold: true, color: NAVY })
        const cols = Math.min(4, m.kpis.length)
        const w = (12.5 - (cols - 1) * 0.2) / cols
        m.kpis.slice(0, 16).forEach((k, i) => {
            const x = 0.4 + (i % cols) * (w + 0.2)
            const y = 1.0 + Math.floor(i / cols) * 1.5
            s.addShape(pptx.ShapeType.roundRect, { x, y, w, h: 1.35, fill: { color: BAND_HEX[k.band] }, line: { color: BAND_HEX[k.band] }, rectRadius: 0.12 })
            s.addText(k.label, { x: x + 0.15, y: y + 0.08, w: w - 0.3, h: 0.35, fontSize: 11, color: BAND_TEXT(k.band) })
            s.addText(k.value, { x: x + 0.15, y: y + 0.42, w: w - 0.3, h: 0.5, fontSize: 24, bold: true, color: BAND_TEXT(k.band) })
            s.addText(k.sub, { x: x + 0.15, y: y + 0.92, w: w - 0.3, h: 0.35, fontSize: 9.5, color: BAND_TEXT(k.band) })
        })
    }
    m.tables.forEach((t) => {
        const wide = t.head.length > 8
        const per = wide ? 5 : 13
        const body = t.rows
        for (let start = 0; start < Math.max(1, body.length); start += per) {
            const s = pptx.addSlide({ masterName: 'MOH' })
            s.addText(t.title + (body.length > per ? ` (${Math.floor(start / per) + 1}/${Math.ceil(body.length / per)})` : ''), { x: 0.4, y: 0.25, w: 12.5, h: 0.5, fontSize: 18, bold: true, color: NAVY })
            const head = t.head.map((h) => ({ text: h, options: { bold: true, color: 'FFFFFF', fill: { color: NAVY }, align: 'center' as const, valign: 'middle' as const } }))
            const rows = body.slice(start, start + per).map((r) =>
                r.map((c, i) => ({ text: fmtCell(c.v, c.band), options: { bold: !!c.bold || (!!c.band && c.band !== 'N'), fill: c.band ? { color: BAND_HEX[c.band] } : undefined, align: i === 0 ? ('left' as const) : ('center' as const), color: c.band ? BAND_TEXT(c.band) : '0B0B0B' } }))
            )
            const firstW = t.head.length > 8 ? 2.2 : 3
            const restW = (12.5 - firstW) / Math.max(1, t.head.length - 1)
            s.addTable([head, ...rows], { x: 0.4, y: 0.9, w: 12.5, colW: [firstW, ...Array(t.head.length - 1).fill(restW)], fontSize: t.head.length > 12 ? 7 : t.head.length > 8 ? 8.5 : 10.5, border: { type: 'solid', color: 'FFFFFF', pt: 1 }, autoPage: wide, ...(wide ? { autoPageRepeatHeader: true, autoPageSlideStartY: 0.9, h: 5.5 } : {}) })
            if (t.note && start + per >= body.length) s.addText(t.note, { x: 0.4, y: 6.7, w: 12.5, h: 0.3, fontSize: 9, italic: true, color: '5B6B7D' })
        }
    })
    m.charts.forEach((ch) => {
        const s = pptx.addSlide({ masterName: 'MOH' })
        s.addText(ch.title, { x: 0.4, y: 0.25, w: 12.5, h: 0.5, fontSize: 18, bold: true, color: NAVY })
        const data = ch.series.map((se) => ({ name: se.name, labels: ch.categories, values: se.values.map((v) => (v == null ? (null as unknown as number) : v)) })) // missing stays missing (a gap), never 0
        if (ch.target != null) data.push({ name: `Target ${ch.target}${ch.unit === '%' ? '%' : ''}`, labels: ch.categories, values: ch.categories.map(() => ch.target!) })
        const colors = ['1F6FD1', 'E8692E', '1A9E77', 'F2A600', '333333']
        s.addChart(ch.kind === 'line' ? pptx.ChartType.line : pptx.ChartType.bar, data, {
            x: 0.4, y: 0.9, w: 12.5, h: 5.9, chartColors: ch.kind === 'line' ? colors.slice(0, ch.series.length).concat(ch.target != null ? ['333333'] : []) : ['1F6FD1', '333333'],
            showLegend: true, legendPos: 'b', displayBlanksAs: 'gap', valAxisTitle: ch.unit, showValAxisTitle: true, lineSize: 2, lineDataSymbol: 'circle', lineDataSymbolSize: 5,
            barDir: ch.categories.length > 12 ? 'bar' : 'col', catAxisLabelFontSize: 9, valAxisLabelFontSize: 9, dataLabelFontSize: 8,
            showValue: ch.kind === 'bar' && ch.categories.length <= 16, dataLabelFormatCode: '0.0',
        })
    })
    if (mapPng) {
        const s = pptx.addSlide({ masterName: 'MOH' })
        s.addImage({ data: mapPng, x: 0.6, y: 0.3, w: 12.1, h: 12.1 * (990 / 1400) })
    }
    m.findings.forEach((f) => {
        const s = pptx.addSlide({ masterName: 'MOH' })
        s.addText(f.heading, { x: 0.4, y: 0.25, w: 12.5, h: 0.5, fontSize: 18, bold: true, color: NAVY })
        const bullets = f.items.flatMap(x => runs(x).map((r, i, parts) => ({
            ...r, options: { ...r.options, bullet: i === 0, breakLine: i === parts.length - 1 },
        })))
        s.addText(bullets, { x: 0.5, y: 0.95, w: 12.3, h: 5.9, fontSize: f.items.length > 6 ? 12 : 14, color: '1B2733', valign: 'top', paraSpaceAfter: 6 })
    })
    const sn = pptx.addSlide({ masterName: 'MOH' })
    sn.addText('Definitions and notes', { x: 0.4, y: 0.25, w: 12.5, h: 0.5, fontSize: 18, bold: true, color: NAVY })
    sn.addText(m.notes.map((n) => ({ text: plain(n), options: { bullet: true, breakLine: true } })), { x: 0.5, y: 0.95, w: 12.3, h: 5.9, fontSize: 12, color: '1B2733', valign: 'top' })
    return (await pptx.write({ outputType: 'blob' })) as Blob
}
