import { isoWeeksInYear } from '../../src/engine/channel.ts'
import { providerFact, providerQuestion } from '../../src/ai/providerProjection.ts'
import { filterQuestion, placeWords } from '../../src/ai/questionFilter.ts'
import { ANSWER_TAG, periodLabel } from '../../src/ai/outbound.ts'
import { notesForPrompt } from '../../src/ai/askNotes.ts'
// MARS - hosted build with a narrow, same-origin, READ-ONLY gateway to eRegisters (same design as the MNCAH dashboard).
//
// Why: eRegisters sends no CORS headers, so a browser app on another domain cannot call its API directly. This Worker
// serves the app and forwards ONLY the reads the app needs to https://eregisters.health.go.ug, under the signed-in user's
// own eRegisters session (cookie). Nothing is stored here: no credentials, no data, no logs of request bodies.
//
// Allowed:  GET/HEAD of the API paths MARS uses (reads, as the user); POST /api/auth/login (the user's own sign-in);
//           GET /dhis-web-commons-security/logout.action (sign-out; redirected back to the app).
// Patient details: person records (tracker/trackedEntities: names, phone numbers) are refused unless identified display
//           is switched on (MARS_IDENTIFIED=1). Then one person, or up to 50 listed people with exact parameters
//           (their attributes only), may be read. Events never carry names.
// Blocked:  every other write (data values, events, enrollments, metadata, users, ...): 403.
import { ANTIMALARIALS, DE, DETAIL, HMIS105, MALARIA_TESTS, MEDICINE_OPTION_SET, PROGRAM, STAGES, STOCK } from '../../src/config/eregisters.ts'
import { SENSITIVE_MEDICINES, withoutSensitive } from '../../src/config/privacy.ts'
import { EHMIS_ITEMS, EHMIS_ORIGIN, POPULATION } from '../../src/config/ehmis.ts'

const UPSTREAM = 'https://eregisters.health.go.ug'
const PROXIED = /^\/(api|dhis-web-commons|dhis-web-commons-security)(\/|$)/
const HMIS_ANALYTICS = /^\/api\/(\d+\/)?analytics$/
const EVENT_ANALYTICS = new RegExp('^/api/(\\d+/)?analytics/events/aggregate/' + PROGRAM + '$')
const EVENTS = /^\/api\/(\d+\/)?tracker\/events$/
const READ_ALLOWED = [
    HMIS_ANALYTICS, EVENT_ANALYTICS, EVENTS,
    /^\/api\/(\d+\/)?(me|organisationUnits|options|system\/info|systemSettings|userSettings|staticContent|apps|icons|locales|loginConfig|i18n)$/,
    /^\/api\/(\d+\/)?(me\/dashboard|systemSettings\/(keyCustomTranslationsEnabled|applicationTitle|helpPageLink)|dataStore\/custom-translations\/controller|staticContent\/logo_banner)$/,
    new RegExp('^/api/(\\d+/)?programs/' + PROGRAM + '$'),
    /^\/dhis-web-commons\/(menu\/getModules\.action|.*\.(css|js|png|svg|gif|ico|woff2?))$/,
    /^\/dhis-web-commons-security\/logout\.action$/,
]
const IDENTIFIED_READ = /^\/api\/(\d+\/)?tracker\/trackedEntities\/[A-Za-z0-9]{11}$/
const PEOPLE = /^\/api\/(\d+\/)?tracker\/trackedEntities$/
const PERSON_FIELDS = 'trackedEntity,attributes[attribute,displayName,value]'
const PEOPLE_MAX = 50
const WRITE_ALLOWED = [{ methods: ['POST'], re: /^\/api\/auth\/login$/ }]
const json = (status, message) =>
    new Response(JSON.stringify({ httpStatus: status === 403 ? 'Forbidden' : 'Error', httpStatusCode: status, status: 'ERROR', message }), {
        status,
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    })
const identified = (env) => env.MARS_IDENTIFIED === '1'
const labType = `${STAGES.lab}.${DE.testType}`
const labResult = `${STAGES.lab}.${DE.result}`
const malariaTypes = Object.keys(MALARIA_TESTS).join(';')
// Event counts use exact filters only (grouping by option-set fields crashes DHIS2 2.43.3): a malaria test type, then
// optionally one result: exactly Positive, a species option ("Positive – …"), or exactly Negative.
const labFilters = new Set([
    ...Object.keys(MALARIA_TESTS).map((code) => `${labType}:EQ:${code}`),
    `${labResult}:EQ:Positive`, `${labResult}:LIKE:Positive –`, `${labResult}:EQ:Negative`,
])
const hmisFields = new Set([
    ...Object.values(STOCK).flatMap(({ consumed, daysOut, onHand }) => [consumed, daysOut, onHand]),
    `${HMIS105.commoditiesDataset}.ACTUAL_REPORTS`, HMIS105.confirmed,
])
const eventFields = new Set([
    'event',
    'event,trackedEntity,orgUnit,occurredAt,dataValues[dataElement,value]',
    'event,programStage,orgUnit,occurredAt,dataValues[dataElement,value]',
])
const uid = /^[A-Za-z][A-Za-z0-9]{10}$/

