const styles = {
    size: [100, 125, 150],
    color: ['white', 'yellow'],
    background: ['translucent', 'opaque', 'transparent'],
    position: ['bottom', 'top'],
};

export const captionStyleIds = Object.freeze(Object.keys(styles).map(key => 'captions.' + key));

export function captionStyle(element, values = {}) {
    for (const [key, allowed] of Object.entries(styles)) {
        const effective = values['captions.' + key];
        const value = String(allowed.includes(effective) ? effective : allowed[0]);
        if (element.dataset[key] !== value) element.dataset[key] = value;
    }
}
