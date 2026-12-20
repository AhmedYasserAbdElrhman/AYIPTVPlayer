import TemplateEngine from '../../utils/templateEngine.js';
import XtreamAuth from '../../api/XtreamAuth.js';
import Settings from '../../config/settings.js';

/**
 * SplashPage — app entry point.
 *
 * Owns the startup sequence: renders the splash UI, checks for saved
 * credentials, authenticates, then reports back to App
 * via run()'s return value so App can route to Home or Login.
 */
class SplashPage {
    static PAGE_ID = 'splash';

    constructor() {
        this._el = null;
        this._statusEl = null;
    }

    // ─── Lifecycle ──────────────────────────────────────────────

    async mount() {
        this._el = document.getElementById('splash');
        if (!this._el) return;
        await TemplateEngine.load('pages/splash/splash.html', this._el);
        this._statusEl = this._el.querySelector('.splash__status');
    }

    destroy() {
        if (this._el) this._el.remove();
        this._el = null;
        this._statusEl = null;
    }

    // ─── Public API ─────────────────────────────────────────────

    setStatus(text) {
        if (this._statusEl) this._statusEl.textContent = text;
    }

    dismiss() {
        return new Promise(resolve => {
            if (!this._el) {
                resolve();
                return;
            }
            this._el.classList.add('splash--hidden');
            setTimeout(() => {
                this._el?.remove();
                this._el = null;
                this._statusEl = null;
                resolve();
            }, 700);
        });
    }

    /**
     * Runs the full startup sequence.
     * @returns {Promise<AuthResponse|null>} Authenticated session, or null if
     *   credentials are missing / authentication failed.
     */
    async run() {
        await Settings.init();
        if (!this._hasSavedCredentials()) return null;

        this.setStatus('Authenticating…');
        return XtreamAuth.restoreSession();
    }

    // ─── Private ────────────────────────────────────────────────

    _hasSavedCredentials() {
        const { host, port } = Settings.server;
        const { username, password } = Settings.credentials;
        return !!(host && port && username && password);
    }
}

export default SplashPage;
