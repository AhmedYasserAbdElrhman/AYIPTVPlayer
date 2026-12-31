import { wikimediaThumbnail } from '../../utils/ArtworkRequest.js';
import { createDetailsArtwork } from './DetailsArtwork.js';
import { createEpisodeWindow } from './EpisodeWindow.js';
import { moveInSeries, moviePercent } from './DetailsLayout.js';
import { toggleFamilyLock } from '../../components/FamilyPrompt/familyAdmission.js';
import { familyCatalogue } from '../../api/FamilyCatalogue.js';
import { familyText } from '../../i18n/FamilyText.js';
import { allowsArtwork } from '../../services/BrowsePolicy.js';
import { formatters, isRtl } from '../../i18n/formatters.js';
import { translate as t } from '../../i18n/translate.js';
import WebOSBackHandler from '../../utils/WebOSBackHandler.js';
import { viewingPrivacy } from '../../services/ViewingPrivacy.js';
import { accountScope, captureAccountGuard } from '../../services/AccountScope.js';
/**
 * MediaDetailsPage — shared detail page for Movies & Series.
 *
 * One controller for the legacy page and the three account-scoped layouts.
 *
 * Remote order: Back, overflowing title/plot, actions, seasons, episodes.
 *
 * Usage:
 *   const page = new MediaDetailsPage();
 *   await page.mount(container, { item, type: 'movie' | 'series' });
 */

import VodService from '../../api/VodService.js';
import SeriesService from '../../api/SeriesService.js';
import { EVENTS } from '../../config/AppConstants.js';
import { mapRemoteEvent } from '../../input/RemoteKeyMapper.js';
import { RemoteActions } from '../../input/RemoteActions.js';
import TemplateEngine from '../../utils/templateEngine.js';
import WatchHistoryService from '../../services/WatchHistoryService.js';
import PlaybackProgressService from '../../services/PlaybackProgressService.js';
import FavouritesService from '../../services/FavouritesService.js';
import EpisodeNotificationsService from '../../services/EpisodeNotificationsService.js';

const SUPPORTED_EXT = new Set(['mp4', 'm3u8', 'ts', 'mkv', 'webm']);

const PLAY_SVG = '<svg viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21"/></svg>';
const FAV_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>';
const RESET_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>';
const BELL_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>';

class MediaDetailsPage {
    static PAGE_ID = 'details';

    constructor(artwork, family, appStyle, metrics) {
        this._appStyle = appStyle;
        this._metrics = metrics;
        this._family = family;
        this._artwork = artwork;
        this._accountCurrent = captureAccountGuard();
        this._container = null;
        this._el = {};
        this._type = 'movie';   // 'movie' or 'series'
        this._item = null;      // basic item from grid
        this._info = null;      // full API response
        this._isDestroyed = false;

        // Series state
        this._seasonKeys = [];
        this._activeSeason = null;
        this._seasonBtns = [];
        this._episodeEls = [];
        this._seasonIdx = 0;
        this._episodeIdx = 0;
        this._playBtn = null;
        this._continueBtn = null;
        this._playSeriesBtn = null;
        this._favBtn = null;
        this._resetBtn = null;
        this._favItem = null;
        this._notifyBtn = null;
        this._canSubscribe = false;
        this._watchPosition = null;   // { season, episodeIdx } or null — history or progress fallback

        // Focus
        this._region = 'back';
        this._focused = null;
        this._actionIdx = 0;
        this._keyHandler = this._onKey.bind(this);
        this._favChangedHandler = null;

        // Delegated click handlers (one per container, avoids per-element listeners)
        this._onActionClick = this._onActionClick.bind(this);
        this._onSeasonClick = this._onSeasonClick.bind(this);
        this._onEpisodeClick = this._onEpisodeClick.bind(this);
    }

    /* ═══════════════ LIFECYCLE ═══════════════ */

    async mount(container, { item, type, detailsFocus }, membership) {
        this._container = container;
        this._type = type;
        if (this._family && globalThis.document?.hidden) return this.onBackground();
        if (!this._familyAllowed()) return this._hideProtected();
        return this._mountDetails(item, detailsFocus, membership);
    }

    async _mountDetails(item, detailsFocus, membership) {
        const container = this._container;
        const view = this._detailsView = { membership };
        const current = () => this._detailsView === view && this._container === container &&
            !this._isDestroyed && this._accountCurrent() && (!this._family || !globalThis.document?.hidden);
        this._item = item;
        this._favItem = this._buildFavItem();

        const admitted = () => current() && (!membership || membership.current());
        await TemplateEngine.load('pages/details/details.html', container, admitted);
        if (!current()) return;
        if (!admitted() || !this._familyAllowed()) return this._hideProtected();
        this._cacheDom();
        if (this._appStyle) {
            const { root, section, poster, bg } = this._el;
            root.dataset.style = this._appStyle;
            root.dataset.kind = this._type;
            root.dataset.size = String(Math.round((this._metrics?.scale ?? 1) * 100));
            section.textContent = t(this._type === 'movie' ? 'movies' : 'series');
            this._art = createDetailsArtwork({
                style: this._appStyle, type: this._type, mode: this._artwork, poster, bg,
                current: () => admitted() && this._familyAllowed() && !document.hidden,
            });
        }
        this._populateInitial();
        const access = this._family?.access;
        if (access?.isLocked(this._family.target)) {
            this._familyExpiry = setTimeout(() => {
                if (!this._familyAllowed()) this._hideProtected();
            }, access.remaining(this._family.target));
        }
        this._bindEvents();

        // Focus back button initially
        this._setFocus();

        // Fetch full details
        await this._loadDetails(detailsFocus, admitted);
        if (current() && !admitted()) this._hideProtected();
    }

