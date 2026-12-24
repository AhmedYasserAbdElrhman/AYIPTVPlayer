// The adapter reports current-load metadata and attests that select() changes
// output synchronously. IDs are stable within a logical item and stay in memory.
const kinds = ['audio', 'captions'];

export const captionDelays = Object.freeze(Array.from({ length: 41 }, (_, index) => (index - 20) * 250));

export function languageTag(value) {
    if (typeof value !== 'string' || !/^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,3}$/i.test(value)) return null;
    const tag = value.toLowerCase();
    return ['und', 'mul', 'zxx'].includes(tag.split('-')[0]) ? null : tag;
}

function baseLanguage(tag) {
    return tag?.split('-')[0];
}

function preferredTrack(options, language, flag, prefer) {
    if (!language) return undefined;
    const tagged = options.filter(option => !option.role && languageTag(option.language));
    const exact = tagged.filter(option => languageTag(option.language) === language);
    const matches = exact.length ? exact : tagged.filter(option =>
        baseLanguage(languageTag(option.language)) === baseLanguage(language));
    return matches.find(option => (option[flag] === true) === prefer) || matches[0];
}

function sourceDefault(state) {
    return state.options.find(option => option.role === 'default') ??
        state.options.find(option => option.id === state.defaultId);
}

function automaticAudio(state, preferences, uiLanguage) {
    const wanted = preferences['audio.language'];
    const source = sourceDefault(state);
    const defaultTrack = state.options.find(option => option.id === state.defaultId);
    const active = state.options.find(option => option.id === state.selected);
    const sourceLanguage = languageTag(defaultTrack?.language) ?? languageTag(source?.language) ?? languageTag(active?.language);
    const language = wanted === 'ui' ? uiLanguage : languageTag(wanted) ?? sourceLanguage;
    if ((wanted && wanted !== 'default') || preferences['audio.description'] === true) {
        const match = preferredTrack(state.options, language, 'description', preferences['audio.description'] === true);
        if (match) return match;
    }
    return source;
}

function automaticCaptions(state, preferences, uiLanguage, audioLanguage) {
    const mode = preferences['captions.mode'];
    const source = sourceDefault(state);
    const wanted = preferences['captions.language'];
    const language = wanted === 'ui' ? uiLanguage : languageTag(wanted) ?? uiLanguage;
    const forced = state.options.filter(option => !option.role && option.forced === true);
    const preferSdh = preferences['captions.sdh'] === true;
    const active = state.options.find(option => !option.role && option.id === state.selected);
    const unknownForced = option => state.forcedKnown !== true && typeof option.forced !== 'boolean';
    const preserveActive = active && (active.forced === true || unknownForced(active));
    const forcedTrack = preferredTrack(forced, language, 'sdh', preferSdh);
    const hasUnknown = state.options.some(option => !option.role && unknownForced(option));
    const off = state.options.find(option => option.role === 'off');
    const forcedOnly = preserveActive ? active : forcedTrack ??
        (active || (!hasUnknown && forced.length === 0) ? off : undefined);
    if (mode === 'off' || mode === 'forced') return forcedOnly;
    if (mode === 'different') {
        if (!audioLanguage) return undefined;
        if (baseLanguage(audioLanguage) === baseLanguage(language)) return forcedOnly;
    }
    const matching = state.options.filter(option => !option.role && option.forced !== true);
    const preferred = preferredTrack(matching, language, 'sdh', preferSdh);
    // A preferred caption must not replace known forced content with an
    // unrelated language. The adapter selects one track atomically.
    return preserveActive ? active : preferred ?? forcedTrack ?? source;
}

export class MediaTracks {
    constructor(adapter, current = () => true, changed = () => {}) {
        this.adapter = adapter?.verified === true && typeof adapter.read === 'function' && typeof adapter.select === 'function' ? adapter : null;
        this.current = current;
        this.changed = changed;
        this.choices = new Map();
        this.automatic = new Map();
        this.preferences = {};
        this.uiLanguage = 'en';
        this.delay = 0;
        try {
            this.unsubscribe = this.adapter?.subscribe?.(() => this.refresh());
        } catch {
            // Metadata events can still update the controls.
        }
    }

    _state(kind) {
        if (this.loading || !this.adapter || !kinds.includes(kind) || !this.current()) return null;
        try {
            const state = this.adapter.read(kind);
            if (!Array.isArray(state?.options)) return null;
            const seen = new Set();
            const options = state.options.filter(option => {
                if (typeof option?.id !== 'string' || !option.id || seen.has(option.id)) return false;
                seen.add(option.id);
                return true;
            });
            return { ...state, options };
        } catch {
            return null;
        }
    }

