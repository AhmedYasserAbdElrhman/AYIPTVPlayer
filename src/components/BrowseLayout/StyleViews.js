import { PAGES } from '../../config/AppConstants.js';
import { translate as t } from '../../i18n/translate.js';
import ImageCache from '../../utils/ImageCache.js';

function node(tag, className, text = '') {
    const el = document.createElement(tag);
    el.className = className;
    el.textContent = text;
    return el;
}

/** Header buttons are owned by the caller's focus graph, including their return anchor. */
export function sectionHeader(page, navigate, { playlist = false, settings = true } = {}) {
    const root = node('nav', 'style-nav');
    const brand = node('span', 'style-nav__brand', 'AY IPTV');
    brand.dir = 'ltr';
    root.append(brand);
    const destinations = [PAGES.HOME, PAGES.LIVETV];
    if (!playlist) destinations.push(PAGES.MOVIES, PAGES.SERIES);
    if (settings) destinations.push(PAGES.SETTINGS);
    const buttons = destinations.map(target => {
        const label = t(target === PAGES.LIVETV ? 'live' : target);
        const button = node('button', 'style-nav__link', label);
        button.type = 'button';
        button.dataset.page = target;
        if (page === target) button.setAttribute('aria-current', 'page');
        button.addEventListener('click', () => navigate(target));
        root.append(button);
        return button;
    });
    return { root, buttons };
}

function artUrl(input) {
    if (typeof input !== 'string' || input.length > 4096) return;
    try {
        const url = new URL(input);
        if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password) return url.href;
    } catch { /* A missing or malformed provider image leaves the local background. */ }
}

/** Pass only verified display values. Revoke immediately with show(null) when access changes. */
export function featuredContent() {
    const root = node('section', 'style-feature');
    const image = node('img', 'style-feature__image');
    image.alt = '';
    image.onerror = () => { image.style.display = 'none'; };
    const copy = node('div', 'style-feature__copy');
    const eyebrow = node('div', 'style-feature__eyebrow');
    const title = node('h2', 'style-feature__title');
    const metadata = node('div', 'style-feature__meta');
    const description = node('p', 'style-feature__description');
    const actions = node('div', 'style-feature__actions');
    for (const el of [title, description]) el.dir = 'auto';
    copy.append(eyebrow, title, metadata, description, actions);
    root.append(image, copy);
    root.hidden = true;
    let timer;
    function clear() {
        clearTimeout(timer);
        ImageCache.cancel(image);
        image.removeAttribute('src');
        image.classList.remove('mcard__poster-img--loaded');
        image.style.display = '';
    }
    function show(item) {
        clear();
        const visible = Boolean(item && !item.locked);
        root.hidden = !visible;
        title.textContent = visible ? item.title || t('untitled') : '';
        eyebrow.textContent = visible ? item.eyebrow || '' : '';
        metadata.textContent = visible ? item.meta || '' : '';
        description.textContent = visible ? item.description || '' : '';
        if (!visible || (item.artwork && item.artwork !== 'normal')) return;
        const background = Array.isArray(item.backdrop) ? item.backdrop[0] : item.backdrop;
        const url = artUrl(background) || artUrl(item.cover);
        if (url) timer = setTimeout(() => {
            if (!item.current || item.current()) ImageCache.load(url, image, item.current);
        }, 180);
    }
    return { root, title, actions, show, destroy: clear };
}
