import { localeOptions, writeLocale } from './formatters.js';

export const localeCapabilities = Object.freeze({
    'locale.language': true,
    'locale.clock': true,
    'locale.digits': true,
});

export function createLocaleAdapter(root, platformLanguage) {
    let reader;
    let unsubscribe;

    function render() {
        const snapshot = reader?.getSnapshot();
        // Never show the retired owner's locale on Splash or Login.
        // A mounted picker may keep its explicit original direction while it closes.
        const committed = { ...snapshot?.effective };
        for (const key of Object.keys(snapshot?.temporary || {})) {
            if (key in localeCapabilities) committed[key] = snapshot.saved?.[key];
        }
        writeLocale(root, localeOptions(snapshot?.ready ? committed : null, platformLanguage));
    }

    return Object.freeze({
        sync(nextReader) {
            if (nextReader !== reader) {
                unsubscribe?.();
                reader = nextReader;
                unsubscribe = reader?.subscribe?.(render);
            }
            render();
        },
    });
}
