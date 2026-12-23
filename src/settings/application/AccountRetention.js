import { isRetentionOpen, retentionDeadline, sameOwner } from '../domain/retentionPolicy.js';

const unavailable = Object.freeze({ ok: false, error: 'retention-unavailable' });
const done = Object.freeze({ ok: true });

/** The port performs synchronous, verified storage mutations in one application document. */
export function createAccountRetention({ clock, port }) {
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

    function begin(session) {
        try {
            const logoutAt = clock();
            const deadline = retentionDeadline(logoutAt);
            const records = port.read();
            if (deadline === null || get(records, session) || records.some(record => record.state === 'signing-out')) {
                return unavailable;
            }
            const { ownerId, styleId, sourceId, activationId, generation } = session;
            port.write([...records, {
                ownerId, styleId, sourceId, activationId, generation, logoutAt, deadline, state: 'signing-out',
            }]);
            return Object.freeze({ ok: true, deadline });
        } catch { return unavailable; }
    }

    function recover() {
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
            const time = clock();
            if (retentionDeadline(time) === null) return unavailable;
            for (const record of records) {
                if (time < record.logoutAt) continue;
                if (record.state === 'retained' && time < record.deadline) continue;
                if (record.state !== 'deleting') {
                    records = records.map(item => item === record ? { ...item, state: 'deleting' } : item);
                    port.write(records);
                }
                if (!port.purge(record)) {
                    pendingPurge = true;
                    continue;
                }
                records = records.filter(item => item.ownerId !== record.ownerId);
                port.write(records);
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
                (!expected || (expected.activationId !== identity.activationId && isRetentionOpen(expected, clock())));
        } catch { /* The claim stays invalid. */ }

        function current() {
            if (!valid) return false;
            try {
                const records = port.read();
                const found = get(records, identity);
                return !records.some(record => record.state === 'signing-out') &&
                    JSON.stringify(found) === JSON.stringify(expected) && (!found || isRetentionOpen(found, clock()));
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
        return Object.freeze({ current, activate });
    }

    function donors(recipient) {
        try {
            const time = clock();
            const records = port.read();
            if (records.some(record => record.state === 'signing-out')) return [];
            return records.filter(record => record.ownerId !== recipient.ownerId && isRetentionOpen(record, time))
                .map(({ ownerId, styleId, sourceId, generation, activationId, deadline }) =>
                    Object.freeze({ ownerId, styleId, sourceId, generation, activationId, deadline }));
        } catch { return []; }
    }

    function nextDeadline() {
        try {
            const time = clock();
            if (retentionDeadline(time) === null) return null;
            const deadlines = port.read().filter(record => record.state === 'retained').map(record => record.deadline);
            return deadlines.length ? Math.min(...deadlines) : null;
        } catch { return null; }
    }

    return Object.freeze({ begin, recover, admit, isEligible, donors, nextDeadline });
}
