import { isRtl } from '../../i18n/formatters.js';
import { translate as t } from '../../i18n/translate.js';

const STEP = 30 * 60_000;
const WINDOW = STEP * 4;
const currentWindow = () => Math.floor(Date.now() / STEP) * STEP;

/** Use the viewport in CSS pixels. Exclude VirtualList's preload buffer. */
export function visibleRows(channels, height, top, extent) {
    if (!(extent > 0 && height > 0)) return [];
    const first = Math.max(0, Math.floor(top / height));
    return channels.slice(first, Math.min(first + 8, Math.ceil((top + extent) / height)));
}

/** Clip corrected millisecond intervals to a two-hour logical axis, preserving gaps. */
export function programWindow(programs, start) {
    const cells = [];
    let edge = start;
    for (const program of programs) {
        const left = Math.max(edge, program.start);
        const right = Math.min(start + WINDOW, program.end);
        if (right <= left) continue;
        cells.push({ program, offset: (left - start) * 100 / WINDOW, width: (right - left) * 100 / WINDOW });
        edge = right;
    }
    return cells;
}

function span(name, value = '') {
    const el = document.createElement('span');
    el.className = name;
    el.textContent = value;
    return el;
}

export class LiveTimeline {
    constructor(box, guide, rowHeight, clock, onScroll) {
        this.box = box;
        this.guide = guide;
        this.height = rowHeight;
        this.clock = clock;
        this.axis = span('live-axis');
        this.axis.hidden = true;
        this.parent = box.parentElement;
        this.parent.append(this.axis);
        this.lanes = new Map();
        this.rows = [];
        this.start = currentWindow();
        this.paint = () => this.render();
        this.scroll = () => {
            if (this.raf == null) this.raf = requestAnimationFrame(() => {
                this.raf = null;
                onScroll?.();
            });
        };
        box.addEventListener('scroll', this.scroll, { passive: true });
    }

    attach(card, index) {
        const lane = span('live-programs');
        lane.hidden = true;
        card.append(lane);
        this.lanes.set(index, lane);
        return lane;
    }

    detach(index) {
        this.lanes.delete(index);
    }

    update(items, focused) {
        if (focused == null) this.resetCursor();
        if (items !== this.items) this.resetCursor();
        this.items = items;
        this.focused = focused;
        this.rows = visibleRows(items, this.height, this.box.scrollTop, this.box.clientHeight);
        if (!this.guide.setVisibleChannels(this.rows, this.paint)) this.suspend();
        else this.render();
    }

    resetCursor() {
        this.cursor = null;
        this.start = currentWindow();
    }

    get active() { return this.cursor != null; }

    selectedPrograms() {
        const channel = this.items?.[this.focused];
        if (!channel || !this.rows.includes(channel)) return [];
        const programs = this.guide.getVisiblePrograms(channel.stream_id)?.programs || [];
        let edge = currentWindow();
        return programs.filter(program => {
            if (program.end <= edge) return false;
            edge = program.end;
            return true;
        });
    }

    move(direction) {
        const slots = this.selectedPrograms();
        if (!slots.length || !this.active && direction < 0) return false;
        const next = this.active ? this.index(slots) + direction : 0;
        if (next >= slots.length) return false;
        if (next < 0) this.resetCursor();
        else {
            const program = slots[next];
            // Align with the first visible instant after clipping a preceding overlap.
            this.cursor = Math.max(currentWindow(), program.start, slots[next - 1]?.end ?? 0);
            if (this.cursor < this.start || this.cursor >= this.start + WINDOW) {
                this.start = Math.floor(this.cursor / STEP) * STEP;
            }
        }
        this.render();
        return true;
    }

    index(slots) {
        const index = slots.findIndex(p => p.end > this.cursor);
        return index < 0 ? slots.length - 1 : index;
    }

    render() {
        if (!this.rows.length) return this.clear();
        const selected = this.selectedPrograms();
        if (!selected.length || this.cursor < currentWindow()) this.resetCursor();
        const active = this.active && selected[this.index(selected)];
        const data = this.rows.map(channel => this.guide.getVisiblePrograms(channel.stream_id));
        if (!data.some(row => row?.programs.length)) return this.clear();

        this.parent.classList.add('has-timeline');
        this.axis.hidden = false;
        this.axis.textContent = '';
        for (let step = 0; step < 4; step++) {
            this.axis.append(span('live-time', this.clock(this.start + step * STEP)));
        }
        const now = (Date.now() - this.start) * 100 / WINDOW;
        if (now >= 0 && now < 100) {
            const marker = span('live-now');
            marker.style[isRtl() ? 'right' : 'left'] = now + '%';
            this.axis.append(marker);
        }

        for (const [index, lane] of this.lanes) {
            lane.textContent = '';
            const row = this.rows.indexOf(this.items[index]);
            lane.hidden = row < 0;
            if (lane.hidden) continue;
            const listing = data[row];
            const cells = programWindow(listing?.programs || [], this.start);
            if (!cells.length) lane.append(span('live-programs__empty', t('guideUnavailable')));
            for (const { program, offset, width } of cells) {
                const cell = span('live-program', program.title || t('guideUnknownProgram'));
                cell.dir = 'auto';
                cell.title = this.clock(program.start) + ' – ' + this.clock(program.end) + ' · ' + cell.textContent;
                cell.style[isRtl() ? 'right' : 'left'] = offset + '%';
                cell.style.width = width + '%';
                if (index === this.focused && program === active) cell.classList.add('is-current');
                lane.append(cell);
            }
            if (listing?.stale) {
                const stale = span('live-stale', '↻');
                stale.title = t('guideStale');
                stale.setAttribute('aria-label', stale.title);
                lane.append(stale);
            }
        }
    }

    clear() {
        this.resetCursor();
        this.parent.classList.remove('has-timeline');
        this.axis.hidden = true;
        this.axis.textContent = '';
        for (const lane of this.lanes.values()) {
            lane.hidden = true;
            lane.textContent = '';
        }
    }

    suspend() {
        this.rows = [];
        this.clear();
        this.guide.clearVisibleChannels();
    }

    destroy() {
        this.box.removeEventListener('scroll', this.scroll);
        if (this.raf != null) cancelAnimationFrame(this.raf);
        this.rows = [];
        this.clear();
        this.lanes.clear();
        this.axis.remove();
    }
}
