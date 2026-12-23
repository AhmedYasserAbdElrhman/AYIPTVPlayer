import { translate } from '../../i18n/translate.js';
import { documentLanguage } from '../../i18n/formatters.js';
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
        this._language = documentLanguage();
        this._el.lang = this._language;
        this._el.dir = this._language === 'ar' ? 'rtl' : 'ltr';
        await TemplateEngine.load('pages/splash/splash.html', this._el);
        this._statusEl = this._el.querySelector('.splash__status');
    }

    destroy() {
        this._restoreAttempt?.abort();
        if (this._el) this._el.remove();
        this._el = null;
        this._statusEl = null;
    }

    // ─── Public API ─────────────────────────────────────────────

    setStatus(text) {
        if (this._statusEl) this._statusEl.textContent = text;
    }

    dismiss() {
        this._restoreAttempt?.abort();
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
        this._restoreAttempt?.abort();
        const attempt = this._restoreAttempt = new AbortController();
        try {
            if (!XtreamAuth.prepareAccountAccess()) return null;
            await Settings.init(session => XtreamAuth.mayLoadSavedAccount(session));
            if (attempt.signal.aborted || !this._hasSavedCredentials()) return null;

            this.setStatus(translate('authenticating', {}, this._language));
            const session = await XtreamAuth.restoreSession(attempt.signal);
            return attempt.signal.aborted ? null : session;
        } finally {
            if (this._restoreAttempt === attempt) this._restoreAttempt = null;
        }
    }

    // ─── Private ────────────────────────────────────────────────

    _hasSavedCredentials() {
        const { host, port } = Settings.server;
        const { username, password } = Settings.credentials;
        return !!(host && port && username && password);
    }
}

export default SplashPage;
