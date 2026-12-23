// The source adapter must attest it can switch tracks and report the result.
// IDs are opaque, stable within one logical item, and never rendered or persisted.
const kinds = ['audio', 'captions'];

export class MediaTracks {
    constructor(adapter, current = () => true, changed = () => {}) {
        this.adapter = adapter?.verified === true && typeof adapter.read === 'function' && typeof adapter.select === 'function' ? adapter : null;
        this.current = current;
        this.changed = changed;
        this.choices = new Map();
        this.pending = new Set();
        this.unsubscribe = this.adapter?.subscribe?.(() => this.refresh());
    }

    options(kind) {
        if (this.loading || !kinds.includes(kind) || !this.current()) return null;
        const state = this.adapter?.read(kind);
        if (!state || state.switchable === false || !Array.isArray(state.options)) return null;
        const seen = new Set();
        const options = state.options.filter(option => {
            if (typeof option?.id !== 'string' || !option.id || seen.has(option.id)) return false;
            seen.add(option.id);
            return true;
        });
        return options.length > 1 ? { options, selected: state.selected } : null;
    }

    select(kind, id) {
        const state = this.options(kind);
        if (!state?.options.some(option => option.id === id)) return false;
        this.pending.delete(kind);
        if (state.selected !== id && this.adapter.select(kind, id) !== true) return false;
        this.choices.set(kind, id);
        this.changed();
        return true;
    }

    beforeLoad() {
        if (!this.adapter) return;
        this.loading = true;
        this.pending = new Set(this.choices.keys());
        this.changed();
    }

    refresh() {
        if (!this.adapter || !this.current()) return;
        this.loading = false;
        for (const kind of [...this.pending]) {
            const id = this.choices.get(kind);
            const state = this.options(kind);
            if (!state?.options.some(option => option.id === id)) continue;
            this.pending.delete(kind);
            if (state.selected !== id && this.adapter.select(kind, id) !== true) this.pending.add(kind);
        }
        this.changed();
    }

    destroy() {
        this.unsubscribe?.();
        this.adapter = null;
        this.pending.clear();
        this.choices.clear();
    }
}
