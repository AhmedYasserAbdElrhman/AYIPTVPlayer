import EpgService from '../../api/EpgService.js';
import EpgEntry from '../../models/EpgEntry.js';
import { archiveRequest, guideCorrection, nowNext } from '../../services/GuidePolicy.js';
import GuideWindow, { GUIDE_SETTLE_MS } from '../../services/GuideWindow.js';
import { translate as t } from '../../i18n/translate.js';
import { formatters, isRtl } from '../../i18n/formatters.js';
import { mapRemoteEvent } from '../../input/RemoteKeyMapper.js';
import { RemoteActions as Keys } from '../../input/RemoteActions.js';
import navigation from '../../utils/WebOSBackHandler.js';

function programTitle(entry) {
    const title = document.createElement('bdi');
    title.textContent = entry.title || t('guideUnknownProgram');
    return title;
}

export default class LiveGuide {
    constructor({ root, summary, actions, open, refresh, dialog, values, current, providerZone, allowChannel,
        verifyChannel, allowVisibleChannels = () => !verifyChannel, remainingChannel, catchup, playArchive, restoreFocus }) {
        Object.assign(this, { root, summary, actions, open, refresh, dialog, values, current, providerZone,
            allowChannel, verifyChannel, allowVisibleChannels, catchup, playArchive, restoreFocus });
        this.guideWindow = new GuideWindow({
            current: () => !!this.visibleChange && this._visibleAllowed() && !this.layer && this.current() && !document.hidden,
            allowChannel,
            verify: verifyChannel && ((channel, active, signal) => this._verify(channel, active, signal)),
            remaining: remainingChannel,
            options: (request, active, force) => this._options(request, active, force),
            offsetMinutes: () => this.values['guide.offsetMinutes'],
            changed: () => {
                if (!this.visibleChange) return;
                this._syncWindowSummary();
                this.visibleChange();
            },
        });
        this.keydown = event => this._onKey(event);
        this.focusin = event => {
            if (this.layer && !this.dialog.contains(event.target)) this.layer.close.focus();
        };
        this.open.addEventListener('click', () => this.show());
        this.refresh.addEventListener('click', () => this.refreshSummary());
    }

    setVisibleChannels(channels, onChange) {
        if (!this._visibleAllowed() || typeof onChange !== 'function') {
            this.clearVisibleChannels();
            return false;
        }
        if (this.layer || !this.current() || document.hidden) {
            this.guideWindow.clear();
            return false;
        }
        this._cancelSummary();
        const starting = !this.visibleChange;
        this.visibleChange = onChange;
        if (starting) this._syncWindowSummary();
        this.guideWindow.update(channels);
        return true;
    }

    getVisiblePrograms(streamId) {
        return this.guideWindow.get(streamId)?.listing ?? null;
    }

    clearVisibleChannels() {
        const onChange = this.visibleChange;
        if (!onChange) return;
        this.visibleChange = null;
        this.guideWindow.clear();
        this._clearSummary();
        this._paintSummary();
        this._scheduleSummary();
        onChange();
    }

    _visibleAllowed() {
        return !this.destroyed && this.values['guide.mode'] === 'channel' && this.allowVisibleChannels();
    }

    _syncWindowSummary() {
        const row = this.guideWindow.get(this.channel?.stream_id);
        this.verified = row?.verified ?? null;
        this.short = row?.short ?? null;
        this._paintSummary();
    }

    select(channel) {
        if (this.destroyed) return;
        if (channel && !this.allowChannel(channel)) channel = null;
        if (this.channel === channel) return;
        this._cancelSummary();
        this.channel = channel;
        this.short = null;
        this.verified = null;
        this.painted = null;
        if (this.visibleChange) this._syncWindowSummary();
        else {
            this._paintSummary();
            this._scheduleSummary();
        }
    }

    _scheduleSummary() {
        if (this.channel && this.allowChannel(this.channel) && this.current() && !document.hidden && !this.destroyed &&
            this.values['guide.mode'] !== 'off') {
            this.timer = setTimeout(() => this._loadSummary(false), GUIDE_SETTLE_MS);
        }
    }

