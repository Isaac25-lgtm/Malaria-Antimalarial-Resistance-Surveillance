import { useEffect, useRef, useState } from 'react'
import { nodeToPngBlob } from '../ui/Layout'
import { useDataEngine } from '@dhis2/app-runtime'
import { loadPeople, personDetail, personLabel } from '../data/people'
import { useIdentified } from '../ui/people'
import { useStore } from '../ui/store'
import { downloadBlob, safeName } from './download'
import { buildReport } from './model'

async function imageSize(b: Blob): Promise<{ w: number; h: number }> {
    const bmp = await createImageBitmap(b)
    const out = { w: bmp.width / 2, h: bmp.height / 2 }
    bmp.close()
    return out
}

export function ExportMenu() {
    const { eng, st, CUR, M, scope } = useStore()
    const identified = useIdentified()
    const engine = useDataEngine()
    const [open, setOpen] = useState(false)
    const [busy, setBusy] = useState<string | null>(null)
    const [err, setErr] = useState('')
    const ref = useRef<HTMLDivElement>(null)
    useEffect(() => {
        const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
        document.addEventListener('mousedown', close)
        return () => document.removeEventListener('mousedown', close)
    }, [])
    const run = async (kind: 'docx' | 'pptx' | 'xlsx') => {
        setBusy(kind)
        setErr('')
        try {
            let label: ((p: string) => string) | undefined
            if (identified) {
                // names of every listed patient, so the download carries the same identities as the screen
                await loadPeople(engine as any, eng.repeatsIn(st.unit, CUR).map((r) => r.p), eng.ds.today)
                label = (p) => {
                    const detail = personDetail(p)
                    return personLabel(p, true) + (detail ? ` (${detail})` : '')
                }
            }
            const m = buildReport(eng, st.unit, CUR, M, scope.displayName, label)
            const base = safeName(`MARS_${m.unit}_${CUR.label}`)
            if (kind === 'xlsx') {
                const { buildXlsx } = await import('./xlsx')
                downloadBlob(await buildXlsx(m), base + '.xlsx')
            } else if (kind === 'pptx') {
                const { buildPptx } = await import('./pptx')
                downloadBlob(await buildPptx(m), base + '.pptx')
            } else {
                const { buildDocx } = await import('./docx')
                const images: { title: string; png: ArrayBuffer; w: number; h: number }[] = []
                const nodes = Array.from(document.querySelectorAll<HTMLElement>('main .panel:not([data-private-panel])')).filter((n) => n.querySelector('.pb svg'))
                for (const n of nodes.slice(0, 10)) {
                    const title = (n.querySelector('h3')?.textContent || '').replace(/Details →/, '').trim()
                    const b = await nodeToPngBlob(n)
                    images.push({ title, png: await b.arrayBuffer(), ...(await imageSize(b)) })
                }
                downloadBlob(await buildDocx(m, images), base + '.docx')
            }
            setOpen(false)
        } catch (e: any) {
            setErr(e?.message || 'Export failed')
        } finally {
            setBusy(null)
        }
    }
    const item = (kind: 'docx' | 'pptx' | 'xlsx', label: string, ic: string, color: string, sub: string) => (
        <button type="button" onClick={() => run(kind)} disabled={!!busy}>
            <span className="em-ic" style={{ background: color }}>
                {ic}
            </span>
            <span>
                {busy === kind ? 'Preparing…' : label}
                <br />
                <span className="muted" style={{ fontSize: 11.5 }}>
                    {sub}
                </span>
            </span>
        </button>
    )
    return (
        <span className="export-wrap" ref={ref}>
            <button type="button" id="exp" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} title="Download a report for the selected place and period">
                ⬇ Export
            </button>
            {open && (
                <div className="export-menu" role="menu">
                    <div className="em-h">Report for the selected place and period</div>
                    {item('docx', 'Word report', 'W', '#2B579A', 'findings, tables and this page\'s charts')}
                    {item('pptx', 'PowerPoint presentation', 'P', '#C43E1C', 'editable slides with native tables and charts')}
                    {item('xlsx', 'Excel workbook', 'X', '#217346', 'formatted tables + README')}
                    <div className="em-note">{identified ? 'Patients are named in downloads: handle them as confidential.' : 'Reports use MARS IDs. Exact dates and facilities may identify patients. Keep reports confidential.'} Panels with a ⬇ button can be saved as pictures.</div>
                    {err && <div className="em-note" style={{ color: '#b3261e' }}>{err}</div>}
                </div>
            )}
        </span>
    )
}
