import { SCREEN_STYLE_IDS } from '../../settings/index.js';

export const screenStyleCapability = Object.freeze(Object.fromEntries(
    Object.values(SCREEN_STYLE_IDS).map(id => [id, true]),
));

// Enable only when all four page consumers have been composed.
export const appStyleCapability = Object.freeze({ 'appearance.appStyle': true });

export const appearanceCapabilities = Object.freeze({
    'appearance.theme': Object.freeze(['dark', 'black']),
    'appearance.accent': true,
    'appearance.highContrast': true,
    'appearance.focus': true,
    'appearance.focusWidth': true,
    'text.family': Object.freeze(['system']),
    'text.size': true,
    'text.weight': true,
    'access.motion': true,
    'appearance.safeArea': true,
    'browse.density': true,
});

const attributes = ['theme', 'accent', 'focus', 'weight', 'motion'];
const properties = [
    '--text-scale', '--focus-width', '--grid-columns', '--grid-poster-height',
    '--home-card-width', '--safe-area-x', '--safe-area-y',
];

function validated(value, choices, fallback) {
    return choices.includes(value) ? value : fallback;
}

/** Run only against a published account reader. Preview changes are pulled synchronously. */
export function createAppearanceAdapter(root, layoutMetrics) {
    let reader;
    let unsubscribe;
    let metrics = layoutMetrics();
    let active = false;

    function render() {
        const snapshot = reader?.getSnapshot();
        if (!snapshot?.ready) {
            if (active) {
                for (const key of attributes) root.removeAttribute('data-appearance-' + key);
                root.removeAttribute('data-scoped-appearance');
                for (const key of properties) root.style.removeProperty(key);
            }
            root.classList.toggle('high-contrast', false);
            metrics = layoutMetrics();
            active = false;
            return;
        }

        const values = snapshot.effective;
        metrics = layoutMetrics(values['text.size'], values['browse.density']);
        const wider = values['appearance.safeArea'] === 'wider';
        const tokens = [
            validated(values['appearance.theme'], appearanceCapabilities['appearance.theme'], 'dark'),
            validated(values['appearance.accent'], ['purple', 'blue', 'teal', 'amber'], 'purple'),
            validated(values['appearance.focus'], ['theme', 'white', 'cyan', 'yellow'], 'theme'),
            validated(values['text.weight'], ['default', 'stronger'], 'default'),
            validated(values['access.motion'], ['system', 'reduced', 'normal'], 'system'),
        ];
        attributes.forEach((key, index) => root.setAttribute('data-appearance-' + key, tokens[index]));
        const dimensions = [
            String(metrics.scale), values['appearance.focusWidth'] === 'thick' ? '5px' : '3px',
            String(metrics.gridColumns), metrics.gridPoster + 'px', metrics.homeCard + 'px',
            wider ? '96px' : '60px', wider ? '54px' : '30px',
        ];
        properties.forEach((key, index) => root.style.setProperty(key, dimensions[index]));
        root.setAttribute('data-scoped-appearance', '');
        root.classList.toggle('high-contrast', values['appearance.highContrast'] === true);
        active = true;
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
        metrics: () => metrics,
    });
}
