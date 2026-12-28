import { fixture } from './SettingsDom.js';
import MediaDetailsPage from '../../src/pages/details/MediaDetailsPage.js';
import VodService from '../../src/api/VodService.js';
import SeriesService from '../../src/api/SeriesService.js';
import Watch from '../../src/services/WatchHistoryService.js';
import Favourites from '../../src/services/FavouritesService.js';
import Progress from '../../src/services/PlaybackProgressService.js';
import Notifications from '../../src/services/EpisodeNotificationsService.js';
import { EVENTS } from '../../src/config/AppConstants.js';
import { layoutMetrics } from '../../src/utils/LayoutMetrics.js';

export function detailsFixture(t, style, lang = 'en', size = 100) {
    const dom = fixture(t, { beforeCleanup: () => page.destroy() });
    const { doc, app } = dom;
    doc.documentElement.lang = lang;
    const element = dom.element;
    doc.createElement = tag => Object.assign(element(tag), {
        insertBefore(child, before) {
            if (!before) return this.appendChild(child);
            child.remove();
            this.children.splice(this.children.indexOf(before), 0, child);
            child.parent = this;
        },
    });
    const original = [globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame];
    globalThis.requestAnimationFrame = setImmediate;
    globalThis.cancelAnimationFrame = clearImmediate;
    t.after(() => { [globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame] = original; });
    const page = new MediaDetailsPage('none', undefined, style, layoutMetrics(size));
    const render = page._cacheDom.bind(page);
    page._cacheDom = () => {
        render();
        for (const el of Object.values(page._el)) {
            Object.assign(el, { clientHeight: 360, scrollHeight: 360, scrollTop: 0, scrollLeft: 0 });
        }
    };
    const season = Array.from({ length: 1200 }, (_, i) => ({ id: String(1000 + i), sort: i + 1 }));
    const episodes = { 1: season, 2: [], 3: [{ id: '9000' }] };
    const info = t.mock.method(SeriesService, 'getInfo', async () => ({ info: { plot: 'Synopsis' }, episodes }));
    t.mock.method(VodService, 'getInfo', async () => ({ info: { plot: 'Synopsis' } }));
    t.mock.method(SeriesService, 'getEpisodeUrl', () => 'synthetic');
    t.mock.method(Watch, 'getById', () => null);
    t.mock.method(Progress, 'getLatestByPrefix', () => null);
    t.mock.method(Progress, 'get', () => ({ currentTime: 120, duration: 300 }));
    t.mock.method(Favourites, 'has', () => false);
    t.mock.method(Notifications, 'isEnabled', () => false);
    t.mock.method(Notifications, 'isSubscribed', () => false);
    const play = [];
    app.addEventListener(EVENTS.PLAY_REQUEST, event => play.push(event.detail));
    const mount = (type, detailsFocus) => page.mount(app, { item: { id: '78', name: 'Example' }, type, detailsFocus });
    return { ...dom, page, mount, play, info, season };
}