function analyticsAllowed(params, events) {
    const allowed = new Set(['dimension', 'skipMeta', ...(events ? ['stage', 'outputType', 'filter'] : [])])
    const dimensions = new Set()
    for (const [key, value] of params) {
        if (!allowed.has(key)) return false
        if (key === 'dimension' || key === 'filter') continue
        if (params.getAll(key).length !== 1) return false
        if (key === 'stage' && value !== STAGES.lab && value !== STAGES.visit) return false
        if (key === 'outputType' && value !== 'EVENT') return false
        if (key === 'skipMeta' && value !== 'true') return false
    }
    // The DHIS2 App Platform serializes array queries as comma-separated parameters.
    for (const value of params.getAll('dimension').flatMap((part) => part.split(','))) {
        const [type, items, extra] = value.split(':')
        if (dimensions.has(type)) return false
        dimensions.add(type)
        if (extra !== undefined) return false
        if (type === 'ou' && items?.split(';').every((x) => x === 'LEVEL-6' || uid.test(x))) continue
        if (type === 'pe' && items?.split(';').every((x) => /^20\d{2}(0[1-9]|1[0-2])$/.test(x))) continue
        if (!events && type === 'dx' && items?.split(';').every((x) => hmisFields.has(x))) continue
        return false
    }
    // filters (event counts on the laboratory stage only): exact known values, at most one test type and one result
    const filters = params.getAll('filter').flatMap((part) => part.split(','))
    if (filters.length) {
        if (!events || params.get('stage') !== STAGES.lab || filters.length > 2 || !filters.every((f) => labFilters.has(f))) return false
        if (filters.filter((f) => f.startsWith(labType)).length !== 1 || filters.filter((f) => f.startsWith(labResult)).length > 1) return false
    }
    return dimensions.has('ou') && dimensions.has('pe') && (events ? params.has('stage') : dimensions.has('dx'))
}

// Dose check (owner, 10 Dec 2026): listed clinic visits and medicine records, by event ID, at most 50 at a time. The
// projection keeps weight and age from visits, and dose, times a day and days from medicine records; nothing else.
const DOSE_VISIT_FIELDS = 'event,programStage,dataValues[dataElement,value]'
const DOSE_VALUES = { [STAGES.visit]: new Set([DETAIL.weight, DETAIL.age]), [STAGES.medicine]: new Set([DETAIL.dose, DETAIL.frequency, DETAIL.duration]) }
// The request must also name the place (orgUnit, DESCENDANTS): eRegisters then refuses a place outside the account's
// search scope (live, 11 Dec 2026: 403 for other districts), the same check as every district pull.
function visitsByIdAllowed(params) {
    for (const key of params.keys()) if (!['program', 'events', 'fields', 'pageSize', 'orgUnit', 'orgUnitMode'].includes(key) || params.getAll(key).length !== 1) return false
    if (!uid.test(params.get('orgUnit') || '') || params.get('orgUnitMode') !== 'DESCENDANTS') return false
    const ids = (params.get('events') || '').split(',')
    const size = params.get('pageSize')
    return params.get('program') === PROGRAM && params.get('fields') === DOSE_VISIT_FIELDS && ids.length >= 1 && ids.length <= 50 &&
        ids.every((x) => uid.test(x)) && new Set(ids).size === ids.length && /^[1-9]\d?$/.test(size || '') && +size >= ids.length && +size <= 50
}

function eventsAllowed(params) {
    if (params.has('events')) return visitsByIdAllowed(params)
    const allowed = new Set(['program', 'programStage', 'orgUnit', 'orgUnitMode', 'occurredAfter', 'occurredBefore', 'filter', 'updatedAfter', 'trackedEntity', 'fields', 'page', 'pageSize', 'totalPages', 'order'])
    for (const key of params.keys()) if (!allowed.has(key) || params.getAll(key).length !== 1) return false
    if (params.get('program') !== PROGRAM || !eventFields.has(params.get('fields'))) return false
    const person = params.get('trackedEntity')
    if (params.has('trackedEntity')) return uid.test(person || '') && !params.has('programStage') && !params.has('filter')
        && uid.test(params.get('orgUnit') || '') && params.get('orgUnitMode') === 'DESCENDANTS'
    const stage = params.get('programStage')
    const filter = params.get('filter') || ''
    return uid.test(params.get('orgUnit') || '') && params.get('orgUnitMode') === 'DESCENDANTS' &&
        ((stage === STAGES.lab && filter === `${DE.testType}:in:${malariaTypes}`) ||
            (stage === STAGES.medicine && filter === `${DE.medicine}:in:${Object.keys(ANTIMALARIALS).join(';')}`))
}

/** Names of listed patients (identified display only): exact UIDs, this program, attributes only, at most 50. */
function peopleAllowed(params) {
    const allowed = new Set(['trackedEntities', 'program', 'fields', 'pageSize'])
    for (const key of params.keys()) if (!allowed.has(key) || params.getAll(key).length !== 1) return false
    const ids = (params.get('trackedEntities') || '').split(',')
    const size = params.get('pageSize')
    return params.get('program') === PROGRAM && params.get('fields') === PERSON_FIELDS && ids.length >= 1 && ids.length <= PEOPLE_MAX &&
        ids.every((x) => uid.test(x)) && new Set(ids).size === ids.length && (size == null || (/^\d+$/.test(size) && +size >= ids.length && +size <= PEOPLE_MAX))
}

