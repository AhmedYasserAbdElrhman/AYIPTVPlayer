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
        this._layers = [];
        this._backPending = false;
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
        if (data.itemInfo) {
            state.entryId = ++this._sequence;
            if (this._items.size === 100) this._items.delete(this._items.keys().next().value);
            this._items.set(state.entryId, data.itemInfo);
        }
        history.pushState(state, '', window.location.href);
    }

    /** Register a transient layer over the current page or fullscreen state. */
    pushLayer(onClose, dismissEditing) {
        const parent = history.state;
        const state = { ...parent, layerId: ++this._sequence };
        const layer = { parent, state, onClose, dismissEditing };
        history.pushState(state, '', window.location.href);
        this._layers.push(layer);
        return () => {
            const index = this._layers.indexOf(layer);
            if (index >= 0) this._layers.splice(index, 1);
        };
    }

    /**
     * A native Back key can be followed by popstate without a JS traversal.
     * Give that delivery a chance before falling back to history.back().
     */
    requestBack(event) {
        if (event?.repeat || this._backPending) return;
        this._backPending = true;
        if (event && event.key !== 'Escape') {
            this._backTimer = setTimeout(() => history.back(), 100);
        } else history.back();
    }

    _clearBackRequest() {
        clearTimeout(this._backTimer);
        this._backPending = false;
    }

    resetNavigation() {
        this._clearBackRequest();
        this._layers.length = 0;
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
        this._clearBackRequest();
        let closed;
        while (this._layers.length) {
            const layer = this._layers[this._layers.length - 1];
            if (state?.layerId === layer.state.layerId) return;
            if (this._matchesState(layer.parent, state) && layer.dismissEditing?.()) {
                history.pushState(layer.state, '', window.location.href);
                return;
            }
            this._layers.pop();
            layer.onClose();
            closed = layer;
        }
        if (closed && this._matchesState(closed.parent, state)) return;
        const backEvent = new CustomEvent('webos:back', {
            bubbles: true,
            cancelable: false,
            detail: { state: this.resolveState(state) }
        });
        document.dispatchEvent(backEvent);
    }

    _matchesState(expected, actual) {
        return expected?.navigationId === actual?.navigationId && expected?.page === actual?.page &&
            expected?.fullscreen === actual?.fullscreen && expected?.entryId === actual?.entryId &&
            expected?.layerId === actual?.layerId;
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
