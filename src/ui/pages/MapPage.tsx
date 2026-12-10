import { useState } from 'react'
import { DataTable } from '../charts'
import { PageHead } from '../common'
import { fint, fmt } from '../format'
import { Panel } from '../Layout'
import { channelFor, UPSURGE_LEVELS, upsurgeCode, useChannel } from '../channel'
import { currentStatus, isoWeekOf } from '../../engine/channel'
import { mapAreas, MapView, METRICS, metricValue, RAG, ragOf, type MapMetric, type MapOverride } from '../maps'
import { useStore } from '../store'

export function MapPage() {
    const { eng, ds, st, CUR, select } = useStore()
    const [k, setK] = useState<MapMetric>(() => (eng.patientCoverage(st.unit) === 'none' ? 'positivity' : 'suspected'))
    const { ids, level } = mapAreas(eng, st.unit)
    const m = METRICS[k]
    // upsurge status from the weekly eHMIS normal channel: 4 in upsurge, 3 above the threshold one week, 2 alert, 1 normal, 0 low
    const ch = useChannel(k === 'upsurge' ? ids : [])
    const statuses = k === 'upsurge' ? ids.map(id => [id, channelFor(ch.series.get(id), isoWeekOf(ds.today).year).status] as const) : []
    const newest = Math.max(0, ...statuses.map(([, status]) => status.latest?.week ?? 0))
    const override: MapOverride | undefined =
        k === 'upsurge'
            ? {
                  values: new Map(statuses.map(([id, status]) => [id, currentStatus(status, newest) ? upsurgeCode(status) : null])),
                  colour: (v) => (v == null ? '#e9ebee' : UPSURGE_LEVELS[v][0]),
                  text: (v) => (v == null ? (ch.state === 'off' ? 'sign in to eHMIS' : 'no data') : UPSURGE_LEVELS[v][1]),
                  legend: [...UPSURGE_LEVELS].reverse().map(([c, l]) => [c, l] as [string, string]).concat([['#e9ebee', ch.state === 'off' ? 'Sign in to eHMIS to see this map' : 'No data']]),
              }
            : undefined
    const rows = ids
        .map((id) => ({ id, v: override ? override.values.get(id) ?? null : metricValue(eng, id, CUR, k) }))
        .sort((a, b) => (b.v ?? -1) - (a.v ?? -1))
    const rag = k === 'suspected' ? ragOf(rows.map((r) => r.v)) : null
    return (
        <div className="page">
            <PageHead
                title="Map"
                lede={override ? `By ${level === 'subcounty' ? 'sub-county' : level}: where each place stands on its malaria normal channel in the latest adequately reported week (weekly confirmed cases from HMIS 033b against the same week in the 5 previous years). Grey means no data.` : `By ${level === 'subcounty' ? 'sub-county' : level}, with health facilities as circles. ${rag ? 'Red: most patients positive again; yellow: fewer; green: none' : 'Darker means more, not worse'}. Grey means no data.`}
            />
            <div className="grid3 g-two">
                <Panel
                    title={m.label}
                    name={`Map ${m.label}`}
                    extra={
                        <select className="insel no-export" value={k} onChange={(e) => setK(e.target.value as MapMetric)} aria-label="Map measure">
                            {Object.entries(METRICS).map(([key, x]) => (
                                <option key={key} value={key}>
                                    {x.label}
                                </option>
                            ))}
                        </select>
                    }
                >
                    <MapView metric={k} per={CUR} H={560} override={override} />
                </Panel>
                <Panel title="Ranked" sub="same figures as the map" name="Map ranking">
                    <DataTable
                        head={[level === 'facility' ? 'Facility' : level === 'subcounty' ? 'Sub-county' : 'District', override ? 'Status' : m.label]}
                        num={[1]}
                        rows={rows.map((r) => [
                            <span className="click" onClick={() => select(r.id)}>
                                {rag && <i className="rag-dot" style={{ background: RAG[rag(r.v)] }} />}
                                {override && <i className="rag-dot" style={{ background: override.colour(r.v) }} />}
                                {ds.units[r.id]?.name}
                            </span>,
                            override ? override.text(r.v) : r.v == null ? '—' : m.unit === '%' ? fmt(r.v) : fint(r.v),
                        ])}
                    />
                </Panel>
            </div>
        </div>
    )
}