function singlePersonAllowed(params) {
    return [...params.keys()].every(key => ['program', 'fields'].includes(key) && params.getAll(key).length === 1) &&
        params.get('program') === PROGRAM && params.get('fields') === PERSON_FIELDS
}

const journeyFields = {
    [STAGES.visit]: new Set([DE.diagnosis, DETAIL.age, DETAIL.weight, DETAIL.temperature, DETAIL.symptoms, DETAIL.patientType,
        DETAIL.referralIn, DETAIL.transferIn, DETAIL.emergency, DETAIL.outcome, DETAIL.ward, DETAIL.admitted, DETAIL.discharged,
        DETAIL.ipdStatus, DETAIL.dischargeDx, DETAIL.transfusion]),
    [STAGES.lab]: new Set([DE.parent, DE.testType, DE.result, DETAIL.specimenRejected]),
    [STAGES.medicine]: new Set([DE.parent, DE.medicine, DE.qtyGiven, DE.qtyPrescribed, DE.notDispensedReason,
        DETAIL.dose, DETAIL.frequency, DETAIL.duration]),
}
const districtFields = {
    [STAGES.lab]: new Set([DE.parent, DE.testType, DE.result]),
    [STAGES.medicine]: new Set([DE.parent, DE.medicine, DE.qtyGiven, DE.qtyPrescribed]),
}

// Apply the projection before the response enters browser memory. Anonymous display: a journey keeps only the fields
// MARS shows, without sensitive conditions, tests and medicines (privacy.ts). Identified display (owner, 4 Dec 2026: "dont strip anything"): a
// journey keeps every recorded value. District pulls always keep only the fields MARS calculates with (size and cache).
export function projectEvents(page, params, showAll = false, medicineNames = new Map()) {
    const journey = params.has('trackedEntity')
    if (params.has('events')) {
        const requested = new Set(params.get('events').split(','))
        const out = {}
        for (const key of ['instances', 'events']) {
            if (!Array.isArray(page[key])) continue
            out[key] = page[key].filter(e => e && requested.has(e.event) && Object.hasOwn(DOSE_VALUES, e.programStage)
                && (e.program === undefined || e.program === params.get('program'))).map(e => {
                const fields = DOSE_VALUES[e.programStage]
                const values = Array.isArray(e.dataValues) ? e.dataValues : []
                const dataValues = values.filter(d => d && fields.has(d.dataElement)
                    && (typeof d.value === 'number' || typeof d.value === 'string')
                    && /^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(String(d.value).trim()))
                    .map(({ dataElement, value }) => ({ dataElement, value }))
                return { event: e.event, programStage: e.programStage, dataValues }
            })
        }
        return out
    }
    const project = e => {
        const event = { event: e.event }
        if (params.get('fields') === 'event') return event
        const stage = journey ? e.programStage : params.get('programStage')
        const fields = (journey ? journeyFields : districtFields)[stage]
        const values = journey && !showAll ? withoutSensitive(e.dataValues ?? [], medicineNames) : e.dataValues ?? []
        const types = values.filter(d => d.dataElement === DE.testType)
        const type = types.length === 1 ? String(types[0].value || '').trim() : ''
        return { ...event, ...(journey ? { programStage: stage } : { trackedEntity: e.trackedEntity }),
            orgUnit: e.orgUnit, occurredAt: e.occurredAt,
            dataValues: values.filter(d => (journey && showAll) || (fields?.has(d.dataElement) && (d.dataElement !== DE.result || type)))
                .map(({ dataElement, value }) => ({ dataElement, value })),
        }
    }
    const out = { total: page.total, page: page.page, pageCount: page.pageCount, pageSize: page.pageSize }
    if (page.pager) {
        const { total, page: number, pageSize, pageCount } = page.pager
        out.pager = { total, page: number, pageSize, pageCount }
    }
    for (const key of ['instances','events']) if (Array.isArray(page[key])) out[key] = page[key].map(project)
    return out
}

// Resolve unfamiliar products against the option set before releasing any linked codes.
// Only catalogue codes are included in this lookup. Failed batches remain hidden.
async function journeyMedicines(page, headers) {
    const codes = new Set()
    for (const event of [...(page.events || []), ...(page.instances || [])]) {
        for (const field of event.dataValues || []) {
            if (field.dataElement !== DE.medicine) continue
            const code = String(field.value ?? '').trim()
            if (/^[A-Za-z0-9_-]{1,64}$/.test(code) && !Object.hasOwn(ANTIMALARIALS, code) && !SENSITIVE_MEDICINES.has(code)) codes.add(code)
        }
    }
    const names = new Map()
    const list = [...codes]
    for (let i = 0; i < list.length; i += 50) {
        const batch = list.slice(i, i + 50)
        const query = new URLSearchParams({ fields: 'code,name', paging: 'false' })
        query.append('filter', 'optionSet.id:eq:' + MEDICINE_OPTION_SET)
        query.append('filter', 'code:in:[' + batch.join(',') + ']')
        try {
            const response = await fetch(UPSTREAM + '/api/options?' + query, { headers, redirect: 'manual' })
            if (!response.ok) continue
            for (const option of (await response.json()).options || []) {
                if (batch.includes(option.code) && typeof option.name === 'string') names.set(option.code, option.name)
            }
        } catch {
            // A missing product label must never fall back to a raw code.
        }
    }
    return names
}