    _familyAllowed() {
        return !this._family || !this._familyPending && !globalThis.document?.hidden &&
            this._family.access.allows(this._family.target);
    }

    onBackground() {
        if (!this._family || this._isDestroyed || !this._container) return;
        const episode = this._info?.episodes?.[this._activeSeason]?.[this._episodeIdx];
        const detailsFocus = episode ? {
            season: this._activeSeason, episodeId: String(episode.id), scrollTop: this._el.episodes?.scrollTop ?? 0,
        } : this._familyPending?.detailsFocus;
        this._familyPending = { detailsFocus };
        this._clearDetailsView();
        this._showAccessStatus(familyText('busy'));
    }

    async onForeground() {
        const pending = this._familyPending;
        if (!pending || pending.checking || this._isDestroyed) return;
        pending.checking = true;
        const { access, target } = this._family;
        const current = () => this._familyPending === pending && !this._isDestroyed &&
            this._accountCurrent() && !globalThis.document?.hidden;
        try {
            const catalogue = await familyCatalogue(access, target.type, current, { fresh: true });
            if (!current()) return;
            const entry = catalogue?.entries.get(target.id);
            if (!entry || !access.allows(entry.target)) return this._hideProtected();
            this._family = { ...this._family, target: entry.target };
            this._familyPending = null;
            this._clearDetailsView();
            await this._mountDetails(entry.item, pending.detailsFocus);
        } catch {
            if (current()) this._hideProtected();
        }
    }

    onAccessDenied(membership) {
        if (membership && this._detailsView?.membership === membership) this._hideProtected();
    }

    _hideProtected() {
        if (!this._container) return;
        this.destroy();
        this._showAccessStatus(familyText('protectedItem'));
    }

    _showAccessStatus(label) {
        const container = this._container;
        const message = document.createElement('div');
        message.className = 'player-page__live-status';
        const title = document.createElement('p');
        title.textContent = label;
        const back = document.createElement('button');
        back.textContent = t('back');
        back.addEventListener('click', () => WebOSBackHandler.requestBack());
        message.append(title, back);
        container.append(message);
        if (!globalThis.document?.hidden) back.focus();
        this._blockedKey = event => {
            if (event.repeat) return;
            const action = mapRemoteEvent(event);
            if (action !== RemoteActions.BACK && action !== RemoteActions.OK) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            WebOSBackHandler.requestBack(event);
        };
        document.addEventListener('keydown', this._blockedKey, true);
    }

    destroy() {
        this._isDestroyed = true;
        this._familyPending = null;
        this._clearDetailsView();
    }

    _clearDetailsView() {
        clearTimeout(this._familyExpiry);
        if (this._blockedKey) document.removeEventListener('keydown', this._blockedKey, true);
        this._blockedKey = this._detailsView = null;
        this._episodeWindow?.destroy();
        this._art?.destroy();
        this._episodeWindow = this._art = null;
        if (this._posterImage) {
            this._posterImage.onload = this._posterImage.onerror = null;
            this._posterImage.removeAttribute('src');
            this._posterImage = null;
        }
        document.removeEventListener('keydown', this._keyHandler);
        if (this._notifyChanged) document.removeEventListener(EVENTS.EPISODES_NEW, this._notifyChanged);
        if (this._favChangedHandler) document.removeEventListener('fav:changed', this._favChangedHandler);
        this._el.actions?.removeEventListener('click', this._onActionClick);
        this._el.seasons?.removeEventListener('click', this._onSeasonClick);
        this._el.episodes?.removeEventListener('click', this._onEpisodeClick);
        this._seasonBtns = [];
        this._episodeEls = [];
        this._item = this._info = this._favItem = this._focused = null;
        this._favBtn = this._familyLockBtn = this._watchPosition = null;
        this._region = 'back';
        this._playBtn = null;
        this._continueBtn = null;
        this._playSeriesBtn = null;
        this._resetBtn = null;
        this._notifyBtn = null;
        if (this._family) this._el = {};
        if (this._container) {
            this._container.textContent = '';
        }
    }

    /* ═══════════════ TEMPLATE ═══════════════ */

    _cacheDom() {
        const c = this._container;
        this._el = {
            root: c.querySelector('.details-page'),
            progress: c.querySelector('#details-progress'),
            section: c.querySelector('#details-section'),
            bg: c.querySelector('#details-bg'),
            back: c.querySelector('#details-back'),
            poster: c.querySelector('#details-poster'),
            title: c.querySelector('#details-title'),
            meta: c.querySelector('#details-meta'),
            storyLabel: c.querySelector('.details-story-label'),
            plot: c.querySelector('#details-plot'),
            hint: c.querySelector('#details-hint'),
            actions: c.querySelector('#details-actions'),
            seasons: c.querySelector('#details-seasons'),
            episodes: c.querySelector('#details-episodes'),
            loading: c.querySelector('#details-loading'),
        };
    }

