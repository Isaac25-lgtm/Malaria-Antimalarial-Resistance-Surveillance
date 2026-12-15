// Weekly report checks (owner, 15 Dec 2026): every suspected problem in one week's HMIS 033b malaria reports, facility
// by facility, for a place the signed-in eHMIS account can see: a national account sees the country, a district account
// its district, a facility account its own facility. Opened from the weekly section on the Overview.
import { useEffect, useMemo, useState } from 'react'
import { isoWeekOf } from '../../engine/channel'
import { checkWeek, CHECKS, type CheckId } from '../../engine/weeklyChecks'
import { ehmisDescendants, ehmisPlace, ehmisSignedIn, insideRoots, loadEhmisPlaces, loadWeekDetail, weeksBefore, type WeekDetail } from '../../data/weekly'
import { DataTable } from '../charts'
import { channelFor, useChannel, usePlaceName } from '../channel'
import { fint, fmt } from '../format'
import { Panel } from '../Layout'
import { useStore } from '../store'

const SHOW = 25

/** Place and week from the link (#/weekly?place=…&week=2026W50), if any. */
function fromHash(): { place: string | null; week: string | null } {
    const q = new URLSearchParams(window.location.hash.split('?')[1] || '')
    const place = q.get('place')
    const week = q.get('week')
    return { place: place && /^[A-Za-z][A-Za-z0-9]{10}$/.test(place) ? place : null, week: week && /^\d{4}W\d{1,2}$/.test(week) ? week : null }
}

