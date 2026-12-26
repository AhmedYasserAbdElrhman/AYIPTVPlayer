/**
 * VirtualList — lightweight virtual scrolling for TV grids.
 *
 * Performance strategy:
 *  - Only renders items in the visible viewport + a buffer zone
 *  - Uses transform: translateY for positioning (GPU composited)
 *  - Visible rows are immediately focusable, buffer rows are built during idle time
 *  - Drops DOM nodes when items scroll out of the buffered range
 *  - No third-party dependencies
 *
 * Usage:
 *   const vlist = new VirtualList({
 *       container:  scrollEl,
 *       itemHeight: 410,
 *       columns:    6,
 *       items:      dataArray,
 *       renderItem: (item, index) => domElement,
 *   });
 *   vlist.refresh(newItems);
 *   vlist.scrollToRow(rowIndex);
 *   vlist.destroy();
 */

// Use requestIdleCallback if available, else fallback to rAF
const scheduleIdle = typeof requestIdleCallback === 'function'
    ? requestIdleCallback
    : (cb) => requestAnimationFrame(() => cb({ timeRemaining: () => 0 }));

const cancelIdle = typeof cancelIdleCallback === 'function'
    ? cancelIdleCallback
    : id => cancelAnimationFrame(id);

class VirtualList {
    /**
     * @param {Object} opts
     * @param {HTMLElement} opts.container   - The scrollable container element
     * @param {number}      opts.itemHeight  - Height of each row in px
     * @param {number}      opts.columns     - Number of columns per row
     * @param {Array}       opts.items       - Full data array
     * @param {Function} [opts.disposeRow] Release work associated with a detached row
     * @param {Function}    opts.renderItem  - (item, index) => HTMLElement
     * @param {number}      [opts.scrollTop=0] - Restore before drawing the first rows
     * @param {number}      [opts.buffer=2]  - Extra rows to render above/below viewport
     */
    constructor(opts) {
        this._container = opts.container;
        this._itemHeight = opts.itemHeight;
        this._columns = opts.columns;
        this._items = opts.items || [];
        this._renderItem = opts.renderItem;
        this._disposeRow = opts.disposeRow;
        this._buffer = opts.buffer ?? 2;

        this._totalRows = 0;
        this._visibleStart = -1;
        this._visibleEnd = -1;
        this._nodeMap = new Map(); // rowIndex → DOM element
        this._viewport = null;
        this._scrollRaf = null;
        this._scrollHandler = this._onScroll.bind(this);
        this._idleId = null;

        this._setup();
        this._calcRows();
        this._container.scrollTop = opts.scrollTop || 0;
        this._render();
        this._container.addEventListener('scroll', this._scrollHandler, { passive: true });
    }

    // ─── Setup ──────────────────────────────────────────────

    _setup() {
        // Viewport for rendered items
        this._viewport = document.createElement('div');
        this._viewport.className = 'vlist__viewport';
        this._viewport.style.position = 'relative';
        this._viewport.style.width = '100%';

        // This is the only in-flow element. Its height sets the entire scroll range.
        this._container.appendChild(this._viewport);
    }

    // ─── Public API ─────────────────────────────────────────

    refresh(items) {
        this._items = items || [];
        this._calcRows();
        this._clearAll();
        this._visibleStart = -1;
        this._visibleEnd = -1;
        this._render();
    }

    /** Reconcile mounted cells without detaching the viewport or cancelling unrelated image loads. */
    updateItems(items, needsRender) {
        const previous = this._items;
        this._items = items;
        const resized = items.length !== previous.length;
        if (resized) {
            this._cancelBuffer();
            this._calcRows();
        }
        for (const [index, row] of this._nodeMap) {
            const columns = this.getColumnsInRow(index);
            if (row.children.length !== columns) {
                // Drop obsolete or partial rows. _render fills any gaps in the new window.
                this._disposeRow?.(row);
                row.remove();
                this._nodeMap.delete(index);
                continue;
            }
            for (let col = 0; col < columns; col++) {
                const offset = index * this._columns + col;
                const cell = row.children[col];
                const item = items[offset];
                if (item === previous[offset] && !needsRender(item, cell)) continue;
                this._disposeRow?.(cell);
                row.replaceChild(this._renderItem(item, offset), cell);
            }
        }
        if (resized) {
            this._visibleStart = -1;
            this._render();
        }
    }

    getRowCount() {
        return this._totalRows;
    }

    getItemAtGrid(row, col) {
        if (row < 0 || col < 0 || col >= this.getColumnsInRow(row)) return null;
        return this._items[row * this._columns + col];
    }

    getColumnsInRow(row) {
        const start = row * this._columns;
        const remaining = this._items.length - start;
        return Math.min(this._columns, Math.max(0, remaining));
    }

