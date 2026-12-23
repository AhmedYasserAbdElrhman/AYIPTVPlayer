/**
 * WebOS Back Button Handler using History API
 *
 * WebOS TV automatically handles the back button by managing the browser's
 * history stack. When users press back, a `popstate` event is fired.
 * This handler manages navigation by tracking page transitions.
 */

class WebOSBackHandler {
    constructor() {
        this._isInstalled = false;
        this._currentPage = null;
        this._navigationId = null;
        this._sequence = 0;
        this._items = new Map();
    }

    /**
     * Install the WebOS back button handler using History API
     */
    install() {
        if (this._isInstalled) return;

        this.resetNavigation();

        // Listen for popstate events (fired when user presses back)
        window.addEventListener('popstate', (event) => {
            this._handleBackPressed(event.state);
        });

        this._isInstalled = true;
        console.log('[WebOSBackHandler] History API listener installed');
    }

    /**
     * Register a page transition in the history stack
     * Call this when navigating to a new page
     */
    pushPageState(page, data = {}) {
        const state = { page, navigationId: this._navigationId };
        if (data.fullscreen === true) state.fullscreen = true;
        if (data.settings === true) state.settings = true;
        if (data.itemInfo) {
            state.entryId = ++this._sequence;
            if (this._items.size === 100) this._items.delete(this._items.keys().next().value);
            this._items.set(state.entryId, data.itemInfo);
        }
        history.pushState(state, '', window.location.href);
    }

    resetNavigation() {
        this._navigationId = String(Date.now()) + ':' + String(Math.random());
        this._sequence = 0;
        this._items.clear();
    }

    resolveState(state) {
        if (!state || state.navigationId !== this._navigationId) return null;
        const itemInfo = this._items.get(state.entryId);
        return itemInfo ? { ...state, itemInfo } : state;
    }

    setDetailsFocus(detailsFocus) {
        const state = this.resolveState(globalThis.history?.state);
        if (state?.itemInfo) this._items.set(state.entryId, { ...state.itemInfo, detailsFocus });
    }

    /**
     * Handle back button press
     */
    _handleBackPressed(state) {
        const backEvent = new CustomEvent('webos:back', {
            bubbles: true,
            cancelable: false,
            detail: { state: this.resolveState(state) }
        });
        document.dispatchEvent(backEvent);
    }

    /**
     * Uninstall the handler
     */
    uninstall() {
        if (!this._isInstalled) return;
        this._isInstalled = false;
        console.log('[WebOSBackHandler] Uninstalled');
    }

    /**
     * Trigger app exit
     */
    exitApp() {
        if (window.webOS && window.webOS.platformBack) {
            console.log('[WebOSBackHandler] Exiting app via webOS.platformBack');
            window.webOS.platformBack();
        } else {
            console.warn('[WebOSBackHandler] webOS.platformBack not available');
        }
    }
}

export default new WebOSBackHandler();
