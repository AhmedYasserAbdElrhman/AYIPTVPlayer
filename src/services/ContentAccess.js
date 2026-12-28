import { familyStorageKey } from '../integrations/settings/DataActions.js';

const PIN = /^[0-9]{4}$/;
const CODE = /^[A-F0-9]{32}$/;
const ID = /^[a-z0-9_-]{1,128}$/i;
const TYPES = ['live', 'movie', 'series'];
const LOCK = /^(?:[a-z0-9_-]{1,128}\/)?(live|movie|series)\/(item|category)\/[a-z0-9_-]{1,128}$/i;
const ATTEMPT_LIMIT = 5;
const RETRY_DELAY = 5 * 60_000;
export const FAMILY_GRANT_MS = 15 * 60_000;

const validId = value => typeof value === 'string' && ID.test(value);
const timeValid = value => Number.isSafeInteger(value) && value >= 0;
const keyFor = ({ type, id, category }) => type + '/' + (category ? 'category' : 'item') + '/' + id;
const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
const unhex = value => Uint8Array.from(value.match(/../g), pair => Number.parseInt(pair, 16));
const failure = code => ({ ok: false, code });
const success = () => ({ ok: true });

function validRecord(record, binding) {
    return record?.version === 1 && record.ownerId === binding.ownerId && record.sourceId === binding.sourceId &&
        typeof record.verifier === 'string' && record.verifier.length > 0 && record.verifier.length <= 2048 &&
        Array.isArray(record.locks) && record.locks.every(lock => typeof lock === 'string' && LOCK.test(lock)) &&
        new Set(record.locks).size === record.locks.length &&
        timeValid(record.failures) && record.failures < ATTEMPT_LIMIT &&
        timeValid(record.blockedUntil) && timeValid(record.lastAttempt);
}

function equalHash(left, right) {
    let difference = 0;
    for (let index = 0; index < left.length; index++) {
        difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
    }
    return difference === 0;
}