    scrollToRow(row) {
        const top = row * this._itemHeight;
        this._container.scrollTop = top;
        this._render();
    }

    // Wheel scrolling can move the remote selection outside the rendered window.
    // Prefer a whole row, even when the first row is only a few pixels clipped.
    nearestVisibleRow(row) {
        const top = this._container.scrollTop;
        const bottom = top + this._container.clientHeight;
        const first = Math.ceil(top / this._itemHeight);
        const last = Math.floor(bottom / this._itemHeight) - 1;
        return Math.min(this._totalRows - 1, Math.max(0, first, Math.min(row, last)));
    }

    ensureRowVisible(row) {
        if (row < 0 || row >= this._totalRows) return;
        const top = row * this._itemHeight;
        const height = this._container.clientHeight;
        const current = this._container.scrollTop;
        const next = Math.min(top, Math.max(current, top + this._itemHeight - height));
        if (next !== current) this._container.scrollTop = next;
        // Callers read the focused cell in this same key event, before scroll/rAF.
        if (!this._nodeMap.has(row)) this._render();
    }

    /**
     * Get the DOM element for a specific grid cell.
     * Returns the child at column position within the row element.
     */
    getCellElement(row, col) {
        const rowEl = this._nodeMap.get(row);
        if (!rowEl) return null;
        return rowEl.children[col] || null;
    }

    destroy() {
        this._container.removeEventListener('scroll', this._scrollHandler);
        if (this._scrollRaf !== null) cancelAnimationFrame(this._scrollRaf);
        this._clearAll();
        if (this._viewport?.parentNode) this._viewport.remove();
    }

    // ─── Internal ───────────────────────────────────────────

    _calcRows() {
        this._totalRows = Math.ceil(this._items.length / this._columns);
        const totalHeight = this._totalRows * this._itemHeight;
        this._viewport.style.height = totalHeight + 'px';
    }

    _onScroll() {
        // Debounce via rAF to avoid multiple reflows per frame
        if (this._scrollRaf === null) {
            this._scrollRaf = requestAnimationFrame(() => {
                this._scrollRaf = null;
                this._render();
            });
        }
    }

    _render() {
        const height = this._container.clientHeight;
        const maxTop = Math.max(0, this._totalRows * this._itemHeight - height);
        const top = Math.max(0, Math.min(this._container.scrollTop, maxTop));
        const first = Math.floor(top / this._itemHeight);
        const last = Math.min(this._totalRows, Math.ceil((top + height) / this._itemHeight)) - 1;
        if (first === this._visibleStart && last === this._visibleEnd) return;

        this._cancelBuffer();
        this._visibleStart = first;
        this._visibleEnd = last;
        const start = Math.max(0, first - this._buffer);
        const end = Math.min(this._totalRows - 1, last + this._buffer);
        for (const [index, el] of this._nodeMap) {
            if (index < start || index > end) {
                this._disposeRow?.(el);
                el.remove();
                this._nodeMap.delete(index);
            }
        }

        const buffer = [];
        for (let row = start; row <= end; row++) {
            if (this._nodeMap.has(row)) continue;
            if (row < first || row > last) buffer.push(row);
            else this._createRow(row);
        }
        if (buffer.length) this._scheduleBuffer(buffer);
    }

    _scheduleBuffer(rows) {
        this._idleId = scheduleIdle(deadline => {
            this._idleId = null;
            // Make progress even on a busy TV, but yield between offscreen rows.
            do {
                this._createRow(rows.shift());
            } while (rows.length && deadline.timeRemaining() > 2);
            if (rows.length) this._scheduleBuffer(rows);
        });
    }

    _cancelBuffer() {
        if (this._idleId !== null) cancelIdle(this._idleId);
        this._idleId = null;
    }

    _createRow(rowIndex) {
        const rowEl = document.createElement('div');
        rowEl.className = 'vlist__row';
        rowEl.style.position = 'absolute';
        rowEl.style.top = '0';
        rowEl.style.height = this._itemHeight + 'px';
        rowEl.style.transform = 'translateY(' + (rowIndex * this._itemHeight) + 'px)';
        rowEl.style.willChange = 'transform';
        rowEl.style.left = '0';
        rowEl.style.right = '0';

        const start = rowIndex * this._columns;
        const end = Math.min(start + this._columns, this._items.length);

        for (let i = start; i < end; i++) {
            const el = this._renderItem(this._items[i], i);
            rowEl.appendChild(el);
        }

        this._nodeMap.set(rowIndex, rowEl);
        this._viewport.appendChild(rowEl);
    }

    _clearAll() {
        this._cancelBuffer();
        for (const [, el] of this._nodeMap) {
            this._disposeRow?.(el);
            el.remove();
        }
        this._nodeMap.clear();
    }
}

export default VirtualList;
