import { familyText } from '../../i18n/FamilyText.js';
import { formatters } from '../../i18n/formatters.js';
import { proveFamilyAdmin } from '../../components/FamilyPrompt/familyAdmission.js';

const text = {
    'section.sources': ['Sources', 'المصادر'],
    'sources.addPlaylist': ['Add playlist', 'إضافة قائمة قنوات'],
    'sources.addPlaylist.help': ['Check an HTTPS channel list and review its counts before saving.', 'افحص قائمة قنوات عبر HTTPS وراجع الأعداد قبل الحفظ.'],
    'sources.active': ['Active source', 'المصدر النشط'],
    'sources.active.help': ['Switch between Xtream and a saved list. Switching stops playback and reloads browsing.', 'بدّل بين Xtream وقائمة محفوظة. يوقف التبديل التشغيل ويعيد تحميل التصفح.'],
    'sources.manage': ['Manage playlists', 'إدارة قوائم القنوات'],
    'sources.manage.help': ['Refresh, reconnect or remove a saved list.', 'حدّث قائمة محفوظة أو أعد ربطها أو أزلها.'],
    'sources.address': ['Playlist HTTPS address', 'عنوان قائمة القنوات عبر HTTPS'],
    'sources.edit': ['Enter address', 'إدخال العنوان'],
    'sources.check': ['Check playlist', 'فحص القائمة'],
    'sources.checking': ['Reading playlist…', 'جارٍ قراءة القائمة…'],
    'sources.preview': ['Playlist preview', 'معاينة قائمة القنوات'],
    'sources.counts': ['Channels: {valid} · Rejected: {rejected} · Groups: {groups}', 'القنوات: {valid} · المرفوضة: {rejected} · المجموعات: {groups}'],
    'sources.keep': ['Save playlist', 'حفظ القائمة'],
    'sources.switch': ['Switch source', 'تبديل المصدر'],
    'sources.xtream': ['Xtream', 'Xtream'],
    'sources.list': ['Playlist {number}', 'قائمة القنوات {number}'],
    'sources.refresh': ['Refresh playlist', 'تحديث القائمة'],
    'sources.refresh.help': ['Use the latest list. Favorites and history stay linked to channels that are still present.', 'استخدم أحدث قائمة. تبقى المفضلة والمشاهدات مرتبطة بالقنوات الموجودة فيها.'],
    'sources.reconnect': ['Reconnect playlist', 'إعادة ربط القائمة'],
    'sources.reconnect.help': ['Enter the list address again after signing out.', 'أدخل عنوان القائمة مرة أخرى بعد تسجيل الخروج.'],
    'sources.remove': ['Remove playlist', 'إزالة القائمة'],
    'sources.remove.help': ['Remove this playlist, {favourites} favorites and {history} viewing records. If active, return to Xtream.', 'أزل هذه القائمة و{favourites} من المفضلة و{history} من سجلات المشاهدة. ستعود إلى Xtream إذا كانت القائمة نشطة.'],
    'sources.empty': ['Add a playlist first.', 'أضف قائمة قنوات أولًا.'],
    'sources.https-required': ['Enter a valid HTTPS address.', 'أدخل عنوان HTTPS صالحًا.'],
    'sources.manifest': ['Use a channel list with at least two independent channels. A single stream or HLS manifest cannot be imported.', 'استخدم قائمة تضم قناتين مستقلتين على الأقل. لا يمكن استيراد بث واحد أو ملف تعريف HLS.'],
    'sources.invalid': ['This file contains invalid or unsupported playlist syntax.', 'يحتوي هذا الملف على صياغة غير صالحة أو غير مدعومة.'],
    'sources.unreadable': ['Could not read the playlist. The server must allow this app to read it over HTTPS (CORS) without redirects.', 'تعذرت قراءة القائمة. يجب أن يسمح الخادم للتطبيق بقراءتها عبر HTTPS ‏(CORS) دون إعادة توجيه.'],
    'sources.limit': ['The playlist exceeds the current app limit.', 'تتجاوز القائمة الحد الحالي للتطبيق.'],
    'sources.timeout': ['The playlist did not finish loading in time.', 'لم يكتمل تحميل القائمة في الوقت المحدد.'],
    'sources.pending': ['The app could not confirm the playlist change. Close this message and check Sources or Privacy before trying again. Reopen the app if the data is still unavailable.', 'تعذّر التأكد من تغيير قائمة القنوات. أغلق هذه الرسالة وتحقق من المصادر أو الخصوصية قبل إعادة المحاولة. أعد فتح التطبيق إن ظلت البيانات غير متاحة.'],
    'sources.storage': ['The playlist change could not be saved.', 'تعذر حفظ تغيير القائمة.'],
    'sources.list-limit': ['Remove a saved playlist before adding another.', 'أزل قائمة محفوظة قبل إضافة قائمة أخرى.'],
    'sources.address-changed': ['Enter the original playlist address. Its query parameters may change.', 'أدخل عنوان القائمة الأصلي. يمكن تغيير معاملات الاستعلام فيه.'],
};

export function playlistText(key, language) {
    return text[key]?.[language?.startsWith('ar') ? 1 : 0];
}

export default class PlaylistControls {
    constructor(page, registry, family) {
        this.page = page;
        this.registry = registry;
        this.family = family;
    }

    get current() {
        return !!this.page.root && !this.page.backRequested && !document.hidden && this.registry.isCurrent();
    }

    items(section) {
        if (section !== 'sources') return [];
        return [
            { id: 'sources.addPlaylist', run: (button, proof) => this.import(button, proof) },
            { id: 'sources.active', run: (button, proof) => this.select(button, proof) },
            { id: 'sources.manage', run: (button, proof) => this.manage(button, proof) },
        ].map(({ id, run }) => ({ id, nameKey: id, helpKey: id + '.help',
            run: button => this.authorize(button, proof => run(button, proof)) }));
    }

