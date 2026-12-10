// Small building blocks shared by the pages.
import { defOf } from './definitions'
import { DefBody, Info } from './Info'
import type { ReactNode } from 'react'
import { mlab, mshort } from '../engine/periods'
import type { Period } from '../engine/types'
import { CAUTION, TEST_FILTERS, type TestFilter } from './insights'
import { Rich } from './rich'
import { useStore, type Page } from './store'
import { useTip } from './Tip'
export { Rich }

export type MonthPer = Period & { short: string }
export const monthPers = (M: string[]): MonthPer[] => M.map((m) => ({ id: m, label: mlab(m), months: [m], short: mshort(m) }))

export function PageHead({ title, lede, children }: { title: string; lede?: ReactNode; children?: ReactNode }) {
    const { ds, st, CUR } = useStore()
    return (
        <div className="pagehead">
            <h2>
                {title} <span className="muted">· {ds.units[st.unit]?.name} · {CUR.label}</span>
            </h2>
            {lede && <p className="lede">{lede}</p>}
            {children}
        </div>
    )
}

export function Kpi({ label, value, sub, page, tone = 'N', tip }: { label: string; value: string; sub?: ReactNode; page?: Page; tone?: 'N' | 'B'; tip?: ReactNode }) {
    const { go } = useStore()
    const t = useTip()
    // the definition (what, formula, source) is shown on hover or tap, with any extra note the page passes
    const def = defOf(label)
    const tp = tip || def ? t(<>{def && <DefBody d={def} />}{def && tip ? <><br /><br /></> : null}{tip}</>) : null
    return (
        <div className={`kpi c-${tone}`}>
            <a className="kpi-content"
                href={page ? `#/${page}` : undefined}
                onMouseMove={tp?.onMouseMove}
                onMouseLeave={tp?.onMouseLeave}
                onClick={(e) => {
                    e.preventDefault()
                    if (page) go(page)
                    else tp?.onClick(e)
                }}
            >
                <div>
                    <div className="k">
                        {label}
                    </div>
                    <div className="v">{value}</div>
                    {sub && <div className="d">{sub}</div>}
                </div>
            </a>
            {def && <Info d={def} />}
        </div>
    )
}

export function Findings({ items }: { items: string[] }) {
    return (
        <ul className="findings">
            {items.map((x, i) => (
                <li key={i}>
                    <Rich text={x} />
                </li>
            ))}
        </ul>
    )
}

export const Caution = () => <p className="caution">{CAUTION}</p>

export function Empty({ children }: { children: ReactNode }) {
    return <p className="muted">{children}</p>
}

/** Dropdown to sieve the client line list by test type, with the number of clients for each option. */
export function TestFilterSelect({ counts }: { counts: Record<TestFilter, number> }) {
    const { st, set } = useStore()
    return (
        <select className="insel no-export" value={st.testFilter} onChange={(e) => set({ testFilter: e.target.value as TestFilter })} aria-label="Filter clients by test type">
            {TEST_FILTERS.map((f) => (
                <option key={f.id} value={f.id}>
                    {f.label} ({counts[f.id]} {counts[f.id] === 1 ? 'person' : 'people'})
                </option>
            ))}
        </select>
    )
}
