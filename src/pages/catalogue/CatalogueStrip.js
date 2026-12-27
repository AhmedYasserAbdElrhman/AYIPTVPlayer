/** One logical row with a fixed-size mounted window. Columns remain catalogue indices. */
export default class CatalogueStrip {
    constructor({ container, items, columns, renderItem, disposeRow }) {
        this.items = items;
        this.size = columns;
        this.renderItem = renderItem;
        this.disposeRow = disposeRow;
        this.first = 0;
        this.cells = new Map();
        this.viewport = document.createElement('div');
        this.viewport.className = 'catalogue-strip';
        container.appendChild(this.viewport);
        this.render();
    }

    getRowCount() { return this.items.length ? 1 : 0; }
    getColumnsInRow(row) { return row === 0 ? this.items.length : 0; }
    getItemAtGrid(row, column) { return row === 0 ? this.items[column] : undefined; }
    getCellElement(row, column) { return row === 0 ? this.cells.get(column) : undefined; }
    nearestVisibleRow() { return 0; }
    ensureRowVisible() {}

    ensureColumnVisible(index) {
        const first = Math.max(0, Math.min(index, Math.max(this.first, index - this.size + 1)));
        if (first === this.first) return;
        this.first = first;
        this.render();
    }

    remove(index, cell) {
        this.disposeRow?.(cell);
        cell.remove();
        this.cells.delete(index);
    }

    render() {
        const end = Math.min(this.first + this.size, this.items.length);
        for (const [index, cell] of this.cells) {
            if (index < this.first || index >= end) this.remove(index, cell);
        }
        let next = null;
        for (let index = end - 1; index >= this.first; --index) {
            let cell = this.cells.get(index);
            if (!cell) {
                cell = this.renderItem(this.items[index], index);
                this.cells.set(index, cell);
                this.viewport.insertBefore(cell, next);
            }
            next = cell;
        }
    }

    updateItems(items, needsRender) {
        const previous = this.items;
        this.items = items;
        this.first = Math.min(this.first, Math.max(0, items.length - this.size));
        for (const [index, cell] of this.cells) {
            if (index >= items.length || items[index] !== previous[index] || needsRender(items[index], cell)) {
                this.remove(index, cell);
            }
        }
        this.render();
    }

    destroy() {
        for (const [index, cell] of this.cells) this.remove(index, cell);
        this.viewport.remove();
    }
}
