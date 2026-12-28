export const RETENTION_MS = 336 * 60 * 60 * 1000;

export function retentionDeadline(time) {
    return Number.isSafeInteger(time) && time >= 0 && Number.isSafeInteger(time + RETENTION_MS)
        ? time + RETENTION_MS : null;
}

export function isRetentionOpen(record, time) {
    return record.state === 'retained' && retentionDeadline(time) !== null
        && time >= record.logoutAt && time < record.deadline;
}

export function sameOwner(left, right) {
    return left.ownerId === right.ownerId && left.styleId === right.styleId && left.sourceId === right.sourceId;
}
