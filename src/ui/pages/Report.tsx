import { NOTES } from '../../export/model'
import { DataTable } from '../charts'
import { Findings, PageHead } from '../common'
import { fint, fmt } from '../format'
import { findings, unitRows } from '../insights'
import { Panel } from '../Layout'
import { useStore } from '../store'

export function Report() {
    const { eng, st, CUR, M } = useStore()
    const u = st.unit
    const items = findings(eng, u, CUR, M)
    const rows = unitRows(eng, eng.subunits(u), CUR)
    return (
        <div className="page">
            <PageHead title="Report" lede="Key findings for the selected place and period. Use ⬇ Export at the top for a Word report, PowerPoint slides or an Excel workbook with the same figures." />
            <div className="grid3 g-two">
                <Panel title="Key findings" name="Key findings">
                    <Findings items={items} />
                </Panel>
                <Panel title="How to read these figures" name="Definitions">
                    <ul className="findings">
                        {NOTES.map((n) => (
                            <li key={n}>{n}</li>
                        ))}
                    </ul>
                </Panel>
            </div>
            {rows.length > 0 && (
                <Panel title="Summary by place" name="Summary by place">
                    <DataTable
                        head={['Place', 'Malaria tests conducted', 'Malaria tests positive', 'Test positivity rate (%)', 'Positive again', 'Antimalarial recorded %', 'Tests with no result after 7 days']}
                        num={[1, 2, 3, 4, 5, 6]}
                        rows={rows.map((r) => [r.name, r.tests, r.pos, fmt(r.positivity), r.suspected == null ? '—' : fint(r.suspected), r.treatedPct == null ? '—' : fmt(r.treatedPct), r.blankOld])}
                    />
                </Panel>
            )}
        </div>
    )
}
