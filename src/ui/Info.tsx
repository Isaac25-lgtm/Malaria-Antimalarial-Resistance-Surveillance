// The ⓘ next to a figure or section: what it means and where the data come from.
import { defOf, type Definition } from './definitions'
import { useTip } from './Tip'

export function DefBody({ d }: { d: Definition }) {
    return (
        <span className="def">
            {d.what}
            <br />
            <b>Source:</b> {d.source}
        </span>
    )
}

export function Info({ k, d }: { k?: string; d?: Definition }) {
    const tip = useTip()
    const def = d || defOf(k)
    if (!def) return null
    return (
        <button type="button" className="info no-export" aria-label={`${def.what} Source: ${def.source}`} {...tip(<DefBody d={def} />)}>
            i
        </button>
    )
}