async function proxy(request, env) {
    const url = new URL(request.url)
    const path = url.pathname
    const method = request.method.toUpperCase()
    const read = method === 'GET' || method === 'HEAD'
    if (/%2f|%5c|\.\.|\/\//i.test(url.pathname)) return json(403, 'Request blocked by the MARS gateway.')
    const readOk = READ_ALLOWED.some((re) => re.test(path)) || (identified(env) && (IDENTIFIED_READ.test(path) || PEOPLE.test(path)))
    if (read ? !readOk : !WRITE_ALLOWED.some((w) => w.methods.includes(method) && w.re.test(path)))
        return json(403, 'MARS is read-only: the request was blocked by the gateway.')
    if ((HMIS_ANALYTICS.test(path) && !analyticsAllowed(url.searchParams, false)) ||
        (EVENT_ANALYTICS.test(path) && !analyticsAllowed(url.searchParams, true)) ||
        (EVENTS.test(path) && !eventsAllowed(url.searchParams)) ||
        (PEOPLE.test(path) && !peopleAllowed(url.searchParams)) ||
        (IDENTIFIED_READ.test(path) && !singlePersonAllowed(url.searchParams)))
        return json(403, 'The query is outside MARS reporting access.')

    const headers = new Headers()
    for (const h of ['accept', 'accept-language', 'content-type', 'cookie', 'x-requested-with', 'authorization']) {
        const v = h === 'cookie' ? withoutCookie(request.headers.get(h), HMIS_COOKIE) : request.headers.get(h)
        if (v) headers.set(h, v)
    }
    headers.set('origin', UPSTREAM)
    headers.set('referer', UPSTREAM + '/')
    if (path === '/dhis-web-commons-security/logout.action') return signOutBoth(request, headers)
    const upstream = await fetch(UPSTREAM + path + url.search, { method, headers, body: read ? undefined : await request.arrayBuffer(), redirect: 'manual' })
    const out = new Headers(upstream.headers)
    out.delete('set-cookie')
    for (const c of upstream.headers.getSetCookie?.() || []) out.append('set-cookie', c.replace(/;\s*Domain=[^;]*/i, ''))
    const loc = out.get('location')
    if (loc) {
        let target = '/'
        try {
            const u = new URL(loc, UPSTREAM)
            if (u.origin === UPSTREAM && !/\/dhis-web-login|login\.action|^\/login/.test(u.pathname)) target = u.pathname + u.search
        } catch {
            target = '/'
        }
        out.set('location', target.startsWith('/') && !target.startsWith('//') ? target : '/')
    }
    out.delete('strict-transport-security')
    out.set('cache-control', 'no-store')
    out.set('x-robots-tag', 'noindex, nofollow')
    if (method === 'GET' && EVENTS.test(path) && upstream.status === 200) {
        const raw = await upstream.json()
        const names = !identified(env) && url.searchParams.has('trackedEntity') ? await journeyMedicines(raw, headers) : undefined
        const page = projectEvents(raw, url.searchParams, identified(env), names)
        for (const key of ['content-length', 'content-encoding', 'etag']) out.delete(key)
        out.set('content-type', 'application/json')
        return new Response(JSON.stringify(page), { status: 200, headers: out })
    }
    return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: out })
}

/**
 * Sign-out ends BOTH sessions (production sweep, 10 Dec 2026): the browser's cookies for eRegisters (JSESSIONID, Path=/)
 * and eHMIS (MARS_HMIS, Path=/hmis) are always expired in this response, whatever the upstream systems do. Each upstream
 * session is ended independently, with a time limit, so one unreachable system never keeps the other's cookie alive.
 */
export async function signOutBoth(request, eregistersHeaders) {
    const limit = (p) => Promise.race([p, new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000))])
    const hmisSession = cookieValue(request.headers.get('cookie'), HMIS_COOKIE)
    const eregSession = cookieValue(request.headers.get('cookie'), 'JSESSIONID')
    const ends = await Promise.allSettled([
        eregSession ? limit(fetch(UPSTREAM + '/dhis-web-commons-security/logout.action', { headers: eregistersHeaders, redirect: 'manual' })) : Promise.resolve(null),
        hmisSession ? limit(fetch(EHMIS_ORIGIN + '/dhis-web-commons-security/logout.action', { headers: hmisHeaders(hmisSession), redirect: 'manual' })) : Promise.resolve(null),
    ])
    const h = new Headers({ location: '/', 'cache-control': 'no-store', 'clear-site-data': '"cache", "storage"' })
    const up = ends[0].status === 'fulfilled' ? ends[0].value : null
    for (const c of up?.headers?.getSetCookie?.() || []) if (!/^JSESSIONID=/i.test(c)) h.append('set-cookie', c.replace(/;\s*Domain=[^;]*/i, ''))
    h.append('set-cookie', 'JSESSIONID=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax')
    h.append('set-cookie', `${HMIS_COOKIE}=; Path=${HMIS_PREFIX}; Max-Age=0; Secure; HttpOnly; SameSite=Lax`)
    return new Response(null, { status: 302, headers: h })
}

const ok = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

