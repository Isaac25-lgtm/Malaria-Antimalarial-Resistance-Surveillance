declare module '*/deploy/cloudflare/worker.js' {
    const worker: { fetch: (request: Request, env: any) => Promise<Response> }
    export function projectEvents(page: unknown, params: URLSearchParams, showAll?: boolean): any
    export default worker
}
