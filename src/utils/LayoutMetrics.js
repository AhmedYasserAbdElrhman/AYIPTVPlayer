/** Layout dimensions at the 1920 × 1080 design resolution. Heights include row gaps. */
export function layoutMetrics(size = 100, density = 6) {
    const percent = [100, 115, 130].includes(size) ? size : 100;
    const columns = [6, 5, 4].includes(density) ? density : 6;
    const scale = percent / 100;
    const gridPoster = Math.round(300 + (percent - 100) * 2);
    return Object.freeze({
        scale,
        gridColumns: Math.min(columns, 6 - (percent - 100) / 15),
        gridRow: gridPoster + Math.round(110 * scale),
        gridPoster,
        liveRow: Math.round(84 * scale),
        homeCard: Math.round(260 * scale),
    });
}
