import { formatters, isolate } from '../../i18n/formatters.js';

export default class DiagnosticsControls {
    constructor(page, actions) {
        this.page = page;
        this.actions = actions;
        this.result = null;
    }

    items(section) {
        const rows = section === 'network' ? [
            ['catalogue.refreshNow', button => this.refresh(button)],
            ['storage.clearCache', button => this.clear(button)],
            ['support.connection', button => this.connection(button)],
        ] : section === 'about' ? [
            ['support.about', button => this.read(button, 'support.about', () => this.aboutText())],
            ['support.report', button => this.read(button, 'support.report', () => this.reportText())],
        ] : [];
        return rows.map(([id, run]) => ({ id, nameKey: id, helpKey: id + '.help', run }));
    }

    select(id, button, choices, run, initial = choices[0]) {
        const { page } = this;
        let done = false;
        return page.openPicker({
            title: page.t(id), detail: page.t(id + '.help'), invoker: button,
            items: choices.map(value => ({ value, label: page.t(id + '.' + value) })),
            value: initial, confirmOnChoice: false, confirmLabel: page.t(id),
            pendingLabel: id === 'catalogue.refreshNow' ? page.t(id + '.pending') : undefined,
            confirm: async value => {
                done = await run(value);
                return { ok: done, message: page.t(id + '.failed', page.t('unavailable')) };
            },
            onClose: () => {
                if (done && page.root) page.status.textContent = page.t(id + '.done');
            },
        });
    }

    refresh(button) {
        return this.select('catalogue.refreshNow', button, ['live', 'movies', 'series'], this.actions.refresh);
    }

    clear(button) {
        return this.select('storage.clearCache', button, ['images', 'catalogues', 'guide', 'all'], type => {
            const cleared = this.actions.clear(type);
            if (cleared && (type === 'catalogues' || type === 'all')) this.page.libraryControls.invalidateCategories();
            return cleared;
        });
    }

    connection(button) {
        const { page } = this;
        const id = 'support.connection';
        let complete = false;
        return page.openPicker({
            title: page.t(id), detail: page.t(id + '.help'), invoker: button,
            confirmLabel: page.t(id), pendingLabel: page.t(id + '.pending'),
            confirm: async () => {
                const request = this.request = new AbortController();
                const result = await this.actions.test(request.signal);
                if (!result || request.signal.aborted || this.request !== request || !page.root || page.picker.closing) {
                    return { ok: false, message: page.t('unavailable') };
                }
                this.result = result;
                complete = true;
                return { ok: true };
            },
            onClose: () => {
                this.cancel();
                if (complete && page.root && !page.backRequested) {
                    this.read(page.rowButtons[page.rowIndex], id + '.result', () => this.resultText(this.actions.report(this.result)));
                }
            },
        });
    }

    cancel(close = false) {
        if (!this.request) return;
        this.request.abort();
        this.request = null;
        if (close) this.page.picker?.close();
    }

    read(button, id, detail) {
        const { page } = this;
        const title = page.t(id);
        return page.openPicker({ title, scrollDetailLabel: title, invoker: button, detail, cancelLabel: page.t('done') });
    }

    line(name, value) {
        return this.page.t('support.' + name) + ' · ' + (value ?? this.page.t('unavailable'));
    }

    metadata(data) {
        const { t, language } = this.page;
        const { number, digits } = formatters(language);
        return [
            this.line('version', data.version && isolate(digits(data.version))),
            this.line('platform', data.platform && t('support.platform.' + data.platform)),
            this.line('generation', data.generation == null ? null : number(data.generation)),
        ];
    }

    aboutText() {
        const { t, language } = this.page;
        const data = this.actions.about();
        if (!data) return t('unavailable');
        const bytes = data.bytes == null ? null : t('support.bytes.unit').replace('{value}', formatters(language).number(data.bytes));
        const capabilities = data.capabilities.map(id => t('support.capabilities.' + id)).join(' · ');
        return [...this.metadata(data), this.line('capabilities', capabilities), this.line('bytes', bytes)].join('\n');
    }

    reportText() {
        const report = this.actions.report(this.result);
        return report ? [...this.metadata(report), '', this.resultText(report)].join('\n') : this.page.t('unavailable');
    }

    resultText(report) {
        const { t, language } = this.page;
        if (!report?.code) return t(report ? 'support.untested' : 'unavailable');
        const { number, timestamp } = formatters(language);
        return [
            this.line('code', t('support.code.' + report.code)),
            this.line('duration', report.durationMs == null ? null : t('support.duration.unit').replace('{value}', number(report.durationMs))),
            this.line('observedAt', report.observedAt == null ? null : timestamp(report.observedAt)),
        ].join('\n');
    }
}
