import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import XtreamAuth from '../src/api/XtreamAuth.js';
import LoginPage from '../src/pages/login/login.js';
import { EVENTS } from '../src/config/AppConstants.js';
import { translate } from '../src/i18n/translate.js';
import { fixture } from './helpers/SettingsDom.js';

const template = readFileSync(new URL('../src/pages/login/login.html', import.meta.url), 'utf8');

test('Login owns its decorative landscape and retains native form semantics', () => {
    assert.match(template, /<svg class="login-bg"[^>]*aria-hidden="true"/);
    assert.match(template, /<h1[^>]*>[\s\S]*Sign in[\s\S]*تسجيل الدخول[\s\S]*<\/h1>/);
    for (const name of ['host', 'port', 'username', 'password']) {
        assert.match(template, new RegExp(`<label[^>]+for="input-${name}"`));
        assert.match(template, new RegExp(`id="input-${name}"[^>]+readonly`));
        assert.match(template, new RegExp(`id="error-${name}"`));
    }
    assert.match(template, /<button type="button"[^>]+id="toggle-ssl"[^>]+role="switch"[^>]+aria-checked="false"/);
    assert.match(template, /id="login-status" role="status"/);
    assert.match(template, /type="password"/);
});

async function mount(t) {
    const page = new LoginPage();
    const ui = fixture(t, { beforeCleanup: () => page.destroy() });
    const scrolled = [];
    const query = ui.app.querySelector.bind(ui.app);
    t.mock.method(ui.app, 'querySelector', selector => {
        const element = query(selector);
        if (selector.startsWith('#input-') && element.tagName !== 'INPUT') {
            element.tagName = 'INPUT';
            element.setAttribute('readonly', '');
            element.closest = () => query(selector.replace('#input-', '#group-'));
        }
        element.scrollIntoView = options => scrolled.push({ selector, options });
        return element;
    });
    t.mock.method(XtreamAuth, 'prepareAccountAccess', () => true);
    t.mock.method(XtreamAuth, 'hasPendingErase', () => false);
    t.mock.method(XtreamAuth, 'getRestoreError', () => null);
    await page.mount(ui.app);
    return { ...ui, scrolled, page };
}

test('remote and pointer preserve native editing while reserving keyboard space', async t => {
    const { app, doc, key, scrolled } = await mount(t);
    const page = app.querySelector('.login-page');
    const host = app.querySelector('#input-host');
    const username = app.querySelector('#input-username');
    const port = app.querySelector('#input-port');
    const ssl = app.querySelector('#toggle-ssl');
    assert.equal(host.classList.contains('focused'), true);
    assert.equal(doc.activeElement, undefined);
    assert.equal(scrolled[0].options.behavior, 'instant');

    key('Enter');
    assert.equal(host.getAttribute('readonly'), undefined);
    assert.equal(doc.activeElement, host);
    assert.equal(page.classList.contains('login-page--editing'), true);
    assert.equal(app.querySelector('#group-host').classList.contains('input-group--editing'), true);
    assert.equal(key('Escape').prevented, true);
    assert.equal(host.getAttribute('readonly'), '');
    assert.equal(page.classList.contains('login-page--editing'), false);
    assert.equal(app.querySelector('#group-host').classList.contains('input-group--editing'), false);
    assert.equal(doc.activeElement, app);

    username.click();
    assert.equal(doc.activeElement, username);
    key('ArrowUp');
    assert.equal(page.classList.contains('login-page--editing'), false);
    assert.equal(port.classList.contains('focused'), true);
    ssl.click();
    assert.equal(ssl.getAttribute('aria-checked'), 'true');
    key('Enter');
    assert.equal(ssl.getAttribute('aria-checked'), 'false');
    assert.equal(scrolled.every(({ options }) => options.behavior === 'instant'), true);
});

test('validation, connecting and retry keep their feedback and remote focus', async t => {
    const { app, key } = await mount(t);
    const form = app.querySelector('#login-form');
    const host = app.querySelector('#input-host');
    const button = app.querySelector('#btn-login');
    const status = app.querySelector('#login-status');
    const ssl = app.querySelector('#toggle-ssl');
    let reject;
    const login = t.mock.method(XtreamAuth, 'login', () => new Promise((_, fail) => { reject = fail; }));
    form.dispatchEvent({ type: 'submit', preventDefault() {} });
    assert.equal(host.classList.contains('focused'), true);
    assert.equal(host.getAttribute('aria-invalid'), 'true');
    assert.equal(host.getAttribute('aria-describedby'), 'error-host');
    assert.equal(login.mock.callCount(), 0);

    host.value = 'example.invalid';
    app.querySelector('#input-port').value = '80';
    app.querySelector('#input-username').value = 'demo';
    app.querySelector('#input-password').value = 'test';
    host.click();
    assert.equal(host.classList.contains('editing'), true);
    form.dispatchEvent({ type: 'submit', preventDefault() {} });
    assert.equal(host.getAttribute('aria-invalid'), 'false');
    assert.equal(host.getAttribute('aria-describedby'), undefined);
    assert.equal(button.getAttribute('aria-busy'), 'true');
    assert.match(status.className, /login-status--loading/);
    assert.equal(host.classList.contains('editing'), false);
    assert.equal(button.classList.contains('focused'), true);
    host.click();
    assert.equal(host.getAttribute('readonly'), '');
    assert.equal(host.classList.contains('editing'), false);
    ssl.click();
    assert.notEqual(ssl.getAttribute('aria-checked'), 'true');
    assert.equal(button.classList.contains('focused'), true);
    assert.equal(host.getAttribute('disabled'), '');
    assert.equal(ssl.getAttribute('disabled'), '');
    key('Enter');
    assert.equal(login.mock.callCount(), 1);

    reject(new Error('synthetic failure'));
    await Promise.resolve();
    assert.match(status.className, /login-status--error/);
    assert.equal(button.getAttribute('aria-busy'), 'false');
    assert.equal(host.getAttribute('disabled'), undefined);
    assert.equal(ssl.getAttribute('disabled'), undefined);
    assert.equal(button.classList.contains('focused'), true);
    key('Enter');
    assert.equal(login.mock.callCount(), 2);
    reject(new Error('synthetic retry failure'));
});

