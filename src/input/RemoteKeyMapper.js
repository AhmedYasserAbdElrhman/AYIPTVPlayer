import { RemoteActions } from './RemoteActions.js';

/**
 * Generic remote key → action mapper.
 * Currently tuned for TV-style remotes (LG WebOS-friendly), but not hard‑wired
 * to any specific platform so it can be reused elsewhere.
 *
 * @param {KeyboardEvent} e
 * @returns {import('./RemoteActions.js').RemoteAction}
 */

// WebOS firmwares set e.key = "Unidentified" and only populate keyCode.
const WEBOS_KEYCODE = {
    37: RemoteActions.LEFT,
    38: RemoteActions.UP,
    39: RemoteActions.RIGHT,
    40: RemoteActions.DOWN,
    13: RemoteActions.OK,
    461: RemoteActions.BACK,
    403: RemoteActions.RED,
    404: RemoteActions.GREEN,
    405: RemoteActions.YELLOW,
    406: RemoteActions.BLUE,
    427: RemoteActions.CHANNEL_UP,
    428: RemoteActions.CHANNEL_DOWN,
};

export function mapRemoteEvent(e) {
    // WebOS: key is "Unidentified" — rely on keyCode
    if (e.key === 'Unidentified' || e.key === '') {
        return WEBOS_KEYCODE[e.keyCode] ?? RemoteActions.OTHER;
    }

    switch (e.key) {
        case 'Back':
        case 'GoBack':
        case 'Escape': return RemoteActions.BACK;
        case 'ArrowUp': return RemoteActions.UP;
        case 'ArrowDown': return RemoteActions.DOWN;
        case 'ArrowLeft': return RemoteActions.LEFT;
        case 'ArrowRight': return RemoteActions.RIGHT;
        case 'Enter':
        case 'OK': return RemoteActions.OK;
        case 'ChannelUp':
        case 'PageUp': return RemoteActions.CHANNEL_UP;
        case 'ChannelDown':
        case 'PageDown': return RemoteActions.CHANNEL_DOWN;
        case 'Red':
        case 'ColorF0Red': return RemoteActions.RED;
        case 'Green':
        case 'ColorF1Green': return RemoteActions.GREEN;
        case 'Yellow':
        case 'ColorF2Yellow': return RemoteActions.YELLOW;
        case 'Blue':
        case 'ColorF3Blue': return RemoteActions.BLUE;
        default: return RemoteActions.OTHER;
    }
}
