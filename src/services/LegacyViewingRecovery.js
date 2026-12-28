import { accountScope } from './AccountScope.js';
import { captureViewingWrite, viewingPrivacy } from './ViewingPrivacy.js';

/** An offer belongs to the current account and category through confirmation. */
export function takeLegacyViewingRecovery(kind) {
    const scope = accountScope();
    const session = scope?.capture();
    if (!session || !scope.retention) return null;
    const unchanged = captureViewingWrite(kind);
    const allowed = () => {
        const privacy = viewingPrivacy();
        return scope === accountScope() && scope.isCurrent(session) &&
            scope.playlists?.selected()?.kind !== 'playlist' && unchanged() && !privacy.hideRecent &&
            (kind !== 'progress' || privacy.progress);
    };
    const recover = allowed() ? scope.migration.takeCompanionRecovery(session, kind, allowed) : null;
    if (!recover || kind !== 'notifications') return recover;
    return attested => {
        if (!recover(attested)) return false;
        scope.bridge?.refreshNotificationDefault();
        return true;
    };
}
