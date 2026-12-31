import assert from 'node:assert/strict';

export default async function catalogueRestore({ tab }) {
    const failures = [];
    const check = async (name, run) => {
        try {
            await run();
            console.log('PASS', name);
        } catch (error) {
            failures.push(new Error(name, { cause: error }));
            console.log('FAIL', name, error.message);
        }
    };
    const title = '#grid-search';
    const category = '.catalogue-category-input';
    const previous = '.catalogue-strip-arrow:first-child';
    const next = '.catalogue-strip-arrow:last-child';

    await tab.evaluate(() => startApp());
    async function open(page, style, language) {
        await tab.evaluate(([p, s, l]) => openFixture(p, s, l, l === 'ar' ? 130 : 100), [page, style, language]);
        await tab.waitForSelector('.mcard');
    }

    const state = () => tab.evaluate(() => {
        const page = sampleApp._currentPage;
        const focused = document.querySelector('.focused');
        return {
            title: document.querySelector('#grid-search')?.value,
            titleQuery: page._searchQ,
            category: document.querySelector('.catalogue-category-input')?.value,
            categoryQuery: page._categoryQ,
            active: document.activeElement.matches('#grid-search') ? '#grid-search' :
                document.activeElement.matches('.catalogue-category-input') ? '.catalogue-category-input' :
                document.activeElement.tagName,
            aligned: document.activeElement === focused,
            locked: focused?.dataset.familyProtected === 'true',
            activeCategory: page._activeCatId,
            focusedId: page.getState?.().focusedId,
            editing: !!page._inputActive,
            titles: page._viewItems?.length,
            categories: page._visCatEls?.length,
        };
    });

    async function waitForTitleFilter() {
        await tab.waitForFunction(() => sampleApp._currentPage._searchTid === null);
    }

    async function beginReturn(page) {
        await tab.click('.mcard');
        await tab.waitForSelector('.details-page');
        await tab.evaluate(async page => {
            const { default: service } = await import(page === 'movies' ? '/src/api/VodService.js' : '/src/api/SeriesService.js');
            const getCategories = service.getCategories;
            delete window.releaseCatalogueReturn;
            service.getCategories = async (...args) => {
                service.getCategories = getCategories;
                await new Promise(resolve => window.releaseCatalogueReturn = resolve);
                return getCategories.apply(service, args);
            };
            history.back();
        }, page);
        await tab.waitForFunction(() => !!window.releaseCatalogueReturn);
    }

    async function finishReturn() {
        await tab.evaluate(() => window.releaseCatalogueReturn());
        await tab.waitForFunction(() => sampleApp._currentPage._restoreState === null);
        return state();
    }

    async function typeQuery(value) {
        await tab.keyboard.type(value || 'temporary');
        if (!value) {
            await tab.keyboard.press('Home');
            await tab.keyboard.down('Shift');
            try { await tab.keyboard.press('End'); }
            finally { await tab.keyboard.up('Shift'); }
            await tab.keyboard.press('Backspace');
        }
    }

    async function edit(selector, value) {
        await tab.click(selector);
        await typeQuery(value);
    }

    for (const [page, language, value] of [
        ['movies', 'en', 'The Long Coast'], ['series', 'ar', 'zzq-no-title'], ['movies', 'ar', ''],
    ]) {
        await check(page + ' ' + language + ' delayed return keeps the latest title edit ' + JSON.stringify(value), async () => {
            await open(page, 'cinematic', language);
            await edit(title, 'Sky');
            await waitForTitleFilter();
            const item = await tab.$eval('.mcard', card => card.dataset.id);
            await beginReturn(page);
            let after;
            try {
                await tab.keyboard.press('ArrowDown');
                await tab.keyboard.press('Enter');
                assert.equal((await state()).active, title);
                await typeQuery(value);
                assert.equal((await state()).titleQuery, value);
            } finally {
                after = await finishReturn();
            }
            assert.equal(after.title, value);
            assert.equal(after.titleQuery, value);
            assert.equal(after.active, title);
            assert.equal(after.editing, true);
            const expectedCount = value === '' ? 1800 : value === 'zzq-no-title' ? 0 : 150;
            assert.equal(after.titles, expectedCount);
            if (value === '') assert.equal(after.focusedId, item);
        });
    }

    for (const [page, style, language, value] of [
        ['movies', 'sidebar', 'en', 'Collection 05'],
        ['series', 'quick-browse', 'ar', 'zzq-no-category'],
        ['series', 'sidebar', 'ar', ''],
        ['movies', 'quick-browse', 'en', null],
    ]) {
        await check(page + ' ' + style + ' ' + language + ' category restoration ' + JSON.stringify(value), async () => {
            await open(page, style, language);
            await edit(category, 'Collection 01');
            await tab.keyboard.press('Escape');
            await edit(title, 'Sky');
            await waitForTitleFilter();
            const item = await tab.$eval('.mcard', card => card.dataset.id);
            await beginReturn(page);
            let after;
            try {
                if (value === null) await tab.focus(category);
                else {
                    await edit(category, value);
                    assert.equal((await state()).categoryQuery, value);
                }
            } finally {
                after = await finishReturn();
            }
            assert.equal(after.category, value ?? 'Collection 01');
            assert.equal(after.categoryQuery, value ?? 'Collection 01');
            assert.equal(after.title, 'Sky');
            assert.equal(after.titleQuery, 'Sky');
            assert.equal(after.activeCategory, '__all__');
            assert.equal(after.focusedId, item);
            assert.equal(after.active, category);
            assert.equal(after.editing, true);
            if (value === '') assert.ok(after.categories > 1);
            else assert.equal(after.categories, value === 'zzq-no-category' ? 0 : 1);
        });
    }

    await tab.evaluate(() => {
        const lockedTitle = target => !target.category && target.id === '1800';
        sampleApp._family = () => ({
            access: {
                sourceId: 'fixture',
                isLocked: lockedTitle,
                hasLocks: () => true,
                allows: target => !lockedTitle(target),
                captureMask: () => lockedTitle,
            },
        });
    });
    for (const [page, language, selector, end, input] of [
        ['movies', 'en', next, false, 'pointer'],
        ['movies', 'en', next, true, 'pointer'],
        ['series', 'ar', previous, true, 'pointer'],
        ['series', 'ar', next, true, 'keyboard'],
    ]) {
        await check(page + ' ' + language + ' ' + input + ' strip activation focuses its poster ' + selector + ' endpoint=' + end, async () => {
            await open(page, 'cinematic', language);
            if (end) await tab.evaluate(forward => {
                const page = sampleApp._currentPage;
                page._setGridIndex(forward ? page._viewItems.length - 2 : 1);
                page._updateFeature();
            }, selector === next);
            if (input === 'pointer') await tab.click(selector);
            else {
                await tab.focus(selector);
                await tab.keyboard.press('Enter');
            }
            const after = await state();
            assert.equal(after.aligned, true, JSON.stringify(after));
            assert.equal(after.active, 'BUTTON');
            assert.equal(after.focusedId, end ? (selector === next ? '1800' : '1') : '2');
            assert.equal(after.locked, end && selector === next);
        });
    }

    if (failures.length) throw new AggregateError(failures, 'Catalogue restoration regressions');
}
