// One floating tooltip for the whole app. Mouse: follows the pointer. Touch (no hover): a tap shows the tooltip;
// on clickable items a second tap performs the action.
import React, { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'

type TipApi = (content: ReactNode, action?: () => void) => {
    onMouseMove: (e: React.MouseEvent) => void
    onMouseLeave: () => void
    onFocus: (e: React.FocusEvent) => void
    onBlur: () => void
    onKeyDown: (e: React.KeyboardEvent) => void
    onClick: (e: React.MouseEvent) => void
}
const Ctx = createContext<TipApi>(() => ({ onMouseMove: () => {}, onMouseLeave: () => {}, onClick: () => {}, onFocus: () => {}, onBlur: () => {}, onKeyDown: () => {} }))
export const useTip = (): TipApi => useContext(Ctx)
const TOUCH = typeof window !== 'undefined' && window.matchMedia?.('(hover: none)').matches

export function TipProvider({ children }: { children: ReactNode }) {
    const [tip, setTip] = useState<{ content: ReactNode; x: number; y: number; hint?: boolean } | null>(null)
    const ref = useRef<HTMLDivElement>(null)
    const armed = useRef<unknown>(null)
    const [pos, setPos] = useState<{ left: number; top: number }>({ left: -999, top: -999 })
    useEffect(() => {
        if (!tip || !ref.current) return
        const w = ref.current.offsetWidth
        const h = ref.current.offsetHeight
        setPos({
            left: Math.max(8, Math.min(tip.x + 14, window.innerWidth - w - 8)),
            top: tip.y + 14 + h > window.innerHeight ? Math.max(8, tip.y - h - 10) : tip.y + 14,
        })
    }, [tip])
    useEffect(() => {
        const hide = (e: TouchEvent) => {
            if (!(e.target as HTMLElement).closest?.('[data-tipped]')) {
                setTip(null)
                armed.current = null
            }
        }
        document.addEventListener('touchstart', hide, { passive: true })
        return () => document.removeEventListener('touchstart', hide)
    }, [])
    const api = useCallback<TipApi>(
        (content, action) => ({
            onMouseMove: (e) => {
                if (!TOUCH) setTip({ content, x: e.clientX, y: e.clientY })
            },
            onMouseLeave: () => {
                if (!TOUCH) setTip(null)
            },
            onFocus: (e) => {
                const bounds = e.currentTarget.getBoundingClientRect()
                setTip({ content, x: bounds.left, y: bounds.bottom })
            },
            onBlur: () => setTip(null),
            onKeyDown: (e) => {
                if (e.key === 'Escape') setTip(null)
            },
            onClick: (e) => {
                if (!TOUCH) {
                    action?.()
                    return
                }
                ;(e.currentTarget as HTMLElement).setAttribute('data-tipped', '1')
                if (action && armed.current === e.currentTarget) {
                    armed.current = null
                    setTip(null)
                    action()
                    return
                }
                armed.current = e.currentTarget
                setTip({ content, x: e.clientX, y: e.clientY, hint: !!action })
            },
        }),
        []
    )
    return (
        <Ctx.Provider value={api}>
            {children}
            {tip && (
                <div className="tip" ref={ref} style={{ display: 'block', left: pos.left, top: pos.top }} role="tooltip">
                    {tip.content}
                    {tip.hint && (
                        <>
                            <br />
                            <i>Tap again to open</i>
                        </>
                    )}
                </div>
            )}
        </Ctx.Provider>
    )
}
