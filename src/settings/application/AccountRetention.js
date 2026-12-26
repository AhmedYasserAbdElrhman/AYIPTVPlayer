import { isRetentionOpen, retentionDeadline, sameOwner } from '../domain/retentionPolicy.js';

const unavailable = Object.freeze({ ok: false, error: 'retention-unavailable' });
const done = Object.freeze({ ok: true });

/** The port performs synchronous, verified storage mutations in one application document. */
export function createAccountRetention({ clock, port }) {
    const observedExpiry = new Set();
    const isOpen = (record, time) => !observedExpiry.has(record.activationId) && isRetentionOpen(record, time);

    function writeVerified(before, after) {
        try {
            port.write(after);
            return after;
        } catch {
            const readable = port.read();
            const actual = JSON.stringify(readable);
            if (actual === JSON.stringify(after)) return readable;
            if (actual === JSON.stringify(before)) return null;
            throw new Error('Unexpected retention state');
        }
    }
    function get(records, identity) {
        const found = records.find(record => record.ownerId === identity.ownerId);
        if (found && !sameOwner(found, identity)) throw new Error('Owner mismatch');
        return found;
    }

    function isEligible(identity) {
        try {
            const records = port.read();
            return !records.some(record => record.state === 'signing-out') && !get(records, identity);
        } catch { return false; }
    }

    function begin(session, expectedDeadlineMinute) {
        try {
            const logoutAt = clock();
            const deadline = retentionDeadline(logoutAt);
            const records = port.read();
            if (deadline === null ||
                (expectedDeadlineMinute !== undefined && Math.floor(deadline / 60_000) !== expectedDeadlineMinute) ||
                get(records, session) || records.some(record => record.state === 'signing-out')) {
                return unavailable;
            }
            const { ownerId, styleId, sourceId, activationId, generation } = session;
            port.write([...records, {
                ownerId, styleId, sourceId, activationId, generation, logoutAt, deadline, state: 'signing-out',
            }]);
            return Object.freeze({ ok: true, deadline });
        } catch { return unavailable; }
    }

    function beginErase(session) {
        try {
            const records = port.read();
            if (get(records, session) || records.some(record => record.state === 'signing-out')) return unavailable;
            const { ownerId, styleId, sourceId, activationId, generation } = session;
            const marked = writeVerified(records, [...records, {
                ownerId, styleId, sourceId, activationId, generation, logoutAt: null, deadline: null, state: 'erasing',
            }]);
            return marked ? done : unavailable;
        } catch { return unavailable; }
    }

    function hasPendingErase(ownerId) {
        try {
            return port.read().some(record => record.state === 'erasing' && (!ownerId || record.ownerId === ownerId));
        } catch { return null; }
    }

    function recover(onErased) {
        try {
            let records = port.read();
            let pendingPurge = false;
            for (const record of records) {
                if (record.state === 'signing-out') {
                    if (!port.removeCredentials(record) || !port.clearTransient(record)) return unavailable;
                    records = records.map(item => item === record ? { ...item, state: 'retained' } : item);
                    port.write(records);
                }
            }
            for (const record of records.filter(item => item.state === 'erasing')) {
                if (!port.removeCredentials(record)) return unavailable;
                if (!port.purge(record)) {
                    pendingPurge = true;
                    continue;
                }
                const cleared = writeVerified(records, records.filter(item => item.ownerId !== record.ownerId));
                if (cleared) {
                    records = cleared;
                    onErased?.(record);
                } else pendingPurge = true;
            }
            const time = clock();
            const retained = records.filter(item => item.state !== 'erasing');
            if (retentionDeadline(time) === null) return pendingPurge ? { ...unavailable, pendingPurge } : unavailable;
            for (const record of retained) {
                if (time < record.deadline) {
                    if (record.state === 'deleting' || observedExpiry.has(record.activationId)) pendingPurge = true;
                    continue;
                }
                observedExpiry.add(record.activationId);
                if (record.state !== 'deleting') {
                    const marked = writeVerified(records, records.map(item => item.ownerId === record.ownerId
                        ? { ...item, state: 'deleting' } : item));
                    if (!marked) {
                        pendingPurge = true;
                        continue;
                    }
                    records = marked;
                }
                if (!port.purge(record)) {
                    pendingPurge = true;
                    continue;
                }
                const cleared = writeVerified(records, records.filter(item => item.ownerId !== record.ownerId));
                if (cleared) {
                    records = cleared;
                    observedExpiry.delete(record.activationId);
                } else pendingPurge = true;
            }
            return pendingPurge ? Object.freeze({ ok: true, pendingPurge }) : done;
        } catch { return unavailable; }
    }

    function admit(identity) {
        let expected;
        let valid = false;
        try {
            const records = port.read();
            expected = get(records, identity);
            valid = !records.some(record => record.state === 'signing-out') &&
                (!expected || (expected.activationId !== identity.activationId && isOpen(expected, clock())));
        } catch { /* The claim stays invalid. */ }

        function current() {
            if (!valid) return false;
            try {
                const records = port.read();
                const found = get(records, identity);
                return !records.some(record => record.state === 'signing-out') &&
                    JSON.stringify(found) === JSON.stringify(expected) && (!found || isOpen(found, clock()));
            } catch { return false; }
        }

        function activate() {
            if (!current()) return false;
            valid = false;
            if (!expected) return true;
            try {
                port.write(port.read().filter(record => record.ownerId !== identity.ownerId));
                return true;
            } catch { return false; }
        }
        function expired() {
            const time = clock();
            return !!expected && expected.state !== 'erasing' && (observedExpiry.has(expected.activationId) ||
                (retentionDeadline(time) !== null && time >= expected.deadline));
        }
        return Object.freeze({ current, activate, expired, returning: !!expected && valid });
    }

    function canRestore(identity) {
        try {
            const time = clock();
            if (retentionDeadline(time) === null) return false;
            const records = port.read();
            if (records.some(record => record.state === 'signing-out')) return false;
            // Completion of the last purge does not reopen unbound legacy admission.
            if (identity == null) return records.length === 0 && port.legacyAdmissionOpen?.() !== false;
            const identifiers = [identity.ownerId, identity.styleId, identity.sourceId, identity.activationId];
            if (!identifiers.every(id => typeof id === 'string' && /^[a-z0-9_-]{16,128}$/i.test(id)) ||
                !Number.isSafeInteger(identity.generation) || identity.generation < 1) return false;
            const record = get(records, identity);
            return !record || (identity.activationId !== record.activationId && isOpen(record, time));
        } catch { return false; }
    }

    function donors(recipient) {
        try {
            const time = clock();
            const records = port.read();
            if (records.some(record => record.state === 'signing-out')) return [];
            return records.filter(record => record.ownerId !== recipient.ownerId && isOpen(record, time))
                .map(({ ownerId, styleId, sourceId, generation, activationId, deadline }) =>
                    Object.freeze({ ownerId, styleId, sourceId, generation, activationId, deadline }));
        } catch { return []; }
    }

    function nextDeadline() {
        try {
            const time = clock();
            if (retentionDeadline(time) === null) return null;
            const deadlines = port.read().filter(record => record.state === 'retained' &&
                !observedExpiry.has(record.activationId)).map(record => record.deadline);
            return deadlines.length ? Math.min(...deadlines) : null;
        } catch { return null; }
    }

    return Object.freeze({ begin, beginErase, hasPendingErase, recover, admit, canRestore, isEligible, donors, nextDeadline });
}