export function WeeklyChecks() {
    const { ds, st } = useStore()
    const name = usePlaceName()
    const [signed, setSigned] = useState<boolean | null>(null)
    const [roots, setRoots] = useState<string[] | null>(null)
    const asked = useMemo(fromHash, [])
    useEffect(() => {
        let live = true
        ehmisSignedIn()
            .then(async (ok) => {
                if (!live) return
                setSigned(ok)
                if (ok) {
                    const rs = await loadEhmisPlaces().catch(() => [] as string[])
                    if (live) setRoots(rs)
                }
            })
            .catch(() => live && setSigned(false))
        return () => {
            live = false
        }
    }, [])
    // The place: from the link only when it is inside the account's own places (Codex Round 8), else the whole country
    // when the account can see it, else the dashboard's place, else the account's first eHMIS place. The dashboard's
    // place for an account with several districts is a made-up "__mine__", never sent to eHMIS.
    const rs = roots ?? []
    const national = rs.find((r) => ehmisPlace(r)?.level === 1) ?? null
    const own = (id: string | null) => !!id && !id.startsWith('__') && (insideRoots(id, rs) || !!ds.units[id])
    const area = (own(asked.place) ? asked.place : null) ?? national ?? (own(st.unit) ? st.unit : null) ?? rs[0] ?? ''
    const areaLevel = ehmisPlace(area)?.level ?? ds.units[area]?.level ?? 3
    // The country or a region holds thousands of facilities: checking them all at once takes minutes, so a district is
    // chosen first, starting with the dashboard's own district when it is one of them.
    const districts = areaLevel < 3 ? ehmisDescendants(area, 3).sort((a, b) => a.name.localeCompare(b.name)) : []
    const [picked, setPicked] = useState<string | null>(null)
    const homeDistrict = districts.some((x) => x.id === st.unit) ? st.unit : null
    const place = areaLevel < 3 ? (picked ?? homeDistrict ?? '') : area
    const level = place ? (ehmisPlace(place)?.level ?? ds.units[place]?.level ?? 3) : 0
    const { state, series } = useChannel(signed && place ? [place] : [])
    const latest = place ? (channelFor(series.get(place), isoWeekOf(ds.today).year, level).status.latest?.period ?? null) : null
    const [chosen, setChosen] = useState<string | null>(asked.week)
    const week = chosen ?? latest
    const weeks = latest ? [latest, ...weeksBefore(latest, 7)] : []
    if (week && !weeks.includes(week)) weeks.unshift(week)

    const [detail, setDetail] = useState<{ key: string; data: WeekDetail | null; error?: boolean } | null>(null)
    const key = place + '|' + week
    useEffect(() => {
        if (!signed || !week || !place) return
        let live = true
        loadWeekDetail(place, level >= 6, week)
            .then((data) => live && setDetail({ key, data }))
            .catch(() => live && setDetail({ key, data: null, error: true }))
        return () => {
            live = false
        }
    }, [signed, place, week, level])
    const d = detail?.key === key ? detail.data : null
    const found = useMemo(() => (d ? checkWeek(d.rows, d.history) : null), [d])

    const head = (
        <div className="pagehead">
            <h2>
                Weekly report checks <span className="muted">· {name(place || area)}{week ? ` · week ${week.split('W')[1]} of ${week.split('W')[0]}` : ''} · HMIS 033b</span>
            </h2>
            <p className="lede">
                Every suspected problem in this week's malaria reports, facility by facility: impossible figures, unusual jumps, figures that do not add up and missing reports. Each one should be checked against the facility's register and corrected in eHMIS. Only places your eHMIS account can see are included.
            </p>
            {(districts.length > 0 || weeks.length > 1) && (
                <div className="ch-controls no-export">
                    {districts.length > 0 && (
                        <label>
                            District
                            <select value={place} onChange={(e) => (setPicked(e.target.value || null), setChosen(null))}>
                                <option value="">Choose a district…</option>
                                {districts.map((x) => (
                                    <option key={x.id} value={x.id}>{x.name}</option>
                                ))}
                            </select>
                        </label>
                    )}
                    {weeks.length > 1 && (
                        <label>
                            Week
                            <select value={week ?? ''} onChange={(e) => setChosen(e.target.value)}>
                                {weeks.map((w) => (
                                    <option key={w} value={w}>Week {w.split('W')[1]} of {w.split('W')[0]}</option>
                                ))}
                            </select>
                        </label>
                    )}
                </div>
            )}
        </div>
    )
    if (signed === false)
        return (
            <div className="page">
                {head}
                <p className="muted">
                    Sign in to eHMIS to see the weekly checks. <a href="./signin.html?ehmis=1">Sign in to eHMIS</a>
                </p>
            </div>
        )
    if (signed && roots && !place)
        return (
            <div className="page">
                {head}
                <p className="muted">Choose a district to see its facilities' reports for the week.</p>
            </div>
        )
    if (!d || !found)
        return (
            <div className="page">
                {head}
                <p className="muted">{detail?.key === key && detail.error ? 'eHMIS did not answer. Try again in a moment.' : state === 'ready' && !week ? 'No week with reports was found for this place.' : 'Loading this week\'s reports from eHMIS…'}</p>
            </div>
        )
    const showDistrict = d.rows.some((r) => r.district) && level < 3
    return (
        <div className="page">
            {head}
            <div className="wk-grid">
                <div className="wk-item">
                    <span>Reports received</span>
                    <b>{d.expected ? `${fmt((100 * d.reported) / d.expected)}%` : '—'}</b>
                    <small>{fint(d.reported)} of {fint(d.expected)} facilities</small>
                </div>
                {CHECKS.filter((c) => c.id !== 'notReported').map((c) => (
                    <a key={c.id} className={`wk-item wk-link${found[c.id].length ? ' has' : ''}`} href={`#check-${c.id}`} onClick={(e) => (e.preventDefault(), document.getElementById('check-' + c.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }))}>
                        <span>{c.title}</span>
                        <b>{fint(found[c.id].length)}</b>
                        <small>{found[c.id].length === 1 ? 'facility' : 'facilities'}</small>
                    </a>
                ))}
            </div>
            {CHECKS.map((c) => (
                <CheckPanel key={c.id} id={c.id} title={c.title} what={c.what} todo={c.todo} rows={found[c.id]} showDistrict={showDistrict} usual={c.id === 'unusualJump'} />
            ))}
        </div>
    )
}

function CheckPanel({ id, title, what, todo, rows, showDistrict, usual }: { id: CheckId; title: string; what: string; todo: string; rows: ReturnType<typeof checkWeek>[CheckId]; showDistrict: boolean; usual: boolean }) {
    const [all, setAll] = useState(false)
    const list = all ? rows : rows.slice(0, SHOW)
    return (
        <div id={'check-' + id} className="wk-check">
            <Panel title={title} sub={rows.length ? `${fint(rows.length)} ${rows.length === 1 ? 'facility' : 'facilities'}` : 'none found'} name={'Weekly check ' + title}>
                <p className="note">{what} <b>What to do:</b> {todo}</p>
                {rows.length > 0 && (
                    <>
                        <DataTable
                            head={[ 'Health facility', ...(showDistrict ? ['District'] : []), usual ? 'This week and the usual week' : 'What was entered' ]}
                            rows={list.map((r) => [r.name, ...(showDistrict ? [r.district || '—'] : []), r.detail])}
                        />
                        {rows.length > SHOW && (
                            <button type="button" className="more-btn ghost" onClick={() => setAll(!all)}>
                                {all ? `Show the first ${SHOW}` : `Show all ${fint(rows.length)}`}
                            </button>
                        )}
                    </>
                )}
            </Panel>
        </div>
    )
}
