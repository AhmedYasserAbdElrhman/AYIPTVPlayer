import { captureAccountGuard } from '../services/AccountScope.js';

const day = 86_400_000;

/** One foreground scheduler per App, without timers or background jobs. */
export class EpisodeCheckScheduler {
    constructor({ run, settings, visible = () => !document.hidden, clock = Date.now }) {
        this.run = run;
        this.settings = settings;
        this.visible = visible;
        this.clock = clock;
    }

    start(session) {
        if (this.session === session) return;
        this.stop();
        this.session = session;
        this.currentAccount = captureAccountGuard();
        this.checkedStartup = false;
    }

    hide() {
        const pending = this.pending;
        this.pending = null;
        pending?.controller.abort();
    }

    stop() {
        this.hide();
        this.session = null;
    }

    opportunity() {
        return this._check(false);
    }

    checkNow() {
        return this._check(true);
    }

    _check(manual) {
        if (!this.session || !this.currentAccount() || !this.visible()) return Promise.resolve('unavailable');
        const { enabled, check, lastSuccess } = this.settings();
        if (!enabled) return Promise.resolve('unavailable');
        if (this.pending) return this.pending.promise;
        if (!manual) {
            const now = this.clock();
            const due = check === 'daily' && Number.isFinite(now) &&
                (lastSuccess == null || now >= lastSuccess + day);
            if (!due && (check !== 'startup' || this.checkedStartup)) return Promise.resolve('not-due');
        }

        const controller = new AbortController();
        const pending = this.pending = { controller };
        const current = () => this.pending === pending && this.currentAccount() && this.visible() && !controller.signal.aborted;
        const run = async () => {
            try {
                return await this.run({ current, clock: this.clock, signal: controller.signal });
            } catch {
                return current() ? 'failed' : 'cancelled';
            } finally {
                if (this.pending === pending) this.pending = null;
            }
        };
        if (check === 'startup') this.checkedStartup = true;
        pending.promise = run();
        return pending.promise;
    }
}
