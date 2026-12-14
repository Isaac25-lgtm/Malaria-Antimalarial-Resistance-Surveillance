// Identified display on screen: names next to every listed patient when the switch is on (see data/people.ts).
import { useDataEngine } from '@dhis2/app-runtime'
import { useEffect, useState } from 'react'
import { canIdentify } from '../data/loader'
import { loadPeople, personDetail, personOf } from '../data/people'
import { anonId } from '../data/transform'
import { useStore } from './store'

export function useIdentified(): boolean {
    const { scope, config } = useStore()
    return canIdentify(scope, config.identified)
}

/** Load the names of the listed people (only when identified display is on); re-renders once they arrive. */
export function usePeople(ids: string[]): boolean {
    const on = useIdentified()
    const engine = useDataEngine()
    const { ds } = useStore()
    const [, setVersion] = useState(0)
    const key = on ? [...new Set(ids)].sort().join(',') : ''
    useEffect(() => {
        if (!key) return
        const ac = new AbortController()
        loadPeople(engine as any, key.split(','), ds.today, ac.signal)
            .then((n) => n && !ac.signal.aborted && setVersion((v) => v + 1))
            .catch(() => {
                /* names stay as anonymous IDs */
            })
        return () => ac.abort()
    }, [key, engine, ds.today])
    return on
}

/** Names off: a blurred bar where the name would be. It is drawn, not blurred text: the name never left eRegisters. */
export const HiddenName = ({ label = 'Name hidden' }: { label?: string }) => <span className="hidden-name" role="img" aria-label={label} title={label} />

/** Names off: the personal details eRegisters holds, each shown as a blurred bar. */
export const HiddenDetails = () => (
    <dl className="dd-attrs">
        {['Name', 'Phone', 'Village', 'Date of birth'].map((x) => (
            <div key={x}>
                <dt>{x}</dt>
                <dd>
                    <HiddenName label={`${x} hidden`} />
                </dd>
            </div>
        ))}
    </dl>
)

/** A patient in a table or list: the name with sex, age and village when identified, otherwise the anonymous ID. */
export function PersonCell({ p, on }: { p: string; on: boolean }) {
    const x = on ? personOf(p) : undefined
    if (!on)
        return (
            <span className="person">
                <HiddenName />
                <b>{anonId(p)}</b>
            </span>
        )
    if (!x?.name) return <b>{anonId(p)}</b>
    const detail = personDetail(p)
    return (
        <span className="person">
            <b>{x.name}</b>
            {detail && <span className="t-meta"> {detail}</span>}
        </span>
    )
}
