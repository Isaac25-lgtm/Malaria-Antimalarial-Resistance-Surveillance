// Exercise the standalone bundle. Every browser request is fulfilled locally or aborted.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import { chromium } from 'playwright-core'

const origin = 'http://127.0.0.1:8787'
const assets = resolve('build/app')
const facility = { id: 'F0000000001', name: 'Synthetic facility', displayName: 'Synthetic facility', level: 6, path: '/F0000000001' }
const grid = (names, rows = []) => ({ headers: names.map(name => ({ name })), rows })
const browser = await chromium.launch({ channel: 'chrome' })
try {
    const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'America/Los_Angeles' })
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    const errors = []
    const signIns = []
    const signOutRequests = []
    page.on('pageerror', error => errors.push(error.message))
    await page.clock.setFixedTime(new Date('2026-07-31T21:05:00Z'))
    await context.route('**/*', async route => {
        const url = new URL(route.request().url())
        if (url.origin !== origin) return route.abort()
        const method = route.request().method()
        const cookie = (await route.request().allHeaders()).cookie || ''
        if (url.pathname === '/hmis/logout' || url.pathname === '/dhis-web-commons-security/logout.action') {
            const hmis = url.pathname === '/hmis/logout'
            signOutRequests.push({ path: url.pathname, cookie })
            return route.fulfill({ status: 200, headers: {
                'content-type': 'text/html',
                'set-cookie': hmis ? 'MARS_HMIS=; Path=/hmis; Max-Age=0' : 'JSESSIONID=; Path=/; Max-Age=0',
            }, body: 'Signed out' })
        }
        if (method === 'POST' && ['/hmis/api/auth/login', '/api/auth/login'].includes(url.pathname)) {
            const body = route.request().postDataJSON()
            signIns.push([url.pathname, body.password])
            const success = body.twoFactorCode === '123456'
            return route.fulfill({ status: success ? 200 : 401, json: { loginStatus: success ? 'SUCCESS' : 'TWO_FACTOR_REQUIRED' } })
        }
        if (method !== 'GET') return route.abort()
        if (url.pathname === '/signin.html') return route.fulfill({ contentType: 'text/html', body: await readFile(resolve('deploy/cloudflare/signin.html'), 'utf8') })
        if (url.pathname === '/hmis/api/me') return route.fulfill({ status: cookie.includes('MARS_HMIS=hmis-a') ? 200 : 401, json: {} })
        const path = url.pathname.replace(/^\/api\/\d+\//, '/api/')
        if (path === '/') {
            const html = (await readFile(resolve(assets, 'index.html'), 'utf8')).replace(/(<meta name="dhis2-base-url" content=")[^"]*/, '$1' + origin)
            return route.fulfill({ contentType: 'text/html', body: html })
        }
        if (path === '/mars/config') return route.fulfill({ json: { identified: false } })
        if (path === '/api/me') return route.fulfill({ json: { id: 'A0000000001', username: cookie.includes('JSESSIONID=registers-b') ? 'account-b' : 'smoke', name: 'Smoke', displayName: 'Smoke',
            authorities: [], settings: { keyUiLocale: 'en' }, organisationUnits: [], dataViewOrganisationUnits: [facility] } })
        if (path === '/api/system/info') return route.fulfill({ json: { version: '2.43.3', contextPath: '' } })
        if (path === '/api/userSettings') return route.fulfill({ json: { keyUiLocale: 'en' } })
        if (path === '/api/organisationUnits') return route.fulfill({ json: { organisationUnits: [facility] } })
        if (path.startsWith('/api/analytics/events/aggregate/')) {
            const filters = url.searchParams.getAll('filter').flatMap(f => f.split(','))
            const rdt = filters.some(f => f.endsWith(':EQ:Malaria Test RDT'))
            const positive = filters.length === 1 || filters.some(f => f.endsWith(':EQ:Positive'))
            return route.fulfill({ json: grid(['ou', 'pe', 'value'], !filters.length || (rdt && positive) ? [[facility.id, '202607', '2']] : []) })
        }
        if (path === '/api/analytics') return route.fulfill({ json: grid(['dx', 'ou', 'pe', 'value']) })
        if (path.includes('menu/getModules')) return route.fulfill({ json: { modules: [] } })
        if (path.startsWith('/api/')) return route.fulfill({ json: {} })
        const file = resolve(assets, '.' + path)
        if (!file.startsWith(assets + sep)) return route.abort()
        try { return await route.fulfill({ path: file }) }
        catch { return route.fulfill({ status: 404 }) }
    })
    await page.goto(origin)
    await page.locator('.pagehead h2').filter({ hasText: 'Synthetic facility' }).waitFor()
    assert.match(await page.locator('.kpi').filter({ hasText: 'Malaria tests positive' }).first().innerText(), /\b2\b/)
    await page.keyboard.press('Escape')
    const definition = page.locator('.kpi').filter({ hasText: 'Malaria tests positive' }).first().getByRole('button')
    await definition.focus()
    // plain explanation and source only (owner, 15 Dec 2026): no calculation line
    const tooltip = page.getByRole('tooltip').filter({ hasText: 'not counted as negative' })
    await tooltip.waitFor()
    assert.doesNotMatch(await tooltip.innerText(), /How it is calculated|÷/)
    assert.match(await tooltip.innerText(), /Source:/)
    await page.keyboard.press('Escape')
    await page.getByRole('tooltip').waitFor({ state: 'hidden' })
    await page.locator('.ask-fab').click()
    const input = page.getByRole('textbox', { name: 'Your question' })
    await input.fill('Positivity in June 2026')
    await input.press('Enter')
    await page.locator('.ask-m.bot').filter({ hasText: 'no data for' }).waitFor()
    await input.fill('Open testing last month')
    await input.press('Enter')
    await page.locator('.pagehead h2').filter({ hasText: /testing.*Jul 2026/i }).waitFor()
    assert.doesNotMatch(await page.locator('.pagehead h2').innerText(), /all data/)
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await page.locator('#nav a[href="#/dq"]').click()
    await page.getByText('General visits come from analytics', { exact: false }).waitFor()
    const cookieA = { domain: '127.0.0.1', httpOnly: true }
    await context.addCookies([
        { ...cookieA, path: '/', name: 'JSESSIONID', value: 'registers-a' },
        { ...cookieA, path: '/hmis', name: 'MARS_HMIS', value: 'hmis-a' },
    ])
    const peer = await context.newPage()
    await peer.goto(origin)
    await peer.locator('.pagehead h2').first().waitFor()
    assert.equal(await page.evaluate(async () => (await fetch('/hmis/api/me')).status), 200)
    await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('synthetic storage failure') } })
    await page.getByRole('link', { name: 'Sign out' }).click()
    await page.getByText('Signed out', { exact: true }).waitFor()
    await peer.getByText(/signed out in another tab/i).waitFor()
    assert.equal(signOutRequests.length, 2)
    assert.equal(signOutRequests[0].path, '/hmis/logout')
    assert.match(signOutRequests[0].cookie, /MARS_HMIS=hmis-a/)
    assert.equal(signOutRequests[1].path, '/dhis-web-commons-security/logout.action')
    assert.doesNotMatch(signOutRequests[1].cookie, /MARS_HMIS/)
    assert.ok(!(await context.cookies()).some(c => ['JSESSIONID', 'MARS_HMIS'].includes(c.name)))
    await context.addCookies([{ ...cookieA, path: '/', name: 'JSESSIONID', value: 'registers-b' }])
    assert.equal(await page.evaluate(async () => (await (await fetch('/api/me')).json()).username), 'account-b')
    assert.equal(await page.evaluate(async () => (await fetch('/hmis/api/me')).status), 401)
    await peer.close()
    await page.goto(origin + '/signin.html')
    await page.getByRole('heading', { name: 'Sign in to eHMIS' }).waitFor()
    await page.getByLabel('Username').fill('synthetic')
    await page.getByLabel('Password', { exact: true }).fill('synthetic-hmis')
    await page.locator('#go').click()
    await page.getByLabel('Two-factor code').fill('123456')
    await page.locator('#go').click()
    await page.getByRole('heading', { name: 'Sign in to eRegisters' }).waitFor()
    assert.equal(await page.getByLabel('Password', { exact: true }).inputValue(), '')
    await page.getByLabel('Password', { exact: true }).fill('synthetic-registers')
    await page.locator('#go').click()
    await page.getByLabel('Two-factor code').waitFor()
    assert.deepEqual(signIns, [
        ['/hmis/api/auth/login', 'synthetic-hmis'],
        ['/hmis/api/auth/login', 'synthetic-hmis'],
        ['/api/auth/login', 'synthetic-registers'],
    ])
    assert.deepEqual(errors, [])
    console.log('Synthetic browser passed summary counts, keyboard definitions, period navigation, two-account sign-out and separate sign-in challenges.')
} finally {
    await browser.close()
}
