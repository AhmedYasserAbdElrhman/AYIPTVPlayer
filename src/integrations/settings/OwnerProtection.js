const DATABASE = 'iptv-account-association';
const STORE = 'keys';
const KEY_ID = 'owner-matching-v1';

function requestResult(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = reject;
        request.onblocked = reject;
    });
}

function transactionDone(transaction) {
    return new Promise((resolve, reject) => {
        transaction.oncomplete = resolve;
        transaction.onabort = reject;
        transaction.onerror = reject;
    });
}

async function openKeys(indexedDB) {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    return requestResult(request);
}

/** Read or provision one nonextractable key. IndexedDB serializes competing read/write transactions. */
export function createIndexedDbOwnerKeyStore(indexedDB) {
    async function get() {
        const db = await openKeys(indexedDB);
        try {
            return await requestResult(db.transaction(STORE).objectStore(STORE).get(KEY_ID));
        } finally { db.close(); }
    }

    async function provision(candidate) {
        const db = await openKeys(indexedDB);
        try {
            const transaction = db.transaction(STORE, 'readwrite');
            const complete = transactionDone(transaction);
            const store = transaction.objectStore(STORE);
            const read = store.get(KEY_ID);
            read.onsuccess = () => {
                if (!read.result) store.add(candidate, KEY_ID);
            };
            await complete;
        } finally { db.close(); }
        return get();
    }
    return Object.freeze({ get, provision });
}

const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
const unhex = value => Uint8Array.from(value.match(/.{2}/g), pair => Number.parseInt(pair, 16));

/** Local matching reference only. The independently stored authentication envelope is a separate adapter. */
export function createOwnerProtection({ crypto, keys, hasAssociations }) {
    const { subtle } = crypto;
    const validKey = key => key?.type === 'secret' && key.extractable === false &&
        key.algorithm?.name === 'AES-GCM' && key.algorithm.length === 256 &&
        key.usages.includes('encrypt') && key.usages.includes('decrypt');
    let provisioned;

    async function keyForWrite() {
        const existing = await keys.get();
        if (existing) return existing;
        if (hasAssociations()) throw new Error('Owner key unavailable');
        const candidate = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
        return keys.provision(candidate);
    }

    async function protect(value) {
        provisioned ??= keyForWrite();
        let key;
        try { key = await provisioned; }
        finally { provisioned = null; }
        if (!validKey(key)) throw new Error('Owner key unavailable');
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const bytes = new TextEncoder().encode(value);
        if (bytes.length > 8176) throw new Error('Owner reference too large');
        const ciphertext = await subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);
        return '1.' + hex(iv) + '.' + hex(new Uint8Array(ciphertext));
    }

    async function unprotect(reference) {
        if (typeof reference !== 'string' || !/^1\.[a-f0-9]{24}\.(?:[a-f0-9]{2}){16,8192}$/.test(reference)) {
            throw new Error('Owner reference unavailable');
        }
        const [, iv, ciphertext] = reference.split('.');
        const key = await keys.get();
        if (!validKey(key)) throw new Error('Owner key unavailable');
        const decoded = await subtle.decrypt({ name: 'AES-GCM', iv: unhex(iv) }, key, unhex(ciphertext));
        return new TextDecoder('utf-8', { fatal: true }).decode(decoded);
    }

    function issueId() {
        return hex(crypto.getRandomValues(new Uint8Array(24)));
    }
    return Object.freeze({ protect, unprotect, issueId });
}
