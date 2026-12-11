import { DataTable, LineChart, StackedMonths } from '../charts'
import { Kpi, monthPers, PageHead } from '../common'
import { fint, fmt } from '../format'
import { unitRows } from '../insights'
import { Panel, SourceNote } from '../Layout'
import { useStore } from '../store'

const knownPositivity = (pos: number | null, neg: number | null) => pos != null && neg != null && pos + neg > 0 ? `${fmt(100 * pos / (pos + neg))}%` : '—'

export function Testing() {
    const { eng, ds, st, CUR, M, select } = useStore()
    const u = st.unit
    const t = eng.testing(u, CUR)
    const pers = monthPers(M)
    const monthly = pers.map((x) => eng.testing(u, x))
    // comparison line: the place one level up, if it is loaded (a district account does not load its region)
    const up = (id: string | null | undefined) => (id && ds.units[id] && ds.units[id].level !== 0 ? id : null)
    const p1 = up(ds.units[u]?.parent)
    const parentUp = p1 && ds.units[p1].level === 4 ? up(ds.units[p1].parent) : p1
    const subs = eng.subunits(u)
    const rows = unitRows(eng, subs, CUR)
    return (
        <div className="page">
            <PageHead title="Testing" lede="Malaria tests recorded in eRegisters by RDT or microscopy (B/s), and how many were positive. Positivity counts only tests with a result." />
            <div className="kpis">
                <Kpi label="Malaria tests conducted" value={fint(t.tests)} sub={`${fint(t.rdt)} RDT · ${fint(t.bs)} microscopy`} />
                <Kpi label="Test positivity rate" value={t.positivity == null ? '—' : `${fmt(t.positivity)}%`} sub={t.pos != null && t.neg != null ? `${fint(t.pos)} positive of ${fint(t.pos + t.neg)} with a result` : 'testing figures unavailable'} />
                <Kpi label="RDT positivity rate" value={knownPositivity(t.posRdt, t.negRdt)} sub={t.posRdt == null ? 'data unavailable' : `${fint(t.posRdt)} positive RDTs`} />
                <Kpi label="Microscopy (B/s) positivity rate" value={knownPositivity(t.posBs, t.negBs)} sub={t.posBs == null ? 'data unavailable' : `${fint(t.posBs)} positive slides`} />
                <Kpi label="Tests with no result after 7 days" value={fint(t.blankOld)} sub="tests older than 7 days with no result" page="dq" tone={t.blankOld ? 'B' : 'N'} />
            </div>
            <SourceNote source={t.source} />
            <div className="grid3 g-two">
                <Panel title="Tests by method and month" sub="RDT and microscopy" name="Tests by method and month">
                    <StackedMonths months={M} selected={CUR.months} series={[monthly.map((x) => x.rdt), monthly.map((x) => x.bs)]} colors={['#2e5fa8', '#d9822b']} names={['RDT', 'Microscopy (B/s)']} />
                    <div className="legend">
                        <span><i style={{ background: '#2e5fa8' }} />RDT</span>
                        <span><i style={{ background: '#d9822b' }} />Microscopy (B/s)</span>
                        <span className="muted">shaded = selected period</span>
                    </div>
                </Panel>
                <Panel title="Test positivity rate by month" sub="%" name="Test positivity rate by month">
                    <LineChart
                        pers={pers}
                        series={[
                            { name: ds.units[u]?.name || '', vals: monthly.map((x) => x.positivity) },
                            ...(parentUp ? [{ name: ds.units[parentUp].name, vals: pers.map((x) => eng.testing(parentUp, x).positivity) }] : []),
                        ]}
                        selected={CUR.months}
                        unit="%"
                        aria="Test positivity rate by month"
                        h={230}
                    />
                    <div className="legend">
                        <span><i style={{ background: 'var(--s1)' }} />{ds.units[u]?.name}</span>
                        {parentUp && <span><i style={{ background: 'var(--s2)' }} />{ds.units[parentUp].name}</span>}
                    </div>
                </Panel>
            </div>
            {subs.length > 0 && (
                <Panel title="By place" sub="click a name to open it" name="Testing by place">
                    <DataTable
                        head={['Place', 'Malaria tests conducted', 'Malaria tests positive', 'Test positivity rate (%)', 'RDT share %', 'Tests with no result after 7 days']}
                        num={[1, 2, 3, 4, 5]}
                        rows={rows.map((r) => [
                            <span className="click" onClick={() => select(r.id)}>{r.name}</span>,
                            r.tests,
                            r.pos,
                            r.positivity == null ? '—' : fmt(r.positivity),
                            r.rdtShare == null ? '—' : fmt(r.rdtShare),
                            r.blankOld,
                        ])}
                    />
                </Panel>
            )}
        </div>
    )
}
