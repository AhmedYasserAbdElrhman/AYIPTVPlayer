import { featuredContent, sectionHeader } from '../../components/BrowseLayout/StyleViews.js';
import { PAGES } from '../../config/AppConstants.js';
import { formatters, isRtl } from '../../i18n/formatters.js';
import { countLabel, translate as t } from '../../i18n/translate.js';
import { RemoteActions as Key } from '../../input/RemoteActions.js';

function button(label, action, text = t(label)) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'home-row__tab focusable';
    el.textContent = text;
    el.setAttribute('aria-label', t(label));
    el.addEventListener('click', action);
    return el;
}

function mountEpisodeCount(label) {
    const badge = document.createElement('span');
    badge.className = 'home-episode-count';
    badge.dir = 'ltr';
    badge.hidden = true;
    badge.setAttribute('aria-hidden', 'true');
    label.append(badge);
    return count => {
        badge.hidden = count === 0;
        badge.textContent = count ? formatters().number(count) : '';
        label.classList.toggle('home-row__tab--counted', count > 0);
        const suffix = count ? (isRtl() ? '، ' : ', ') + countLabel('series', count) : '';
        label.setAttribute('aria-label', t('newEpisodes') + suffix);
    };
}

function arrows(root, step) {
    const prev = button('previous', () => step(-1), isRtl() ? '›' : '‹');
    const next = button('next', () => step(1), isRtl() ? '‹' : '›');
    for (const arrow of [prev, next]) arrow.classList.add('home-step');
    root.append(prev, next);
    return [prev, next];
}

/** Reuse the mounted template, its translations and the controller's card lists. */
export function createHomeView(style, container, els, actions) {
    const root = container.querySelector('.home-page');
    root.dataset.homeStyle = style;
    const content = container.querySelector('#row-content');
    const caption = content.querySelector('.home-row__header');
    const controls = document.createElement('div');
    controls.className = 'home-steps';
    arrows(controls, delta => actions.step(null, delta));
    caption.append(controls);
    if (style === 'quick-browse') {
        const episodeControls = document.createElement('div');
        episodeControls.className = 'home-steps';
        arrows(episodeControls, delta => actions.step(3, delta));
        els.newEpisodesSection.querySelector('.home-row__header').append(episodeControls);
        const title = els.newEpisodesSection.querySelector('.home-row__title');
        title.setAttribute('role', 'heading');
        title.setAttribute('aria-level', '2');
        return { controls, episodeControls, setEpisodeCount: mountEpisodeCount(title) };
    }

    const view = { controls };
    const layout = container.querySelector('.home-layout');
    const tabEpisodes = view.tabEpisodes = button('newEpisodes', actions.episodes);
    tabEpisodes.hidden = true;
    view.setEpisodeCount = mountEpisodeCount(tabEpisodes);
    if (style === 'sidebar') {
        const rail = view.rail = document.createElement('nav');
        rail.className = 'home-rail';
        view.home = button('home', () => actions.navigate(PAGES.HOME));
        view.home.setAttribute('aria-current', 'page');
        rail.append(view.home, els.cardLive, els.cardMovies, els.cardSeries, els.tabRecent,
            els.tabFavourites, tabEpisodes, els.btnSettings, els.btnLogout);
        layout.append(rail);
        view.heading = document.createElement('h2');
        view.heading.className = 'home-row__title';
        caption.append(view.heading);
    } else {
        view.header = sectionHeader(PAGES.HOME, actions.navigate, { playlist: !!actions.playlist });
        els.btnSettings.remove();
        els.btnSettings = view.header.buttons[view.header.buttons.length - 1];
        view.header.root.append(els.btnLogout, els.time);
        layout.append(view.header.root);
        container.querySelector('.home-row__tabs').append(tabEpisodes);
    }

    const feature = view.feature = featuredContent();
    const play = button('play', actions.open);
    play.classList.add('home-play');
    const favourite = button('toggleFavourite', actions.toggle, '♡');
    favourite.classList.add('home-heart');
    feature.actions.append(play, favourite);
    const steps = arrows(feature.actions, actions.rotate);
    const progress = document.createElement('div');
    progress.className = 'home-progress';
    const bar = document.createElement('div');
    bar.className = 'recent-card__progress-bar';
    const time = document.createElement('span');
    progress.append(bar, time);
    feature.actions.append(progress);
    container.querySelector('.home-content').append(feature.root);

    view.present = (item, multiple) => {
        feature.show(item);
        const resume = item?.seconds != null;
        play.textContent = t(!item?.id ? 'live' : resume ? 'continue' : 'play');
        play.setAttribute('aria-label', play.textContent);
        favourite.hidden = !item?.id;
        favourite.textContent = item?.favourite ? '♥' : '♡';
        favourite.setAttribute('aria-pressed', String(!!item?.favourite));
        steps.forEach(step => { step.hidden = !multiple; });
        progress.hidden = !resume;
        bar.style.width = resume ? item.progress + '%' : '0%';
        time.textContent = resume ? t('resumeFrom') + ' ' + formatters().elapsed(item.seconds) : '';
        return [play, favourite, ...steps].filter(control => !control.hidden);
    };

    view.showTab = (active, hasEpisodes) => {
        const episodes = active === tabEpisodes;
        for (const tab of [els.tabRecent, els.tabFavourites, tabEpisodes]) {
            tab.classList.toggle('home-row__tab--active', tab === active);
            tab.setAttribute('aria-pressed', String(tab === active));
        }
        if (view.heading) view.heading.textContent = t(episodes ? 'newEpisodes' :
            active === els.tabRecent ? 'lastWatched' : 'favourites');
        tabEpisodes.hidden = !hasEpisodes;
        content.classList.toggle('home-row--episodes', episodes);
        els.newEpisodesSection.style.display = episodes ? 'flex' : 'none';
        els.recentList.classList.toggle('home-row__list--hidden', active !== els.tabRecent);
        els.favouritesList.classList.toggle('home-row__list--hidden', active !== els.tabFavourites);
    };
    return view;
}