/** Storage is owner-bound. Every target also carries the independently verified source ID. */
export function createContentAccess({ binding, sourceId = binding.sourceId, storage, protect, unprotect, crypto,
    current, clock = Date.now }) {
    const { ownerId } = binding;
    const prefix = sourceId === binding.sourceId ? '' : sourceId + '/';
    const storageLock = target => prefix + keyFor(target);
    const ownKeys = locks => [...locks].filter(key => prefix ? key.startsWith(prefix) : key.split('/').length === 3)
        .map(key => key.slice(prefix.length));
    const storageKey = familyStorageKey(ownerId);
    let snapshot;
    let grant;
    let epoch = 0;
    let pending = false;
    const listeners = new Set();

    function read() {
        if (!current()) throw new Error('Family owner unavailable');
        const raw = storage.getItem(storageKey);
        if (snapshot?.raw === raw) return snapshot;
        const data = raw === null ? null : JSON.parse(raw);
        if (raw !== null && !validRecord(data, binding)) throw new Error('Family record unavailable');
        const locks = new Set(data?.locks);
        const relevant = ownKeys(locks);
        const lockTypes = new Set(relevant.map(key => key.split('/')[0]));
        const groupTypes = new Set(relevant.filter(key => key.includes('/category/')).map(key => key.split('/')[0]));
        if (snapshot && (snapshot.data?.verifier !== data?.verifier ||
            snapshot.locks.size !== locks.size || [...snapshot.locks].some(lock => !locks.has(lock)))) revoke();
        return snapshot = { raw, data, locks, groupTypes, lockTypes };
    }

    function status() {
        try {
            const { data } = read();
            return { enabled: !!data, available: true, blockedUntil: data?.blockedUntil ?? 0 };
        } catch {
            return { enabled: true, available: false, blockedUntil: 0 };
        }
    }

    function targetValid(target) {
        return target?.sourceId === sourceId && TYPES.includes(target.type) && validId(target.id);
    }

    function reason(target, { data, locks, groupTypes }) {
        if (!targetValid(target)) return 'unavailable';
        if (!data) return null;
        if (locks.has(storageLock(target))) return target.category ? 'category' : 'item';
        if (target.category || !groupTypes.has(target.type)) return null;
        if (!validId(target.categoryId)) return 'unavailable';
        return locks.has(storageLock({ type: target.type, id: target.categoryId, category: true })) ? 'category' : null;
    }

    function lockReason(target) {
        try { return reason(target, read()); }
        catch { return 'unavailable'; }
    }

    function remaining(target) {
        const now = clock();
        if (grant && (!timeValid(now) || now < grant.authorizedAt || now >= grant.expires)) grant = undefined;
        return targetValid(target) && grant?.key === keyFor(target) ? grant.expires - now : 0;
    }

    function allows(target) {
        const reason = lockReason(target);
        return reason === null || reason !== 'unavailable' && !target.category && remaining(target) > 0;
    }

    function beginPlayback(target) {
        if (target?.category || !allows(target)) return null;
        const identity = keyFor(target);
        const generation = epoch;
        const proved = lockReason(target) !== null;
        let released = false;
        return Object.freeze({
            allows(candidate) {
                if (released || generation !== epoch || !targetValid(candidate) || keyFor(candidate) !== identity) return false;
                const reason = lockReason(candidate);
                return generation === epoch && (reason === null || (reason !== 'unavailable' && proved));
            },
            release() { released = true; },
        });
    }

    function revoke() {
        epoch++;
        grant = undefined;
    }

    async function digest(secret, salt, kind) {
        const subtle = crypto.subtle;
        const key = await subtle.importKey('raw', new TextEncoder().encode(kind + '/' + secret), 'PBKDF2', false, ['deriveBits']);
        const bits = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(salt), iterations: 600_000 }, key, 256);
        return hex(new Uint8Array(bits));
    }

    async function newVerifier(pin) {
        const recovery = hex(crypto.getRandomValues(new Uint8Array(16)));
        const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
        const hashes = await Promise.all([digest(pin, salt, 'pin'), digest(recovery, salt, 'recovery')]);
        const value = JSON.stringify({ ownerId, sourceId: binding.sourceId, salt, pin: hashes[0], recovery: hashes[1] });
        const verifier = await protect(value);
        if (verifier === value) throw new Error('Family verifier unavailable');
        return { verifier, recovery };
    }

    async function verify(secret, kind, data) {
        const info = JSON.parse(await unprotect(data.verifier));
        if (info.ownerId !== ownerId || info.sourceId !== binding.sourceId || !CODE.test(info.salt) ||
            !/^[A-F0-9]{64}$/.test(info[kind])) throw new Error('Family verifier unavailable');
        const pattern = kind === 'pin' ? PIN : CODE;
        return pattern.test(secret) && equalHash(info[kind], await digest(secret, info.salt, kind));
    }

    function install(previous, data) {
        if (!current() || storage.getItem(storageKey) !== previous.raw) throw new Error('Family record changed');
        const raw = data === null ? null : JSON.stringify(data);
        if (raw === null) storage.removeItem(storageKey);
        else storage.setItem(storageKey, raw);
        if (storage.getItem(storageKey) !== raw) throw new Error('Family write unverified');
        // Force a new index without treating our own attempt counter writes as an external change.
        snapshot = undefined;
        read();
    }

    async function operation(task, authorized = () => true) {
        if (!authorized()) return failure('unavailable');
        if (pending) return failure('busy');
        pending = true;
        try {
            const previous = read();
            const generation = epoch;
            const now = clock();
            if (!timeValid(now) || now < (previous.data?.lastAttempt ?? 0) ||
                !Number.isSafeInteger(now + FAMILY_GRANT_MS)) return failure('unavailable');
            const unchanged = (expected = previous) => current() &&
                generation === epoch && storage.getItem(storageKey) === expected.raw;
            const check = expected => authorized() && unchanged(expected);
            return await task(previous, now, check, unchanged);
        } catch {
            return failure('unavailable');
        } finally {
            pending = false;
        }
    }

    async function prove(previous, now, check, input, kind) {
        const { data } = previous;
        if (!data || !['pin', 'recovery'].includes(kind)) return { error: failure('unavailable') };
        if (now < data.blockedUntil) return { error: failure('blocked') };
        const secret = typeof input === 'string' ? input.trim().toUpperCase() : '';
        // Reserve before asynchronous verification so reload or dismissal cannot discard
        // a wrong attempt. A verified proof can reset the reservation without granting access.
        const failures = data.failures + 1;
        const blockedUntil = failures === ATTEMPT_LIMIT ? now + RETRY_DELAY : 0;
        install(previous, { ...data, lastAttempt: now, failures: blockedUntil ? 0 : failures, blockedUntil });
        const attempted = read();
        if (!await verify(secret, kind, data)) return { error: failure(blockedUntil ? 'blocked' : 'incorrect') };
        const next = { ...data, lastAttempt: now, failures: 0, blockedUntil: 0 };
        if (!check(attempted)) {
            if (current() && storage.getItem(storageKey) === attempted.raw) install(attempted, next);
            return { error: failure('unavailable') };
        }
        return { attempted, next };
    }

    function changed() {
        revoke();
        for (const listener of listeners) listener();
    }

    function stage(expected, record, recovery, unchanged) {
        let used = false;
        let triedWrite = false;
        const installed = { raw: JSON.stringify(record) };
        return Object.freeze({
            ok: true,
            recovery,
            commit(acknowledging = () => true) {
                if (used) return failure('unavailable');
                try {
                    if (!acknowledging()) return failure('unavailable');
                    if (unchanged(expected)) {
                        triedWrite = true;
                        install(expected, record);
                    } else if (triedWrite && unchanged(installed)) {
                        // The write can succeed before a transient readback failure.
                        read();
                    } else return failure('unavailable');
                    used = true;
                    changed();
                    return success();
                } catch { return failure('unavailable'); }
            },
        });
    }

    return Object.freeze({
        sourceId, status, lockReason, allows, remaining, beginPlayback, revoke,
        forSource(id, active) {
            if (prefix || !validId(id) || id === sourceId || typeof active !== 'function') return null;
            return createContentAccess({ binding, sourceId: id, storage, protect, unprotect, crypto,
                current: () => current() && active(), clock });
        },
        refresh() {
            const generation = epoch;
            try { read(); }
            catch { revoke(); }
            return epoch !== generation;
        },
        isLocked: target => lockReason(target) !== null,
        // A synchronous rendering pass shares one durable read. Use allows for new admission.
        captureMask() {
            try {
                const state = read();
                return target => reason(target, state) !== null;
            } catch { return () => true; }
        },
        hasLock(target) {
            try { return targetValid(target) && read().locks.has(storageLock(target)); }
            catch { return false; }
        },
        hasLocks(type) {
            try { return read().lockTypes.has(type); }
            catch { return true; }
        },
        authorizeManagement(proof, kind = 'pin', authorized) {
            return operation(async (previous, now, check, unchanged) => {
                const { next, attempted, error } = await prove(previous, now, check, proof, kind);
                if (error) return error;
                install(attempted, next);
                const accepted = read();
                return { ok: true, current: () => {
                    try {
                        const elapsed = clock() - now;
                        return unchanged(accepted) && elapsed >= 0 && elapsed < 120_000;
                    } catch { return false; }
                } };
            }, authorized);
        },
        captureMembershipGuard() {
            try {
                const state = read();
                const generation = epoch;
                return () => {
                    try { return read() === state && epoch === generation; }
                    catch { return false; }
                };
            } catch { return () => false; }
        },
        hasCategoryLocks(type) {
            try { return read().groupTypes.has(type); }
            catch { return true; }
        },
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        stageActivation(pin, authorized) {
            return operation(async (previous, now, check, unchanged) => {
                if (previous.data || typeof pin !== 'string' || !PIN.test(pin)) return failure('invalid');
                const { recovery, verifier } = await newVerifier(pin);
                if (!check()) return failure('unavailable');
                const record = { version: 1, ownerId, sourceId: binding.sourceId, verifier, locks: [], failures: 0, blockedUntil: 0, lastAttempt: now };
                return stage(previous, record, recovery, unchanged);
            }, authorized);
        },
        stagePinChange(pin, proof, kind = 'pin', authorized) {
            return operation(async (previous, now, check, unchanged) => {
                if (typeof pin !== 'string' || !PIN.test(pin)) return failure('invalid');
                const { next, attempted, error } = await prove(previous, now, check, proof, kind);
                if (error) return error;
                install(attempted, next);
                const accepted = read();
                const { recovery, verifier } = await newVerifier(pin);
                if (!check(accepted)) return failure('unavailable');
                return stage(accepted, { ...next, verifier }, recovery, unchanged);
            }, authorized);
        },
        disable(proof, kind = 'pin', authorized) {
            return operation(async (previous, now, check) => {
                const { attempted, error } = await prove(previous, now, check, proof, kind);
                if (error) return error;
                install(attempted, null);
                changed();
                return success();
            }, authorized);
        },
        setLock(target, locked, proof, kind = 'pin', authorized) {
            return operation(async (previous, now, check) => {
                if (!targetValid(target) || typeof locked !== 'boolean') return failure('invalid');
                const { next, attempted, error } = await prove(previous, now, check, proof, kind);
                if (error) return error;
                const key = storageLock(target);
                const locks = new Set(next.locks);
                if (locked) locks.add(key);
                else locks.delete(key);
                install(attempted, { ...next, locks: [...locks] });
                changed();
                return success();
            }, authorized);
        },
        unlock(target, pin, authorized) {
            return operation(async (previous, now, check) => {
                if (!targetValid(target) || target.category) return failure('invalid');
                const reason = lockReason(target);
                if (reason === 'unavailable') return failure('unavailable');
                if (reason === null) return success();
                const { next, attempted, error } = await prove(previous, now, check, pin, 'pin');
                if (error) return error;
                install(attempted, next);
                grant = { key: keyFor(target), authorizedAt: now, expires: now + FAMILY_GRANT_MS };
                return success();
            }, authorized);
        },
    });
}
