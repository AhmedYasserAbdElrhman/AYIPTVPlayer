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
        this.automaticAt = undefined;
        this.pending = null;
        pending?.controller.abort();
    }

    stop() {
        this.hide();
        this.session = null;
    }

    opportunity({ startup = false } = {}) {
        return this._check(false, startup);
    }

    checkNow() {
        return this._check(true);
    }

    _check(manual, startup = false) {
        if (!manual && this.automaticAt !== undefined && this.clock() < this.automaticAt) {
            return Promise.resolve('not-due');
        }
        if (!this.session || !this.currentAccount() || !this.visible()) return Promise.resolve('unavailable');
        const { enabled, check, lastSuccess } = this.settings();
        if (!enabled) {
            this.automaticAt = Infinity;
            return Promise.resolve('unavailable');
        }
        if (this.pending) return this.pending.promise;
        if (!manual) {
            const now = this.clock();
            const due = check === 'daily' && Number.isFinite(now) &&
                (lastSuccess == null || now >= lastSuccess + day);
            if (!due && (check !== 'startup' || this.checkedStartup)) {
                this.automaticAt = check === 'daily' && Number.isFinite(lastSuccess) ? lastSuccess + day : Infinity;
                return Promise.resolve('not-due');
            }
        }

        const controller = new AbortController();
        const pending = this.pending = { controller };
        const current = () => this.pending === pending && this.currentAccount() && this.visible() && !controller.signal.aborted;
        const run = async () => {
            try {
                const result = await this.run({ current, clock: this.clock, signal: controller.signal, startup });
                if (check === 'startup' && current() && result !== 'cancelled' && result !== 'unavailable') {
                    this.checkedStartup = true;
                    this.automaticAt = Infinity;
                }
                if (check === 'daily' && current() && ['empty', 'partial', 'failed'].includes(result)) {
                    // Repeated remote events should not immediately repeat a failed lookup.
                    this.automaticAt = this.clock() + 60_000;
                }
                return result;
            } catch {
                return current() ? 'failed' : 'cancelled';
            } finally {
                if (this.pending === pending) this.pending = null;
            }
        };
        pending.promise = run();
        return pending.promise;
    }
}
