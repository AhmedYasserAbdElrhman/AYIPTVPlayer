/**
 * WebOS Back Button Handler using History API
 *
 * WebOS TV automatically handles the back button by managing the browser's
 * history stack. When users press back, a `popstate` event is fired.
 * This handler manages navigation by tracking page transitions.
 */

import { mapRemoteEvent } from '../input/RemoteKeyMapper.js';
import { RemoteActions } from '../input/RemoteActions.js';

const NATIVE_FALLBACK_MS = 100;
const NATIVE_PAIR_MS = 400;

function nativeBack(event) {
    return event && event.key !== 'Escape' && mapRemoteEvent(event) === RemoteActions.BACK;
}

class WebOSBackHandler {
    constructor() {
        this._isInstalled = false;
        this._currentState = null;
        this._navigationId = null;
        this._sequence = 0;
        this._items = new Map();
        this._layers = [];
        this._backPending = null;
        this._pop = event => this._handleBackPressed(event.state);
        this._key = event => this._captureKey(event);
        this._pointer = () => this._clearPairing();
    }

    /**
     * Install the WebOS back button handler using History API
     */
    install() {
        if (this._isInstalled) return;

        this.resetNavigation();

        window.addEventListener('popstate', this._pop);
        window.addEventListener('keydown', this._key, true);
        window.addEventListener('mousedown', this._pointer, true);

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
        this._pushState(state);
    }

    /** Switch a peer tab without growing the route stack or retaining item references. */
    replacePageState(page) {
        const state = { page, navigationId: this._navigationId };
        history.replaceState(state, '', window.location.href);
        this._currentState = state;
    }

    /** Register a transient layer over the current page or fullscreen state. */
    pushLayer(onClose, dismissEditing) {
        const parent = history.state;
        const state = { ...parent, layerId: ++this._sequence };
        const layer = { parent, state, onClose, dismissEditing };
        this._pushState(state);
        this._layers.push(layer);
        return () => {
            const index = this._layers.indexOf(layer);
            if (index >= 0) this._layers.splice(index, 1);
        };
    }

    _pushState(state) {
        history.pushState(state, '', window.location.href);
        this._currentState = state;
    }

    watchPage(dismissEditing) {
        const editor = { state: history.state, dismissEditing };
        this._pageEditor = editor;
        return () => {
            if (this._pageEditor === editor) this._pageEditor = null;
        };
    }

    expectEditorBack(event) {
        if (nativeBack(event)) {
            this._editorKey = { state: history.state, expires: Date.now() + NATIVE_PAIR_MS };
        }
    }

    /**
     * A native Back key can be followed by popstate without a JS traversal.
     * Give that delivery a chance before falling back to history.back().
     */
    requestBack(event) {
        if (event?.repeat || this._backPending) return;
        // A programmatic close can follow pop-first Back while its native key is still in flight.
        this._clearPairing({ preservePopFirst: !event });
        const pending = this._backPending = { native: nativeBack(event), fallback: false };
        if (pending.native) {
            this._backTimer = setTimeout(() => {
                pending.fallback = true;
                history.back();
            }, NATIVE_FALLBACK_MS);
        } else history.back();
    }

    /** Remaining time before a new layer can open without disrupting native Back repair. */
    backRepairDelay() {
        const repair = this._latePop;
        if (!repair || !this._matchesState(this._currentState, repair.destination)) return 0;
        return Math.max(0, repair.expires - Date.now() + 1);
    }

    _captureKey(event) {
        if (nativeBack(event) && Date.now() <= this._unpairedPopUntil) {
            event.preventDefault();
            event.stopImmediatePropagation();
            if (!event.repeat) this._unpairedPopUntil = 0;
            return;
        }
        if (!event.repeat) this._clearPairing();
    }

    _clearPairing({ preservePopFirst = false } = {}) {
        if (!preservePopFirst) this._unpairedPopUntil = 0;
        this._latePop = null;
        this._editorKey = null;
    }

    _takeBackRequest() {
        clearTimeout(this._backTimer);
        const pending = this._backPending;
        this._backPending = null;
        return pending;
    }

    resetNavigation() {
        this._takeBackRequest();
        this._clearPairing();
        this._layers.length = 0;
        this._pageEditor = null;
        this._skippingLayer = false;
        this._currentState = null;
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
        const pending = this._takeBackRequest();
        const previous = this._currentState;
        const now = Date.now();
        if (this._latePop && now <= this._latePop.expires && !pending &&
            this._matchesState(previous, this._latePop.destination) &&
            !this._matchesState(state, this._latePop.origin)) {
            this._latePop = null;
            this._pushState(previous);
            return;
        }

        if (state?.layerId && state.navigationId === this._navigationId &&
            !this._layers.some(layer => this._matchesState(layer.state, state))) {
            // The dialog was disposed on Back. Forward should return to its live parent.
            this._skippingLayer = true;
            history.back();
            return;
        }
        if (this._skippingLayer) {
            this._skippingLayer = false;
            if (this._matchesState(previous, state)) return;
        }

        const top = this._layers[this._layers.length - 1];
        const editor = top || this._pageEditor;
        const managed = editor && this._matchesState(editor.state, previous);
        if (managed && !this._matchesState(previous, state)) {
            const keyDismissedEditor = this._editorKey && now <= this._editorKey.expires &&
                this._matchesState(this._editorKey.state, previous);
            this._editorKey = null;
            if (!pending && !keyDismissedEditor) this._unpairedPopUntil = now + NATIVE_PAIR_MS;
            const retained = keyDismissedEditor || editor.dismissEditing?.();
            if (pending?.fallback) {
                this._latePop = { origin: previous, destination: retained ? previous : state, expires: now + NATIVE_PAIR_MS };
            }
            if (retained) {
                this._pushState(previous);
                return;
            }
        }

        this._currentState = state;
        let closed;
        while (this._layers.length) {
            const layer = this._layers[this._layers.length - 1];
            if (this._matchesState(state, layer.state)) return;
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
        window.removeEventListener('popstate', this._pop);
        window.removeEventListener('keydown', this._key, true);
        window.removeEventListener('mousedown', this._pointer, true);
        this.resetNavigation();
        this._isInstalled = false;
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
