import { formatters } from '../../i18n/formatters.js';
import { retentionDeadline } from '../../settings/index.js';

const text = {
    'section.account': ['Account', 'الحساب'],
    subscription: ['Subscription', 'الاشتراك'],
    subscriptionHelp: ['Details from the latest account verification.', 'التفاصيل من آخر تحقق من الحساب.'],
    'subscription.status': ['Status', 'الحالة'],
    'subscription.expiry': ['Expiry', 'انتهاء الاشتراك'],
    'subscription.activeConnections': ['Active connections', 'الاتصالات النشطة'],
    'subscription.maxConnections': ['Maximum connections', 'الحد الأقصى للاتصالات'],
    'subscription.formats': ['Declared formats', 'الصيغ المُعلنة'],
    'subscription.observedAt': ['Last verified', 'آخر تحقق'],
    'subscription.unavailable': ['Subscription details are unavailable.', 'تفاصيل الاشتراك غير متاحة.'],
    'subscription.unknown': ['Unknown', 'غير معروف'],
    'subscription.emptyFormats': ['None declared', 'لا توجد صيغ مُعلنة'],
    'subscription.active': ['Active', 'نشط'],
    'subscription.expired': ['Expired', 'منتهي'],
    'subscription.disabled': ['Disabled', 'معطّل'],
    'subscription.banned': ['Banned', 'محظور'],
    'subscription.inactive': ['Inactive', 'غير نشط'],
    signOut: ['Sign out', 'تسجيل الخروج'],
    signOutHelp: ['Remove saved login details from this TV.', 'إزالة بيانات الدخول المحفوظة من هذا التلفزيون.'],
    signOutLegacy: ['Sign out and remove this account’s local app data from this TV?', 'هل تريد تسجيل الخروج وحذف بيانات هذا الحساب المحلية من التلفزيون؟'],
    signOutWarning: [
        'Your login details will be removed now. Sign back in to this account before {date} to restore your appearance, favorites, history and progress. After 14 days, the app deletes your local data and original appearance, or finishes the next time it opens. Others can copy your appearance during those 14 days. Their completed copies remain theirs.',
        'ستُزال بيانات تسجيل دخولك الآن. سجّل الدخول إلى الحساب نفسه قبل {date} لاستعادة مظهرك ومفضلتك وسجل المشاهدة ومواضع التوقف. بعد ١٤ يومًا، يحذف التطبيق بياناتك المحلية ومظهرك الأصلي، ويُكمل الحذف عند فتحه مجددًا إذا كان مغلقًا. يمكن للآخرين نسخ مظهرك خلال هذه المدة. وتبقى النسخ التي حفظوها ملكًا لهم.',
    ],
    cleanupPending: ['Sign-out cleanup is pending. Check device storage and try again.', 'تنظيف بيانات تسجيل الخروج معلّق. تحقّق من مساحة التخزين ثم حاول مجددًا.'],
    signOutFailed: ['Could not sign out. Check device storage and the TV clock, then try again.', 'تعذّر تسجيل الخروج. تحقّق من مساحة التخزين وساعة التلفزيون، ثم حاول مجددًا.'],
    cancel: ['Cancel', 'إلغاء'],
    saving: ['Signing out…', 'جارٍ تسجيل الخروج…'],
    reviewResetValues: ['Review reset values. Use Up or Down to scroll.', 'راجع القيم قبل إعادة الضبط. استخدم الزر لأعلى أو لأسفل للتمرير.'],
    library: ['Saved appearances', 'المظاهر المحفوظة'],
    libraryHelp: ['Preview and copy a saved appearance to your account.', 'عاين مظهرًا محفوظًا وانسخه إلى حسابك.'],
    offerDetail: ['Saved appearances are available on this TV. Preview one and copy it to your account?', 'تتوفر مظاهر محفوظة على هذا التلفزيون. هل تريد معاينة أحدها ونسخه إلى حسابك؟'],
    browse: ['Browse', 'استعراض'],
    later: ['Later', 'لاحقًا'],
    restoreProgress: ['Restore playback positions?', 'استعادة مواضع التوقف؟'],
    restoreProgressDetail: [
        'Confirm ownership only if all old playback positions belong solely to this account and provider. Restoration can bring back positions you later cleared or finished. Choose Later if the data was shared, mixed or you are unsure.',
        'أكّد الملكية فقط إذا كانت كل مواضع التوقف القديمة تخص هذا الحساب ومزوّد الخدمة هذا وحدهما. قد تعيد الاستعادة مواضع مسحتها أو أكملت مشاهدتها لاحقًا. اختر لاحقًا إذا كانت البيانات مشتركة أو مختلطة أو لم تكن متأكدًا.',
    ],
    restoreFavourites: ['Restore favourites?', 'استعادة المفضّلات؟'],
    restoreFavouritesDetail: [
        'Confirm ownership only if every old favourite belongs solely to this account and provider. Choose Later if the list was shared, mixed or you are unsure.',
        'أكّد الملكية فقط إذا كانت كل المفضّلات القديمة تخص هذا الحساب ومزوّد الخدمة هذا وحدهما. اختر لاحقًا إذا كانت القائمة مشتركة أو مختلطة أو لم تكن متأكدًا.',
    ],
    restoreFollows: ['Restore followed series?', 'استعادة المسلسلات المتابَعة؟'],
    restoreFollowsDetail: [
        'Confirm ownership only if every old follow belongs solely to this account and provider. Choose Later if the list was shared, mixed or you are unsure.',
        'أكّد الملكية فقط إذا كانت كل متابعات المسلسلات القديمة تخص هذا الحساب ومزوّد الخدمة هذا وحدهما. اختر لاحقًا إذا كانت القائمة مشتركة أو مختلطة أو لم تكن متأكدًا.',
    ],
    attestLegacyOwnership: ['All belong to this account and provider only', 'كلها تخص هذا الحساب ومزوّد الخدمة هذا وحدهما'],
    restoreAttestedDetail: [
        'Restore only this category to the signed-in account? Your other recovery choices are separate.',
        'هل تريد استعادة هذه الفئة وحدها إلى الحساب الحالي؟ لكل فئة أخرى خيار استعادة منفصل.',
    ],
    restorePositions: ['Restore', 'استعادة'],
    restoringPositions: ['Restoring…', 'جارٍ الاستعادة…'],
    restorePositionsFailed: ['Could not restore this data. Reopen the app to try again.', 'تعذّرت استعادة هذه البيانات. افتح التطبيق مجددًا للمحاولة.'],
    dismiss: ['Don’t ask again', 'عدم السؤال مجددًا'],
    style: ['Style {number}', 'المظهر {number}'],
    copyAppearance: ['Copy appearance', 'نسخ المظهر'],
    copyDetail: ['Select a style to preview. Only visual preferences will be copied.', 'اختر مظهرًا لمعاينته. سيتم نسخ تفضيلات المظهر فقط.'],
    copyNone: ['No saved appearances are currently available.', 'لا توجد مظاهر محفوظة متاحة حاليًا.'],
    copyExpired: ['This appearance is no longer available. Browse again to choose another.', 'هذا المظهر لم يعد متاحًا. أعد الاستعراض لاختيار مظهر آخر.'],
    copyFailed: ['Could not copy the appearance. Select a style to preview again.', 'تعذّر نسخ المظهر. اختر مظهرًا لمعاينته مجددًا.'],
    copied: ['Appearance copied.', 'تم نسخ المظهر.'],
    undoCopy: ['Undo appearance copy', 'التراجع عن نسخ المظهر'],
    undoHelp: ['Restore your appearance from before the copy.', 'استعد مظهرك السابق للنسخ.'],
    undone: ['Previous appearance restored.', 'تمت استعادة المظهر السابق.'],
    reset: ['Reset preferences', 'إعادة ضبط التفضيلات'],
    resetAll: ['Reset all preferences', 'إعادة ضبط جميع التفضيلات'],
    resetHelp: ['Reset an individual preference or this section.', 'أعد ضبط تفضيل واحد أو هذا القسم.'],
    resetAllHelp: ['Restore default appearance and ordinary preferences for your account.', 'استعد المظهر والتفضيلات العادية الافتراضية لحسابك.'],
    resetSection: ['This section', 'هذا القسم'],
    resetSelect: ['Choose what to reset.', 'اختر ما تريد إعادة ضبطه.'],
    resetAction: ['Reset to defaults', 'استعادة الافتراضيات'],
    resetCount: ['Saved values to reset: {number}', 'عدد القيم المحفوظة التي ستُعاد إلى الافتراضي: {number}'],
    resetPreserve: ['Your sign-in, subscription, content and PIN are kept.', 'ستبقى بيانات الدخول والاشتراك والمحتوى ورمز PIN محفوظة.'],
    resetBlocked: ['Some preferences could not be read.', 'تعذّرت قراءة بعض التفضيلات.'],
    resetNone: ['These preferences already use their defaults.', 'تستخدم هذه التفضيلات القيم الافتراضية بالفعل.'],
    resetUnchanged: ['Current default', 'القيمة الافتراضية الحالية'],
    resetDone: ['Preferences reset.', 'تمت إعادة ضبط التفضيلات.'],
    resetPartial: ['Reset completed for {number} saved values. Some preferences could not be reset.', 'أُعيد ضبط {number} من القيم المحفوظة. تعذّرت إعادة ضبط بعض التفضيلات.'],
    'settings.player.fastSeekSeconds.name': ['Large seek step', 'خطوة التقديم والترجيع الكبيرة'],
    'settings.locale.language.name': ['Language', 'اللغة'],
};

