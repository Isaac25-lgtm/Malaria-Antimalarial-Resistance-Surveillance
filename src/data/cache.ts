// Encrypted, per-user cache of patient-level records (recommendation agreed 2 Dec 2026):
//  - only the minimal fields MARS uses (no names, NIN or phone numbers are ever requested);
//  - AES-GCM with a key the page cannot export, kept in the browser's IndexedDB;
//  - one account on one server: another user's cache is wiped when someone else signs in;
//  - wiped at sign-out, after 14 days unused, and never written on a "shared computer" sign-in.
// This protects copied browser files; it does not protect an unlocked device that is already compromised.
import type { Med, Test } from '../engine/types'

export const CACHE_MAX_AGE_DAYS = 14
const DB = 'mars-cache'
const STORE = 'kv'
// Former records conflated a missing dispensing quantity with an invalid one.
const RECORD_FORMAT = 2

export interface DistrictCache {
    district: string
    tests: Test[]
    meds: Med[]
    /** ISO time of the last complete sync (used for updatedAfter) */
    syncedAt: string
    /** first day covered */
    from: string
}

/** Storage back end: IndexedDB in the browser, a Map in tests. */
export interface KV {
    exclusive<T>(operation: () => Promise<T>): Promise<T>
    get(k: string): Promise<any>
    set(k: string, v: any): Promise<void>
    del(k: string): Promise<void>
    keys(): Promise<string[]>
}

export function memoryKV(): KV {
    const m = new Map<string, any>()
    let pending: Promise<unknown> = Promise.resolve()
    return {
        exclusive: (operation) => {
            const result = pending.then(operation)
            pending = result.catch(() => {})
            return result
        },
        get: async (k) => m.get(k),
        set: async (k, v) => void m.set(k, v),
        del: async (k) => void m.delete(k),
        keys: async () => [...m.keys()],
    }
}

export function indexedKV(): KV | null {
    if (typeof indexedDB === 'undefined' || !navigator.locks) return null
    const open = () =>
        new Promise<IDBDatabase>((res, rej) => {
            const r = indexedDB.open(DB, 1)
            r.onupgradeneeded = () => r.result.createObjectStore(STORE)
            r.onsuccess = () => res(r.result)
            r.onerror = () => rej(r.error)
        })
    const tx = async <T,>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => {
        const db = await open()
        return await new Promise<T>((res, rej) => {
            const transaction = db.transaction(STORE, mode)
            const q = f(transaction.objectStore(STORE))
            transaction.oncomplete = () => res(q.result)
            transaction.onabort = () => rej(transaction.error)
        }).finally(() => db.close())
    }
    return {
        exclusive: async (operation) => await navigator.locks.request(DB, operation),
        get: (k) => tx('readonly', (s) => s.get(k)),
        set: async (k, v) => void (await tx('readwrite', (s) => s.put(v, k))),
        del: async (k) => void (await tx('readwrite', (s) => s.delete(k))),
        keys: async () => (await tx('readonly', (s) => s.getAllKeys())).map(String),
    }
}

/** Whether this sign-in asked for no caching (the sign-in page's "shared computer" box). */
export const sharedComputer = (): boolean => {
    if (typeof window === 'undefined') return false
    try {
        return localStorage.getItem('mars-shared') === '1'
    } catch {
        return true
    }
}

type CacheOwner = { owner: string; generation: string; lastUsed: number }
const clearEntries = async (kv: KV) => {
    for (const k of await kv.keys()) await kv.del(k)
}

export class PatientCache {
    private generation: string | null = null
    constructor(
        private kv: KV,
        private owner: string, // `${server}|${username}`
        private now: () => number = Date.now
    ) {}

    private async cryptoKey(): Promise<CryptoKey> {
        let k = (await this.kv.get('key')) as CryptoKey | undefined
        if (!k) {
            k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
            await this.kv.set('key', k)
        }
        return k
    }

    /** Wipe everything that belongs to another account, or that has not been used for 14 days. */
    async housekeeping(): Promise<void> {
        await this.kv.exclusive(async () => {
            const meta = (await this.kv.get('meta')) as CacheOwner | undefined
            const now = this.now()
            if (meta?.owner === this.owner && meta.generation && now - meta.lastUsed <= CACHE_MAX_AGE_DAYS * 86400000) {
                this.generation = meta.generation
            } else {
                await clearEntries(this.kv)
                this.generation = crypto.randomUUID()
            }
            await this.kv.set('meta', { owner: this.owner, generation: this.generation, lastUsed: now })
        })
    }

    async clear(): Promise<void> {
        await this.kv.exclusive(async () => {
            if (await this.isActive()) await clearEntries(this.kv)
            this.generation = null
        })
    }

    private async isActive(): Promise<boolean> {
        const meta = (await this.kv.get('meta')) as CacheOwner | undefined
        if (!this.generation || meta?.owner !== this.owner || meta.generation !== this.generation) return false
        if (this.now() - meta.lastUsed <= CACHE_MAX_AGE_DAYS * 86400000) return true
        await clearEntries(this.kv)
        this.generation = null
        return false
    }

    private async markUsed(): Promise<void> {
        await this.kv.set('meta', { owner: this.owner, generation: this.generation, lastUsed: this.now() })
    }

    async read(district: string): Promise<DistrictCache | null> {
        return this.kv.exclusive(async () => {
            if (sharedComputer() || !(await this.isActive())) return null
            const box = (await this.kv.get('d:' + district)) as { format?: number; iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer } | undefined
            if (box?.format !== RECORD_FORMAT) return null
            try {
                const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: box.iv }, await this.cryptoKey(), box.data)
                const v = JSON.parse(new TextDecoder().decode(plain)) as DistrictCache
                await this.markUsed()
                return v.district === district ? v : null
            } catch {
                await this.kv.del('d:' + district)
                return null
            }
        })
    }

    async write(c: DistrictCache): Promise<void> {
        await this.kv.exclusive(async () => {
            if (sharedComputer() || !(await this.isActive())) return
            const iv = crypto.getRandomValues(new Uint8Array(12))
            const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await this.cryptoKey(), new TextEncoder().encode(JSON.stringify(c)))
            await this.kv.set('d:' + c.district, { iv, data, format: RECORD_FORMAT })
            await this.markUsed()
        })
    }
}

/** Remove all cached patient records (called at sign-out). */
export async function wipeCache(): Promise<void> {
    const kv = indexedKV()
    if (kv) await kv.exclusive(() => clearEntries(kv))
    else if (typeof indexedDB !== 'undefined') await new Promise<void>((resolve, reject) => {
        const removal = indexedDB.deleteDatabase(DB)
        removal.onsuccess = () => resolve()
        removal.onerror = () => reject(removal.error)
    })
}
