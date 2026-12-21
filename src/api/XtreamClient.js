import Settings from '../config/settings.js';
import { Router } from './Router.js';
import readCatalogue from './readCatalogue.js';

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
     * @returns {Promise<any>} Parsed JSON response
     */
    async execute(endpoint, options = {}) {
        const urlRequest = Router.request(endpoint);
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
        const { timeout, retryAttempts, retryDelay } = Settings.api;
        const { requestId } = options;

        let lastError = null;
        let ispBypassed = false;

        for (let attempt = 0; attempt <= retryAttempts; attempt++) {
            const controller = new AbortController();

            if (requestId) {
                this.abort(requestId);
                this._abortControllers.set(requestId, controller);
            }

            const timeoutId = setTimeout(() => controller.abort(), timeout);

            try {
                const fetchOptions = {
                    ...urlRequest.toFetchOptions(),
                    signal: controller.signal,
                };

                const response = await fetch(urlRequest.url, fetchOptions);

                clearTimeout(timeoutId);
                this._abortControllers.delete(requestId);

                if (!response.ok) {
                    throw new XtreamApiError(
                        `HTTP ${response.status}: ${response.statusText}`,
                        response.status,
                        urlRequest.url
                    );
                }

                const contentType = response.headers.get('content-type') || '';
                if (contentType.includes('text/html')) {
                    const html = await response.text();
                    const bypassInfo = this._extractIspBypassInfo(html);
                    if (bypassInfo && !ispBypassed) {
                        ispBypassed = true;
                        await this._showIspRedirectPage(html, response.url);
                        attempt--;
                        continue;
                    }
                    throw new XtreamApiError('Unexpected HTML response from server', 0, urlRequest.url);
                }

                if (catalogue) return await readCatalogue(response);
                return await response.json();

            } catch (error) {
                clearTimeout(timeoutId);
                this._abortControllers.delete(requestId);

                if (error.name === 'AbortError') {
                    throw new XtreamApiError('Request timed out or was aborted', 0, urlRequest.url);
                }

                lastError = error instanceof XtreamApiError
                    ? error
                    : new XtreamApiError(error.message, 0, urlRequest.url);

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
     * @returns {Promise<void>}
     * @private
     */
    _showIspRedirectPage(html, baseUrl) {
        return new Promise((resolve) => {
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
            document.body.appendChild(overlay);

            const onMessage = (e) => {
                if (e.data === 'isp-bypass-done') {
                    window.removeEventListener('message', onMessage);
                    overlay.remove();
                    resolve();
                }
            };
            window.addEventListener('message', onMessage);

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
            controller.abort();
            this._abortControllers.delete(requestId);
        }
    }

    /**
     * Aborts all in-flight requests.
     */
    abortAll() {
        for (const controller of this._abortControllers.values()) {
            controller.abort();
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
     * @param {string} url
     */
    constructor(message, statusCode = 0, url = '') {
        super(message);
        this.name = 'XtreamApiError';
        this.statusCode = statusCode;
        this.url = url;
    }
}

export { XtreamClient, XtreamApiError };
export default new XtreamClient();