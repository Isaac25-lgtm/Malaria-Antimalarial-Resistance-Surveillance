// Data audit: every kind of entry that looks wrong or incomplete, how many, where, and what it does to the figures.
import { dataAudit, SPECIES_CHECK, type AuditIssue } from '../../engine/audit'
import { DataTable } from '../charts'
import { Kpi, PageHead } from '../common'
import { fint, fmt } from '../format'
import { NeedsDistrict, Panel } from '../Layout'
import { useStore } from '../store'

const GROUPS: AuditIssue['group'][] = ['Laboratory', 'Medicines', 'Visits and patients', 'Stock']

export function DataAudit() {
    const { eng, ds, st, CUR, select } = useStore()
    const u = st.unit
    const a = dataAudit(eng, u, CUR)
    if (!a)
        return (
            <div className="page">
                <PageHead title="Data audit" lede="Entries in eRegisters that look wrong or incomplete, and what each does to the figures." />
                <NeedsDistrict />
            </div>
        )
    const found = a.issues.filter((i) => i.n == null || i.n > 0)
    const records = found.reduce((s, i) => s + (i.n ?? 0), 0)
    const facilities = new Set(found.flatMap((i) => i.byFacility.map((f) => f.ou))).size
    const name = (ou: string) => ds.units[ou]?.name || ou
    // one row per facility: all flagged records, how many checks, and the check with the most
    const facAgg = new Map<string, { n: number; kinds: number; top: string; topN: number }>()
    for (const i of found)
        for (const f of i.byFacility) {
            const r = facAgg.get(f.ou) || { n: 0, kinds: 0, top: '', topN: 0 }
            r.n += f.n
            r.kinds++
            if (f.n > r.topN) (r.top = `${i.title} (${fint(f.n)})`), (r.topN = f.n)
            facAgg.set(f.ou, r)
        }
    const byFacility = [...facAgg.entries()].map(([ou, r]) => ({ ou, ...r })).sort((a, b) => b.n - a.n)
    return (
        <div className="page">
            <PageHead
                title="Data audit"
                lede="A data quality tool for eRegisters: every kind of entry that looks wrong or incomplete, how many there are, which facilities they come from, how each changes the MARS figures, and what to do about it. These are checks on data entry, not on care; each flag needs confirming at the facility."
            />
            <div className="kpis">
                <Kpi label="Types of data issue found" value={fint(found.length)} sub={`of ${fint(a.issues.length)} checks`} />
                <Kpi label="Records affected" value={fint(records)} sub="records, tests or visits; one entry can have several issues" />
                <Kpi label="Facilities with flagged records" value={fint(facilities)} sub={`of ${fint(eng.facilities(u).length)} in ${ds.units[u]?.name}`} />
                <Kpi label="Facilities with doubtful species" value={fint(a.speciesFlagged.size)} sub="too many non-falciparum slides to be chance (under 1 in 1,000)" tone={a.speciesFlagged.size ? 'B' : 'N'} />
            </div>

            <Panel title="How to use the data audit" name="How to use the data audit">
                <ol className="howto">
                    <li><b>Choose the place and period</b> at the top. A district shows its facilities; a facility shows only its own records.</li>
                    <li><b>Read the counts.</b> Each check below counts entries in eRegisters that are incomplete or cannot be right. Checks with a count are highlighted; a check with no count found nothing.</li>
                    <li><b>Open a check</b> to see exactly what is checked, why it may be wrong, how it changes the MARS figures, what to do, and the facilities with the most entries.</li>
                    <li><b>Start with the facilities at the top</b> of "Facilities with the most flagged records". Correct the entries in eRegisters at the facility, from the source registers (laboratory, OPD and dispensing).</li>
                    <li><b>Check again next month.</b> Every count is recalculated from live records, so corrections show as soon as they are entered.</li>
                </ol>
                <p className="note">These are checks on data entry, not on care: a flag means "confirm at the facility", not that the entry is wrong. Patient-level checks need a district (or a place below one) because they use patient records.</p>
            </Panel>

            <Panel title="Facilities with the most flagged records" sub="all checks together · largest first · click a name to open it" name="Facilities with the most flagged records">
                {byFacility.length ? (
                    <DataTable
                        head={['Health facility', 'Flagged records', 'Checks with a count', 'Largest issue']}
                        num={[1, 2]}
                        rows={byFacility.slice(0, 20).map((f) => [<span className="click" onClick={() => select(f.ou)}>{name(f.ou)}</span>, fint(f.n), fint(f.kinds), f.top])}
                    />
                ) : (
                    <p className="muted">No flagged records in this place and period.</p>
                )}
            </Panel>

            {GROUPS.map((g) => {
                const list = a.issues.filter((i) => i.group === g)
                return (
                    <Panel key={g} title={g} sub="click an issue to see the facilities" name={`Data audit ${g}`}>
                        <div className="audit-list">
                            {list.map((i) => (
                                <details key={i.id} className={`audit-item${i.n == null || i.n > 0 ? ' hit' : ''}`}>
                                    <summary>
                                        <span className="audit-n">{i.n == null ? '!' : fint(i.n)}</span>
                                        <span className="audit-t">
                                            <b>{i.title}</b>
                                            {i.n != null && <span className="muted"> · {i.unit}{i.byFacility.length ? ` · ${fint(i.byFacility.length)} ${i.byFacility.length === 1 ? 'facility' : 'facilities'}` : ''}</span>}
                                        </span>
                                    </summary>
                                    <p><b>What is checked:</b> {i.rule}</p>
                                    <p><b>Why it may be wrong:</b> {i.why}</p>
                                    <p><b>Effect on the figures:</b> {i.effect}</p>
                                    <p className="audit-do"><b>What to do:</b> {i.action}</p>
                                    {i.byFacility.length > 0 && (
                                        <table className="mini-tbl audit-fac">
                                            <tbody>
                                                {i.byFacility.slice(0, 15).map((f) => (
                                                    <tr key={f.ou}>
                                                        <td className="click" onClick={() => select(f.ou)}>{name(f.ou)}</td>
                                                        <td>{fint(f.n)}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    )}
                                </details>
                            ))}
                        </div>
                    </Panel>
                )
            })}

            <Panel title="Species recorded on positive slides, by facility" sub="facilities that fail the plausibility check first" name="Species by facility">
                {a.species.length ? (
                    <DataTable
                        head={['Health facility', 'Positive slides', 'P. falciparum', 'P. malariae', 'P. vivax', 'P. ovale', 'Mixed', 'Not recorded', '% not falciparum', 'Chance if 10% were', 'Check']}
                        num={[1, 2, 3, 4, 5, 6, 7, 8, 9]}
                        rows={a.species.map((r) => [
                            <span className="click" onClick={() => select(r.ou)}>{name(r.ou)}</span>,
                            fint(r.slides), fint(r.falciparum), fint(r.malariae), fint(r.vivax), fint(r.ovale), fint(r.mixed), fint(r.notRecorded),
                            fmt(100 * r.other),
                            r.pChance < 0.001 ? '< 1 in 1,000' : r.pChance < 0.01 ? '< 1 in 100' : r.pChance < 0.05 ? '< 1 in 20' : 'likely',
                            r.flagged ? <span className="ev ev1">Check species entry</span> : '',
                        ])}
                    />
                ) : (
                    <p className="muted">No positive slides in this place and period.</p>
                )}
                <p className="note">
                    P. falciparum causes more than 90% of malaria in Uganda, microscopy surveys find other species in only a few percent of infections, and P. vivax is very rare. A facility is flagged only when its number of P. malariae, P. vivax and P. ovale slides (at least {SPECIES_CHECK.minSlides}) would happen by chance less than 1 time in 1,000 even if {SPECIES_CHECK.expected * 100}% of infections were non-falciparum, a deliberately generous assumption (exact binomial test). Small numbers are never flagged on their own. A flag means "confirm with the laboratory", not that every entry is wrong.
                </p>
            </Panel>

            <Panel title="Checked on live Pader records" sub="4 December 2026, read-only" name="Live checks">
                <ul className="findings">
                    <li><b>Check dispensing units.</b> Most Pader prescriptions matched dose × frequency × days. That supports checking the entry but does not identify whether a facility used tablets, packs or blisters.</li>
                    <li><b>Possible strength mismatch.</b> A different strength of the same medicine may bring the recorded quantity closer to the reference course. The comparison assumes tablets. Confirm the strength and dispensing unit in the source register.</li>
                    <li><b>Large quantities.</b> AL is checked against the tablet-based maximum for one course. DHA-PPQ is listed separately because repeat courses can be used for post-discharge chemoprevention.</li>
                    <li><b>Species.</b> 502 of 1,016 positive slides in Pader were recorded as P. malariae and 19 as P. vivax, concentrated in a few facilities. All 3 slide-confirmed repeats in Pader were recorded as P. malariae.</li>
                    <li><b>Medicines not linked to the visit.</b> 5,243 Pader antimalarial records have no link to their clinic visit: 3,686 in July, 1,163 in August, 394 in September and none since October. They are real records from the first months of eRegisters, so "antimalarial recorded" is understated for July to September and repeats from those months cannot be linked to a drug.</li>
                    <li><b>Age at visit</b> is stored in an unexplained format (for example 10.005 or 21.014). MARS shows the entry as recorded.</li>
                    <li><b>Summary counts</b> come from eRegisters analytics{ds.countsAsOf ? `, last run ${ds.countsAsOf}` : ''}; recent months may be incomplete until the next run. Patient-level figures are live.</li>
                </ul>
            </Panel>
        </div>
    )
}
