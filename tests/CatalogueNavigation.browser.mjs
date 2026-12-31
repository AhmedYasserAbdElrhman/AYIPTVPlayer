import assert from 'node:assert/strict';

export default async function catalogueNavigation({ tab, wait }) {
    const failures = [];
    async function check(name, run) {
        try {
            await run();
            console.log('PASS', name);
        } catch (error) {
            failures.push(new Error(name, { cause: error }));
            console.log('FAIL', name, error.message);
        }
    }

    await tab.evaluate(async () => {
        await startApp();
        const { default: FamilyPrompt } = await import('/src/components/FamilyPrompt/FamilyPrompt.js');
        const prompt = new FamilyPrompt(nav);
        const protectedGroup = target => target.category && target.id === '20';
        sampleApp._family = () => ({
            access: {
                sourceId: 'fixture',
                isLocked: protectedGroup,
                lockReason: target => protectedGroup(target) ? 'category' : undefined,
                hasLock: protectedGroup,
                hasLocks: () => true,
                allows: target => !protectedGroup(target),
                captureMask: () => protectedGroup,
            },
            prompt,
        });
    });
    async function reverseTab() {
        await tab.keyboard.down('Shift');
        try { await tab.keyboard.press('Tab'); }
        finally { await tab.keyboard.up('Shift'); }
    }

    async function open(page, style, language) {
        await tab.evaluate(([p, s, l]) => openFixture(p, s, l, l === 'ar' ? 130 : 100), [page, style, language]);
        await tab.waitForSelector('.mcard');
    }

    const state = () => tab.evaluate(() => {
        const page = sampleApp._currentPage;
        const drawer = document.querySelector('#sidebar');
        const focused = document.querySelector('.focused');
        const active = document.activeElement;
        const row = focused?.closest('.cat-item');
        const box = document.querySelector('#category-list')?.getBoundingClientRect();
        const bounds = row?.getBoundingClientRect();
        const position = page._view?.position;
        const number = new Intl.NumberFormat(document.documentElement.lang === 'ar' ? 'ar-u-nu-arab' : 'en');
        return {
            page: page.constructor.PAGE_ID,
            editing: Boolean(page._inputActive),
            open: Boolean(drawer && !drawer.hidden && drawer.getAttribute('role') === 'dialog'),
            inside: Boolean(drawer?.contains(active)),
            active: active.className,
            row: row?.dataset.catId,
            activeRow: active.closest('.cat-item')?.dataset.catId,
            lockedFocus: Boolean(row?.dataset.lockFocus),
            visible: Boolean(box && bounds && bounds.top >= box.top - 1 && bounds.bottom <= box.bottom + 1),
            position: position?.textContent,
            expectedPosition: position && number.format(page._sidebarIdx + 1) +
                ' / ' + number.format(page._visCatEls.length),
            category: page._activeCatId,
            aligned: active === focused,
            focusCount: document.querySelectorAll('.focused').length,
        };
    });

    for (const [page, language, lockDirection] of [['movies', 'en', 'ArrowLeft'], ['series', 'ar', 'ArrowRight']]) {
        await check(page + ' ' + language + ' drawer focus, lock, Tab wrap and dismissal', async () => {
            await open(page, 'cinematic', language);
            await tab.focus('.catalogue-chooser');
            await tab.keyboard.press('Enter');
            let current = await state();
            assert.equal(current.open, true);
            assert.equal(current.activeRow, current.row);
            assert.equal(current.inside, true);
            await reverseTab();
            assert.match((await state()).active, /catalogue-category-input/);
            await reverseTab();
            assert.match((await state()).active, /catalogue-dismiss/);
            await tab.keyboard.press('Tab');
            assert.match((await state()).active, /catalogue-category-input/);
            await tab.keyboard.press('ArrowDown');
            for (let n = 0; n < 6; n++) await tab.keyboard.press('ArrowDown');
            await tab.keyboard.press(lockDirection);
            current = await state();
            assert.match(current.active, /cat-item__lock/);
            assert.equal(current.lockedFocus, true);
            assert.equal(current.activeRow, current.row);
            await tab.keyboard.press('Enter');
            await tab.waitForSelector('.family-dialog');
            await tab.keyboard.press('Tab');
            assert.equal(await tab.evaluate(() => document.querySelector('.family-dialog').contains(document.activeElement)), true);
            await tab.keyboard.press('Escape');
            await tab.waitForSelector('.family-dialog', { hidden: true });
            assert.match((await state()).active, /cat-item__lock/);
            await tab.keyboard.press('Tab');
            current = await state();
            assert.match(current.active, /cat-item__select/);
            assert.equal(current.lockedFocus, false);
            assert.equal(current.activeRow, current.row);
            await tab.evaluate(() => document.querySelector('#grid-search').focus());
            assert.equal((await state()).inside, true);
            await tab.click('.catalogue-shade', { offset: { x: 960, y: 50 } });
            current = await state();
            assert.equal(current.open, false);
            assert.match(current.active, /mcard/);
            assert.equal(current.aligned, true);
            assert.equal(current.focusCount, 1);

            await tab.click('.catalogue-chooser');
            const protectedSelector = '.cat-item[data-cat-id="20"] .cat-item__select';
            assert.doesNotMatch(await tab.$eval(protectedSelector, button => button.textContent), /Collection 20/);
            await tab.click(protectedSelector);
            await tab.waitForSelector('.family-dialog');
            assert.equal((await state()).category, '__all__');
            await tab.keyboard.press('Escape');
            await tab.waitForSelector('.family-dialog', { hidden: true });
            current = await state();
            assert.equal(current.open, true);
            assert.equal(current.activeRow, '20');
            await tab.click('.catalogue-shade', { offset: { x: 960, y: 50 } });

            await tab.click('.catalogue-chooser');
            await tab.click('.catalogue-category-input');
            await tab.keyboard.type('zzqmissing');
            await tab.keyboard.press('Tab');
            assert.match((await state()).active, /catalogue-dismiss/);
            await tab.keyboard.press('Enter');
            current = await state();
            assert.equal(current.open, false);
            assert.equal(current.aligned, true);
        });

        await check(page + ' ' + language + ' strip arrows skip disabled endpoints and hide for short results', async () => {
            await open(page, 'cinematic', language);
            const forward = language === 'ar' ? 'ArrowLeft' : 'ArrowRight';
            const arrows = () => tab.$$eval('.catalogue-strip-arrow', buttons => buttons.map(button => ({
                hidden: button.hidden,
                disabled: button.disabled,
                focused: button.classList.contains('focused'),
            })));
            for (let n = 0; n < 3; n++) await tab.keyboard.press(forward);
            assert.deepEqual(await arrows(), [
                { hidden: false, disabled: true, focused: false },
                { hidden: false, disabled: false, focused: true },
            ]);
            await tab.evaluate(() => {
                const page = sampleApp._currentPage;
                page._setGridIndex(page._viewItems.length - 1);
                page._updateFeature();
            });
            await tab.keyboard.press(forward);
            assert.deepEqual(await arrows(), [
                { hidden: false, disabled: false, focused: true },
                { hidden: false, disabled: true, focused: false },
            ]);
            await tab.click('#grid-search');
            await tab.keyboard.type('The Long Coast 1789');
            await tab.waitForFunction(() => sampleApp._currentPage._viewItems.length === 1);
            assert.equal((await arrows()).every(arrow => arrow.hidden && !arrow.focused), true);
            await tab.keyboard.type(' no match');
            await tab.waitForFunction(() => sampleApp._currentPage._viewItems.length === 0);
            assert.equal((await arrows()).every(arrow => arrow.hidden && !arrow.focused), true);
            await tab.keyboard.press('Escape');
            await tab.click('.catalogue-chooser');
            await tab.keyboard.press('Escape');
            const current = await state();
            assert.match(current.active, /catalogue-chooser/);
            assert.equal(current.aligned, true);
        });

        await check(page + ' ' + language + ' wheel hands off to a visible category without carrying the lock', async () => {
            await open(page, 'cinematic', language);
            await tab.click('.catalogue-chooser');
            for (let n = 0; n < 6; n++) await tab.keyboard.press('ArrowDown');
            await tab.keyboard.press(lockDirection);
            const before = await state();
            assert.equal(before.lockedFocus, true);
            await tab.hover('.cat-item.focused');
            await tab.mouse.wheel({ deltaY: 1780 });
            await wait(200);
            const down = await state();
            assert.notEqual(down.row, before.row);
            assert.equal(down.category, before.category);
            assert.equal(down.visible, true);
            assert.equal(down.lockedFocus, false);
            assert.equal(down.activeRow, down.row);
            assert.equal(down.position, down.expectedPosition);
            await tab.hover('.cat-item.focused');
            await tab.mouse.wheel({ deltaY: -900 });
            await wait(200);
            await tab.keyboard.press('ArrowDown');
            const up = await state();
            assert.notEqual(up.row, down.row);
            assert.equal(up.visible, true);
            assert.equal(up.activeRow, up.row);
            assert.equal(up.position, up.expectedPosition);
            await tab.keyboard.press('Enter');
            const selected = await state();
            assert.equal(selected.category, up.row);
            assert.equal(selected.open, false);
            assert.equal(selected.aligned, true);
        });
    }

    for (const style of ['sidebar', 'quick-browse', 'cinematic']) {
        await check(style + ' native Back pairing through title and category editors', async () => {
            const native = repeat => tab.evaluate(repeat => {
                const event = new KeyboardEvent('keydown', { key: 'Unidentified', repeat, bubbles: true, cancelable: true });
                Object.defineProperty(event, 'keyCode', { value: 461 });
                document.dispatchEvent(event);
            }, repeat);
            const pop = () => tab.evaluate(() => history.back());
            for (const selector of ['#grid-search', '.catalogue-category-input']) {
                for (const mode of ['key only', 'key then pop', 'pop then key', 'pop only']) {
                    await open('movies', style, 'en');
                    const drawer = style === 'cinematic' && selector !== '#grid-search';
                    if (drawer) await tab.click('.catalogue-chooser');
                    await tab.click(selector);
                    await tab.keyboard.type('D');
                    await native(true);
                    assert.equal((await state()).editing, true);
                    if (mode.startsWith('key')) await native(false);
                    if (mode.includes('pop')) await pop();
                    if (mode === 'pop then key') {
                        await wait(45);
                        await native(false);
                    }
                    await wait(200);
                    const current = await state();
                    assert.equal(current.page, 'movies', selector + ' ' + mode);
                    assert.equal(current.editing, false, selector + ' ' + mode);
                    assert.equal(current.open, drawer, selector + ' ' + mode);
                    await tab.keyboard.press('Escape');
                    await wait(100);
                    if (drawer) {
                        assert.equal((await state()).open, false);
                        await tab.keyboard.press('Escape');
                        await wait(100);
                    }
                    assert.equal((await state()).page, 'home');
                }
            }
        });
    }

    assert.deepEqual(failures, []);
}
