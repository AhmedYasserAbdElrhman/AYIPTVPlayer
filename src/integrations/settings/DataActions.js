import { clearPlaylistSecrets, playlistStorageKey } from './PlaylistStorage.js';
import { retentionDeadline } from '../../settings/index.js';
import { homeArtworkKey } from './HomeArtworkStorage.js';
export const familyStorageKey = ownerId => 'iptv_family_protection.' + ownerId;

export const ACCOUNT_DIRECTORY = 'iptv_account_directory';
export const RETENTION_MODE = 'iptv_account_retention_mode';
const JOURNAL = 'iptv_account_retention';
const isOpaque = id => typeof id === 'string' && /^[a-z0-9_-]{16,128}$/i.test(id);
const sameIdentity = (left, right) => ['ownerId', 'styleId', 'sourceId'].every(key => left?.[key] === right[key]);

function validRecords(records) {
    const owners = new Set();
    const styles = new Set();
    const sources = new Set();
    return Array.isArray(records) && records.every(record => {
        if (!record || Object.keys(record).length !== 8) return false;
        const { ownerId, styleId, sourceId, activationId, generation, logoutAt, deadline, state } = record;
        if (![ownerId, styleId, sourceId, activationId].every(isOpaque)
            || owners.has(ownerId) || styles.has(styleId) || sources.has(sourceId)
            || !Number.isSafeInteger(generation) || generation < 1
            || !['signing-out', 'retained', 'deleting', 'erasing'].includes(state)) return false;
        if (state === 'erasing' ? logoutAt !== null || deadline !== null
            : retentionDeadline(logoutAt) === null || deadline !== retentionDeadline(logoutAt)) return false;
        owners.add(ownerId);
        styles.add(styleId);
        sources.add(sourceId);
        return true;
    }) && records.filter(record => record.state === 'signing-out').length <= 1;
}

export function createDataActions({ storage, removeCredentials }) {
    function read() {
        const raw = storage.getItem(JOURNAL);
        if (raw === null) return [];
        const data = JSON.parse(raw);
        if (data?.version !== 1 || !validRecords(data.records)) throw new Error('Retention unavailable');
        return data.records;
    }

    function persist(key, value) {
        storage.setItem(key, value);
        if (storage.getItem(key) !== value) throw new Error('Retention write unverified');
    }

    function write(records) {
        if (!validRecords(records)) throw new Error('Invalid retention state');
        persist(JOURNAL, JSON.stringify({ version: 1, records }));
    }

    function remove(key) {
        if (storage.getItem(key) !== null) storage.removeItem(key);
        return storage.getItem(key) === null;
    }

    function clearTransient(record) {
        try { return remove('iptv_suspended_playback.' + record.ownerId) &&
            remove(homeArtworkKey(record.ownerId)) && clearPlaylistSecrets(storage, record); }
        catch { return false; }
    }

    function purge(record) {
        try {
            const raw = storage.getItem(ACCOUNT_DIRECTORY);
            const directory = raw === null ? { version: 1, owners: [] } : JSON.parse(raw);
            if (directory?.version !== 1 || !Array.isArray(directory.owners)) return false;
            const rows = directory.owners.filter(row => row?.identity?.ownerId === record.ownerId ||
                row?.identity?.styleId === record.styleId || row?.identity?.sourceId === record.sourceId);
            if (rows.length > 1 || (rows.length === 1 && !sameIdentity(rows[0].identity, record))) return false;

            const keys = [
                'iptv_account_data.' + record.ownerId,
                'iptv_account_upgrade.' + record.ownerId,
                'iptv_preferences.account.' + record.ownerId,
                'iptv_appearance.' + record.styleId,
                'iptv_suspended_playback.' + record.ownerId,
                familyStorageKey(record.ownerId),
                playlistStorageKey(record.ownerId),
                homeArtworkKey(record.ownerId),
            ];
            // An absent directory row proves completion only if its exact keys are already gone.
            if (!rows.length) return keys.every(key => storage.getItem(key) === null);
            for (const key of keys) {
                const value = storage.getItem(key);
                if (value === null) continue;
                // Installed settings and account data must still belong to the intended owner.
                if (key !== keys[1] && key !== keys[4] && key !== homeArtworkKey(record.ownerId)) {
                    const data = JSON.parse(value);
                    if (data?.version !== 1 || data.ownerId !== record.ownerId ||
                        ([keys[0], keys[5], keys[6]].includes(key) && data.sourceId !== record.sourceId) ||
                        (key === keys[3] && data.styleId !== record.styleId)) return false;
                }
            }
            if (record.state !== 'erasing' && !removeCredentials(record, { expired: true })) return false;
            if (!keys.every(remove)) return false;
            if (storage.getItem(ACCOUNT_DIRECTORY) !== raw) return false;
            persist(ACCOUNT_DIRECTORY, JSON.stringify({
                version: 1, owners: directory.owners.filter(row => row !== rows[0]),
            }));
            return true;
        } catch { return false; }
    }

    // The retained journal stays present after the last record is removed.
    const legacyAdmissionOpen = () => storage.getItem(JOURNAL) === null;
    return Object.freeze({ read, write, removeCredentials, clearTransient, purge, legacyAdmissionOpen });
}

/** Startup, foreground and timer callbacks share one bounded maintenance schedule. */
export function createRetentionMaintenance({
    retention, clock, refreshPreview, schedule = setTimeout, cancel = clearTimeout,
}) {
    let timer;
    let generation = 0;

    function run() {
        cancel(timer);
        const currentGeneration = ++generation;
        const result = retention.recover();
        refreshPreview();
        const deadline = retention.nextDeadline();
        const retry = !result.ok || result.pendingPurge;
        if (deadline === null && !retry) return;
        const remaining = deadline === null ? Infinity : Math.max(0, deadline - clock());
        const retryDelay = 60_000;
        const delay = retry && remaining === 0 ? retryDelay
            : Math.min(remaining, retry ? retryDelay : 2_147_483_647);
        timer = schedule(() => {
            if (generation === currentGeneration) run();
        }, delay);
    }

    return Object.freeze({ run });
}
