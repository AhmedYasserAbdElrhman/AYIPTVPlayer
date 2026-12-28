import { accountScope } from './AccountScope.js';

export const networkCapabilities = Object.freeze({
    'network.apiTimeoutSeconds': true,
    'network.apiRetries': true,
    'catalogue.refresh': true,
});

function effective() {
    const snapshot = accountScope()?.bridge?.reader.getSnapshot();
    return snapshot?.ready ? snapshot.effective : undefined;
}

export function requestPolicy(defaults) {
    const values = effective();
    const seconds = values?.['network.apiTimeoutSeconds'];
    const retries = values?.['network.apiRetries'];
    return {
        timeout: [10, 20, 30].includes(seconds) ? seconds * 1000 : defaults.timeout,
        retryAttempts: [0, 1, 2].includes(retries) ? retries : defaults.retryAttempts,
        retryDelay: defaults.retryDelay,
    };
}

export function catalogueFreshness() {
    switch (effective()?.['catalogue.refresh']) {
        case '6-hours': return 6 * 3_600_000;
        case '24-hours': return 24 * 3_600_000;
        case 'session':
        case 'manual': return Infinity;
        default: return undefined;
    }
}
