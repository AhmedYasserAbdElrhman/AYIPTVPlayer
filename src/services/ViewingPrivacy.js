import { accountScope } from './AccountScope.js';

const normal = Object.freeze({ history: true, progress: true, hideRecent: false });
const privateView = Object.freeze({ history: false, progress: false, hideRecent: true });

/** Recording and screen privacy apply only to the verified scoped account.
 * Saved values govern writes even while a Settings picker is previewing a choice.
 */
export function viewingPrivacy() {
    const scope = accountScope();
    if (!scope?.retention) return normal;
    const snapshot = scope.bridge?.reader.getSnapshot();
    if (!snapshot?.ready || snapshot.errors?.account) return privateView;
    const record = snapshot.saved['privacy.record'] ?? 'history-progress';
    return {
        history: record === 'history-progress',
        progress: record === 'history-progress' || record === 'progress-only',
        hideRecent: snapshot.saved['privacy.hideRecent'] === true,
    };
}

const revisions = new WeakMap();

function stamp(session, key) {
    return revisions.get(session)?.get(key) ?? 0;
}

export function captureViewingWrite(kind, id) {
    const scope = accountScope();
    if (!scope?.retention) return () => true;
    const session = scope.capture();
    if (!session) return () => false;
    const [type, series] = id?.split(':') ?? [];
    const keys = id ? [kind + ':all', kind + ':item:' + id, kind + ':type:' + type]
        : [kind + ':changes'];
    if (kind === 'progress' && ['episode', 'series'].includes(type)) keys.push('progress:series:' + series);
    const before = keys.map(key => stamp(session, key));
    return () => scope.isCurrent(session) && keys.every((key, i) => stamp(session, key) === before[i]);
}

export function invalidateViewingWrites(session, kind, target) {
    if (!revisions.has(session)) revisions.set(session, new Map());
    const versions = revisions.get(session);
    const key = kind + ':' + target.scope + (target.id ? ':' + target.id : '');
    versions.set(key, stamp(session, key) + 1);
    versions.set(kind + ':changes', stamp(session, kind + ':changes') + 1);
}
