import en from './en.js';
import ar from './ar.js';
import { documentLanguage, formatters, resolveLanguage } from './formatters.js';

export function translate(key, values = {}, language = documentLanguage()) {
    const messages = resolveLanguage(language) === 'ar' ? ar : en;
    return (messages[key] ?? en[key] ?? key).replace(/\{([a-zA-Z]+)\}/g,
        (marker, name) => Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : marker);
}

const htmlEntities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function translateTemplate(html) {
    return html.replace(/\{\{t:(\w+)\}\}/g, (_, key) => {
        const text = translate(key);
        const display = /[0-9٠-٩]/.test(text) ? formatters().digits(text) : text;
        return display.replace(/[&<>"']/g, char => htmlEntities[char]);
    });
}

export function countLabel(unit, count) {
    const number = formatters().number(count);
    const single = unit + 'CountOne';
    return translate(count === 1 && en[single] ? single : unit + 'Count', { count: number });
}