    /** Populate the template with initial item data (before API response) */
    _populateInitial() {
        const item = this._item;
        const cover = item.cover || item.stream_icon || '';
        const name = item.name || t(this._type === 'movie' ? 'movie' : 'seriesTitle');

        if (this._art) {
            this._el.title.textContent = name;
            this._art.show(item);
            return;
        }

        const showPlaceholder = () => {
            this._el.poster.innerHTML =
                '<div class="details-poster__placeholder">' +
                '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">' +
                '<rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18"/>' +
                '<line x1="7" y1="2" x2="7" y2="22"/>' +
                '<line x1="17" y1="2" x2="17" y2="22"/>' +
                '<line x1="2" y1="12" x2="22" y2="12"/>' +
                '</svg></div>';
        };
        if (cover && allowsArtwork(this._artwork, this._type)) {
            const img = this._posterImage = document.createElement('img');
            img.decoding = 'async';
            img.onload = () => {
                if (!this._isDestroyed && this._accountCurrent() && this._familyAllowed()) this._el.bg.style.backgroundImage = 'url("' + img.src + '")';
            };
            img.onerror = () => { if (!this._isDestroyed && this._accountCurrent()) showPlaceholder(); };
            img.src = wikimediaThumbnail(cover) ?? cover;
            img.alt = '';
            this._el.poster.appendChild(img);
        } else {
            showPlaceholder();
        }

        // Title
        this._el.title.textContent = name;
    }

    _bindEvents() {
        document.addEventListener('keydown', this._keyHandler);
        this._el.back.addEventListener('click', () => this._goBack());
        this._el.actions.addEventListener('click', this._onActionClick);
        this._el.seasons.addEventListener('click', this._onSeasonClick);
        this._el.episodes.addEventListener('click', this._onEpisodeClick);
        for (const region of ['title', 'plot']) {
            this._el[region].addEventListener('click', () => {
                if (this._canScroll(region)) {
                    this._region = region;
                    this._setFocus();
                }
            });
        }

        this._favChangedHandler = () => {
            if (!this._favBtn || !this._favItem) return;
            const isFav = FavouritesService.has(this._favItem.id);
            this._favBtn.classList.toggle('details-fav--active', isFav);
            const span = this._favBtn.querySelector('span');
            if (span) span.textContent = isFav ? t('favourited') : t('favourite');
        };
        document.addEventListener('fav:changed', this._favChangedHandler);
        this._notifyChanged = () => this._updateNotifyButton();
        document.addEventListener(EVENTS.EPISODES_NEW, this._notifyChanged);
    }

    /* ═══════════════ DATA LOADING ═══════════════ */

    async _loadDetails(detailsFocus, current = () => !this._isDestroyed && this._accountCurrent()) {
        const allowed = () => current() && this._familyAllowed();
        if (!allowed()) return;
        try {
            if (this._type === 'movie') {
                const id = this._item.stream_id || this._item.id;
                const full = await VodService.getInfo(id);
                if (!allowed()) return;
                this._info = full;
                this._renderMovieDetails(full);
            } else {
                const id = this._item.series_id || this._item.id;
                const full = await SeriesService.getInfo(id);
                if (!allowed()) return;
                this._info = full;
                this._renderSeriesDetails(full, detailsFocus);
            }
        } catch (err) {
            console.error('[MediaDetailsPage] Failed to load details');
            if (!allowed()) return;
            // Keep admitted listing data and available actions on metadata failure.
            if (this._type === 'movie') {
                this._renderMovieDetails({ info: this._item });
            } else {
                this._renderSeriesDetails({ info: this._item, episodes: {} });
            }
            if (this._appStyle) {
                this._el.loading.textContent = t('detailsUnavailable');
                this._el.loading.style.display = '';
            }
        }

    }

    /* ═══════════════ MOVIE DETAILS ═══════════════ */

    _renderMovieDetails(data) {
        this._el.loading.style.display = 'none';
        const info = data?.info || data?.movie_data || this._item;
        const merged = { ...this._item, ...info };

        this._renderMeta(merged);
        this._renderPlot(merged.plot || merged.description || '');

        if (this._appStyle) {
            this._art.show(this._item, data);
            const effective = accountScope()?.bridge?.reader.getSnapshot().effective ?? {};
            const percent = moviePercent(viewingPrivacy(), effective, () => PlaybackProgressService.get(this._getHistoryId()));
            const progress = this._el.progress;
            progress.hidden = percent === null;
            if (percent !== null) {
                progress.style.setProperty('--watched', percent + '%');
                progress.setAttribute('aria-valuenow', String(percent));
                progress.textContent = formatters().digits(percent) + '%';
            }
        }

        // Play + fav + reset buttons
        this._el.actions.innerHTML =
            '<button class="details-play" id="details-play">' + PLAY_SVG + ' ' + t('play') + '</button>';
        this._playBtn = this._el.actions.querySelector('#details-play');
        this._actionIdx = 0;
        this._renderFavBtn();
        this._renderResetBtn();
        this._renderFamilyLock();

        // Focus play button
        this._region = 'actions';
        this._setFocus();
    }

    _playMovie() {
        if (this._isDestroyed || !this._accountCurrent() || !this._familyAllowed()) return;
        const item = this._item;
        const info = this._info?.info || this._info?.movie_data || {};
        const merged = { ...item, ...info };
        const rawExt = merged.container_extension || item.container_extension || 'mp4';
        const ext = SUPPORTED_EXT.has(rawExt) ? rawExt : 'mp4';
        const url = VodService.getStreamUrl(item.stream_id || item.id, ext);

        this._container.dispatchEvent(
            new CustomEvent(EVENTS.PLAY_REQUEST, {
                detail: {
                    url,
                    title: merged.name || item.name || '',
                    subtitle: merged.year ? String(merged.year) : '',
                    contentId: String(item.stream_id || item.id),
                    contentType: 'movie',
                    thumbnail: item.stream_icon || item.cover || '',
                },
                bubbles: true,
            })
        );
    }

