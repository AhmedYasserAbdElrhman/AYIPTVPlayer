import Settings from '../config/settings.js';
import { Router } from './router.js';
import { captureAccountGuard } from '../services/AccountScope.js';
import readCatalogue from './readCatalogue.js';
import { requestPolicy } from '../services/NetworkPreferences.js';

const CATALOGUE_ACTIONS = new Set(['get_live_streams', 'get_vod_streams', 'get_series']);

/**
 * Low-level HTTP client for Xtream Codes API.
 * Now uses Router for all URL construction.
 */
class XtreamClient {
    constructor() {
        this._abortControllers = new Map();
    }

    /**
     * Executes a request using a Router endpoint.
     * @param {Object} endpoint - Endpoint from Router.Endpoint
     * @param {Object} [options={}]
     * @param {string} [options.requestId] - Unique ID to allow aborting
     * @param {AbortSignal} [options.signal] - View lifetime
     * @param {boolean} [options.bypassHttpCache] - Require a fresh provider response
     * @returns {Promise<any>} Parsed JSON response
     */
    async execute(endpoint, options = {}) {
        const urlRequest = Router.request(endpoint, options.connection);
        const catalogue = CATALOGUE_ACTIONS.has(endpoint.action) && !endpoint.params.category_id;
        return this._performRequest(urlRequest, options, catalogue);
    }

    /**
     * Executes a raw URL request (for custom endpoints).
     * @param {URLRequest} urlRequest
     * @param {Object} [options={}]
     * @returns {Promise<any>}
     */
    async executeRequest(urlRequest, options = {}) {
        return this._performRequest(urlRequest, options);
    }

    /**
     * Core request execution with timeout, retries, and error handling.
     * @param {URLRequest} urlRequest
     * @param {Object} options
     * @returns {Promise<any>}
     * @private
     */
    async _performRequest(urlRequest, options = {}, catalogue = false) {
        const { requestId = Symbol(), current = captureAccountGuard(), signal } = options;
        if (signal?.aborted) throw new XtreamApiError('Request was aborted');
        const policy = options.connection ? Settings.api : requestPolicy(Settings.api);
        const invocation = {};
        this.abort(requestId);
        this._abortControllers.set(requestId, invocation);
        const ownsRequest = () => this._abortControllers.get(requestId) === invocation;
        const isCurrent = () => ownsRequest() && !signal?.aborted && current();
        const onAbort = () => { if (ownsRequest()) this.abort(requestId); };
        signal?.addEventListener('abort', onAbort, { once: true });
        try {
            return await this._attemptRequest(urlRequest, {
                catalogue, isCurrent, invocation, verifying: !!options.connection,
                bypassHttpCache: options.bypassHttpCache, policy,
            });
        } finally {
            signal?.removeEventListener('abort', onAbort);
            if (ownsRequest()) this._abortControllers.delete(requestId);
        }
    }

    async _attemptRequest(urlRequest, { catalogue, isCurrent, invocation, verifying, bypassHttpCache, policy }) {
        const { timeout, retryAttempts, retryDelay } = policy;

        let lastError = null;
        let ispBypassed = false;

        for (let attempt = 0; attempt <= retryAttempts; attempt++) {
            if (!isCurrent()) throw new XtreamApiError('Request was aborted');
            const controller = new AbortController();
            invocation.controller = controller;

            const timeoutId = setTimeout(() => controller.abort(), timeout);

            try {
                const fetchOptions = {
                    ...urlRequest.toFetchOptions(),
                    signal: controller.signal,
                    ...(bypassHttpCache && { cache: 'no-store' }),
                };

                const response = await fetch(urlRequest.url, fetchOptions);

                clearTimeout(timeoutId);
                if (!isCurrent() || controller.signal.aborted) throw new XtreamApiError('Request was aborted');

                if (!response.ok) {
                    throw new XtreamApiError(
                        `HTTP ${response.status}`, response.status
                    );
                }

                const contentType = response.headers.get('content-type') || '';
                if (contentType.includes('text/html')) {
                    const html = await response.text();
                    if (!isCurrent()) throw new XtreamApiError('Request was aborted');
                    const bypassInfo = this._extractIspBypassInfo(html);
                    if (bypassInfo && !ispBypassed) {
                        ispBypassed = true;
                        await this._showIspRedirectPage(html, response.url, controller.signal, isCurrent);
                        attempt--;
                        continue;
                    }
                    throw new XtreamApiError('Unexpected HTML response from server');
                }

                if (verifying && response.url && new URL(response.url).origin !== new URL(urlRequest.url).origin) {
                    throw new XtreamApiError('Invalid server response: provider changed', 400);
                }
                const data = catalogue ? await readCatalogue(response, controller.signal) : await response.json();
                if (!isCurrent()) throw new XtreamApiError('Request was aborted');
                return data;

            } catch (error) {
                clearTimeout(timeoutId);
                if (!isCurrent() || controller.signal.aborted || error?.name === 'AbortError') {
                    throw new XtreamApiError('Request timed out or was aborted');
                }

                lastError = error instanceof XtreamApiError
                    ? error
                    : new XtreamApiError('Network request failed');

                // Don't retry on client errors (4xx)
                if (lastError.statusCode >= 400 && lastError.statusCode < 500) {
                    throw lastError;
                }

                // Wait before retrying
                if (attempt < retryAttempts) {
                    await this._delay(retryDelay * (attempt + 1));
                }
            }
        }

        throw lastError;
    }

