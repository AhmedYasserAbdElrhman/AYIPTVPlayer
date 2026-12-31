import ImageCache from '../../utils/ImageCache.js';
import { familyText } from '../../i18n/FamilyText.js';
import { allowsArtwork } from '../../services/BrowsePolicy.js';
import { translate as t } from '../../i18n/translate.js';
/**
 * RecentCard — renders a recent/favourite item card.
 *
 * Produces a <button> element with thumbnail, type badge,
 * favourite indicator, optional progress bar, and info text.
 */

// ─── Helpers ────────────────────────────────────────────────

function _escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

function _typeClass(type) {
    if (type === 'live') return 'live';
    if (type === 'movie') return 'movie';
    if (type === 'new') return 'new';
    return 'series';
}

// webOS can decode a full-size poster again when a hidden row reappears.
// Keep a small, drawable copy for the lifetime of this Home card only.
function _resizeThumbnail(img) {
    const { naturalWidth: width, naturalHeight: height } = img;
    const longest = Math.max(width, height);
    if (!img.isConnected || !width || !height || longest <= 520) return;

    // Cover the 260 × 200 thumbnail and cap very tall or wide artwork.
    const scale = Math.min(520 / longest, Math.max(260 / width, 200 / height));
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    try {
        // On webOS, createImageBitmap(img) decodes the same large poster
        // synchronously for every card. Draw from the loaded image directly.
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.setAttribute('aria-hidden', 'true');
        const context = canvas.getContext('2d');
        if (!context) return;
        context.drawImage(img, 0, 0, w, h);
        img.replaceWith(canvas);
    } catch {
        // Some webOS versions cannot resize every image. Keep the loaded <img>.
    }
}

// ─── Public API ─────────────────────────────────────────────

const RecentCard = {
    release(card) {
        card.querySelector?.('.recent-card__thumb img')?.removeAttribute?.('src');
    },

    setThumbnail(card, thumbnail, opts = {}) {
        if (!thumbnail || card.dataset.familyProtected || !allowsArtwork(opts.artwork, opts.type)) return;
        if (opts.current?.() === false) return;
        const source = ImageCache.nativeSource(thumbnail);
        if (!source) return;
        const thumb = card.querySelector('.recent-card__thumb');
        const previous = opts.replace ? thumb.querySelector('img, canvas') : null;
        const img = document.createElement('img');
        img.alt = '';
        img.loading = 'lazy';
        img.decoding = 'async';
        if (opts.resizeThumbnail || opts.onLoad || previous) {
            img.addEventListener('load', () => {
                if (opts.current?.() === false) return img.remove();
                if (previous) {
                    previous.remove();
                    img.style.opacity = '';
                }
                opts.onLoad?.(img);
                if (opts.resizeThumbnail) _resizeThumbnail(img);
            }, { once: true });
        }
        img.addEventListener('error', () => {
            const retry = opts.crossOrigin && img.isConnected;
            img.remove();
            if (retry) {
                RecentCard.setThumbnail(card, thumbnail, { ...opts, crossOrigin: false, onLoad: undefined });
            }
        }, { once: true });
        if (previous) img.style.opacity = '0';
        if (opts.cached) img.dataset.cachedArtwork = 'true';
        if (opts.crossOrigin) img.crossOrigin = 'anonymous';
        img.src = source;
        thumb.insertBefore(img, thumb.querySelector('.recent-card__type-badge'));
    },

    /**
     * Creates a recent-card button element.
     * @param {Object} item
     * @param {string}  [item.id]
     * @param {string}  [item.name]
     * @param {string}  [item.meta]
     * @param {string}  [item.type]        - 'live' | 'movie' | 'series'
     * @param {string}  [item.thumbnail]
     * @param {boolean} [item.isFavourite]
     * @param {number}  [item.progress]    - 0–100
     * @param {{ onClick?: (id: string) => void, onFavToggle?: (id: string) => void, resizeThumbnail?: boolean }} [opts]
     * @returns {HTMLButtonElement}
     */
    create(item, opts = {}) {
        const card = document.createElement('button');
        card.className = 'recent-card focusable';
        if (item.familyProtected) {
            card.dataset.itemId = item.id || '';
            card.dataset.familyProtected = 'true';
            const thumb = document.createElement('div');
            const neutral = item.maskReason === 'loading' || item.maskReason === 'unavailable';
            thumb.className = neutral ? 'recent-card__thumb' : 'recent-card__thumb family-protected__icon';
            if (neutral) thumb.textContent = item.maskReason === 'loading' ? '…' : '—';
            thumb.setAttribute('aria-hidden', 'true');
            const label = document.createElement('div');
            label.className = 'recent-card__info';
            label.textContent = neutral ? t(item.maskReason) : familyText('protectedItem');
            card.appendChild(thumb);
            card.appendChild(label);
            if (opts.onClick) card.addEventListener('click', () => opts.onClick(item.id));
            return card;
        }
        if (item.isFavourite) card.classList.add('recent-card--fav');
        card.dataset.itemId = item.id || '';

        const cls = _typeClass(item.type);
        const badge = { live: 'liveBadge', movie: 'movie', series: 'seriesTitle', new: 'newBadge' }[cls];

        card.innerHTML =
            '<div class="recent-card__thumb">' +
            '<div class="recent-card__thumb-placeholder">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
            'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
            '<polygon points="5 3 19 12 5 21 5 3"/>' +
            '</svg>' +
            '</div>' +
            '<span class="recent-card__type-badge recent-card__type-badge--' + cls + '">' +
            t(badge) +
            '</span>' +
            '<div class="recent-card__fav" aria-label="' + t('toggleFavourite') + '">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' +
            '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 ' +
            '0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 ' +
            '1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>' +
            '</div>' +
            '</div>' +
            (item.progress !== undefined
                ? '<div class="recent-card__progress">' +
                '<div class="recent-card__progress-bar" style="width:' + item.progress + '%"></div>' +
                '</div>'
                : '') +
            '<div class="recent-card__info">' +
            '<span class="recent-card__name" dir="auto">' + _escapeHtml(item.name || t(cls === 'new' ? 'seriesTitle' : badge)) + '</span>' +
            '<span class="recent-card__meta">' + _escapeHtml(item.meta || '') + '</span>' +
            '</div>';

        if (item.thumbnail) RecentCard.setThumbnail(card, item.thumbnail, { ...opts, type: item.type });

        if (opts.onClick) {
            card.addEventListener('click', () => opts.onClick(item.id));
        }

        if (opts.onFavToggle) {
            const favEl = card.querySelector('.recent-card__fav');
            favEl.addEventListener('click', (e) => {
                e.stopPropagation();
                opts.onFavToggle(item.id);
            });
        }

        return card;
    },
};

export default RecentCard;
