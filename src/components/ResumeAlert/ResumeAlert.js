/**
 * ResumeAlert — playback resume question. The caller owns playback state.
 *
 * Timed questions default to starting from the beginning.
 * Remote: Left/Right to select, OK to confirm, Back to dismiss.
 *
 * Usage:
 *   const alert = new ResumeAlert();
 *   const shouldResume = await alert.show(container, savedSeconds);
 *   if (shouldResume) video.currentTime = savedSeconds;
 */

import TemplateEngine from '../../utils/templateEngine.js';
import { RemoteActions } from '../../input/RemoteActions.js';

class ResumeAlert {
    constructor(navigation) {
        this._navigation = navigation;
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
    show(container, savedTime, seconds = 8) {
        this.destroy();
        const result = new Promise(resolve => { this._resolve = resolve; });
        const overlay = document.createElement('div');
        overlay.className = 'resume-alert-overlay';
        this._overlay = overlay;
        this._unregister = this._navigation?.pushLayer(() => this.destroy(this._answer));

        TemplateEngine.load('components/ResumeAlert/ResumeAlert.html', overlay).then(() => {
            // Navigation may have dismissed this prompt while its template loaded.
            if (this._overlay !== overlay || this._closing) return;
            this._els = {
                time: overlay.querySelector('.resume-alert__time'),
                yesBtn: overlay.querySelector('#resume-yes'),
                noBtn: overlay.querySelector('#resume-no'),
            };
            this._els.time.textContent = this._formatTime(savedTime);
            const arabic = document.documentElement?.lang?.startsWith('ar');
            if (arabic) {
                overlay.dir = 'rtl';
                overlay.querySelector('#resume-title').textContent = 'هل تريد متابعة المشاهدة؟';
                overlay.querySelector('.resume-alert__prefix').textContent = 'الاستئناف من';
                this._els.yesBtn.textContent = 'نعم';
                this._els.noBtn.textContent = 'لا';
            }
            const hint = overlay.querySelector('.resume-alert__hint');
            hint.textContent = seconds === 'until-answered'
                ? (arabic ? 'التشغيل متوقف مؤقتًا حتى تجيب.' : 'Playback is paused until you answer.')
                : (arabic ? 'تُغلق تلقائيًا بعد ' + seconds + ' ث' : 'Closes automatically in ' + seconds + ' s');
            this._els.yesBtn.addEventListener('click', () => {
                if (this._overlay === overlay) this.dismiss(true);
            });
            this._els.noBtn.addEventListener('click', () => {
                if (this._overlay === overlay) this.dismiss(false);
            });
            container.appendChild(overlay);
            this._selected = 0;
            this._updateFocus();
            if (seconds !== 'until-answered') this._dismissTimer = setTimeout(() => this.dismiss(), seconds * 1000);
        }).catch(() => {
            if (this._overlay === overlay) this.dismiss();
        });
        return result;
    }

    // The fullscreen player routes actions here before handling its own controls.
    handleAction(action, event) {
        if (!this._overlay) return false;
        if (this._closing) return true;
        if (!this._overlay.parentNode && action !== RemoteActions.BACK) return true;
        switch (action) {
            case RemoteActions.LEFT:
                this._selected = this._overlay.dir === 'rtl' ? 1 : 0;
                this._updateFocus();
                break;
            case RemoteActions.RIGHT:
                this._selected = this._overlay.dir === 'rtl' ? 0 : 1;
                this._updateFocus();
                break;
            case RemoteActions.OK:
                this.dismiss(this._selected === 0);
                break;
            case RemoteActions.BACK:
                this.dismiss(false, event);
                break;
        }
        return true;
    }

    _updateFocus() {
        this._els.yesBtn.classList.toggle('focused', this._selected === 0);
        this._els.noBtn.classList.toggle('focused', this._selected === 1);
        (this._selected === 0 ? this._els.yesBtn : this._els.noBtn).focus();
    }

    isOpen() { return !!this._overlay; }

    dismiss(resume = false, event) {
        if (!this._overlay) return false;
        if (this._closing) return true;
        if (!this._unregister) return this.destroy(resume);
        this._answer = resume;
        this._closing = true;
        clearTimeout(this._dismissTimer);
        this._navigation.requestBack(event);
        return true;
    }

    destroy(resume = false) {
        if (!this._overlay) return false;
        clearTimeout(this._dismissTimer);
        this._unregister?.();
        this._unregister = null;
        this._closing = false;
        this._answer = false;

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