    /* ═══════════════ SERIES DETAILS ═══════════════ */

    _renderSeriesDetails(data, detailsFocus) {
        this._el.loading.style.display = 'none';
        const merged = { ...this._item, ...data?.info };
        this._renderMeta(merged);
        this._renderPlot(merged.plot || merged.description || '');

        const episodes = data?.episodes || {};
        this._seasonKeys = Object.keys(episodes).sort((a, b) => Number(a) - Number(b));
        if (this._appStyle) {
            this._art.show(this._item, data);
            if (this._seasonKeys.length) {
                const seasons = document.createElement('span');
                seasons.textContent = t('seasons') + ' · ' + formatters().digits(this._seasonKeys.length);
                this._el.meta.appendChild(seasons);
            }
        }
        const seriesId = String(this._item.series_id || this._item.id);
        const watched = viewingPrivacy().hideRecent ? null : this._resolveWatchPosition(seriesId, episodes);
        this._watchPosition = watched && episodes[watched.season]?.[watched.episodeIdx] ? watched : null;

        // Back from the player should return to the episode selected, even if the
        // furthest-watched episode is in a different season or the list changed.
        const savedIndex = detailsFocus
            ? episodes[detailsFocus.season]?.findIndex(ep => String(ep.id) === detailsFocus.episodeId) ?? -1
            : -1;
        this._activeSeason = savedIndex >= 0 ? detailsFocus.season
            : this._watchPosition?.season ?? this._seasonKeys[0] ?? null;
        this._seasonIdx = Math.max(0, this._seasonKeys.indexOf(this._activeSeason));
        this._episodeIdx = savedIndex >= 0 ? savedIndex : this._watchPosition?.episodeIdx ?? 0;

        this._el.seasons.style.display = this._seasonKeys.length ? 'flex' : 'none';
        this._el.episodes.style.display = this._appStyle ? 'block' : 'flex';
        this._renderSeriesActions();
        this._renderSeasonTabs();
        this._renderEpisodes(savedIndex >= 0 ? detailsFocus.scrollTop : 0);
        if (!this._appStyle && savedIndex >= 0) this._el.episodes.scrollTop = detailsFocus.scrollTop;
        this._region = savedIndex >= 0 ? 'episodes' : 'actions';
        this._setFocus();
        this._ensureSeasonVisible();
    }

    _renderSeasonTabs() {
        const container = this._el.seasons;
        container.innerHTML = '';
        container.className = 'details-seasons';
        this._seasonBtns = [];

        for (let i = 0; i < this._seasonKeys.length; i++) {
            const key = this._seasonKeys[i];
            const btn = document.createElement('button');
            btn.className = key === this._activeSeason
                ? 'details-season-btn details-season-btn--active'
                : 'details-season-btn';
            btn.textContent = t('season', { number: formatters().digits(key) });
            btn.dataset.season = key;
            btn.setAttribute('aria-pressed', key === this._activeSeason);

            container.appendChild(btn);
            this._seasonBtns.push(btn);
        }
    }

    _renderEpisodes(scrollTop = 0) {
        this._episodeWindow?.destroy();
        this._episodeWindow = null;
        const container = this._el.episodes;
        container.innerHTML = '';
        container.scrollTop = 0;
        this._episodeEls = [];

        const episodes = this._info?.episodes?.[this._activeSeason] || [];
        if (!episodes.length) {
            container.textContent = this._activeSeason == null
                ? t('noSeriesEpisodes')
                : t('noSeasonEpisodes');
            return;
        }

        if (this._appStyle) {
            this._episodeWindow = createEpisodeWindow({
                style: this._appStyle, metrics: this._metrics, container, items: episodes, scrollTop,
                renderItem: (ep, i) => this._episodeButton(ep, i),
                onWheel: index => {
                    this._episodeIdx = index;
                    this._region = 'episodes';
                    this._setFocus();
                },
            });
            return;
        }

        for (let i = 0; i < episodes.length; i++) {
            const el = this._episodeButton(episodes[i], i);
            container.appendChild(el);
            this._episodeEls.push(el);
        }
    }

    _episodeButton(ep, i) {
        const el = document.createElement('button');
        el.className = 'details-ep';
        el.dataset.idx = i;

        const num = ep.episode_num ?? ep.sort ?? i + 1;
        const title = ep.title || ep.name || t('episode', { number: formatters().digits(num) });
        const duration = ep.info?.duration || '';

        const numSpan = document.createElement('span');
        numSpan.className = 'details-ep__num';
        numSpan.dir = 'ltr';
        numSpan.textContent = formatters().digits(num);

        const body = document.createElement('div');
        body.className = 'details-ep__body';
        const titleSpan = document.createElement('span');
        titleSpan.className = 'details-ep__title';
        titleSpan.dir = 'auto';
        titleSpan.textContent = title;
        body.appendChild(titleSpan);
        if (duration) {
            const durSpan = document.createElement('span');
            durSpan.className = 'details-ep__duration';
            durSpan.dir = 'ltr';
            durSpan.textContent = formatters().digits(duration);
            body.appendChild(durSpan);
        }

        const playIcon = document.createElement('div');
        playIcon.className = 'details-ep__play';
        playIcon.innerHTML = PLAY_SVG;

        el.appendChild(numSpan);
        el.appendChild(body);
        el.appendChild(playIcon);
        if (this._appStyle === 'cinematic') el.disposeArtwork = this._art.still(ep, el);
        return el;
    }

