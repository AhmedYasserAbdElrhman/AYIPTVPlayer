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

function navigation(t) {
    const bar = node('div', 'navigation');
    for (const section of NAVIGATION) {
        const tab = node('span', 'tab', t('appStylePreview.' + section));
        if (section === 'home') tab.classList.add(PREFIX + 'selected');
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

/** Render a static Home miniature using local sample artwork and the inherited appearance tokens. */
export function createAppStylePreview(translate, value) {
    const sample = document.createElement('figure');
    sample.className = 'settings-appearance-sample app-style-preview';
    const heading = node('span', 'heading', translate('sampleHeading'));
    heading.append(settingsIcon('preview'));
    let screen = node('div', 'screen');
    const caption = node('figcaption', 'caption');
    caption.setAttribute('role', 'status');
    sample.append(heading, screen, caption);

    function show(style) {
        if (!Object.prototype.hasOwnProperty.call(layouts, style)) return { ok: false };
        const next = node('div', 'screen');
        next.setAttribute('aria-hidden', 'true');
        layouts[style](translate, next);
        sample.replaceChild(next, screen);
        screen = next;
        sample.dataset.appStyle = style;
        caption.textContent = translate('appStylePreview.' + style);
        return { ok: true };
    }

    show(value);
    return { sample, show };
}
