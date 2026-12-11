import { STOCK } from '../../config/eregisters'
import { DataTable, Donut, LineChart } from '../charts'
import { Kpi, monthPers, PageHead } from '../common'
import { fint, fmt } from '../format'
import { NeedsDistrict, Panel } from '../Layout'
import { useStore } from '../store'

export function Treatment() {
    const { eng, ds, st, CUR, M, select } = useStore()
    const u = st.unit
    const p = eng.patients(u, CUR)
    const s = eng.stock(u, CUR)
    const pers = monthPers(M)
    const under = eng.underDispensed(u, CUR)
    const mix = p ? eng.medicineMix(u, CUR) : []
    const facs = eng.facilities(u)
    const stockRows = facs
        .map((f) => {
            let months = 0
            const d: Record<'al' | 'art' | 'rdt', number | null> = { al: null, art: null, rdt: null }
            for (const m of CUR.months) {
                const v = ds.stock[f]?.[m]
                if (!v) continue
                months++
                for (const k of ['al', 'art', 'rdt'] as const) {
                    const days = v[`${k}_out`]
                    if (days != null) d[k] = (d[k] ?? 0) + days
                }
            }
            return { f, months, ...d, total: (d.al ?? 0) + (d.rdt ?? 0) + (d.art ?? 0) }
        })
        .filter((r) => r.months > 0)
        .sort((a, b) => b.total - a.total || ds.units[a.f].name.localeCompare(ds.units[b.f].name))
    return (
        <div className="page">
            <PageHead title="Treatment & stock" lede="Antimalarials recorded on the same clinic visit as a positive test, and stock-outs reported in HMIS 105. A recorded medicine shows what was entered, not that it was taken." />
            <div className="kpis">
                <Kpi label="Positive visits with an antimalarial recorded" value={p?.treatedPct != null ? `${fmt(p.treatedPct)}%` : '—'} sub={p ? `${fint(p.treated)} of ${fint(p.encounters)} positive visits` : 'open a district'} />
                <Kpi label="Artemether/lumefantrine (AL)" value={p?.alPct != null ? `${fmt(p.alPct)}%` : '—'} sub="of positive visits" />
                <Kpi label="Given less than prescribed" value={p && under.both ? `${fmt((100 * under.less) / under.both)}%` : '—'} sub={!p ? 'patient figures unavailable' : under.both ? `${fint(under.less)} of ${fint(under.both)} records with both quantities` : 'quantities not recorded'} />
                <Kpi label="Facilities with AL stock-outs" value={s.reporters.al ? fint(s.out.al) : '—'} sub={s.reporters.al ? `of ${fint(s.reporters.al)} with valid AL data` : 'AL stock-out figures unavailable'} />
                <Kpi label="Facilities with RDT stock-outs" value={s.reporters.rdt ? fint(s.out.rdt) : '—'} sub={s.reporters.rdt ? `of ${fint(s.reporters.rdt)} with valid RDT data` : 'RDT stock-out figures unavailable'} />
            </div>
            {!p ? (
                <NeedsDistrict />
            ) : (
                <div className="grid3 g-two">
                    <Panel title="Antimalarial recorded, by month" sub="% of positive visits" name="Antimalarial recorded by month">
                        <LineChart
                            pers={pers}
                            series={[
                                { name: 'Any antimalarial', vals: pers.map((x) => eng.patients(u, x)?.treatedPct ?? null) },
                                { name: 'AL', vals: pers.map((x) => eng.patients(u, x)?.alPct ?? null) },
                            ]}
                            selected={CUR.months}
                            unit="%"
                            aria="Antimalarial recorded by month"
                            h={230}
                        />
                        <div className="legend">
                            <span><i style={{ background: 'var(--s1)' }} />Any antimalarial</span>
                            <span><i style={{ background: 'var(--s2)' }} />AL</span>
                        </div>
                    </Panel>
                    <Panel title="Antimalarials given" sub="all records in the period" name="Antimalarials given">
                        {mix.length ? <Donut items={mix} aria="Antimalarials given" center={{ big: fint(mix.reduce((a, b) => a + b.n, 0)), small: 'records' }} /> : <p className="muted">No antimalarial records.</p>}
                    </Panel>
                </div>
            )}
            <Panel title="Stock-out days reported in HMIS 105" sub={`${fint(stockRows.length)} facilities reported · click a name to open it`} name="Stock-out days">
                {stockRows.length ? (
                    <DataTable
                        head={['Health facility', 'Months reported', `${STOCK.al.label}`, `${STOCK.rdt.label}`, `${STOCK.artesunate.label}`]}
                        num={[1, 2, 3, 4]}
                        rows={stockRows.map((r) => [<span className="click" onClick={() => select(r.f)}>{ds.units[r.f].name}</span>, r.months, r.al, r.rdt, r.art])}
                    />
                ) : (
                    <p className="muted">{ds.stockFailed ? 'HMIS 105 stock figures are unavailable.' : 'No HMIS 105 stock reports for this place and period.'}</p>
                )}
                <p className="note">Stock-out days are summed from valid reported values. A dash means the figure is unavailable for that commodity.</p>
            </Panel>
        </div>
    )
}
