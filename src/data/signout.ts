// Sign-out for shared computers (production sweep, 10 Dec 2026). Every local clean-up step runs on its own, so a
// storage failure cannot skip the rest. The gateway's sign-out route then ends BOTH sessions and expires both cookies
// (eRegisters and eHMIS) whatever the upstream systems answer, and clears this site's browser storage.
import { wipeCache } from './cache'
import { clearDoseDetails } from './doseDetails'
import { clearPeople } from './people'
import { clearWeekly } from './weekly'

export const SIGN_OUT_URL = '/dhis-web-commons-security/logout.action'
/** Other open MARS tabs listen here and drop what they show (also sent through localStorage where it works). */
export const AUTH_CHANNEL = 'mars-auth'

type Deps = { go: (url: string) => void; reachable: () => Promise<boolean> }

const within = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))])

async function gatewayReachable(): Promise<boolean> {
    try {
        const r = await within(fetch('/mars/config', { cache: 'no-store', credentials: 'same-origin' }), 5000)
        return r.ok
    } catch {
        return false
    }
}

/**
 * Returns 'offline' when the MARS gateway cannot be reached: the session cookies can only be expired by the gateway,
 * so the screen must say sign-out did not finish. Otherwise it navigates to the gateway's sign-out route.
 */
export async function signOut(deps: Partial<Deps> = {}): Promise<'done' | 'offline'> {
    const go = deps.go || ((url: string) => window.location.assign(url))
    const reachable = deps.reachable || gatewayReachable
    const step = async (f: () => unknown) => {
        try {
            await f()
        } catch {
            /* each step is independent */
        }
    }
    // tell other tabs first, by two routes
    await step(() => localStorage.setItem('mars-session', crypto.randomUUID()))
    await step(() => {
        const ch = new BroadcastChannel(AUTH_CHANNEL)
        ch.postMessage('signout')
        ch.close()
    })
    await step(clearPeople)
    await step(clearWeekly)
    await step(clearDoseDetails)
    await step(() => within(wipeCache(), 3000))
    await step(() => localStorage.removeItem('mars-shared'))
    if (!(await reachable())) return 'offline'
    // Only a /hmis request carries the path-scoped eHMIS session cookie.
    await step(() => within(fetch('/hmis/logout', { method: 'POST', credentials: 'same-origin' }), 6000))
    go(SIGN_OUT_URL)
    return 'done'
}