// ---------- eHMIS: weekly HMIS 033b malaria for the normal channel (owner, 10 Dec 2026) ----------
// A second, separate session: the user signs in to eHMIS first, then eRegisters. The eHMIS session cookie is kept under
// its own name (MARS_HMIS, sent only to /hmis/*), so neither system ever receives the other's session. Read-only: only
// sign-in, sign-out, the user's own ID and the 033b weekly figures (exact items, weekly periods) can pass.
const HMIS_COOKIE = 'MARS_HMIS'
const HMIS_PREFIX = '/hmis'
const hmisItems = new Set(EHMIS_ITEMS)
const ISO_WEEK = /^(20\d{2})W([1-9]|[1-4]\d|5[0-3])$/
const isoWeekAllowed = (value) => {
    const week = ISO_WEEK.exec(value)
    return !!week && Number(week[2]) <= isoWeeksInYear(Number(week[1]))
}
const cookieValue = (header, name) => (header || '').split(/;\s*/).map((c) => c.split('=')).find(([k]) => k === name)?.slice(1).join('=') || ''
const withoutCookie = (header, name) => (header || '').split(/;\s*/).filter((c) => c && !c.startsWith(name + '=')).join('; ')

export function hmisAnalyticsAllowed(params) {
    const allowed = new Set(['dimension', 'filter', 'skipMeta'])
    for (const [key, value] of params) {
        if (!allowed.has(key)) return false
        if (key === 'skipMeta' && (!['true', 'false'].includes(value) || params.getAll(key).length !== 1)) return false
    }
    const seen = new Map()
    for (const value of [...params.getAll('dimension'), ...params.getAll('filter')].flatMap((part) => part.split(','))) {
        const [type, items, extra] = value.split(':')
        if (extra !== undefined || !items || seen.has(type)) return false
        const list = items.split(';')
        seen.set(type, list)
        if (type === 'dx' && (list.every((x) => hmisItems.has(x)) || (list.length === 1 && list[0] === POPULATION))) continue
        if (type === 'pe' && list.length <= 400 && list.every((x) => isoWeekAllowed(x) || /^20\d{2}$/.test(x))) continue
        if (type === 'ou' && list.length <= 300 && list.every((x) => uid.test(x) || /^LEVEL-[1-6]$/.test(x))) continue
        return false
    }
    const periods = seen.get('pe')
    if (!seen.has('dx') || !periods || !seen.has('ou')) return false
    return seen.get('dx')[0] === POPULATION ? periods.every(value => /^20\d{2}$/.test(value)) : periods.every(isoWeekAllowed)
}

// places the eHMIS account can see, for the normal channel's own place picker: names and hierarchy only
const HMIS_ME_FIELDS = 'id,dataViewOrganisationUnits[id,name,level]'
const HMIS_PLACE_FIELDS = 'id,name,level,parent[id]'
export function hmisPlacesAllowed(params) {
    for (const key of params.keys()) if (!['fields', 'filter', 'paging'].includes(key) || (key !== 'filter' && params.getAll(key).length !== 1)) return false
    const filters = params.getAll('filter')
    return params.get('fields') === HMIS_PLACE_FIELDS && params.get('paging') === 'false' && filters.length >= 1 && filters.length <= 2 &&
        filters.every((f) => /^level:(le|eq):[1-6]$/.test(f) || /^path:like:[A-Za-z][A-Za-z0-9]{10}$/.test(f))
}

function hmisHeaders(session) {
    const headers = new Headers({ accept: 'application/json', 'x-requested-with': 'XMLHttpRequest', origin: EHMIS_ORIGIN, referer: EHMIS_ORIGIN + '/' })
    if (session) headers.set('cookie', 'JSESSIONID=' + session)
    return headers
}

