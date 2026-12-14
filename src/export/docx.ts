// Word report: title, context, KPI table, deck tables with band shading, key findings, the section's charts and maps
// as images (captured from the screen), definitions.
import { AlignmentType, BorderStyle, Document, HeadingLevel, ImageRun, Packer, PageOrientation, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType } from 'docx'
import { BAND_HEX, BAND_TEXT, fmtCell, type SectionModel } from './model'

const NAVY = '1F3864'
const runs = (s: string, size = 21) => s.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((p) => (p.startsWith('**') ? new TextRun({ text: p.slice(2, -2), bold: true, size }) : new TextRun({ text: p, size })))
const border = { style: BorderStyle.SINGLE, size: 4, color: 'FFFFFF' }
const cellP = (text: string, opt: { bold?: boolean; color?: string; size?: number; align?: (typeof AlignmentType)[keyof typeof AlignmentType] } = {}) =>
    new Paragraph({ alignment: opt.align, children: [new TextRun({ text, bold: opt.bold, color: opt.color, size: opt.size ?? 17 })] })

export async function buildDocx(m: SectionModel, images: { title: string; png: ArrayBuffer; w: number; h: number }[]): Promise<Blob> {
    const children: (Paragraph | Table)[] = []
    children.push(new Paragraph({ children: [new TextRun({ text: 'Ministry of Health · Uganda', bold: true, color: 'B8892E', size: 22 })] }))
    children.push(new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: m.title, bold: true, color: NAVY, size: 44 })] }))
    children.push(new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: `${m.unit} · ${m.period}${m.comparison ? ` · compared with ${m.comparison}` : ''}`, size: 24, color: '3A4A5C' })] }))
    children.push(new Paragraph({ spacing: { after: 240 }, children: [new TextRun({ text: `Source: eRegisters (DHIS2), read live with the author's eRegisters permissions. ${m.identified ? 'Patients are named: handle this report as confidential.' : 'Reports use MARS IDs. Exact dates and facilities may identify patients. Keep reports confidential.'} Generated ${m.generatedAt} by ${m.generatedBy}.`, size: 18, italics: true, color: '5B6B7D' })] }))
    if (m.kpis.length) {
        children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: 'Key indicators', color: NAVY })] }))
        const cols = 4
        const rows: TableRow[] = []
        for (let i = 0; i < m.kpis.length; i += cols)
            rows.push(
                new TableRow({
                    children: m.kpis.slice(i, i + cols).map(
                        (k) =>
                            new TableCell({
                                width: { size: 25, type: WidthType.PERCENTAGE },
                                shading: { type: ShadingType.CLEAR, color: 'auto', fill: BAND_HEX[k.band] },
                                borders: { top: border, bottom: border, left: border, right: border },
                                margins: { top: 80, bottom: 80, left: 100, right: 100 },
                                children: [cellP(k.label, { size: 16, color: BAND_TEXT(k.band) }), cellP(k.value, { bold: true, size: 30, color: BAND_TEXT(k.band) }), cellP(k.sub, { size: 14, color: BAND_TEXT(k.band) })],
                            })
                    ),
                })
            )
        children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows }))
    }
    m.tables.forEach((t, ti) => {
        children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 280 }, children: [new TextRun({ text: t.title, color: NAVY })] }))
        const head = new TableRow({
            tableHeader: true,
            children: t.head.map((h) => new TableCell({ shading: { type: ShadingType.CLEAR, color: 'auto', fill: NAVY }, borders: { top: border, bottom: border, left: border, right: border }, children: [cellP(h, { bold: true, color: 'FFFFFF', size: 16, align: AlignmentType.CENTER })] })),
        })
        const body = t.rows.map(
            (r) =>
                new TableRow({
                    children: r.map(
                        (c, i) =>
                            new TableCell({
                                shading: c.band ? { type: ShadingType.CLEAR, color: 'auto', fill: BAND_HEX[c.band] } : undefined,
                                borders: { top: border, bottom: { style: BorderStyle.SINGLE, size: 2, color: 'E3E9F0' }, left: border, right: border },
                                children: [cellP(fmtCell(c.v, c.band), { bold: c.bold || (!!c.band && c.band !== 'N'), color: c.band ? BAND_TEXT(c.band) : undefined, size: 16, align: i === 0 ? AlignmentType.LEFT : AlignmentType.CENTER })],
                            })
                    ),
                })
        )
        children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [head, ...body] }))
        if (t.note) children.push(new Paragraph({ children: [new TextRun({ text: t.note, italics: true, size: 16, color: '5B6B7D' })] }))
        const f = m.findings[ti]
        if (f && f.heading.startsWith('Key findings')) {
            children.push(new Paragraph({ spacing: { before: 120 }, children: [new TextRun({ text: 'KEY FINDINGS', bold: true, color: NAVY, size: 18 })] }))
            f.items.forEach((x) => children.push(new Paragraph({ bullet: { level: 0 }, children: runs(x, 19) })))
        }
    })
    m.findings.filter((f) => !f.heading.startsWith('Key findings')).forEach((f) => {
        children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 280 }, children: [new TextRun({ text: f.heading, color: NAVY })] }))
        f.items.forEach((x) => children.push(new Paragraph({ bullet: { level: 0 }, children: runs(x) })))
    })
    if (images.length) {
        children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { before: 300 }, children: [new TextRun({ text: 'Charts and maps', color: NAVY })] }))
        images.forEach((im) => {
            const maxW = 900
            const w = Math.min(maxW, im.w)
            const h = Math.round((im.h * w) / im.w)
            children.push(new Paragraph({ spacing: { before: 200 }, children: [new ImageRun({ type: 'png', data: im.png, transformation: { width: w, height: Math.min(h, 1100) } })] }))
        })
    }
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { before: 300 }, children: [new TextRun({ text: 'Definitions and notes', color: NAVY })] }))
    m.notes.forEach((n) => children.push(new Paragraph({ bullet: { level: 0 }, children: runs(n, 18) })))
    const doc = new Document({
        creator: m.generatedBy,
        title: `${m.title} — ${m.unit}`,
        styles: { default: { document: { run: { font: 'Calibri' } } } },
        sections: [{ properties: { page: { size: { orientation: PageOrientation.LANDSCAPE }, margin: { top: 720, bottom: 720, left: 720, right: 720 } } }, children }],
    })
    return await Packer.toBlob(doc)
}
