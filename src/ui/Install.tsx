// "Install the app" prompt, shown on every visit in a browser (never inside the installed app).
// Android/desktop Chrome and Edge: the browser's own install dialog (beforeinstallprompt). Elsewhere (iPhone, or when
// the browser does not offer the dialog, e.g. already installed): short menu instructions.
import { useEffect, useState } from 'react'

type BIP = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
let deferred: BIP | null = null
const listeners = new Set<() => void>()
if (typeof window !== 'undefined') {
    // captured at module load, before React renders, so the event is not missed
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault()
        deferred = e as BIP
        listeners.forEach((f) => f())
    })
    window.addEventListener('appinstalled', () => {
        deferred = null
        listeners.forEach((f) => f())
    })
}
const standalone = () => typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true)
const ua = () => (typeof navigator !== 'undefined' ? navigator.userAgent : '')
const howTo = () =>
    /iPhone|iPad|iPod/i.test(ua())
        ? 'On iPhone/iPad: tap the Share button, then "Add to Home Screen".'
        : /Android/i.test(ua())
          ? 'On Android: open the browser menu (⋮) and tap "Install app" or "Add to Home screen". If it is already installed, open it from your home screen.'
          : 'On a computer: click the install icon at the right of the address bar, or open the browser menu and choose "Install".'

export function InstallPrompt() {
    const [, tick] = useState(0)
    const [hidden, setHidden] = useState(false)
    const [help, setHelp] = useState(false)
    useEffect(() => {
        const f = () => tick((x) => x + 1)
        listeners.add(f)
        return () => {
            listeners.delete(f)
        }
    }, [])
    if (hidden || standalone()) return null
    return (
        <div className="install-bar no-export" role="region" aria-label="Install the app">
            <img src="./android-chrome-192x192.png" alt="" width={42} height={42} />
            <div className="ib-text">
                <b>Install the MARS app</b>
                <span>{help ? howTo() : 'Open it from your home screen like any other app.'}</span>
            </div>
            <button
                type="button"
                className="ib-go"
                onClick={async () => {
                    if (deferred) {
                        await deferred.prompt()
                        const r = await deferred.userChoice.catch(() => ({ outcome: '' }))
                        if (r.outcome === 'accepted') setHidden(true)
                        deferred = null
                    } else setHelp(true)
                }}
            >
                Install
            </button>
            <button type="button" className="ib-x" aria-label="Not now" onClick={() => setHidden(true)}>
                ×
            </button>
        </div>
    )
}
