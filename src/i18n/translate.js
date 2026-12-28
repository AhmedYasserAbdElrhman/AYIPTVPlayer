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

function usesArabicFew(count) {
    const remainder = count % 100;
    return documentLanguage() === 'ar' && remainder >= 3 && remainder <= 10;
}

export function countLabel(unit, count) {
    const number = formatters().number(count);
    const base = unit + 'Count';
    const single = base + 'One';
    const key = usesArabicFew(count) ? base + 'Few' : count === 1 && en[single] ? single : base;
    return translate(key, { count: number });
}

export function daysLeft(count) {
    const key = usesArabicFew(count) ? 'daysLeftFew' : count === 1 ? 'dayLeft' : 'daysLeft';
    return translate(key, { count: formatters().number(count) });
}