    options(kind) {
        const state = this._state(kind);
        return state?.options.length > 1 && state.switchable !== false ? state : null;
    }

    _select(kind, state, id) {
        if (state.selected === id) return true;
        this.selecting = true;
        try {
            return this.adapter.select(kind, id) === true;
        } catch {
            return false;
        } finally {
            this.selecting = false;
        }
    }

    select(kind, id) {
        const state = this.options(kind);
        if (!state?.options.some(option => option.id === id) || !this._select(kind, state, id)) return false;
        this.choices.set(kind, id);
        this.refresh();
        return true;
    }

    setPreferences(preferences, uiLanguage) {
        this.preferences = preferences ?? {};
        this.uiLanguage = languageTag(uiLanguage) ?? 'en';
        if (!this.loading) this.refresh();
    }

    beforeLoad(facts) {
        if (!this.adapter) return;
        this.loading = true;
        this.automatic.clear();
        this.retiring = true;
        try {
            this.adapter.beforeLoad?.(facts);
        } catch {
            // Leave the outgoing choices hidden until current metadata arrives.
        } finally {
            this.retiring = false;
        }
        this.changed();
    }

    refresh() {
        if (!this.adapter || !this.current() || this.selecting || this.retiring) return;
        this.loading = false;
        for (const kind of kinds) {
            const state = this._state(kind);
            if (!state || state.switchable === false) continue;
            const manual = this.choices.get(kind);
            if (manual && state.options.some(option => option.id === manual)) {
                this._select(kind, state, manual);
                continue;
            }
            const language = this.preferences['audio.language'];
            const mode = this.preferences['captions.mode'];
            const usePreference = kind === 'audio'
                ? (!!language && language !== 'default') || this.preferences['audio.description'] === true
                : !!mode && mode !== 'source';
            if (!usePreference) {
                if (!this.automatic.has(kind)) continue;
                const previous = this.automatic.get(kind);
                const wasOff = kind === 'captions' && (previous === null || previous === undefined);
                const off = wasOff && state.options.find(option => option.role === 'off');
                const source = off || sourceDefault(state) || state.options.find(option => option.id === previous);
                if (source && this._select(kind, state, source.id)) this.automatic.delete(kind);
                continue;
            }
            const audio = kind === 'captions' ? this._state('audio') : null;
            const target = kind === 'audio' ? automaticAudio(state, this.preferences, this.uiLanguage)
                : automaticCaptions(state, this.preferences, this.uiLanguage,
                    languageTag(audio?.options.find(option => option.id === audio.selected)?.language));
            if (target && target.id !== state.selected && this._select(kind, state, target.id)) {
                if (!this.automatic.has(kind)) this.automatic.set(kind, state.selected);
            }
        }
        this.changed();
    }

    _managedTrack() {
        if (this.adapter?.managedCues !== true || typeof this.adapter.readCues !== 'function') return null;
        const state = this._state('captions');
        return state?.options.find(option => !option.role && option.managed === true && option.id === state.selected);
    }

    get canDelay() {
        return !!this._managedTrack();
    }

    setDelay(value) {
        if (!this.canDelay || !captionDelays.includes(value)) return false;
        this.delay = value;
        this.changed();
        return true;
    }

    captionText(mediaTime) {
        const track = this._managedTrack();
        if (!track || !Number.isFinite(mediaTime)) return '';
        // Derive cue time from the media clock on every render, including seeks.
        const cueTime = mediaTime - this.delay / 1000;
        try {
            const cues = this.adapter.readCues(track.id, cueTime);
            if (!Array.isArray(cues)) return '';
            return cues.filter(cue => cue && Number.isFinite(cue.startTime) && Number.isFinite(cue.endTime) &&
                cue.startTime <= cueTime && cueTime < cue.endTime && typeof cue.text === 'string')
                .slice(0, 4).map(cue => cue.text.slice(0, 1000)).join('\n');
        } catch {
            return '';
        }
    }

    destroy() {
        const unsubscribe = this.unsubscribe;
        this.unsubscribe = undefined;
        this.adapter = null;
        try {
            unsubscribe?.();
        } catch {
            // Retired callbacks cannot change the item.
        }
        this.choices.clear();
        this.automatic.clear();
        this.delay = 0;
    }
}