    async authorize(button, proceed) {
        const recovery = this.registry.recoverPending?.();
        if (recovery) await recovery;
        if (!this.current) return;
        const access = this.family?.access;
        const status = access?.status();
        if (status?.available === false) return;
        if (!status?.enabled) return proceed(undefined);
        this.page.busy = true;
        const proof = await proveFamilyAdmin({
            invoker: button, title: familyText('parentProof'), help: familyText('parentHelp'),
            prompt: this.family.prompt, current: () => this.current,
        }, (secret, kind, current) => access.authorizeManagement(secret, kind, current));
        this.page.busy = false;
        if (proof?.current?.() && this.current) return proceed(proof);
    }

    label(key, values = {}) {
        const numbers = formatters(this.page.language);
        return this.page.t('sources.' + key).replace(/\{(\w+)\}/g, (_, name) => numbers.number(values[name]));
    }

    outcome(response) {
        return response?.ok ? response : { ok: false, message: playlistText('sources.' + response?.code, this.page.language)
            ?? this.page.t('unavailable') };
    }

    async open(options) {
        if (!this.current) return false;
        this.dialog = true;
        const opened = await this.page.openPicker({
            ...options,
            onCancel: () => this.registry.cancel(),
            onDispose: () => {
                this.dialog = false;
                options.onDispose?.();
            },
        });
        if (!opened) {
            this.dialog = false;
            this.registry.cancel();
        }
        return opened;
    }

    choose(invoker, title, items, next) {
        let selected;
        return this.open({ invoker, title, items, actionChoices: true,
            confirm: value => { selected = value; return { ok: true }; },
            onClose: () => {
                if (this.current && selected !== undefined) next(this.page.rowButtons[this.page.rowIndex] || invoker, selected);
            },
        });
    }

    import(invoker, proof, replaceId = null) {
        const editor = document.createElement('input');
        editor.type = 'url';
        editor.dir = 'ltr';
        editor.maxLength = 4096;
        editor.autocomplete = 'off';
        editor.spellcheck = false;
        editor.className = 'settings-control';
        editor.setAttribute('aria-label', this.label('address'));
        let ticket;
        const dialogCurrent = () => this.current && this.dialog && !this.page.picker.closing;
        return this.open({
            invoker, title: this.label(replaceId ? 'reconnect' : 'addPlaylist'),
            detail: this.label(replaceId ? 'reconnect.help' : 'addPlaylist.help'),
            editor, editorLabel: this.label('edit'),
            confirmLabel: this.label('check'), pendingLabel: this.label('checking'),
            confirm: async () => {
                if (!dialogCurrent()) return { ok: false };
                const address = editor.value;
                editor.value = '';
                try {
                    const preview = await this.registry.preview(address);
                    if (!dialogCurrent()) return { ok: false };
                    ticket = preview;
                    return { ok: true };
                } catch (error) { return this.outcome({ code: error.code }); }
            },
            onDispose: () => {
                editor.value = '';
                if (!ticket || !this.current) this.registry.cancel();
            },
            onClose: () => {
                if (!ticket || !this.current) return;
                this.open({
                    invoker: this.page.rowButtons[this.page.rowIndex] || invoker, title: this.label('preview'),
                    detail: this.label('counts', ticket), confirmLabel: this.label('keep'),
                    confirm: () => this.registry.confirmImport(ticket, replaceId, proof).then(response => this.outcome(response)),
                    onDispose: () => this.registry.cancel(),
                });
            },
        });
    }

    options(availableOnly = false) {
        return this.registry.list().map((list, index) => ({ value: list.id, active: list.active,
            available: list.available, reconnect: list.reconnect, label: this.label('list', { number: index + 1 }) }))
            .filter(list => !availableOnly || list.available);
    }

    select(invoker, proof) {
        const lists = this.options(true);
        return this.open({
            invoker, title: this.label('active'), detail: this.label('active.help'),
            items: [{ value: null, label: this.label('xtream') }, ...lists],
            value: lists.find(list => list.active)?.value ?? null,
            confirmOnChoice: false, confirmLabel: this.label('switch'),
            confirm: id => this.current ? this.outcome(this.registry.select(id, proof)) : { ok: false },
        });
    }

    manage(invoker, proof) {
        const lists = this.options();
        if (!lists.length) {
            this.page.status.textContent = this.label('empty');
            return;
        }
        return this.choose(invoker, this.label('manage'), lists, (button, id) => {
            const list = lists.find(item => item.value === id);
            const actions = list.available ? ['refresh', 'remove'] : list.reconnect ? ['reconnect', 'remove'] : ['remove'];
            this.choose(button, list.label, actions.map(action => ({
                value: action, label: this.label(action),
            })), (target, action) => {
                if (action === 'reconnect') return this.import(target, proof, id);
                const ticket = action === 'remove' && this.registry.reviewRemoval(id);
                if (action === 'remove' && !ticket) return;
                this.open({
                    invoker: target, title: this.label(action), detail: this.label(action + '.help', ticket || {}),
                    confirmLabel: this.label(action),
                    confirm: async () => {
                        if (!this.current) return { ok: false };
                        const response = ticket ? this.registry.remove(ticket, proof) : await this.registry.refresh(id, proof);
                        return this.outcome(response);
                    },
                    onDispose: () => this.registry.cancel(),
                });
            });
        });
    }

    cancel(close = false) {
        this.registry.cancel();
        if (close && this.dialog) {
            if (this.page.picker.opening) this.page.picker.destroy();
            else this.page.picker.close();
        }
    }
}
