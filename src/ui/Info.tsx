// The ⓘ next to a figure or section: what it is, the formula and the data source.
import { defOf, type Definition } from './definitions'
import { useTip } from './Tip'

export function DefBody({ d }: { d: Definition }) {
    return (
        <span className="def">
            {d.what}
            {d.formula && (
                <>
                    <br />
                    <b>How it is calculated:</b> {d.formula}
                </>
            )}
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
        <button type="button" className="info no-export" aria-label={`${def.what} ${def.formula ?? ''} Source. ${def.source}`} {...tip(<DefBody d={def} />)}>
            i
        </button>
    )
}