    recheck() {
        if (this.visibleChange && !this._visibleAllowed()) this.clearVisibleChannels();
        else this.guideWindow.recheck();
        if (this.layer && !this.allowChannel(this.layer.channel)) {
            this.layer.afterClose = null;
            this.layer.list.textContent = '';
            this.dialog.querySelector('#guide-channel').textContent = '';
            this._requestClose();
        }
        if (this.verified && !this.allowChannel(this.verified)) this.select(null);
        else this.select(this.channel);
    }

    _cancelSummary() {
        clearTimeout(this.timer);
        this.request?.abort();
        this.request = null;
    }

    refreshSummary() {
        if (this.visibleChange) {
            if (this.channel && this.allowChannel(this.channel)) return this.guideWindow.refresh(this.channel.stream_id);
            return;
        }
        return this._loadSummary(true);
    }

    async _loadSummary(force) {
        if (this.destroyed || this.visibleChange || !this.channel ||
            !this.allowChannel(this.channel) || !this.current() || document.hidden) return;
        this._cancelSummary();
        const channel = this.channel;
        const request = this.request = new AbortController();
        const active = () => this.request === request && !request.signal.aborted &&
            this.current() && !document.hidden && this.allowChannel(channel);
        if (this.verifyChannel) {
            this._clearSummary();
            const verified = await this._verify(channel, active, request.signal);
            if (!active()) return;
            if (!verified) return this.select(null);
            this.verified = verified;
        }
        const permitted = () => active() && (!this.verified || this.allowChannel(this.verified));
        this._paintSummary();
        const data = await this.guideWindow.run(request.signal, () => {
            if (permitted()) return EpgService.getShortEpg(channel.stream_id, null, this._options(request, permitted, force));
        });
        if (!permitted()) return;
        this.request = null;
        this.short = this._entries(data ?? {});
        this._paintSummary();
    }

    _entries({ data, stale }) {
        return { entries: EpgEntry.fromApiResponse(data, this.providerZone()), stale };
    }

    _options(request, current, force) {
        return { signal: request.signal, current, force, freshness: this.values['guide.freshness'], providerZone: this.providerZone() };
    }

    async _verify(channel, current, signal) {
        try {
            const fresh = await this.verifyChannel(channel, current, signal);
            return fresh && current() && String(fresh.stream_id) === String(channel.stream_id) && this.allowChannel(fresh) ? fresh : null;
        } catch { return null; }
    }

    _clearSummary() {
        this.short = null;
        this.painted = null;
        this.verified = null;
        this.summary.textContent = '';
        this.open.setAttribute('aria-label', t('guideOpen'));
        this.refresh.setAttribute('aria-label', t('guideRefresh'));
    }

    _paintSummary() {
        const selected = !!this.channel && this.current() && !document.hidden && this.allowChannel(this.channel) &&
            (!this.verified || this.allowChannel(this.verified));
        this.summary.hidden = !selected;
        if (this.actions) this.actions.hidden = !selected;
        this.open.hidden = !selected || this.values['guide.mode'] !== 'channel';
        this.refresh.hidden = !selected || !!this.visibleChange && !this.guideWindow.get(this.channel.stream_id);
        if (!selected || this.verifyChannel && !this.verified) {
            this._clearSummary();
            return;
        }
        const channelName = (this.verified ?? this.channel).name || t('unknown');
        this.open.setAttribute('aria-label', t('guideOpen') + ' · ' + channelName);
        this.refresh.setAttribute('aria-label', t('guideRefresh') + ' · ' + channelName);
        if (!this.short?.entries.length) {
            this.summary.textContent = t(this.short || this.visibleChange && this.refresh.hidden
                ? 'guideUnavailable' : 'guideLoading') +
                (this.short?.stale ? ' · ' + t('guideStale') : '');
            return;
        }
        const entries = nowNext(this.short.entries, Date.now(), this.values['guide.offsetMinutes']);
        if (this.painted?.response === this.short && entries.every((entry, index) => entry === this.painted.entries[index])) return;
        this.painted = { response: this.short, entries };
        this.summary.textContent = '';
        if (!entries.some(Boolean)) this.summary.textContent = t('guideUnavailable');
        const formatter = this._formatter();
        const offset = guideCorrection(this.values['guide.offsetMinutes']);
        for (const [index, entry] of entries.entries()) {
            if (!entry) continue;
            const row = document.createElement('div');
            const label = document.createElement('span');
            const time = formatter.clock(entry.startTimestamp.getTime() + offset);
            label.textContent = t(index === 0 ? 'guideNow' : 'guideNext') + ' · ' + time + ' · ';
            row.append(label, programTitle(entry));
            this.summary.append(row);
        }
        if (this.short.stale) {
            const status = document.createElement('small');
            status.textContent = t('guideStale');
            this.summary.append(status);
        }
    }

