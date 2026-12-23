import { transferableAppearance } from '../domain/appearancePolicy.js';

const failure = error => Object.freeze({ ok: false, error });

/** Preview values are for neutral sample rendering. Only the guarded recipient writer can persist them. */
export function createAppearanceLibrary({
    catalog, supports, isCurrent, sources, readSource, readRecipient, replaceRecipient,
}) {
    let cards = new Map();
    let selected = null;
    let undoCopy = null;
    let busy = false;
    let nextId = 0;
    const listeners = new Set();

    function sourceRecord(source) {
        const eligible = () => isCurrent() && sources().some(entry =>
            entry.ownerId === source.ownerId && entry.styleId === source.styleId &&
            entry.activationId === source.activationId && entry.deadline === source.deadline);
        if (!eligible()) return null;
        const record = readSource(source);
        if (!record.ok || !eligible()) return null;
        const values = transferableAppearance(catalog, supports, record.values);
        return Object.keys(values).length ? { values, revision: record.revision } : null;
    }

    function list() {
        cards = new Map();
        if (!isCurrent()) return Object.freeze([]);
        for (const source of sources()) {
            if (sourceRecord(source)) cards.set(++nextId, source);
        }
        return Object.freeze(Array.from(cards.keys(), (id, index) => Object.freeze({ id, label: 'Style ' + (index + 1) })));
    }

    function cancel() {
        if (!selected) return;
        selected = null;
        for (const listener of listeners) {
            try { listener(); } catch { /* Sample views cannot affect ownership. */ }
        }
    }

    function onPreviewClosed(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
    }

    function preview(id) {
        if (busy) return failure('busy');
        cancel();
        const source = cards.get(id);
        const record = source && sourceRecord(source);
        if (!record) return failure('source-unavailable');
        selected = { source, revision: record.revision, values: record.values };
        return Object.freeze({ ok: true, values: record.values });
    }

    function currentPreview() {
        if (selected && sourceRecord(selected.source)?.revision !== selected.revision) cancel();
        return selected?.values ?? null;
    }

    async function copy() {
        if (busy) return failure('busy');
        if (!currentPreview()) return failure('source-unavailable');
        const preview = selected;
        const before = readRecipient();
        if (!before) {
            cancel();
            return failure('recipient-unavailable');
        }
        busy = true;
        try {
            const guard = () => selected === preview && !!currentPreview();
            const result = await replaceRecipient(before.revision, { ...before.values, ...preview.values }, guard);
            if (!result.ok) return result;
            const { undo, ...outcome } = result;
            undoCopy = { undo, revision: result.revision };
            return Object.freeze(outcome);
        } catch { return failure('copy-failed'); }
        finally { cancel(); busy = false; }
    }

    function canUndo() {
        return !!undoCopy && isCurrent() && readRecipient()?.revision === undoCopy.revision;
    }

    async function undo() {
        if (busy) return failure('busy');
        if (!undoCopy || !isCurrent()) return failure('undo-unavailable');
        busy = true;
        try {
            const result = await undoCopy.undo();
            if (result.ok) undoCopy = null;
            return result;
        } catch { return failure('undo-failed'); }
        finally { busy = false; }
    }

    function dispose() {
        cancel();
        cards.clear();
        undoCopy = null;
        listeners.clear();
    }

    return Object.freeze({ list, preview, currentPreview, onPreviewClosed, cancel, copy, canUndo, undo, dispose });
}
