import { sleepOptions } from './PlaybackPolicy.js';

const MINUTE = 60_000;

export function validSleepCheckpoint(checkpoint, now, live = false) {
    if (!checkpoint || !sleepOptions.includes(checkpoint.value)) return false;
    const { value, deadline } = checkpoint;
    if (value === 'off' || value === 'end') return deadline == null && (!live || value !== 'end');
    return Number.isFinite(now) && Number.isSafeInteger(deadline) && deadline > now && deadline - now <= value * MINUTE;
}

/** Session-local scheduling. The absolute deadline remains authoritative after suspension. */
export default class SleepTimer {
    constructor({ now = () => Date.now(), change, expire }) {
        this.now = now;
        this.change = change;
        this.expire = expire;
        this.value = 'off';
        this.deadline = null;
    }

    start(value, live) {
        if (!sleepOptions.includes(value) || (live && value === 'end')) return false;
        const deadline = typeof value === 'number' ? this.now() + value * MINUTE : null;
        if (deadline !== null && !Number.isSafeInteger(deadline)) return false;
        return this.restore({ value, deadline }, live);
    }

    restore(checkpoint, live) {
        if (!validSleepCheckpoint(checkpoint, this.now(), live)) return false;
        this.value = checkpoint.value;
        this.deadline = checkpoint.deadline;
        this.check();
        return true;
    }

    checkpoint() { return { value: this.value, deadline: this.deadline }; }

    status() {
        const seconds = this.deadline === null ? null : Math.max(0, Math.ceil((this.deadline - this.now()) / 1000));
        return { value: this.value, seconds, warning: seconds !== null && seconds <= 60 };
    }

    check(ended = false) {
        clearTimeout(this.timer);
        const now = this.now();
        const remaining = this.deadline === null ? null : this.deadline - now;
        if ((remaining !== null && (!Number.isFinite(remaining) || remaining <= 0)) ||
            (ended && this.value === 'end')) {
            this.destroy();
            this.expire();
            return false;
        }
        this.change(this.status());
        if (remaining !== null) this.timer = setTimeout(() => this.check(), (remaining % 1000) || 1000);
        return true;
    }

    destroy() {
        clearTimeout(this.timer);
        this.timer = null;
        this.value = 'off';
        this.deadline = null;
    }
}
