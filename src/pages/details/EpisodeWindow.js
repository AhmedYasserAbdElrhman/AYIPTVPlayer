import VirtualList from '../../components/VirtualList/VirtualList.js';
import CatalogueStrip from '../catalogue/CatalogueStrip.js';

const WHEEL_STEP = 48;
const WHEEL_LINE = 16;

/**
 * Mount the visible portion of one season. Indices always refer to the full season.
 * The controller owns focus and activation. onWheel synchronously requests focus.
 */
export function createEpisodeWindow({ style, metrics, container, items, renderItem, scrollTop, onWheel }) {
    const cinematic = style === 'cinematic';
    const quickBrowse = style === 'quick-browse';
    const scale = metrics?.scale ?? 1;
    const columns = cinematic ? (scale >= 1.3 ? 3 : scale >= 1.15 ? 4 : 5)
        : quickBrowse && scale >= 1.15 ? 3 : quickBrowse ? 4 : 1;
    const rowHeight = Math.round((quickBrowse ? 118 : 110) * scale);
    const options = { container, columns, items, renderItem };
    container.style.setProperty('--episode-columns', String(columns));

    let list;
    if (cinematic) {
        list = new CatalogueStrip({ ...options, disposeRow: button => button.disposeArtwork?.() });
    } else {
        container.style.setProperty('--episode-row-height', rowHeight + 'px');
        list = new VirtualList({
            ...options, scrollTop, itemHeight: rowHeight, buffer: 1,
            disposeRow: row => {
                for (const button of row.children) button.disposeArtwork?.();
            },
        });
    }

    let focusedIndex;
    let wheelRemainder = 0;
    let destroyed = false;

    function focusTarget(index) {
        if (destroyed || !Number.isInteger(index) || index < 0 || index >= items.length) return;
        const row = cinematic ? 0 : Math.floor(index / columns);
        const column = cinematic ? index : index % columns;
        if (cinematic) list.ensureColumnVisible(index);
        else list.ensureRowVisible(row);
        const target = list.getCellElement(row, column);
        if (target) focusedIndex = index;
        return target ?? undefined;
    }

    function wheel(event) {
        if (!items.length || event.defaultPrevented || event.ctrlKey) return;
        const horizontal = cinematic && Math.abs(event.deltaX) > Math.abs(event.deltaY);
        const rtl = horizontal && getComputedStyle(container).direction === 'rtl';
        const delta = horizontal ? event.deltaX * (rtl ? -1 : 1) : event.deltaY;
        if (!delta) return;
        event.preventDefault();

        const pageSteps = cinematic ? columns : Math.max(1, Math.floor(container.clientHeight / rowHeight));
        const unit = event.deltaMode === 1 ? WHEEL_LINE : event.deltaMode === 2 ? WHEEL_STEP * pageSteps : 1;
        if (delta * wheelRemainder < 0) wheelRemainder = 0;
        const distance = wheelRemainder + delta * unit;
        const steps = Math.trunc(distance / WHEEL_STEP);
        wheelRemainder = distance % WHEEL_STEP;
        if (!steps) return;

        const current = focusedIndex ?? 0;
        let next;
        if (cinematic) {
            next = Math.max(0, Math.min(current + steps, items.length - 1));
        } else {
            const lastTop = Math.max(0, list.getRowCount() * rowHeight - container.clientHeight);
            const firstRow = Math.round(container.scrollTop / rowHeight);
            container.scrollTop = Math.max(0, Math.min((firstRow + steps) * rowHeight, lastTop));
            const row = list.nearestVisibleRow(Math.floor(current / columns));
            const column = Math.min(current % columns, list.getColumnsInRow(row) - 1);
            next = row * columns + column;
        }
        if (next !== focusedIndex) onWheel?.(next);
    }

    container.addEventListener('wheel', wheel, { passive: false });

    function destroy() {
        if (destroyed) return;
        destroyed = true;
        container.removeEventListener('wheel', wheel);
        list.destroy();
        container.style.removeProperty('--episode-columns');
        if (!cinematic) container.style.removeProperty('--episode-row-height');
    }

    return { columns, focusTarget, destroy };
}
