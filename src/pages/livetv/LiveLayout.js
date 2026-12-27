import { EVENTS, PAGES } from '../../config/AppConstants.js';
import { sectionHeader } from '../../components/BrowseLayout/StyleViews.js';
import { translate as t } from '../../i18n/translate.js';

function button(text, label, run) {
    const el = document.createElement('button');
    el.type = 'button';
    el.textContent = text;
    el.setAttribute('aria-label', label);
    el.addEventListener('click', run);
    return el;
}

/** Reuse the existing controls and arrange them before the player is mounted. */
export function mountLiveLayout(container, style, controls, actions) {
    const q = selector => container.querySelector(selector);
    q('.livetv-page').dataset.liveStyle = style;
    const tools = document.createElement('div');
    tools.className = 'live-tools';
    for (const el of [controls.outputAuto, q('#guide-summary-actions'), q('.info-panel__actions'), controls.familyLock]) {
        tools.append(el);
    }
    controls.playerPanel.append(tools);
    if (style === 'sidebar') return;

    controls.drawer = q('.livetv-sidebar');
    controls.drawer.hidden = true;
    const bar = document.createElement('div');
    bar.className = 'live-selector';
    controls.category = button(t('categories'), t('categories'), actions.open);
    controls.category.setAttribute('aria-controls', 'category-list');
    controls.category.dir = 'auto';
    bar.append(button('‹', t('previous'), () => actions.step(-1)), controls.category,
        button('›', t('next'), () => actions.step(1)));
    q('.livetv-channels').prepend(bar);
    if (style === 'quick-browse') {
        q('.livetv-topbar__right').prepend(q('#ch-search-wrap'));
        return;
    }

    const nav = sectionHeader(PAGES.LIVETV, target => {
        if (!actions.canVisit(target)) return;
        container.dispatchEvent(new CustomEvent(EVENTS.HOME_NAVIGATE, { bubbles: true, detail: { target } }));
    }, { playlist: actions.playlist, settings: !actions.playlist });
    q('.livetv-topbar__left').hidden = true;
    q('.livetv-topbar').prepend(nav.root);
    return nav.buttons;
}