/**
 * Rows 0–4 keep their original controller roles. Row 5 holds the feature.
 * The rail combines sections, tabs and account actions into one vertical track.
 */
export function homeMove(view, rows, row, col, action, activeTab, savedCol) {
    const forward = action === (isRtl() ? Key.LEFT : Key.RIGHT);
    const horizontal = forward || action === (isRtl() ? Key.RIGHT : Key.LEFT);
    const delta = forward || action === Key.DOWN ? 1 : -1;
    const featured = !!view.feature;
    const items = view.tabEpisodes && activeTab === view.tabEpisodes ? 3 : 2;
    const cards = () => rows[items].length ? [items, Math.min(savedCol, rows[items].length - 1)] : null;
    const tab = [1, rows[1].indexOf(activeTab)];
    const side = [0, 1, 4];
    if (view.rail && side.includes(row)) {
        if (horizontal) return forward ? (row === 1 && cards()) || [5, 0] : null;
        const index = side.indexOf(row);
        if (rows[row][col + delta]) return [row, col + delta];
        const next = side[index + delta];
        return next == null ? null : [next, delta > 0 ? 0 : rows[next].length - 1];
    }
    if (horizontal) {
        if (rows[row][col + delta]) return [row, col + delta];
        if (view.rail && !forward) return row === 5 ? [0, 0] : tab;
        if (view.header && row === 0 && forward) return [4, 0];
        if (view.header && row === 4 && !forward) return [0, rows[0].length - 1];
        return null;
    }
    if (featured) {
        if (row === 0 || row === 4) {
            if (delta < 0) return null;
            view.lastHeader = [row, col];
            return [5, 0];
        }
        if (row === 5) return delta > 0 ? (view.rail ? cards() || tab : tab) : view.lastHeader ?? [0, 0];
        if (row === 1) return delta > 0 ? cards() : [5, 0];
        return delta < 0 ? (view.rail ? [5, 0] : tab) : null;
    }
    let next = row + delta;
    while (rows[next] && !rows[next].length) next += delta;
    if (!rows[next]) return null;
    if (next === 1) return tab;
    return next === 2 ? cards() : [next, delta > 0 ? 0 : Math.min(col, rows[next].length - 1)];
}
