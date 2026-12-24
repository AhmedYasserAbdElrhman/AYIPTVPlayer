import Settings from '../config/settings.js';
import LiveService from '../api/LiveService.js';
import VodService from '../api/VodService.js';
import SeriesService from '../api/SeriesService.js';
import EpgService from '../api/EpgService.js';
import { createConnectionTester } from '../api/probeConnection.js';
import ImageCache from '../utils/ImageCache.js';
import { accountDataKey, accountUpgradeKey } from './AccountMigration.js';
import { requestPolicy } from './NetworkPreferences.js';
import { supportReport } from '../integrations/settings/Diagnostics.js';

function deviceMetadata(version) {
    const raw = globalThis.PalmSystem?.deviceInfo;
    const platform = typeof raw === 'string' || globalThis.webOS?.platform?.tv === true ? 'webos' : 'browser';
    let generation;
    if (typeof raw === 'string' && raw.length <= 65_536) {
        try {
            const value = JSON.parse(raw)?.platformVersionMajor;
            if (typeof value === 'number' || typeof value === 'string' && /^\d{1,2}$/.test(value)) generation = Number(value);
        } catch { /* Generation is unavailable on this platform. */ }
    }
    return supportReport({ platform, generation, version });
}

function estimateActiveBytes(storage, { ownerId, styleId }) {
    const keys = [
        accountDataKey(ownerId), accountUpgradeKey(ownerId), 'iptv_preferences.account.' + ownerId,
        'iptv_appearance.' + styleId, 'iptv_suspended_playback.' + ownerId,
    ];
    try {
        return keys.reduce((bytes, key) => bytes + (storage.getItem(key)?.length ?? 0) * 2, 0);
    } catch { return null; }
}

const catalogueReaders = new Map([
    ['live', [force => LiveService.getCategories(force), force => LiveService.getStreams(null, force)]],
    ['movies', [force => VodService.getCategories(force), force => VodService.getStreams(null, force)]],
    ['series', [force => SeriesService.getCategories(force), force => SeriesService.getSeries(null, force)]],
]);
const clearers = new Map([
    ['images', () => ImageCache.clear()],
    ['catalogues', () => {
        LiveService.clearCache();
        VodService.clearCache();
        SeriesService.clearCache();
    }],
    ['guide', () => EpgService.clearCache()],
]);

export function createDiagnosticsActions(scope, current, version) {
    const session = scope?.capture();
    const reader = scope?.bridge?.reader;
    const available = () => !!session && current();
    const metadata = deviceMetadata(version);
    const test = createConnectionTester();
    return Object.freeze({
        about() {
            if (!available()) return null;
            const ids = new Set(reader.listSections().flatMap(section => section.items.map(item => item.id)));
            const capabilities = ['scoped-storage'];
            if (ids.has('network.apiTimeoutSeconds') && ids.has('network.apiRetries')) capabilities.push('api-preferences');
            if (ids.has('catalogue.refresh')) capabilities.push('catalogue-refresh');
            if (ids.has('guide.mode')) capabilities.push('channel-guide');
            const bytes = estimateActiveBytes(scope.storage, session);
            if (!available()) return null;
            const { platform, generation, version } = metadata;
            return { platform, generation, version, capabilities, bytes };
        },
        report(result) {
            return available() ? supportReport(metadata, result) : null;
        },
        test(signal) {
            return test({ connection: Settings, current: available, signal, timeout: requestPolicy(Settings.api).timeout });
        },
        async refresh(type) {
            const reads = catalogueReaders.get(type);
            if (!reads || !available()) return false;
            const results = await Promise.allSettled(reads.map(read => read(true)));
            return available() && results.every(result => result.status === 'fulfilled');
        },
        clear(type) {
            if (!available()) return false;
            if (type === 'all') for (const clear of clearers.values()) clear();
            else if (clearers.has(type)) clearers.get(type)();
            else return false;
            return true;
        },
    });
}