    _switchSeason(index) {
        this._region = 'seasons';
        if (index !== this._seasonIdx) {
            this._seasonBtns[this._seasonIdx].classList.remove('details-season-btn--active');
            this._seasonBtns[this._seasonIdx].setAttribute('aria-pressed', 'false');
            this._seasonIdx = index;
            this._activeSeason = this._seasonKeys[index];
            this._seasonBtns[index].classList.add('details-season-btn--active');
            this._seasonBtns[index].setAttribute('aria-pressed', 'true');
            this._episodeIdx = 0;
            this._renderSeriesActions();
            this._renderEpisodes();
        }
        this._setFocus();
    }

    _renderSeriesActions() {
        const episodes = this._info?.episodes?.[this._activeSeason] || [];
        const resume = this._watchPosition?.season === this._activeSeason
            ? episodes[this._watchPosition.episodeIdx] : null;

        this._actionIdx = 0;
        this._continueBtn = null;
        this._playSeriesBtn = null;
        this._resetBtn = null;
        this._el.actions.innerHTML = '';
        if (resume) {
            const number = resume.episode_num ?? resume.sort ?? (this._watchPosition.episodeIdx + 1);
            const title = resume.title || resume.name || t('episode', { number: formatters().digits(number) });
            this._el.actions.innerHTML =
                '<button class="details-play details-play--continue" id="details-continue">' +
                PLAY_SVG + '<span>' + t('continue') + ' · ' +
                _escapeHtml(t('seasonShort', { number: formatters().digits(this._activeSeason) })) + ' · <bdi>' +
                _escapeHtml(title) + '</bdi></span></button>';
            this._continueBtn = this._el.actions.querySelector('#details-continue');
        } else if (episodes.length) {
            this._el.actions.innerHTML =
                '<button class="details-play" id="details-play-series">' + PLAY_SVG + ' ' + t('play') + '</button>';
            this._playSeriesBtn = this._el.actions.querySelector('#details-play-series');
        }
        this._renderFavBtn();
        this._renderResetBtn();
        this._renderNotifyBtn();
        this._renderFamilyLock();
    }

    _playEpisode(episode) {
        if (this._isDestroyed || !this._accountCurrent() || !this._familyAllowed()) return;
        const rawExt = episode.container_extension || 'mp4';
        const ext = SUPPORTED_EXT.has(rawExt) ? rawExt : 'mp4';
        const url = this._family ? undefined : SeriesService.getEpisodeUrl(episode.id, ext);
        const seriesName = this._item?.name || this._info?.info?.name || '';
        const epTitle = episode.title || episode.name;
        const episodes = this._info?.episodes?.[this._activeSeason] || [];
        const detailsFocus = this._region === 'episodes' ? {
            episodeId: String(episode.id), season: this._activeSeason, scrollTop: this._el.episodes.scrollTop,
        } : null;
        WebOSBackHandler.setDetailsFocus(detailsFocus);

        this._container.dispatchEvent(
            new CustomEvent(EVENTS.PLAY_REQUEST, {
                detail: {
                    url,
                    title: seriesName,
                    subtitle: epTitle ? 'S' + this._activeSeason + ' · ' + epTitle : '',
                    episodeTitle: epTitle,
                    episodeNumber: episode.episode_num ?? episode.sort,
                    episodes,
                    episodeIdx: this._episodeIdx,
                    season: this._activeSeason,
                    contentId: String(episode.id),
                    contentType: 'episode',
                    seriesId: String(this._item.series_id || this._item.id),
                    seriesName,
                    thumbnail: this._item.cover || '',
                },
                bubbles: true,
            })
        );
    }

    /* ═══════════════ DELEGATED CLICK HANDLERS ═══════════════ */

    _onActionClick(e) {
        const idx = this._actions.indexOf(e.target.closest('button'));
        if (idx < 0) return;
        this._region = 'actions';
        this._actionIdx = idx;
        this._setFocus();
        this._navOk();
    }

    _onSeasonClick(e) {
        const btn = e.target.closest('[data-season]');
        if (!btn) return;
        const idx = this._seasonKeys.indexOf(btn.dataset.season);
        if (idx >= 0) this._switchSeason(idx);
    }

    _onEpisodeClick(e) {
        const el = e.target.closest('[data-idx]');
        if (!el) return;
        const idx = Number(el.dataset.idx);
        const episodes = this._info?.episodes?.[this._activeSeason] || [];
        if (episodes[idx]) {
            this._episodeIdx = idx;
            this._region = 'episodes';
            this._setFocus();
            this._playEpisode(episodes[idx]);
        }
    }

    /* ═══════════════ FAVOURITES ═══════════════ */

    _renderFamilyLock() {
        if (!this._family?.prompt) return;
        const button = this._familyLockBtn = document.createElement('button');
        button.type = 'button';
        button.className = 'details-fav';
        button.textContent = familyText(this._family.access.hasLock(this._family.target) ? 'unlock' : 'lock');
        this._el.actions.appendChild(button);
    }

