import { accountScope } from './AccountScope.js';
import { readCollection, writeCollection } from './ScopedAccountData.js';
import { isMediaId } from './PlaybackReference.js';

const KEY = 'live.channelOutput';

function validLiveChannelId(id) {
    return isMediaId(id) && Number(id) > 0;
}

export function channelOutput(id) {
    if (!validLiveChannelId(id)) return 'inherit';
    return readCollection(KEY, {})[String(id)] ?? 'inherit';
}

export function liveChannelEditor(id, options) {
    const scope = accountScope();
    const binding = scope?.capture();
    if (!binding || !validLiveChannelId(id) || options.length === 0) return;
    const current = () => accountScope() === scope && scope.isCurrent(binding);
    const supported = Object.freeze(['inherit', ...options]);
    return {
        value: () => current() ? channelOutput(id) : 'inherit',
        options: supported,
        save(value) {
            if (!current() || !supported.includes(value)) return { ok: false };
            const values = readCollection(KEY, {}, null);
            if (!values) return { ok: false };
            if (value === 'inherit') delete values[String(id)];
            else values[String(id)] = value;
            return { ok: writeCollection(KEY, values) };
        },
    };
}
