/**
 * ResumeAlert — non-blocking overlay for playback resume prompt.
 *
 * Shows on top of a playing video (does NOT pause playback).
 * Auto-dismisses after 8 seconds, defaulting to "start from beginning".
 * Remote: Left/Right to select, OK to confirm, Back to dismiss.
 *
 * Usage:
 *   const alert = new ResumeAlert();
 *   const shouldResume = await alert.show(container, savedSeconds);
 *   if (shouldResume) video.currentTime = savedSeconds;
 */

import TemplateEngine from '../../utils/templateEngine.js';
import { RemoteActions } from '../../input/RemoteActions.js';

const AUTO_DISMISS_MS = 8000;

class ResumeAlert {
    constructor() {
        this._overlay = null;
        this._els = {};
        this._resolve = null;
        this._dismissTimer = null;
        this._selected = 0; // 0 = Yes, 1 = No
    }

    /**
     * Shows the resume prompt.
     * @param {HTMLElement} container — parent to append overlay into
     * @param {number} savedTime — seconds to display
     * @returns {Promise<boolean>} true = resume, false = start over
     */
    show(container, savedTime) {
        this.dismiss();
        const result = new Promise(resolve => { this._resolve = resolve; });
        const overlay = document.createElement('div');
        overlay.className = 'resume-alert-overlay';
        this._overlay = overlay;

        TemplateEngine.load('components/ResumeAlert/ResumeAlert.html', overlay).then(() => {
            // Navigation may have dismissed this prompt while its template loaded.
            if (this._overlay !== overlay) return;
            this._els = {
                time: overlay.querySelector('.resume-alert__time'),
                yesBtn: overlay.querySelector('#resume-yes'),
                noBtn: overlay.querySelector('#resume-no'),
            };
            this._els.time.textContent = this._formatTime(savedTime);
            this._els.yesBtn.addEventListener('click', () => this.dismiss(true));
            this._els.noBtn.addEventListener('click', () => this.dismiss(false));
            container.appendChild(overlay);
            this._selected = 0;
            this._updateFocus();
            this._dismissTimer = setTimeout(() => this.dismiss(), AUTO_DISMISS_MS);
        }).catch(() => {
            if (this._overlay === overlay) this.dismiss();
        });
        return result;
    }

    // The fullscreen player routes actions here before handling its own controls.
    handleAction(action) {
        if (!this._overlay?.parentNode) return false;
        switch (action) {
            case RemoteActions.LEFT:
                this._selected = 0;
                this._updateFocus();
                break;
            case RemoteActions.RIGHT:
                this._selected = 1;
                this._updateFocus();
                break;
            case RemoteActions.OK:
                this.dismiss(this._selected === 0);
                break;
            case RemoteActions.BACK:
                this.dismiss(false);
                break;
        }
        return true;
    }

    _updateFocus() {
        this._els.yesBtn.classList.toggle('focused', this._selected === 0);
        this._els.noBtn.classList.toggle('focused', this._selected === 1);
        (this._selected === 0 ? this._els.yesBtn : this._els.noBtn).focus();
    }

    dismiss(resume = false) {
        if (!this._overlay) return false;
        clearTimeout(this._dismissTimer);

        if (this._overlay?.parentNode) {
            this._overlay.remove();
        }

        if (this._resolve) {
            this._resolve(resume);
            this._resolve = null;
        }

        this._overlay = null;
        this._els = {};
        return true;
    }

    _formatTime(sec) {
        const s = Math.floor(sec);
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const ss = s % 60;

        if (h > 0) {
            return `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
        }
        return `${m}:${String(ss).padStart(2, '0')}`;
    }
}

export default ResumeAlert;