    tick() {
        this.recheck();
        if (this.short && this.current() && !document.hidden) this._paintSummary();
    }

    show() {
        const channel = this.channel;
        if (this.destroyed || this.layer || !channel || this.open.hidden || !this.current() || !this.allowChannel(channel) ||
            document.hidden || navigation.backRepairDelay()) return;
        const q = selector => this.dialog.querySelector(selector);
        const layer = this.layer = { channel, close: q('#guide-close'), refresh: q('#guide-refresh'),
            status: q('#guide-status'), list: q('#guide-programs') };
        this.guideWindow.clear();
        q('#guide-channel').textContent = this.verifyChannel ? '' : channel.name || t('unknown');
        layer.close.onclick = () => this._requestClose();
        layer.refresh.onclick = () => this._loadFull(true);
        layer.list.textContent = '';
        this.dialog.hidden = false;
        this.root.setAttribute('inert', '');
        this.root.setAttribute('aria-hidden', 'true');
        document.addEventListener('keydown', this.keydown, true);
        document.addEventListener('focusin', this.focusin);
        this.unpush = navigation.pushLayer(() => this._close(true));
        layer.close.focus();
        this._loadFull(false);
    }

    async _loadFull(force) {
        const layer = this.layer;
        if (!layer || layer.closing || !this.allowChannel(layer.channel) || !this.current() || document.hidden) return;
        layer.request?.abort();
        const request = layer.request = new AbortController();
        const active = () => this.layer === layer && !layer.closing && layer.request === request && this.current() &&
            !document.hidden && this.allowChannel(layer.channel);
        layer.status.textContent = t('guideLoading');
        if (this.verifyChannel) {
            layer.list.textContent = '';
            const label = this.dialog.querySelector('#guide-channel');
            label.textContent = '';
            const verified = await this._verify(layer.channel, active, request.signal);
            if (!active()) return;
            if (!verified) {
                this.select(null);
                this._requestClose();
                return;
            }
            layer.channel = verified;
            label.textContent = verified.name || t('unknown');
        }
        const result = await EpgService.getFullEpg(layer.channel.stream_id, this._options(request, active, force));
        if (!active()) return;
        layer.request = null;
        const { entries, stale } = this._entries(result);
        const unavailable = entries.length ? '' : t('guideUnavailable');
        layer.status.textContent = stale ? [unavailable, t('guideStale')].filter(Boolean).join(' · ') : unavailable;
        this._paintPrograms(entries, layer);
    }

    _formatter() {
        return formatters(undefined, this.values['guide.zone'] === 'provider' ? this.providerZone() : undefined);
    }

    _paintPrograms(entries, layer) {
        const formatter = this._formatter();
        const offset = guideCorrection(this.values['guide.offsetMinutes']);
        const oldFocus = document.activeElement;
        const refocus = layer.list.contains(oldFocus);
        layer.list.textContent = '';
        layer.list.tabIndex = entries.length ? 0 : -1;
        for (const entry of entries) {
            const start = entry.startTimestamp.getTime() + offset;
            const end = entry.stopTimestamp.getTime() + offset;
            const row = document.createElement('li');
            const time = document.createElement('bdi');
            time.textContent = formatter.timestamp(start) + ' – ' + formatter.timestamp(end);
            row.append(programTitle(entry), time);
            if (entry.description) {
                const description = document.createElement('p');
                description.dir = 'auto';
                description.textContent = entry.description;
                row.append(description);
            }
            if (this._archive(entry, layer.channel)) {
                const button = document.createElement('button');
                button.className = 'info-panel__btn info-panel__btn--fs';
                button.type = 'button';
                button.textContent = t('guideWatchArchive');
                button.setAttribute('aria-label', t('guideWatchArchive') + ' · ' + (entry.title || t('guideUnknownProgram')));
                button.addEventListener('click', () => this._play(entry, layer));
                row.append(button);
            }
            layer.list.append(row);
        }
        if (refocus) (entries.length ? layer.list : layer.close).focus();
    }