    async _toggleFamilyLock() {
        if (!this._family || !this._familyAllowed()) return;
        const current = () => !this._isDestroyed && this._accountCurrent() && !globalThis.document?.hidden;
        const result = await toggleFamilyLock({ ...this._family, current, invoker: this._familyLockBtn });
        if (!result?.ok || !current()) return;
        if (!this._familyAllowed()) {
            this._hideProtected();
            return;
        }
        this._familyLockBtn.textContent = familyText('lock');
    }

    _buildFavItem() {
        const item = this._item;
        if (this._type === 'movie') {
            const id = item.stream_id || item.id;
            return { id: 'movie:' + id, name: item.name || '', type: 'movie', thumbnail: item.stream_icon || item.cover || '', meta: '' };
        }
        const id = item.series_id || item.id;
        return { id: 'series:' + id, name: item.name || '', type: 'series', thumbnail: item.cover || '', meta: '' };
    }

    _renderFavBtn() {
        if (!this._favItem) return;
        const isFav = FavouritesService.has(this._favItem.id);
        const btn = document.createElement('button');
        btn.id = 'details-fav';
        btn.className = 'details-fav' + (isFav ? ' details-fav--active' : '');
        btn.innerHTML = FAV_SVG + '<span>' + (isFav ? t('favourited') : t('favourite')) + '</span>';
        this._el.actions.appendChild(btn);
        this._favBtn = btn;
    }

    _toggleFav() {
        if (!this._familyAllowed()) return;
        if (this._isDestroyed || !this._accountCurrent()) return;
        if (!this._favItem) return;
        FavouritesService.toggle(this._favItem);
    }

    /* ═══════════════ RESET HISTORY ═══════════════ */

    _getHistoryId() {
        if (this._type === 'movie') {
            return 'movie:' + (this._item.stream_id || this._item.id);
        }
        return 'series:' + (this._item.series_id || this._item.id);
    }

    _renderResetBtn() {
        const historyId = this._getHistoryId();
        if (!historyId || viewingPrivacy().hideRecent) return;
        if (!WatchHistoryService.getById(historyId)) return;
        const btn = document.createElement('button');
        btn.id = 'details-reset';
        btn.className = 'details-reset';
        btn.innerHTML = RESET_SVG + '<span>' + t('resetProgress') + '</span>';
        this._el.actions.appendChild(btn);
        this._resetBtn = btn;
    }

    _resetHistory() {
        if (this._isDestroyed || !this._accountCurrent()) return;
        const historyId = this._getHistoryId();
        WatchHistoryService.remove(historyId);
        if (this._type === 'movie') {
            PlaybackProgressService.clear(historyId);
        }
        this._continueBtn = null;
        this._resetBtn = null;
        if (this._type === 'movie') {
            this._renderMovieDetails(this._info);
        } else {
            this._watchPosition = null;
            this._episodeIdx = 0;
            this._renderSeriesActions();
        }
        this._actionIdx = 0;
        this._region = 'actions';
        this._setFocus();
    }

    /* ═══════════════ EPISODE NOTIFICATIONS ═══════════════ */

    /**
     * Resolves the user's furthest-watched position for a series.
     * History first; falls back to playback progress (history is trimmed at MAX_ENTRIES).
     * Returns { season, episodeIdx } or null.
     */
    _resolveWatchPosition(seriesId, episodes) {
        let entry = WatchHistoryService.getById('series:' + seriesId);

        if (!entry) {
            const latest = PlaybackProgressService.getLatestByPrefix('episode:' + seriesId + ':');
            if (latest && (!accountScope() || PlaybackProgressService.get(latest.key))) {
                // Key format: episode:{seriesId}:{season}:{contentId}
                const parts = latest.key.split(':');
                const season = parts[2];
                const contentId = parts[3];
                const epList = episodes[season] || [];
                const epIdx = epList.findIndex(ep => String(ep.id) === contentId);
                if (epIdx >= 0) {
                    entry = { season, episodeIdx: epIdx };
                }
            }
        }

        return entry && entry.season != null
            ? { season: String(entry.season), episodeIdx: Number(entry.episodeIdx) || 0 }
            : null;
    }

    _renderNotifyBtn() {
        if (this._type !== 'series') return;
        const btn = document.createElement('button');
        btn.id = 'details-notify';
        btn.className = 'details-notify';
        btn.innerHTML = BELL_SVG + '<span></span>';
        this._el.actions.appendChild(btn);
        this._notifyBtn = btn;
        this._updateNotifyButton();
    }

    _updateNotifyButton() {
        const btn = this._notifyBtn;
        if (!btn || !this._accountCurrent()) return;
        const seriesId = String(this._item.series_id || this._item.id);
        const enabled = EpisodeNotificationsService.isEnabled();
        const subscribed = EpisodeNotificationsService.isSubscribed(seriesId);
        this._canSubscribe = subscribed || enabled && (!!this._watchPosition || !!accountScope()?.retention);
        btn.className = 'details-notify' + (subscribed ? ' details-notify--active' : '') +
            (this._canSubscribe ? '' : ' details-notify--disabled');
        btn.disabled = !this._canSubscribe;
        btn.setAttribute?.('aria-pressed', String(subscribed));
        btn.title = enabled ? this._canSubscribe ? '' : t('watchToSubscribe') : t('episodeChecksDisabled');
        const span = btn.querySelector('span');
        if (span) span.textContent = t(enabled ? subscribed ? 'following' : 'notifyMe' :
            subscribed ? 'followingChecksDisabled' : 'episodeChecksDisabled');
    }

