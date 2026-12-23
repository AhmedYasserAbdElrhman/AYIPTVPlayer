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
        return 'Connection timed out. Check the server address and port.';
    }

    if (msg.includes('Authentication failed') || msg.includes('invalid credentials')) {
        return 'Invalid username or password.';
    }

    if (msg.includes('fetch') || msg.includes('network') || msg.includes('Failed')) {
        return 'Cannot reach server. Check your connection.';
    }

    if (msg.includes('Invalid server response')) {
        return 'Server returned an unexpected response.';
    }

    if (msg === 'Pending sign-out cleanup') {
        return accountText('cleanupPending', language);
    }

    if (['Unresolved local account data', 'Cannot load account preferences', 'Account activation unavailable',
        'Cannot verify account ownership'].includes(msg)) {
        return 'Local account data is unavailable. Check device storage and try again.';
    }

    if (msg === 'Cannot save verified connection') {
        return 'Cannot save this connection. Check device storage.';
    }

    return 'Connection failed. Check the server address and credentials.';
}