    /**
     * Extracts ISP bypass info from a redirect HTML page (e.g. Telecom Egypt).
     * @param {string} html
     * @returns {{ url: string, level: string|null }|null}
     * @private
     */
    _extractIspBypassInfo(html) {
        const urlMatch = html.match(/id=["']HBackEndUrl["'][^>]*value=["']([^"']+)["']/i)
            || html.match(/value=["']([^"']+)["'][^>]*id=["']HBackEndUrl["']/i);
        if (!urlMatch) return null;
        const levelMatch = html.match(/id=["']HLevel["'][^>]*value=["']([^"']+)["']/i)
            || html.match(/value=["']([^"']+)["'][^>]*id=["']HLevel["']/i);
        return { url: urlMatch[1], level: levelMatch ? levelMatch[1] : null };
    }

    /**
     * Renders the actual ISP redirect HTML page in a full-screen iframe.
     * Resolves once the iframe's removeRedirection() posts to the bypass
     * endpoint and the iframe signals completion via postMessage.
     * @param {string} html - Raw HTML received from the ISP
     * @param {string} baseUrl - Response URL for the original page resources
     * @param {AbortSignal} signal
     * @param {() => boolean} current
     * @returns {Promise<void>}
     * @private
     */
    _showIspRedirectPage(html, baseUrl, signal, current) {
        return new Promise((resolve, reject) => {
            // Inject <base> so all relative CSS/image/JS paths resolve correctly,
            // then patch removeRedirection() to signal us via postMessage.
            const base = baseUrl ? baseUrl.replace(/\/[^/]*$/, '/') : '';
            const patched = html
                .replace(/<head>/i, `<head><base href="${base}">`)
                .replace(
                /(<\/body>)/i,
                `<script>
                    (function() {
                        var _orig = window.removeRedirection;
                        if (typeof _orig === 'function') {
                            window.removeRedirection = function() {
                                _orig.apply(this, arguments);
                                setTimeout(function() {
                                    window.parent.postMessage('isp-bypass-done', '*');
                                }, 2000);
                            };
                        }
                    })();
                <\/script>$1`
            );

            const overlay = document.createElement('div');
            overlay.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#fff;';

            const iframe = document.createElement('iframe');
            iframe.style.cssText = 'width:100%;height:100%;border:none;';
            iframe.srcdoc = patched;

            overlay.appendChild(iframe);
            const cleanup = () => {
                window.removeEventListener('message', onMessage);
                signal.removeEventListener('abort', onAbort);
                overlay.remove();
            };
            const onAbort = () => {
                cleanup();
                reject(new XtreamApiError('Request was aborted'));
            };
            const onMessage = event => {
                if (event.source !== iframe.contentWindow || event.data !== 'isp-bypass-done') return;
                if (!current()) return onAbort();
                cleanup();
                resolve();
            };
            if (signal.aborted || !current()) return onAbort();
            window.addEventListener('message', onMessage);
            signal.addEventListener('abort', onAbort, { once: true });
            document.body.appendChild(overlay);
            console.warn('[XtreamClient] ISP quota redirect — showing TE page in iframe');
        });
    }

    /**
     * Aborts an in-flight request by its ID.
     * @param {string} requestId
     */
    abort(requestId) {
        const controller = this._abortControllers.get(requestId);
        if (controller) {
            controller.controller?.abort();
            this._abortControllers.delete(requestId);
        }
    }

    /**
     * Aborts all in-flight requests.
     */
    abortAll() {
        for (const controller of this._abortControllers.values()) {
            controller.controller?.abort();
        }
        this._abortControllers.clear();
    }

    /**
     * @param {number} ms
     * @returns {Promise<void>}
     * @private
     */
    _delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}

/**
 * Custom error class for Xtream API errors.
 */
class XtreamApiError extends Error {
    /**
     * @param {string} message
     * @param {number} statusCode
     */
    constructor(message, statusCode = 0) {
        super(message);
        this.name = 'XtreamApiError';
        this.statusCode = statusCode;
    }
}

export { XtreamClient, XtreamApiError };
export default new XtreamClient();