import { allowsArtwork, providerUnlocked } from '../../services/BrowsePolicy.js';
import ImageCache from '../../utils/ImageCache.js';

const FILM = '<svg class="details-poster-placeholder" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" focusable="false">' +
    '<rect x="2" y="2" width="20" height="20" rx="2"/><path d="M7 2v20M17 2v20M2 8h5m-5 8h5m10-8h5m-5 8h5"/>' +
    '</svg>';
const COVER_FALLBACK = 'details-poster--cover-fallback';
const VISIBLE_FLAGS = [undefined, null, false, 0, '0'];
const noop = () => {};

function visible(item) {
    return providerUnlocked(item) && VISIBLE_FLAGS.includes(item.hidden) && VISIBLE_FLAGS.includes(item.is_hidden);
}

function firstUrl(values) {
    for (const value of values) {
        if (typeof value !== 'string' || value.length > 4096 || !/^https?:\/\//i.test(value.trim())) continue;
        try {
            const url = new URL(value);
            if (!url.username && !url.password && (url.protocol === 'https:' || url.protocol === 'http:')) return url.href;
        } catch { /* A malformed image URL cannot enter the shared queue. */ }
    }
}

function backdrops(item) {
    const values = item?.backdrop_path;
    return [...(Array.isArray(values) ? values : [values]), item?.backdrop];
}

function covers(item) {
    return [item?.cover, item?.stream_icon, item?.movie_image, item?.cover_big];
}

/** Insert immediately so stills can precede the row label. Start the shared request after mount. */
function loadImage(parent, url, className, current, onLoad = noop, onFailure = noop) {
    const image = document.createElement('img');
    image.className = className;
    image.alt = '';
    image.decoding = 'async';
    image.hidden = true;
    const isCurrent = () => image.parentNode === parent && image.isConnected && current();

    function stopWatching() {
        observer.disconnect();
        image.removeEventListener('load', loaded);
        image.removeEventListener('error', failed);
    }

    function dispose() {
        stopWatching();
        ImageCache.cancel(image);
        image.removeAttribute('src');
        image.remove();
    }

    function loaded() {
        if (!isCurrent()) return dispose();
        stopWatching();
        image.hidden = false;
        onLoad();
    }

    function failed() {
        if (!isCurrent()) return dispose();
        stopWatching();
        // Keep src for ImageCache's error listener so it can evict a failed decode.
        image.remove();
        onFailure();
    }

    const observer = new MutationObserver(() => {
        // ImageCache signals a failed transfer by hiding the subscriber inline.
        if (image.style.display === 'none') failed();
    });
    observer.observe(image, { attributes: true, attributeFilter: ['style'] });
    image.addEventListener('load', loaded);
    image.addEventListener('error', failed);
    if (className === 'details-episode-still') parent.insertBefore(image, parent.firstChild);
    else parent.appendChild(image);

    Promise.resolve().then(() => {
        if (isCurrent()) ImageCache.load(url, image, isCurrent);
        else dispose();
    });
    return dispose;
}

/** Own the artwork for one admitted Details view. The caller supplies its live admission check. */
export function createDetailsArtwork({ style, type, mode, poster, bg, current }) {
    const cinematic = style === 'cinematic';
    const artworkAllowed = allowsArtwork(mode, type);
    const stills = new Map();
    let destroyed = false;
    let heroKey;
    let cancelHero;
    let placeholder;

    function active() {
        try { return !destroyed && Boolean(current()); }
        catch { return false; }
    }

    function clearHero() {
        cancelHero?.();
        placeholder?.remove();
        poster.classList.remove(COVER_FALLBACK);
        heroKey = cancelHero = placeholder = null;
    }

    function show(item, data) {
        if (!active() || !item) return clearHero();

        const sources = artworkAllowed && visible(item) &&
            (!data?.info || visible(data.info)) && (!data?.movie_data || visible(data.movie_data))
            ? [data?.info, data?.movie_data, item] : [];
        const cover = firstUrl(sources.flatMap(covers));
        const backdrop = cinematic ? firstUrl(sources.flatMap(backdrops)) : undefined;
        const key = JSON.stringify([backdrop, cover]);
        if (key === heroKey) return;
        clearHero();
        heroKey = key;

        if (!cinematic) {
            placeholder = document.createElement('div');
            placeholder.className = 'details-poster__placeholder';
            placeholder.setAttribute('aria-hidden', 'true');
            placeholder.innerHTML = FILM;
            poster.appendChild(placeholder);
        }

        const showCover = () => {
            cancelHero = cover && cover !== backdrop
                ? loadImage(poster, cover, 'details-poster-image', active, () => {
                    if (cinematic) poster.classList.add(COVER_FALLBACK);
                    placeholder?.remove();
                    placeholder = null;
                }, () => { cancelHero = null; })
                : null;
        };

        if (backdrop) cancelHero = loadImage(bg, backdrop, 'details-backdrop-image', active, noop, showCover);
        else showCover();
    }

    function still(episode, parent) {
        stills.get(parent)?.();
        const rowCurrent = () => active() && !parent.closest('[hidden]');
        if (!cinematic || !artworkAllowed || !visible(episode) || !visible(episode.info) || !rowCurrent()) return noop;
        const url = firstUrl([episode.info.movie_image, episode.info.cover_big]);
        if (!url) return noop;
        const cancel = loadImage(parent, url, 'details-episode-still', rowCurrent, noop, () => stills.delete(parent));
        const dispose = () => {
            cancel();
            if (stills.get(parent) === dispose) stills.delete(parent);
        };
        stills.set(parent, dispose);
        return dispose;
    }

    function destroy() {
        destroyed = true;
        clearHero();
        for (const dispose of stills.values()) dispose();
    }

    return { show, still, destroy };
}
