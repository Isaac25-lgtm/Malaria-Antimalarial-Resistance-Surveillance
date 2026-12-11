// Panels and cards with a "download as picture" button (from the MNCAH dashboard).
import { Info } from './Info'
import { toPng } from 'html-to-image'
import React, { useRef, useState, type ReactNode } from 'react'
import { downloadBlob, safeName } from '../export/download'
import { useStore, type Page } from './store'


// ---------- panel with "download as picture" ----------
/** Colours set through CSS variables (fill="var(--good)" etc.) are not resolved by the picture renderer and come out
 *  black. Before capturing, every var(...) in SVG paint attributes and inline styles is replaced by its computed value;
 *  the originals are restored afterwards. */
function resolveCssVars(root: HTMLElement): () => void {
    const undo: (() => void)[] = []
    const resolve = (el: Element, text: string) =>
        text.replace(/var\((--[\w-]+)(?:\s*,\s*([^)]+))?\)/g, (_m, name: string, fb?: string) => getComputedStyle(el).getPropertyValue(name).trim() || (fb || '').trim() || 'currentColor')
    root.querySelectorAll('*').forEach((el) => {
        for (const a of ['fill', 'stroke', 'stop-color', 'color']) {
            const v = el.getAttribute(a)
            if (v && v.includes('var(')) {
                el.setAttribute(a, resolve(el, v))
                undo.push(() => el.setAttribute(a, v))
            }
        }
        const st = el.getAttribute('style')
        if (st && st.includes('var(')) {
            el.setAttribute('style', resolve(el, st))
            undo.push(() => el.setAttribute('style', st))
        }
    })
    return () => undo.forEach((f) => f())
}
export async function nodeToPngBlob(node: HTMLElement): Promise<Blob> {
    const restore = resolveCssVars(node)
    try {
        const url = await toPng(node, {
            pixelRatio: 2,
            backgroundColor: '#ffffff',
            filter: (n) => !(n instanceof HTMLElement && n.classList.contains('no-export')),
        })
        return await (await fetch(url)).blob()
    } finally {
        restore()
    }
}
export function PngButton({ target, name }: { target: React.RefObject<HTMLElement | null>; name: string }) {
    const [busy, setBusy] = useState(false)
    return (
        <button
            type="button"
            className="png-btn no-export"
            title="Download this panel as a picture (PNG)"
            aria-label={`Download ${name} as a picture`}
            disabled={busy}
            onClick={async (e) => {
                e.preventDefault()
                if (!target.current) return
                setBusy(true)
                try {
                    downloadBlob(await nodeToPngBlob(target.current), safeName(name) + '.png')
                } finally {
                    setBusy(false)
                }
            }}
        >
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
                <path d="M12 3v12m0 0l-4-4m4 4l4-4M5 21h14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
        </button>
    )
}
export function Panel({ title, sub, details, extra, className = '', children, name, definitionKey = name, imageExport = true }: { title: ReactNode; sub?: ReactNode; details?: Page; extra?: ReactNode; className?: string; children: ReactNode; name: string; definitionKey?: string; imageExport?: boolean }) {
    const ref = useRef<HTMLDivElement>(null)
    const { go } = useStore()
    return (
        <div className={`panel ${className}`} ref={ref} data-private-panel={imageExport ? undefined : true}>
            <div className="ph">
                <h3>
                    {title} <Info k={definitionKey} /> {sub && <span className="muted">{sub}</span>}
                    {extra}
                </h3>
                <span className="ph-r">
                    {imageExport && <PngButton target={ref} name={name} />}
                    {details && (
                        <a className="det no-export" href={`#/${details}`} onClick={(e) => (e.preventDefault(), go(details))}>
                            Details →
                        </a>
                    )}
                </span>
            </div>
            <div className="pb">{children}</div>
        </div>
    )
}
export function Card({ title, children, name, extra }: { title: ReactNode; children: ReactNode; name: string; extra?: ReactNode }) {
    const ref = useRef<HTMLDivElement>(null)
    return (
        <div className="card" ref={ref}>
            <h3 className="card-h">
                <span>{title}</span>
                <PngButton target={ref} name={name} />
            </h3>
            {extra}
            {children}
        </div>
    )
}