test('busy Login rejects pointer edits and switch changes throughout the attempt', async t => {
    const { app } = await mount(t);
    const host = app.querySelector('#input-host');
    const ssl = app.querySelector('#toggle-ssl');
    const button = app.querySelector('#btn-login');
    const page = app.querySelector('.login-page');
    host.value = 'example.invalid';
    app.querySelector('#input-port').value = '80';
    app.querySelector('#input-username').value = 'demo';
    app.querySelector('#input-password').value = 'test';
    let reject;
    t.mock.method(XtreamAuth, 'login', () => new Promise((_, fail) => { reject = fail; }));
    button.click();
    app.querySelector('#login-form').dispatchEvent({ type: 'submit', preventDefault() {} });
    try {
        host.click();
        assert.equal(page.classList.contains('login-page--editing'), false);
        ssl.click();
        assert.notEqual(ssl.getAttribute('aria-checked'), 'true');
        assert.equal(button.classList.contains('focused'), true);
    } finally {
        reject(new Error('synthetic failure'));
        await Promise.resolve();
    }
    assert.equal(page.classList.contains('login-page--editing'), false);
    assert.match(app.querySelector('#login-status').className, /login-status--error/);
    host.click();
    assert.equal(page.classList.contains('login-page--editing'), true);
});

test('native Tab and Shift+Tab close editing and synchronize focus with remote OK', async t => {
    const { app, doc, key } = await mount(t);
    const host = app.querySelector('#input-host');
    const port = app.querySelector('#input-port');
    const username = app.querySelector('#input-username');
    const ssl = app.querySelector('#toggle-ssl');
    const page = app.querySelector('.login-page');
    port.focus();
    assert.equal(host.classList.contains('focused'), false);
    assert.equal(port.classList.contains('focused'), true);
    assert.equal(port.getAttribute('readonly'), '');
    key('Enter');
    assert.equal(doc.activeElement, port);
    assert.equal(page.classList.contains('login-page--editing'), true);

    assert.equal(key('Tab').prevented, undefined);
    assert.equal(doc.activeElement, port);
    assert.equal(port.getAttribute('readonly'), '');
    assert.equal(page.classList.contains('login-page--editing'), false);
    username.focus(); // Browser default traversal after the Tab handler.
    key('Enter');
    assert.equal(username.getAttribute('readonly'), undefined);

    assert.equal(key('Tab', { shiftKey: true }).prevented, undefined);
    assert.equal(doc.activeElement, username);
    assert.equal(page.classList.contains('login-page--editing'), false);
    port.focus(); // Browser default reverse traversal.
    key('ArrowDown');
    assert.equal(doc.activeElement, app);
    assert.equal(username.classList.contains('focused'), true);
    assert.equal(port.classList.contains('focused'), false);

    ssl.focus();
    key('Enter');
    assert.equal(ssl.getAttribute('aria-checked'), 'true');
    assert.equal(username.classList.contains('focused'), false);
});

test('verified Login shows localized success while keeping the delayed transition guarded', async t => {
    const { app, doc, key } = await mount(t);
    doc.documentElement.lang = 'ar';
    const host = app.querySelector('#input-host');
    const button = app.querySelector('#btn-login');
    const form = app.querySelector('#login-form');
    const status = app.querySelector('#login-status');
    host.value = 'example.invalid';
    app.querySelector('#input-port').value = '80';
    app.querySelector('#input-username').value = 'demo';
    app.querySelector('#input-password').value = 'test';
    const session = {};
    const login = t.mock.method(XtreamAuth, 'login', async () => session);
    t.mock.method(XtreamAuth, 'getSession', () => session);
    let transition;
    const schedule = t.mock.method(globalThis, 'setTimeout', (callback, delay) => {
        assert.equal(delay, 1000);
        transition = callback;
        return 1;
    });
    const verified = t.mock.fn();
    app.addEventListener(EVENTS.LOGIN_SUCCESS, verified);

    button.click();
    const submit = () => form.dispatchEvent({ type: 'submit', preventDefault() {} });
    submit();
    assert.equal(button.getAttribute('aria-busy'), 'true');
    await Promise.resolve();
    assert.match(status.className, /login-status--success/);
    assert.equal(button.classList.contains('login-btn--loading'), false);
    assert.equal(button.getAttribute('aria-busy'), 'false');
    assert.equal(button.getAttribute('aria-disabled'), 'true');
    assert.equal(button.querySelector('.login-btn__text').textContent, translate('authSuccess'));
    assert.equal(status.textContent, translate('authSuccess'));

    host.click();
    button.click();
    key('Enter');
    submit();
    assert.equal(host.getAttribute('disabled'), '');
    assert.equal(host.classList.contains('editing'), false);
    assert.equal(login.mock.callCount(), 1);
    assert.equal(schedule.mock.callCount(), 1);
    assert.equal(verified.mock.callCount(), 0);
    transition();
    assert.equal(verified.mock.callCount(), 1);
    assert.equal(verified.mock.calls[0].arguments[0].detail.session, session);
});
