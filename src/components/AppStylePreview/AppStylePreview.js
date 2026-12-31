import { settingsIcon } from '../../pages/settings/SettingsIcons.js';

const SECTION_ICONS = { live: 'live', movies: 'player', series: 'library' };
const SECTIONS = Object.keys(SECTION_ICONS);
const NAVIGATION = ['home', ...SECTIONS];
const PREFIX = 'app-style-preview__';

function node(tag, role, text) {
    const element = document.createElement(tag);
    element.className = PREFIX + role;
    if (text) element.textContent = text;
    return element;
}

function navigation(t, current = 'home') {
    const bar = node('div', 'navigation');
    for (const section of NAVIGATION) {
        const tab = node('span', 'tab', t('appStylePreview.' + section));
        if (section === current) tab.classList.add(PREFIX + 'selected');
        bar.append(tab);
    }
    return bar;
}

function hero(t) {
    const feature = node('div', 'hero');
    const name = node('strong', 'program', t('sampleProgram'));
    const resume = node('span', 'resume', t('sampleAction'));
    resume.append(settingsIcon('play'));
    feature.append(name, resume);
    return feature;
}

function recent(t) {
    const row = node('div', 'row');
    const tiles = node('div', 'tiles');
    for (const scene of ['dusk', 'ridge', 'lake', 'night']) {
        const tile = node('span', 'tile');
        tile.dataset.scene = scene;
        tiles.append(tile);
    }
    row.append(node('strong', 'row-title', t('appStylePreview.recent')), tiles);
    return row;
}

function sections(t) {
    const cards = node('div', 'sections');
    for (const section of SECTIONS) {
        const card = node('span', 'section', t('appStylePreview.' + section));
        card.append(settingsIcon(SECTION_ICONS[section]));
        cards.append(card);
    }
    return cards;
}

function episodes(t) {
    const row = node('div', 'row');
    const list = node('div', 'episodes');
    for (const scene of ['ridge', 'night']) {
        const episode = node('div', 'episode');
        const thumbnail = node('span', 'tile');
        thumbnail.dataset.scene = scene;
        episode.append(thumbnail, node('span', 'episode-lines'));
        list.append(episode);
    }
    row.append(node('strong', 'row-title', t('appStylePreview.episodes')), list);
    return row;
}

const layouts = {
    sidebar(t, screen) {
        const main = node('div', 'main');
        main.append(hero(t), recent(t));
        screen.append(navigation(t), main);
    },
    cinematic(t, screen) {
        screen.append(navigation(t), hero(t), recent(t));
    },
    'quick-browse'(t, screen) {
        screen.append(sections(t), recent(t), episodes(t));
    },
};

function sampleLabels(t, role, labels) {
    const group = node('div', role);
    for (const label of labels) group.append(node('span', 'chip', t('appStylePreview.' + label)));
    return group;
}

function live(t, screen, style) {
    const list = sampleLabels(t, 'sample-list', ['now', 'news', 'sports']);
    const content = node('div', 'main');
    content.append(hero(t), sampleLabels(t, 'sample-tabs', ['guide', 'now']));
    if (style === 'sidebar') screen.append(list, content);
    else if (style === 'cinematic') screen.append(navigation(t, 'live'), content, list);
    else screen.append(sampleLabels(t, 'sample-tabs', ['all', 'news', 'sports']), list, content);
}

function catalogue(t, screen, style, section) {
    const content = node('div', 'main');
    const posters = node('div', 'sample-posters');
    for (const scene of ['ridge', 'night', 'lake', 'dusk', 'ridge', 'night']) {
        const tile = node('span', 'tile');
        tile.dataset.scene = scene;
        if (section === 'series' && ['ridge', 'lake'].includes(scene)) {
            tile.append(node('span', 'episode-badge', t('appStylePreview.episodes')));
        }
        posters.append(tile);
    }
    const categories = ['all', 'drama'];
    content.append(sampleLabels(t, 'sample-tabs', ['search', ...categories]), posters);
    if (style === 'sidebar') screen.append(sampleLabels(t, 'sample-list', categories), content);
    else if (style === 'cinematic') screen.append(navigation(t, section), hero(t), content);
    else screen.append(content);
}

function details(t, screen, style, section) {
    const series = section === 'seriesDetails';
    const summary = node('div', 'sample-summary');
    const poster = node('span', 'tile');
    poster.dataset.scene = series ? 'night' : 'ridge';
    const info = node('div', 'main');
    const story = series ? null : node('p', 'sample-story', t('appStylePreview.story'));
    const quickMovie = !series && style === 'quick-browse';
    info.append(node('strong', 'program', t(series ? 'appStylePreview.seriesTitle' : 'appStylePreview.movieTitle')));
    if (story && style === 'sidebar') info.append(story);
    info.append(node('span', 'sample-progress'),
        sampleLabels(t, quickMovie ? 'sample-actions' : 'sample-tabs', ['play', 'favourite']));
    summary.append(poster, info);
    const seasonKeys = ['season1', 'season2', 'season3'];
    const episodeKeys = ['episode1', 'episode2', 'episode3'];
    if (style === 'sidebar' && series) {
        const main = node('div', 'main');
        main.append(summary, sampleLabels(t, 'sample-list', episodeKeys));
        screen.append(sampleLabels(t, 'sample-list', seasonKeys), main);
    } else {
        if (style === 'cinematic') screen.append(navigation(t, series ? 'series' : 'movies'));
        screen.append(summary);
        if (series) screen.append(sampleLabels(t, 'sample-tabs', seasonKeys),
            sampleLabels(t, style === 'quick-browse' ? 'sample-tabs' : 'sample-list', episodeKeys));
    }
    if (quickMovie) {
        const region = node('div', 'sample-story');
        region.append(node('strong', 'sample-story-title', t('appStylePreview.storyTitle')),
            node('p', 'sample-story-text', t('appStylePreview.story')));
        screen.append(region);
    } else if (story && style === 'cinematic') screen.append(story);
}

function renderScreen(t, screen, style, section) {
    if (!section || section === 'home') layouts[style](t, screen);
    else if (section === 'live') live(t, screen, style);
    else if (section === 'movies' || section === 'series') catalogue(t, screen, style, section);
    else details(t, screen, style, section);
}

/** Render a local screen sample using bundled artwork and inherited appearance tokens. */
export function createAppStylePreview(translate, value, section) {
    const sample = document.createElement('figure');
    sample.className = 'settings-appearance-sample app-style-preview';
    const heading = node('span', 'heading', translate('sampleHeading'));
    heading.append(settingsIcon('preview'));
    if (section) {
        sample.dataset.screen = section;
        heading.append(node('span', 'screen-name', translate('settings.appearance.screenStyle.' + section + '.name')));
    }
    let screen = node('div', 'screen');
    const caption = node('figcaption', 'caption');
    caption.setAttribute('role', 'status');
    sample.append(heading, screen, caption);

    function show(style) {
        if (!Object.prototype.hasOwnProperty.call(layouts, style)) return { ok: false };
        const next = node('div', 'screen');
        next.setAttribute('aria-hidden', 'true');
        renderScreen(translate, next, style, section);
        sample.replaceChild(next, screen);
        screen = next;
        sample.dataset.appStyle = style;
        caption.textContent = section ? translate('appStylePreview.screen.' + section) + ' · ' : translate('appStylePreview.' + style);
        if (section) caption.append(node('strong', 'style-name', translate('settings.appearance.appStyle.value.' + style)));
        return { ok: true };
    }

    show(value);
    return { sample, show };
}
