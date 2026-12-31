import { resumePosition } from '../../services/PlaybackPolicy.js';

/**
 * Return one focus change for a series panel, or null at a boundary.
 * dx is already mirrored into reading order. All indices are logical, zero based.
 */
export function moveInSeries({ style, region, dx, dy, season, seasons, episode, count, columns }) {
    const rail = style === 'sidebar';
    const strip = style === 'cinematic';
    if (region === 'seasons') {
        if (dy < 0 && (!rail || season === 0)) return { region: 'actions' };
        if (rail ? dx > 0 : dy > 0) return count ? { episode } : null;
        const step = rail ? dy : dx;
        const next = season + step;
        return step && next >= 0 && next < seasons ? { season: next } : null;
    }

    if (!count) return null;
    if (rail && dx < 0) return { region: 'seasons' };
    if (dy < 0 && (strip || episode < columns)) return { region: rail ? 'actions' : 'seasons' };
    if (strip && dy) return null;
    if (dx) {
        const next = episode + dx;
        if (!strip && Math.floor(next / columns) !== Math.floor(episode / columns)) return null;
        return next >= 0 && next < count ? { episode: next } : null;
    }

    const row = Math.floor(episode / columns) + dy;
    if (row * columns >= count) return null;
    return { episode: Math.min(count - 1, episode + dy * columns) };
}

/** A display hint only. Player retains ownership of the resume prompt and seek. */
export function moviePercent(privacy, effective, read) {
    if (privacy.hideRecent || privacy.progress === false || effective['player.resume'] === 'start-over') return null;
    const progress = read();
    const time = resumePosition(progress);
    if (time === null || !Number.isFinite(progress.duration) || progress.duration <= 0) return null;
    return Math.floor(time * 100 / progress.duration);
}