    _archive(entry, channel) {
        return this.values['guide.catchup'] && this.allowChannel(channel) &&
            archiveRequest(entry, channel, Date.now(), this.catchup());
    }

    async _play(entry, layer) {
        if (layer.closing || layer.openingArchive || this.layer !== layer || !this.current()) return;
        const current = () => this.layer === layer && !layer.closing && this.current() && !document.hidden;
        const request = this._archive(entry, layer.channel);
        if (!request) {
            layer.status.textContent = t('guideArchiveUnavailable');
            return;
        }
        layer.openingArchive = true;
        const controller = layer.archive = new AbortController();
        const play = await this.playArchive(entry, layer.channel, current, controller.signal);
        if (!current()) return;
        layer.openingArchive = false;
        layer.archive = null;
        if (!play) {
            layer.status.textContent = t('guideArchiveUnavailable');
            return;
        }
        layer.afterClose = play;
        this._requestClose();
    }

    _onKey(event) {
        const layer = this.layer;
        const action = mapRemoteEvent(event);
        const tab = event.key === 'Tab';
        if (action === Keys.OTHER && !tab) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (action === Keys.BACK) return this._requestClose(event);
        if (!layer || layer.closing) return;
        const focused = document.activeElement;
        if (action === Keys.OK && !event.repeat && this.dialog.contains(focused) && focused !== layer.list) return focused.click();
        const vertical = action === Keys.UP || action === Keys.DOWN;
        const horizontal = action === Keys.LEFT || action === Keys.RIGHT;
        if (!vertical && !horizontal && !tab) return;
        const forward = tab ? !event.shiftKey :
            vertical ? action === Keys.DOWN : (action === Keys.RIGHT) !== isRtl();
        const archive = [...layer.list.querySelectorAll('button')];
        if (vertical && focused === layer.list) {
            const start = layer.list.scrollTop;
            layer.list.scrollTop += (forward ? 1 : -1) * Math.max(layer.list.clientHeight * 0.7, 80);
            if (layer.list.scrollTop !== start) return;
        }
        const items = [layer.close, layer.refresh];
        if (layer.list.tabIndex === 0) items.push(layer.list, ...archive);
        const index = items.indexOf(focused) + (forward ? 1 : -1);
        const target = tab ? items[(index + items.length) % items.length] : items[index];
        target?.focus();
    }

    _requestClose(event) {
        if (!this.layer || this.layer.closing || event?.repeat) return;
        this.layer.closing = true;
        this.layer.request?.abort();
        this.layer.archive?.abort();
        navigation.requestBack(event);
    }

    _close(restore) {
        const layer = this.layer;
        if (!layer) return;
        this.layer = null;
        layer.request?.abort();
        layer.archive?.abort();
        this.unpush?.();
        this.unpush = null;
        document.removeEventListener('keydown', this.keydown, true);
        document.removeEventListener('focusin', this.focusin);
        layer.list.textContent = '';
        this.dialog.querySelector('#guide-channel').textContent = '';
        this.root.removeAttribute('inert');
        this.root.removeAttribute('aria-hidden');
        this.dialog.hidden = true;
        if (restore && this.current()) {
            if (layer.afterClose && !document.hidden) layer.afterClose();
            else this.restoreFocus();
        }
    }

    hide() {
        this._cancelSummary();
        this.guideWindow.clear();
        if (this.verifyChannel) {
            this._clearSummary();
            if (this.layer) {
                this.layer.afterClose = null;
                this.layer.list.textContent = '';
                this.dialog.querySelector('#guide-channel').textContent = '';
            }
        }
        this._requestClose();
    }

    resume() {
        if (this.channel) this._loadSummary(false);
    }

    destroy() {
        this.destroyed = true;
        this._cancelSummary();
        this.guideWindow.clear();
        this.visibleChange = null;
        this._close(false);
    }
}
