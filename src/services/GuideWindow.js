import EpgService from '../api/EpgService.js';
import EpgEntry from '../models/EpgEntry.js';
import { captureAccountGuard } from './AccountScope.js';
import { providerUnlocked } from './BrowsePolicy.js';
import { guideCorrection } from './GuidePolicy.js';
import { isMediaId } from './PlaybackReference.js';

export const GUIDE_SETTLE_MS = 200;
const ROW_LIMIT = 8;
const PROGRAM_LIMIT = 8;
const SHORT_REQUEST_LIMIT = 2;

function streamKey(id) {
    return isMediaId(id) && String(id).length <= 24 && Number(id) > 0 ? String(id) : null;
}

function programsFor(entries, offsetMinutes) {
    const offset = guideCorrection(offsetMinutes);
    const programs = [];
    const seen = new Set();
    for (const entry of entries) {
        const start = entry.startTimestamp.getTime() + offset;
        const end = entry.stopTimestamp.getTime() + offset;
        const slot = start + ':' + end;
        if (seen.has(slot)) continue;
        seen.add(slot);
        programs.push(Object.freeze({ title: entry.title, start, end }));
        if (programs.length === PROGRAM_LIMIT) break;
    }
    return Object.freeze(programs);
}

export default class GuideWindow {
    constructor({ current, allowChannel, verify, remaining, options, offsetMinutes, changed }) {
        Object.assign(this, { current, allowChannel, verify, remaining, options, offsetMinutes, changed });
        this.rows = new Map();
        this.accountCurrent = captureAccountGuard();
        this.queue = [];
        this.inFlight = 0;
    }

    update(channels) {
        if (!this.current() || !Array.isArray(channels)) return this.clear();
        const candidates = new Map();
        const seen = new Set();
        for (const channel of channels.slice(0, ROW_LIMIT)) {
            const id = streamKey(channel?.stream_id);
            if (!id) continue;
            if (seen.has(id)) candidates.delete(id);
            else if (this._allowed(channel)) candidates.set(id, channel);
            seen.add(id);
        }
        if (this.accountCurrent() && candidates.size === this.rows.size &&
            [...candidates].every(([id, channel]) => this.rows.get(id)?.channel === channel)) {
            return this.recheck();
        }

        this._reset();
        this.accountCurrent = captureAccountGuard();
        for (const [id, channel] of candidates) this.rows.set(id, { id, channel });
        if (this.rows.size) {
            this.settle = setTimeout(() => {
                for (const row of this.rows.values()) this._load(row, false);
            }, GUIDE_SETTLE_MS);
            this._watchExpiry();
        }
        this.changed();
    }

    get(id) {
        const row = this.rows.get(streamKey(id));
        return this._permitted(row) ? row : null;
    }

    refresh(id) {
        const row = this.get(id);
        if (row) return this._load(row, true);
    }

    clear() {
        const hadRows = this.rows.size > 0;
        this._reset();
        if (hadRows) this.changed();
    }

    recheck() {
        if (!this.current() || !this.accountCurrent()) return this.clear();
        let removed = false;
        for (const [id, row] of this.rows) {
            if (this._permitted(row)) continue;
            this.rows.delete(id);
            row.request?.abort();
            removed = true;
        }
        this._watchExpiry();
        if (removed) this.changed();
    }

    _reset() {
        clearTimeout(this.settle);
        clearTimeout(this.expiry);
        const rows = this.rows;
        this.rows = new Map();
        for (const row of rows.values()) row.request?.abort();
    }

    _watchExpiry() {
        clearTimeout(this.expiry);
        if (!this.remaining) return;
        let earliest = Infinity;
        for (const row of this.rows.values()) {
            const original = this.remaining(row.channel);
            const verified = row.verified && this.remaining(row.verified);
            if (original > 0) earliest = Math.min(earliest, original);
            if (verified > 0) earliest = Math.min(earliest, verified);
        }
        if (Number.isFinite(earliest)) this.expiry = setTimeout(() => this.recheck(), earliest);
    }

    _allowed(channel) {
        return providerUnlocked(channel) && this.allowChannel(channel);
    }

    _permitted(row) {
        return !!row && this.current() && this.accountCurrent() &&
            streamKey(row.channel.stream_id) === row.id && this._allowed(row.channel) &&
            (!row.verified || streamKey(row.verified.stream_id) === row.id && this._allowed(row.verified));
    }

    _load(row, force) {
        if (!this._permitted(row) || row.started && !force) return;
        row.started = true;
        row.request?.abort();
        row.short = null;
        row.listing = null;
        row.verified = null;
        const request = row.request = new AbortController();
        const { signal } = request;
        const active = () => this.rows.get(row.id) === row && row.request === request &&
            !signal.aborted && this._permitted(row);
        const loading = this.run(signal, async () => {
            if (!active()) return;
            const verified = this.verify ? await this.verify(row.channel, active, signal) : row.channel;
            if (!active() || streamKey(verified?.stream_id) !== row.id || !this._allowed(verified)) return;
            row.verified = verified;
            this._watchExpiry();
            const options = this.options(request, active, force);
            const { data, stale } = await EpgService.getShortEpg(verified.stream_id, PROGRAM_LIMIT, options);
            if (!active()) return;
            const entries = EpgEntry.fromApiResponse(data, options.providerZone);
            row.short = { entries, stale };
            row.listing = Object.freeze({ programs: programsFor(entries, this.offsetMinutes()), stale });
        });
        if (force) this.changed();
        return loading.finally(() => {
            if (this.rows.get(row.id) !== row || row.request !== request) return;
            row.request = null;
            if (!this._permitted(row)) this.recheck();
            else this.changed();
        });
    }

    /** A canceled in-flight operation holds its slot until the underlying promise settles. */
    run(signal, work) {
        if (signal.aborted) return Promise.resolve();
        return new Promise(resolve => {
            const task = { signal, work, resolve, cancel: () => {
                this.queue = this.queue.filter(queued => queued !== task);
                resolve();
            } };
            signal.addEventListener('abort', task.cancel, { once: true });
            this.queue.push(task);
            this._drain();
        });
    }

    _drain() {
        while (this.inFlight < SHORT_REQUEST_LIMIT && this.queue.length) {
            const task = this.queue.shift();
            task.signal.removeEventListener('abort', task.cancel);
            this.inFlight++;
            this._run(task);
        }
    }

    async _run(task) {
        try {
            task.resolve(await task.work());
        } catch {
            task.resolve();
        } finally {
            this.inFlight--;
            this._drain();
        }
    }
}