    _toggleNotify() {
        if (!this._familyAllowed()) return;
        if (!this._accountCurrent()) return;
        if (this._type !== 'series' || !this._canSubscribe || !this._notifyBtn) return;
        const seriesId = String(this._item.series_id || this._item.id);

        if (EpisodeNotificationsService.isSubscribed(seriesId)) {
            EpisodeNotificationsService.unsubscribe(seriesId);
        } else if (EpisodeNotificationsService.isEnabled()) {
            // Baseline = episodes up to and including the last-watched one.
            // Anything after that position (existing or future) counts as "new".
            const episodes = this._info?.episodes || {};
            const pos = this._watchPosition;
            const baselineIds = [];
            for (const seasonKey of Object.keys(episodes)) {
                const seasonNum = Number(seasonKey);
                const list = episodes[seasonKey] || [];
                for (let i = 0; i < list.length; i++) {
                    if (pos) {
                        const posSeason = Number(pos.season);
                        if (seasonNum > posSeason || (seasonNum === posSeason && i > pos.episodeIdx)) {
                            continue;
                        }
                    }
                    baselineIds.push(String(list[i].id));
                }
            }
            EpisodeNotificationsService.subscribe({
                id: seriesId,
                name: this._item?.name || this._info?.info?.name || '',
                cover: this._item?.cover || this._info?.info?.cover || '',
            }, baselineIds);
        }

        this._updateNotifyButton();
    }

    /* ═══════════════ SHARED RENDERING ═══════════════ */

    _renderMeta(info) {
        const parts = [];
        if (info.year || info.releasedate || info.releaseDate) {
            parts.push('<span>' + _escapeHtml(formatters().digits(info.year || info.releasedate || info.releaseDate)) + '</span>');
        }
        if (info.duration) {
            parts.push('<span>' + _escapeHtml(formatters().digits(info.duration)) + '</span>');
        }
        if (info.genre) {
            parts.push('<bdi>' + _escapeHtml(info.genre) + '</bdi>');
        }
        if (info.rating || info.rating_5based) {
            const r = info.rating || info.rating_5based;
            parts.push('<span class="details-rating">★ ' + _escapeHtml(formatters().digits(r)) + '</span>');
        }
        this._el.meta.innerHTML = parts.join('');
    }

    _renderPlot(value) {
        const plot = typeof value === 'string' ? value.trim() : '';
        if (this._appStyle === 'quick-browse' && this._type === 'movie') this._el.storyLabel.hidden = !plot;
        this._el.plot.textContent = plot;
        this._el.plot.style.display = plot ? '' : 'none';
    }

    /* ═══════════════ NAVIGATION ═══════════════ */

    get _actions() {
        return [this._playBtn, this._continueBtn, this._playSeriesBtn, this._favBtn, this._resetBtn, this._notifyBtn, this._familyLockBtn]
            .filter(button => button && !button.disabled);
    }

    _canScroll(region) {
        const panel = this._el[region];
        return panel.clientHeight > 0 && panel.scrollHeight > panel.clientHeight + 1;
    }

    _moveSeries(dx, dy) {
        const move = moveInSeries({
            style: this._appStyle, region: this._region, dx, dy,
            season: this._seasonIdx, seasons: this._seasonKeys.length,
            episode: this._episodeIdx, count: this._info?.episodes?.[this._activeSeason]?.length ?? 0,
            columns: this._episodeWindow?.columns ?? 1,
        });
        if (!move) return;
        if (move.season !== undefined) return this._switchSeason(move.season);
        if (move.episode !== undefined) {
            this._episodeIdx = move.episode;
            this._region = 'episodes';
        } else {
            this._region = move.region;
        }
        this._setFocus();
    }

    _navVertical(direction) {
        if (this._appStyle && (this._region === 'seasons' || this._region === 'episodes')) {
            return this._moveSeries(0, direction);
        }
        if (this._region === 'episodes') {
            if (this._episodeIdx === 0 && direction < 0) {
                this._region = 'seasons';
            } else {
                this._episodeIdx = Math.min(this._episodeIdx + direction, this._episodeEls.length - 1);
            }
        } else if (this._region === 'seasons') {
            if (direction < 0) this._region = 'actions';
            else if (this._episodeEls.length) this._region = 'episodes';
        } else if (this._region === 'actions' && direction > 0 && this._seasonBtns.length) {
            this._region = 'seasons';
        } else {
            if (this._region === 'title' || this._region === 'plot') {
                const panel = this._el[this._region];
                const step = Math.floor(panel.clientHeight * (this._region === 'title' ? 0.5 : 0.75));
                const next = Math.max(0, Math.min(panel.scrollHeight - panel.clientHeight, panel.scrollTop + direction * step));
                if (next !== panel.scrollTop) {
                    panel.scrollTop = next;
                    this._setFocus();
                    return;
                }
            }

            const text = ['title', 'plot'].filter(region => this._canScroll(region));
            const regions = ['back', ...text];
            if (this._actions.length) regions.push('actions');
            // With no seasons underneath, Down on a movie is also a shortcut to read more.
            if (this._region === 'actions' && direction > 0 && text.length) this._region = text[0];
            else this._region = regions[regions.indexOf(this._region) + direction] || this._region;
        }
        this._setFocus();
    }