async function hmisProxy(request, url) {
    const path = url.pathname.slice(HMIS_PREFIX.length)
    const method = request.method.toUpperCase()
    const session = cookieValue(request.headers.get('cookie'), HMIS_COOKIE)
    const headers = hmisHeaders(session)
    if (/%2f|%5c|\.\.|\/\//i.test(url.pathname)) return json(403, 'Request blocked by the MARS gateway.')
    // sign-in: the user's own eHMIS credentials, passed through once; the session comes back under MARS_HMIS
    if (path === '/api/auth/login' && method === 'POST') {
        headers.set('content-type', 'application/json')
        const up = await fetch(EHMIS_ORIGIN + '/api/auth/login', { method: 'POST', headers, body: await request.text(), redirect: 'manual' })
        const out = new Headers({ 'content-type': 'application/json', 'cache-control': 'no-store' })
        for (const c of up.headers.getSetCookie?.() || []) {
            const m = /^JSESSIONID=([^;]*)/.exec(c)
            if (m) out.append('set-cookie', `${HMIS_COOKIE}=${m[1]}; Path=${HMIS_PREFIX}; Secure; HttpOnly; SameSite=Lax`)
        }
        return new Response(await up.text(), { status: up.status, headers: out })
    }
    if (path === '/logout' && method === 'POST') {
        if (session) await Promise.race([fetch(EHMIS_ORIGIN + '/dhis-web-commons-security/logout.action', { headers, redirect: 'manual' }), new Promise((r) => setTimeout(r, 5000))]).catch(() => {})
        return new Response(null, { status: 204, headers: { 'set-cookie': `${HMIS_COOKIE}=; Path=${HMIS_PREFIX}; Max-Age=0; Secure; HttpOnly; SameSite=Lax`, 'cache-control': 'no-store' } })
    }
    if (method !== 'GET') return json(403, 'MARS is read-only: the request was blocked by the gateway.')
    const p = url.searchParams
    const allowed =
        (path === '/api/me' && p.getAll('fields').length <= 1 && [...p.keys()].every((k) => k === 'fields') && ['id', 'id,username', HMIS_ME_FIELDS].includes(p.get('fields') || 'id')) ||
        (path === '/api/organisationUnits' && hmisPlacesAllowed(p)) ||
        (path === '/api/system/info' && ![...p.keys()].length) ||
        (path === '/api/analytics' && hmisAnalyticsAllowed(p))
    if (!allowed) return json(403, 'The query is outside MARS reporting access.')
    if (!session) return json(401, 'Not signed in to eHMIS.')
    const up = await fetch(EHMIS_ORIGIN + path + url.search, { headers, redirect: 'manual' })
    // an expired eHMIS session redirects to its login page: report it as signed out
    if (up.status >= 300 && up.status < 400) return json(401, 'Not signed in to eHMIS.')
    if (path === '/api/analytics' && up.ok) {
        const grid = await up.json()
        const headers = Array.isArray(grid.headers) ? grid.headers.map(({ name }) => ({ name })) : []
        const rows = Array.isArray(grid.rows) ? grid.rows : []
        const ou = headers.findIndex(header => header.name === 'ou')
        const items = {}
        for (const id of new Set(rows.map(row => row[ou]))) {
            if (typeof id !== 'string' || !uid.test(id)) continue
            const name = grid.metaData?.items?.[id]?.name
            if (typeof name === 'string') items[id] = { name }
        }
        return ok({ headers, rows, metaData: { items } })
    }
    return new Response(up.body, { status: up.status, headers: { 'content-type': up.headers.get('content-type') || 'application/json', 'cache-control': 'no-store' } })
}

// ---------- Ask MARS with DeepSeek (same design as the MNCAH dashboard) ----------
// Ask MARS with DeepSeek. The key is a Cloudflare secret (DEEPSEEK_API_KEY). Only signed-in eRegisters users can ask.
// Production sweep (10 Dec 2026): the gateway builds the whole provider message itself and trusts nothing the browser
// says about it (src/ai/outbound.ts). The browser sends a place ID, a period code, its filtered question and its
// statements. The gateway reads the place's name, and the words of every place name under and above it, from
// eRegisters with the user's own session; labels the period itself; filters the question again (no numbers, no month
// names, only dashboard and place words); and keeps a statement only if every word and number in it passes the same
// kind of check. DeepSeek answers with reference tags only ([[fact:N]], [[note:id]]); prose never reaches the screen.
const ASK_PAGES = ['overview', 'testing', 'repeats', 'journeys', 'treatment', 'map', 'dq', 'audit', 'report']
const DAY_DATE = /\b\d{1,2}(st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(\s+\d{4})?\b|\b\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\b|\b\d{4}-\d{2}-\d{2}\b/i
/** Text that reads like an individual patient: blanked before the provider call. */
export const caseLike = (t) =>
    DAY_DATE.test(String(t)) || /\bMARS-[A-Z0-9]{8}\b/.test(String(t)) ||
    /\b(mrs?|ms|aged \d+|\d+[- ]years?[- ]old|(she|he) (died|was|had|came|tested|received)|patient name|nin)\b/i.test(String(t))
/** Identifiers that must never leave, whatever the browser sent. */
export const redact = (q) =>
    String(q)
        .replace(new RegExp(DAY_DATE.source, 'gi'), '[date removed]')
        .replace(/\bMARS-[A-Z0-9]{8}\b/g, '[removed]')
        .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[removed]')
        .replace(/\bC[MF][A-Z0-9]{12}\b/gi, '[removed]')
        .replace(/(\+?256|0)\s?7\d{2}\s?\d{3}\s?\d{3}/g, '[removed]')
        .replace(/\b\d{6,}\b/g, '[removed]')
        .replace(/\b(?=[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]{11}\b/g, '[removed]')

// Names of the places under an org unit, for one hour per isolate. Place names are not per-user secrets, and access is
// still checked on every question by reading the place itself with the user's own session (above the cache). Only a
// successful lookup is kept. Without this, every Ask question for a national account reads thousands of places.
const PLACES_BELOW = new Map()
async function trustedPlace(request, id) {
    const session = cookieValue(request.headers.get('cookie'), 'JSESSIONID')
    if (!session || !uid.test(String(id))) return null
    const headers = { cookie: 'JSESSIONID=' + session, 'x-requested-with': 'XMLHttpRequest', accept: 'application/json' }
    try {
        const r = await fetch(`${UPSTREAM}/api/organisationUnits/${id}?fields=name,ancestors[name]`, { headers, redirect: 'manual' })
        if (r.status !== 200) return null
        const unit = await r.json()
        const names = [unit.name, ...(unit.ancestors || []).map((a) => a.name)]
        const hit = PLACES_BELOW.get(id)
        let below = hit && Date.now() - hit.at < 3600000 ? hit.names : null
        if (!below) {
            const d = await fetch(UPSTREAM + '/api/organisationUnits?filter=path:like:' + id + '&fields=name&paging=false', { headers, redirect: 'manual' })
            below = d.status === 200 ? ((await d.json()).organisationUnits || []).map((u) => u.name) : []
            if (d.status === 200) {
                if (PLACES_BELOW.size > 200) PLACES_BELOW.clear()
                PLACES_BELOW.set(id, { names: below, at: Date.now() })
            }
        }
        const fullNames = new Set([...names, ...below].filter(n => typeof n === 'string' && n.length))
        return { name: String(unit.name || ''), words: placeWords(fullNames), names: fullNames }
    } catch {
        return null
    }
}

const DS_URL = 'https://api.deepseek.com'
let MODEL = null
async function pickModel(env) {
    if (env.DEEPSEEK_MODEL) return env.DEEPSEEK_MODEL
    if (MODEL) return MODEL
    try {
        const r = await fetch(DS_URL + '/models', { headers: { authorization: `Bearer ${env.DEEPSEEK_API_KEY}` } })
        const ids = ((await r.json()).data || []).map((m) => m.id)
        MODEL = ids.find((i) => /chat|flash/i.test(i) && !/reason|r1/i.test(i)) || ids.find((i) => !/reason|r1/i.test(i)) || ids[0] || 'deepseek-chat'
    } catch {
        MODEL = 'deepseek-chat'
    }
    return MODEL
}
async function deepseek(env, messages, maxTokens) {
    const model = await pickModel(env)
    const r = await fetch(DS_URL + '/chat/completions', {
        method: 'POST',
        headers: { authorization: `Bearer ${env.DEEPSEEK_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model, messages, response_format: { type: 'json_object' }, temperature: 0.1, max_tokens: maxTokens, stream: false }),
    })
    if (!r.ok) throw new Error(`AI service error ${r.status}`)
    const j = await r.json()
    const c = (j.choices && j.choices[0]) || {}
    try {
        return JSON.parse((c.message && c.message.content) || '')
    } catch {
        throw new Error(c.finish_reason === 'length' ? 'AI answer was too long' : 'AI answer was not valid json')
    }
}
async function signedIn(request) {
    const session = cookieValue(request.headers.get('cookie'), 'JSESSIONID')
    const cookie = session ? 'JSESSIONID=' + session : ''
    if (!/JSESSIONID=/.test(cookie)) return false
    try {
        const me = await fetch(UPSTREAM + '/api/me?fields=id', { headers: { cookie, 'x-requested-with': 'XMLHttpRequest', accept: 'application/json' }, redirect: 'manual' })
        return me.status === 200
    } catch {
        return false
    }
}
// Best-effort per-session rate limit (per Worker isolate): protects the AI budget from loops and abuse.
const HITS = new Map()
function rateLimited(request) {
    const key = (request.headers.get('cookie') || '').match(/JSESSIONID=([^;]+)/)?.[1] || request.headers.get('cf-connecting-ip') || 'anon'
    const now = Date.now()
    const arr = (HITS.get(key) || []).filter((t) => now - t < 600000)
    arr.push(now)
    HITS.set(key, arr)
    if (HITS.size > 5000) HITS.clear()
    return arr.length > 30 // per 10 minutes
}
async function readLimited(request, max) {
    const len = Number(request.headers.get('content-length') || 0)
    if (len > max) return null
    if (!request.body) return ''
    const reader = request.body.getReader()
    const decoder = new TextDecoder()
    let bytes = 0
    let text = ''
    try {
        for (;;) {
            const { done, value } = await reader.read()
            if (done) return text + decoder.decode()
            bytes += value.byteLength
            if (bytes > max) {
                await reader.cancel()
                return null
            }
            text += decoder.decode(value, { stream: true })
        }
    } finally {
        reader.releaseLock()
    }
}
const ASK_SYSTEM = `You are Ask MARS, the assistant of Uganda's Ministry of Health malaria surveillance dashboard (MARS). You answer questions from district and national programme staff by choosing, from the material given, the lines that answer the question.

YOU MAY ONLY RETURN REFERENCE TAGS. Do not write any sentence of your own.
- A dashboard statement is chosen with its tag, for example [[fact:3]]. The dashboard shows the full statement.
- An interpretation is chosen from these reviewed notes, by tag:
${notesForPrompt()}
- The question summarises the requested topics. Some statements are represented by their topic; selecting one displays its full dashboard wording.
- Choose the statements that answer the question first, then at most two notes that help interpret them. If nothing answers the question, return [[note:insufficient]] and suggest a page.
- MARS cannot confirm antimalarial resistance or treatment failure: for any question about resistance or drugs failing, include [[note:not_resistance]]. For clinical treatment questions, use [[note:guidance]].

OUTPUT
Return ONLY json: {"answer":["[[fact:2]]", "[[note:repeat_causes]]"], "page": one of ${ASK_PAGES.map((x) => '"' + x + '"').join(',')} or null}`

async function handleAI(request, env, path) {
    if (path === '/ai/status') {
        if (!env.DEEPSEEK_API_KEY) return ok({ enabled: false })
        if (new URL(request.url).searchParams.get('check') !== '1') return ok({ enabled: true })
        if (!(await signedIn(request))) return ok({ error: 'Sign in to eRegisters first.' }, 401)
        // connectivity check: lists models with the key (no data sent, no tokens used); never returns the key
        try {
            const r = await fetch(DS_URL + '/models', { headers: { authorization: `Bearer ${env.DEEPSEEK_API_KEY}` } })
            if (!r.ok) return ok({ enabled: true, keyAccepted: false, status: r.status })
            return ok({ enabled: true, keyAccepted: true, model: await pickModel(env) })
        } catch {
            return ok({ enabled: true, keyAccepted: false, error: 'DeepSeek unreachable' })
        }
    }
    if (path !== '/ai/ask') return ok({ error: 'not found' }, 404)
    if (!env.DEEPSEEK_API_KEY) return ok({ error: 'AI not configured' }, 503)
    if (request.method !== 'POST') return ok({ error: 'method' }, 405)
    if (rateLimited(request)) return ok({ error: 'Too many questions - please wait a few minutes.' }, 429)
    const raw = await readLimited(request, 40000)
    if (raw == null) return ok({ error: 'request too large' }, 413)
    let body
    try {
        body = JSON.parse(raw)
    } catch {
        return ok({ error: 'bad json' }, 400)
    }
    // the place is read from eRegisters with the user's own session (this is also the sign-in check)
    const place = await trustedPlace(request, body?.place)
    if (!place) return ok({ error: 'Sign in to eRegisters first.' }, 401)
    const period = periodLabel(String(body?.period ?? ''))
    if (!period) return ok({ error: 'unknown period' }, 400)
    // The provider receives the fixed intent projection of the filtered question.
    const question = filterQuestion(typeof body?.question === 'string' ? body.question : '', place.words)
    if (!question.replace(/…/g, '').trim() && body.question !== '…') return ok({ error: 'question not in the allowed form' }, 400)
    // Preserve slot numbers so provider references resolve to the correct local statement.
    const facts = (Array.isArray(body?.facts) ? body.facts : []).slice(0, 40).map(f => (typeof f === 'string' && !caseLike(f) && providerFact(f, place.name, period, place.names)) || '(not available)')
    const msg = [`Place: ${place.name}`, `Period: ${period}`, 'Dashboard statements:', ...facts.map((f, k) => `[[fact:${k + 1}]] ${f}`), '', `Question: ${providerQuestion(question)}`].join(String.fromCharCode(10))
    try {
        // newer DeepSeek models spend part of the budget before answering: 700 tokens cut answers off (live, 4 Dec 2026)
        const out = await deepseek(env, [{ role: 'system', content: ASK_SYSTEM }, { role: 'user', content: msg }], 2500)
        // tags only: model prose is never passed on
        const answer = (Array.isArray(out?.answer) ? out.answer : []).map((x) => String(x).trim()).filter(x => {
            if (!ANSWER_TAG.test(x)) return false
            const n = x.match(/^\[\[fact:(\d+)\]\]$/)
            return !n || (facts[Number(n[1]) - 1] && facts[Number(n[1]) - 1] !== '(not available)')
        }).slice(0, 8)
        return ok({ answer, page: ASK_PAGES.includes(out?.page) ? out.page : null })
    } catch {
        return ok({ error: 'Assistant temporarily unavailable.' }, 502)
    }
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url)
        if (url.hostname.startsWith('www.')) {
            url.hostname = url.hostname.slice(4)
            return Response.redirect(url.toString(), 301)
        }
        if (url.pathname === '/mars/config') return ok({ identified: identified(env), hmisCheck: env.MARS_HMIS_CHECK === '1' })
        // MARS_ASK=0: Ask MARS is off (owner, 15 Dec 2026; Codex Round 8): no question reaches the AI provider
        if (url.pathname.startsWith('/ai/')) return env.MARS_ASK === '0' ? ok({ enabled: false }, 404) : handleAI(request, env, url.pathname)
        if (url.pathname === HMIS_PREFIX || url.pathname.startsWith(HMIS_PREFIX + '/')) {
            try {
                return await hmisProxy(request, url)
            } catch {
                return json(502, 'eHMIS could not be reached. Please try again.')
            }
        }
        if (PROXIED.test(url.pathname)) {
            try {
                return await proxy(request, env)
            } catch {
                return json(502, 'eRegisters could not be reached. Please try again.')
            }
        }
        // static site: reads only. A native form POST (sign-in page without its script) is bounced back to the sign-in page.
        if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 303, headers: { location: '/signin.html', 'cache-control': 'no-store' } })
        const isPage = request.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')
        if (isPage) {
            const session = cookieValue(request.headers.get('cookie'), 'JSESSIONID')
            const cookie = session ? 'JSESSIONID=' + session : ''
            let ok200 = false
            if (/JSESSIONID=/.test(cookie)) {
                try {
                    const me = await fetch(UPSTREAM + '/api/me?fields=id', { headers: { cookie, 'x-requested-with': 'XMLHttpRequest', accept: 'application/json' }, redirect: 'manual' })
                    ok200 = me.status === 200
                } catch {
                    ok200 = true // eRegisters unreachable: let the app show its own error rather than a sign-in loop
                }
            }
            if (!ok200) return Response.redirect(new URL('/signin.html', url).toString(), 302)
        }
        const res = await env.ASSETS.fetch(request)
        const h = new Headers(res.headers)
        h.set('x-robots-tag', 'noindex, nofollow')
        h.set('x-content-type-options', 'nosniff')
        h.set('referrer-policy', 'same-origin')
        h.set('x-frame-options', 'SAMEORIGIN')
        const out = new Response(res.body, { status: res.status, statusText: res.statusText, headers: h })
        if ((res.headers.get('content-type') || '').includes('text/html'))
            return new HTMLRewriter().on('meta[name="dhis2-base-url"]', { element: (el) => el.setAttribute('content', url.origin) }).transform(out)
        return out
    },
}
