import { translate } from '../../i18n/translate.js';
import { accountText } from '../settings/AccountText.js';

/**
 * Maps low-level auth / network errors to user-facing messages.
 * Pure function, no DOM or logging.
 */

/**
 * Returns a user-friendly error message for login failures.
 *
 * @param {Error & { statusCode?: number }} error
 * @param {string} [language]
 * @returns {string}
 */
export function getAuthErrorMessage(error, language) {
    const msg = error?.message || '';

    if (msg.includes('timed out') || msg.includes('abort')) {
        return translate('authTimeout', {}, language);
    }

    if (msg.includes('Authentication failed') || msg.includes('invalid credentials')) {
        return translate('authInvalid', {}, language);
    }

    if (msg.includes('fetch') || msg.includes('network') || msg.includes('Failed')) {
        return translate('authNetwork', {}, language);
    }

    if (msg.includes('Invalid server response')) {
        return translate('authUnexpected', {}, language);
    }

    if (msg === 'Pending sign-out cleanup') {
        return accountText('cleanupPending', language);
    }

    if (msg === 'Legacy account data requires safe recovery') {
        return translate('authLegacyRecovery', {}, language);
    }

    if (['Account migration could not be completed', 'Unresolved local account data', 'Cannot load account preferences', 'Account activation unavailable',
        'Cannot verify account ownership'].includes(msg)) {
        return translate('authStorage', {}, language);
    }

    if (msg === 'Cannot save verified connection') {
        return translate('authSave', {}, language);
    }

    return translate('authFailed', {}, language);
}