    _navHorizontal(direction) {
        if (this._appStyle && (this._region === 'seasons' || this._region === 'episodes')) {
            return this._moveSeries(direction, 0);
        }
        if (this._region === 'actions') {
            this._actionIdx = Math.max(0, Math.min(this._actions.length - 1, this._actionIdx + direction));
            this._setFocus();
        } else if (this._region === 'seasons') {
            const index = this._seasonIdx + direction;
            if (index >= 0 && index < this._seasonKeys.length) this._switchSeason(index);
        }
    }

    _navOk() {
        if (this._region === 'back') return this._goBack();
        if (this._region === 'title' || this._region === 'plot') {
            this._region = this._actions.length ? 'actions' : 'back';
            this._setFocus();
            return;
        }
        if (this._region === 'seasons') {
            if (this._appStyle === 'sidebar') return this._moveSeries(1, 0);
            return this._navVertical(1);
        }
        if (this._region === 'actions') {
            const action = this._actions[this._actionIdx];
            if (!action) return;
            if (action === this._familyLockBtn) return this._toggleFamilyLock();
            if (action === this._favBtn) return this._toggleFav();
            if (action === this._notifyBtn) return this._toggleNotify();
            if (action === this._resetBtn) return this._resetHistory();
            if (action === this._playBtn) return this._playMovie();
            this._episodeIdx = action === this._continueBtn ? this._watchPosition.episodeIdx : 0;
        }
        const episode = this._info?.episodes?.[this._activeSeason]?.[this._episodeIdx];
        if (episode) this._playEpisode(episode);
    }

    _goBack(event) {
        if (this._appStyle) return WebOSBackHandler.requestBack(event);
        window.history.back();
    }

    /* ═══════════════ FOCUS MANAGEMENT ═══════════════ */

    _setFocus() {
        let target;
        switch (this._region) {
            case 'actions': target = this._actions[this._actionIdx]; break;
            case 'seasons': target = this._seasonBtns[this._seasonIdx]; break;
            case 'episodes':
                target = this._episodeWindow?.focusTarget(this._episodeIdx) ?? this._episodeEls[this._episodeIdx];
                break;
            default: target = this._el[this._region];
        }
        if (!target) {
            this._region = 'back';
            target = this._el.back;
        }

        if (target !== this._focused) {
            this._focused?.classList.remove('focused');
            this._focused = target;
            target.classList.add('focused');
            target.focus({ preventScroll: true });
        }

        if (this._region === 'seasons') this._ensureSeasonVisible();
        if (this._appStyle && this._region === 'actions') this._revealButton(this._el.actions, target);
        if (!this._episodeWindow && this._region === 'episodes') {
            const panel = this._el.episodes;
            const top = target.offsetTop;
            const bottom = top + target.offsetHeight;
            if (top < panel.scrollTop) panel.scrollTop = top;
            else if (bottom > panel.scrollTop + panel.clientHeight) panel.scrollTop = bottom - panel.clientHeight;
        }

        const hint = this._el.hint;
        if (this._region === 'title' || this._region === 'plot') {
            const percent = Math.round(target.scrollTop * 100 / (target.scrollHeight - target.clientHeight));
            hint.textContent = t('scrollProgress', { count: formatters().number(percent) });
        } else if (this._region === 'actions' && (this._canScroll('plot') || this._canScroll('title'))) {
            hint.textContent = t('readMore');
        } else if (hint.textContent) {
            hint.textContent = '';
        }
    }

    _ensureSeasonVisible() {
        const button = this._seasonBtns[this._seasonIdx];
        if (!button) return;
        this._revealButton(this._el.seasons, button, this._appStyle === 'sidebar');
    }

    _revealButton(panel, button, vertical = false) {
        const viewport = panel.getBoundingClientRect?.();
        const target = button.getBoundingClientRect?.();
        if (!viewport || !target) return;
        if (vertical) {
            if (target.top < viewport.top) panel.scrollTop += target.top - viewport.top;
            else if (target.bottom > viewport.bottom) panel.scrollTop += target.bottom - viewport.bottom;
            return;
        }
        if (target.left < viewport.left) panel.scrollLeft += target.left - viewport.left;
        else if (target.right > viewport.right) panel.scrollLeft += target.right - viewport.right;
    }

    /* ═══════════════ KEY HANDLER ═══════════════ */

    _onKey(e) {
        const action = mapRemoteEvent(e);
        if (!action) return;

        if (this._appStyle && e.repeat && [RemoteActions.BACK, RemoteActions.OK, RemoteActions.RED].includes(action)) {
            e.preventDefault();
            return;
        }

        switch (action) {
            case RemoteActions.BACK:
                e.preventDefault();
                this._goBack(e);
                return;

            case RemoteActions.UP:
                e.preventDefault();
                this._navVertical(-1);
                return;

            case RemoteActions.DOWN:
                e.preventDefault();
                this._navVertical(1);
                return;

            case RemoteActions.LEFT:
                e.preventDefault();
                this._navHorizontal(isRtl() ? 1 : -1);
                return;

            case RemoteActions.RIGHT:
                e.preventDefault();
                this._navHorizontal(isRtl() ? -1 : 1);
                return;

            case RemoteActions.OK:
                e.preventDefault();
                this._navOk();
                return;

            case RemoteActions.RED:
                e.preventDefault();
                this._toggleFav();
                return;
        }
    }
}

/* ═══════════════ UTILS ═══════════════ */

function _escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function _escapeAttr(str) {
    return String(str).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export default MediaDetailsPage;