const formatLabels = { hls: 'HLS', ts: 'MPEG-TS', rtmp: 'RTMP' };

export function subscriptionDetail(summary, language) {
    const t = key => accountText('subscription.' + key, language);
    if (!summary) return t('unavailable');
    const locale = formatters(language);
    const format = (value, formatter) => value === null ? t('unknown') : formatter(value);
    const formats = summary.formats === null ? t('unknown') : summary.formats
        .map(value => language.startsWith('ar') ? '\u2066' + formatLabels[value] + '\u2069' : formatLabels[value])
        .join(language.startsWith('ar') ? '، ' : ', ') || t('emptyFormats');
    const rows = [
        ['status', summary.status === null ? t('unknown') : t(summary.status)],
        ['expiry', format(summary.expiresAt, locale.timestamp)],
        ['activeConnections', format(summary.activeConnections, locale.number)],
        ['maxConnections', format(summary.maxConnections, locale.number)],
        ['formats', formats],
        ['observedAt', format(summary.observedAt, locale.timestamp)],
    ];
    return rows.map(([field, value]) => t(field) + ' · ' + value).join('\n');
}

export function accountText(key, language = 'en') {
    return text[key]?.[language.startsWith('ar') ? 1 : 0];
}

export function signOutReview(scope, language = 'en') {
    if (!scope?.retention) return { message: accountText('signOutLegacy', language) };
    const deadline = retentionDeadline(scope.clock());
    if (deadline === null) return null;
    const local = new Date(deadline);
    if (!Number.isFinite(local.getTime())) return null;
    const date = formatters(language).timestamp(local);
    return {
        minute: Math.floor(deadline / 60_000),
        message: formatters(language).digits(accountText('signOutWarning', language)).replace('{date}', date),
    };
}

export function signOutPickerOptions({ reviewSignOut, signOut, t, invoker }) {
    let review = reviewSignOut();
    if (!review) return null;
    return {
        title: t('signOut'), detail: review.message, invoker, confirmLabel: t('signOut'),
        confirm: async () => {
            const latest = reviewSignOut();
            if (!latest) return { ok: false, message: t('signOutFailed') };
            if (latest.minute !== review.minute || latest.message !== review.message) {
                review = latest;
                return { ok: false, reviewDetail: review.message };
            }
            const result = await signOut(latest.minute);
            return result ? { ok: true } : { ok: false, message: t('signOutFailed') };
        },
    };
}
