import SeriesService from '../api/SeriesService.js';
import VodService from '../api/VodService.js';
import client from '../api/XtreamClient.js';
import XtreamAuth from '../api/XtreamAuth.js';
import { Endpoint } from '../api/router.js';
import { accountScope, captureAccountGuard } from './AccountScope.js';
import { providerOpenCategories } from './BrowsePolicy.js';
import { familyTarget } from './FamilyTargets.js';
import { isMediaId } from './PlaybackReference.js';

const catalogues = {
    series: [SeriesService, Endpoint.seriesCategories],
    movie: [VodService, Endpoint.vodCategories],
};

// Call only with a row already admitted through a complete provider catalogue.
export function captureTitleMembership(type, item) {
    const catalogue = catalogues[type];
    if (!catalogue || !item) return;
    const access = accountScope()?.family;
    const target = familyTarget(access ?? {}, type, item);
    if (!isMediaId(target.id) || !isMediaId(target.categoryId)) return;
    const accountCurrent = captureAccountGuard();
    const sessionCurrent = XtreamAuth.captureSessionGuard();
    const revision = catalogue[0].catalogueRevision;
    const familyCurrent = access?.captureMembershipGuard?.();
    const unprotected = () => !access || (familyCurrent?.() &&
        !access.hasCategoryLocks(type) && !access.isLocked(target));
    const current = () => accountCurrent() && sessionCurrent() && !globalThis.document?.hidden &&
        XtreamAuth.isAuthenticated() && accountScope()?.family === access &&
        catalogue[0].catalogueRevision === revision && unprotected();
    if (!current()) return;
    let revoked = false;
    return {
        item: { ...item },
        target,
        current: () => !revoked && current(),
        revoke: () => { revoked = true; },
        observeSeries: (seriesIds, entries) => {
            if (type !== 'series' || seriesIds && !seriesIds.some(id => String(id) === target.id)) return;
            if (String(entries?.get(target.id)?.category_id) === target.categoryId) return;
            revoked = true;
            // Transfer errors invalidate reuse. Only a completed catalogue can deny this title.
            return entries != null;
        },
    };
}

// undefined means a full admission is needed. null means a current check failed.
export async function checkTitleMembership(membership, type, id, current, signal) {
    if (membership?.target.type !== type || membership.target.id !== String(id) || !membership.current()) return;
    const active = () => current() && membership.current() && !signal?.aborted;
    if (!active()) return null;
    try {
        const categories = await client.execute(catalogues[type][1](), { current: active, signal, bypassHttpCache: true });
        if (!active()) return null;
        if (providerOpenCategories(categories).has(membership.target.categoryId)) return membership;
    } catch {
        if (!active()) return null;
    }
    membership.revoke();
    return null;
}
