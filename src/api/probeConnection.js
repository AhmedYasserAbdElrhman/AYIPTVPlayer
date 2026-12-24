import { Endpoint, Router } from './router.js';
import { providerDenied } from './providerAccess.js';

async function probe(connection, signal, fetch) {
    try {
        const request = Router.request(Endpoint.serverInfo(), connection);
        const username = connection.credentials.username;
        const response = await fetch(request.url, {
            ...request.toFetchOptions(), cache: 'no-store', redirect: 'error', signal,
        });
        if (signal.aborted) return null;
        if (response.status === 401 || response.status === 403) return 'denied';
        if (!response.ok) return 'http';
        let data;
        try { data = await response.json(); }
        catch { return 'invalid-response'; }
        if (providerDenied(data)) return 'denied';
        const user = data?.user_info;
        if (!user || typeof user.username !== 'string') return 'invalid-response';
        return [1, '1', true].includes(user.auth) && user.username === username ? 'ok' : 'denied';
    } catch { return 'network'; }
}

/** A single explicit probe, with a deadline for the response and its body. */
export function createConnectionTester({
    fetch = (...args) => globalThis.fetch(...args),
    schedule = setTimeout, cancel = clearTimeout, clock = Date.now,
    elapsed = () => globalThis.performance?.now() ?? clock(),
} = {}) {
    let busy = false;
    return async ({ connection, current, signal, timeout }) => {
        if (busy || signal?.aborted || !current()) return null;
        busy = true;
        const controller = new AbortController();
        const start = elapsed();
        let stop;
        const interrupted = new Promise(resolve => { stop = resolve; });
        const onAbort = () => stop(null);
        signal?.addEventListener('abort', onAbort, { once: true });
        const timer = schedule(() => stop('timeout'), timeout);
        try {
            const code = await Promise.race([interrupted, probe(connection, controller.signal, fetch)]);
            return code && !signal?.aborted && current()
                ? Object.freeze({ code, durationMs: Math.max(0, Math.round(elapsed() - start)), observedAt: clock() })
                : null;
        } finally {
            cancel(timer);
            signal?.removeEventListener('abort', onAbort);
            controller.abort();
            busy = false;
        }
    };
}
