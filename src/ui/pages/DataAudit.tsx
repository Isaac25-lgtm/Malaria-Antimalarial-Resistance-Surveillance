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
    return (
        <div className="page">
            <PageHead
                title="Data audit"
                lede="Entries in eRegisters that look wrong or incomplete, how many there are, where, and what each does to the figures in MARS. These are checks on data entry, not on care. Each needs confirming at the facility."
            />
            <div className="kpis">
                <Kpi label="Kinds of issue found" value={fint(found.length)} sub={`of ${fint(a.issues.length)} checks`} />
                <Kpi label="Entries affected" value={fint(records)} sub="records, tests or visits; one entry can have several issues" />
                <Kpi label="Facilities involved" value={fint(facilities)} sub={`of ${fint(eng.facilities(u).length)} in ${ds.units[u]?.name}`} />
                <Kpi label="Facilities with doubtful species" value={fint(a.speciesFlagged.size)} sub="too many non-falciparum slides to be chance (under 1 in 1,000)" tone={a.speciesFlagged.size ? 'B' : 'N'} />
            </div>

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
                                    <p><b>Why it may be wrong:</b> {i.why}</p>
                                    <p><b>Effect on MARS:</b> {i.effect}</p>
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
