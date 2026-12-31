import { settingsIcon } from './SettingsIcons.js';
import PlaylistControls, { playlistText } from './PlaylistControls.js';
import DiagnosticsControls from './DiagnosticsControls.js';
import { diagnosticsText } from './DiagnosticsText.js';
import GuideControls from './GuideControls.js';
import { guideText } from './GuideText.js';
import LibraryControls from './LibraryControls.js';
import { libraryText } from './LibraryText.js';
import { translate as localeText } from '../../i18n/translate.js';
import { formatters } from '../../i18n/formatters.js';
import PrivacyControls from './PrivacyControls.js';
import { privacyText } from './PrivacyText.js';
import { familyText } from '../../i18n/FamilyText.js';
import FamilyControls from './FamilyControls.js';
import AccountControls from './AccountControls.js';
import { accountText } from './AccountText.js';
import { PAGES } from '../../config/AppConstants.js';
import { captionStyle, captionStyleIds } from '../../services/CaptionCues.js';
import { mediaTrackText } from '../../services/MediaTrackText.js';
import { videoFitText } from '../../services/PlaybackPolicy.js';
import { SCREEN_STYLE_IDS } from '../../settings/index.js';
import { createAppStylePreview } from '../../components/AppStylePreview/AppStylePreview.js';
import SettingPicker, { dismissEditing } from '../../components/SettingPicker/SettingPicker.js';
import { RemoteActions } from '../../input/RemoteActions.js';
import { mapRemoteEvent } from '../../input/RemoteKeyMapper.js';
import TemplateEngine from '../../utils/templateEngine.js';
import WebOSBackHandler from '../../utils/WebOSBackHandler.js';

const CONTRAST = 'appearance.highContrast';
const APP_STYLE = 'appearance.appStyle';
const SECTION_ORDER = ['appearance', 'typography', 'accessibility', 'locale', 'player', 'live',
    'media', 'library', 'guide', 'notifications', 'privacy', 'family', 'account', 'sources', 'network', 'about'];
const TEXT = {
    settings: ['Settings', 'الإعدادات'],
    sections: ['Settings sections', 'أقسام الإعدادات'],
    done: ['Done', 'تم'],
    'section.appearance': ['Appearance', 'المظهر'],
    'section.typography': ['Text', 'النص'],
    'section.live': ['Live TV', 'البث المباشر'],
    'settings.live.output.name': ['Live output', 'صيغة البث المباشر'],
    'settings.live.output.help': ['Applies the next time you tune a channel.', 'يُطبَّق عند ضبط القناة التالية.'],
    'settings.live.output.value.auto': ['Auto', 'تلقائي'],
    'settings.live.output.value.hls': ['HLS (.m3u8)', 'HLS (.m3u8)'],
    'settings.live.output.value.ts': ['MPEG-TS (.ts)', 'MPEG-TS (.ts)'],
    'settings.live.output.tsUnavailable': ['Unavailable on this TV', 'غير متاح على هذا التلفزيون'],
    'settings.live.openMode.name': ['Open a channel', 'فتح القناة'],
    'settings.live.openMode.help': ['Choose how a newly selected channel opens.', 'اختر طريقة عرض القناة عند اختيارها.'],
    'settings.live.openMode.value.mini': ['Preview, then fullscreen', 'معاينة ثم ملء الشاشة'],
    'settings.live.openMode.value.fullscreen': ['Fullscreen on first selection', 'ملء الشاشة عند الاختيار الأول'],
    'settings.live.wrap.name': ['Channel list boundaries', 'حدود قائمة القنوات'],
    'settings.live.wrap.help': ['Use the current filtered list when switching channels.', 'استخدم القائمة المفلترة الحالية عند تبديل القنوات.'],
    'settings.live.wrap.value.false': ['Stop at the end', 'توقف عند النهاية'],
    'settings.live.wrap.value.true': ['Wrap to the other end', 'انتقل إلى الطرف الآخر'],
    'settings.live.onReturn.name': ['When returning to Live TV', 'عند العودة إلى البث المباشر'],
    'settings.live.onReturn.help': ['Choose when to reconnect to a previously active channel.', 'اختر وقت إعادة الاتصال بالقناة التي كانت قيد التشغيل.'],
    'settings.live.onReturn.value.reconnect': ['Reconnect if active', 'أعد الاتصال إذا كان البث نشطًا'],
    'settings.live.onReturn.value.wait': ['Wait for OK', 'انتظر الضغط على OK'],
    'settings.live.alternate.name': ['Alternate Live output', 'صيغة بديلة للبث المباشر'],
    'settings.live.alternate.help': ['Try one verified alternate after eligible retries in Auto.', 'جرّب صيغة بديلة واحدة تم التحقق منها بعد محاولات الوضع التلقائي.'],
    'settings.player.retry.name': ['Reconnect', 'إعادة الاتصال'],
    'settings.player.retry.help': ['The next playback uses this automatic retry limit. OK can retry eligible errors.', 'يستخدم التشغيل التالي حد إعادة المحاولة التلقائية هذا. اضغط OK لإعادة المحاولة عند توفرها.'],
    'settings.player.retry.value.current': ['Current policy', 'السياسة الحالية'],
    'settings.player.retry.value.once': ['At most one automatic retry', 'إعادة محاولة تلقائية واحدة على الأكثر'],
    'settings.player.retry.value.manual': ['Manual', 'يدوي'],
    'section.player': ['Playback', 'التشغيل'],
    'settings.player.controlsSeconds.name': ['Hide playback controls', 'إخفاء عناصر التحكم'],
    'settings.player.controlsSeconds.help': ['Time to keep the controls visible while playing.', 'مدة ظهور عناصر التحكم أثناء التشغيل.'],
    'settings.player.controlsSeconds.value.always': ['Always show', 'إظهار دائمًا'],
    'settings.player.seekSeconds.name': ['Seek steps', 'خطوات التقديم والترجيع'],
    'settings.player.seekSeconds.help': ['Choose the timeline and channel-button steps together. The large step is at least as long as the timeline step.', 'اختر خطوتَي شريط التقدم وزر القنوات معًا. الخطوة الكبيرة تساوي خطوة الشريط أو تزيد عنها.'],
    'settings.player.fit.name': videoFitText.name,
    'settings.player.fit.help': videoFitText.help,
    'settings.player.fit.value.contain': videoFitText.contain,
    'settings.player.fit.value.cover': videoFitText.cover,
    'settings.player.fit.value.fill': videoFitText.fill,
    'settings.player.resume.name': ['Resume playback', 'استئناف التشغيل'],
    'settings.player.resume.help': ['When opening a film or episode with saved progress.', 'عند فتح فيلم أو حلقة لها موضع محفوظ.'],
    'settings.player.resume.value.ask': ['Ask', 'السؤال أولًا'],
    'settings.player.resume.value.auto': ['Resume automatically', 'استئناف تلقائي'],
    'settings.player.resume.value.start-over': ['Start over', 'البدء من جديد'],
    'settings.player.nextEpisode.name': ['Next episode', 'الحلقة التالية'],
    'settings.player.nextEpisode.help': ['After the current episode ends, offer the next episode in its season.', 'بعد انتهاء الحلقة الحالية، اعرض الحلقة التالية من الموسم نفسه.'],
    'settings.player.nextEpisode.value.off': ['Off', 'إيقاف'],
    'settings.player.nextEpisode.value.ask': ['Ask', 'السؤال أولًا'],
    'settings.player.nextEpisode.value.auto': ['Automatic after 10 seconds', 'تلقائي بعد ١٠ ثوانٍ'],
    'settings.player.sleep.name': ['Default sleep timer', 'مؤقت النوم الافتراضي'],
    'settings.player.sleep.help': ['Applies when a viewing session starts. End of this video applies to movies and episodes.', 'يُطبَّق عند بدء جلسة المشاهدة. ينطبق خيار نهاية هذا الفيديو على الأفلام والحلقات.'],
    'settings.player.resumePromptSeconds.name': ['Resume question timeout', 'مهلة سؤال الاستئناف'],
    'settings.player.resumePromptSeconds.help': ['Until answered pauses playback while the question is open.', 'الخيار «حتى الإجابة» يوقف التشغيل مؤقتًا أثناء عرض السؤال.'],
    'settings.player.resumePromptSeconds.value.until-answered': ['Until answered', 'حتى الإجابة'],
    'playback.seconds': ['{value} s', '{value} ث'],
    'playback.seekPair': ['Timeline {precise} · Large {large}', 'الشريط {precise} · الكبيرة {large}'],
    'settings.appearance.appStyle.name': ['App Style', 'تصميم التطبيق'],
    'settings.appearance.appStyle.help': [
        'Preview a layout for Home, Live TV, Movies, Series and their detail pages. It applies the next time you open each screen.',
        'عاين نمط الرئيسية والبث المباشر والأفلام والمسلسلات وصفحات التفاصيل. يُطبَّق النمط عند فتح كل شاشة من جديد.',
    ],
    'settings.appearance.appStyle.value.sidebar': ['Sidebar', 'أقسام جانبية'],
    'settings.appearance.appStyle.value.cinematic': ['Cinematic', 'سينمائي'],
    'settings.appearance.appStyle.value.quick-browse': ['Quick Browse', 'تصفّح سريع'],
    'screenStyle.heading': ['Screen layouts', 'تصميم الشاشات'],
    'screenStyle.eyebrow': ['Screen layout', 'تصميم الشاشة'],
    'screenStyle.help': ['Applies the next time you open this screen.', 'يُطبَّق عند فتح هذه الشاشة من جديد.'],
    'screenStyle.current': ['Current layout · {style}', 'التصميم الحالي · {style}'],
    'screenStyle.save': ['Save', 'حفظ'],
    'screenStyle.back': ['Back to cancel', 'رجوع للإلغاء'],
    'screenStyle.resetReview': ['Values after reset', 'القيم بعد إعادة الضبط'],
    'screenStyle.resetLayouts': ['Reset clears the saved screen layouts and their shared fallback.', 'تمسح إعادة الضبط تصاميم الشاشات المحفوظة والتصميم المشترك الذي ترثه الشاشات.'],
    'screenStyle.resetUpdated': ['Settings changed. Review these values before resetting.', 'تغيّرت الإعدادات. راجع هذه القيم قبل إعادة الضبط.'],
    ['settings.' + SCREEN_STYLE_IDS.home + '.name']: ['Home', 'الرئيسية'],
    ['settings.' + SCREEN_STYLE_IDS.live + '.name']: ['Live TV', 'البث المباشر'],
    ['settings.' + SCREEN_STYLE_IDS.movies + '.name']: ['Movies', 'الأفلام'],
    ['settings.' + SCREEN_STYLE_IDS.series + '.name']: ['Series', 'المسلسلات'],
    ['settings.' + SCREEN_STYLE_IDS.movieDetails + '.name']: ['Movie Details', 'تفاصيل الفيلم'],
    ['settings.' + SCREEN_STYLE_IDS.seriesDetails + '.name']: ['Series Details', 'تفاصيل المسلسل'],
    'appStylePreview.screen.home': ['Navigation and recently watched titles', 'التنقّل وآخر ما شاهدته'],
    'appStylePreview.screen.live': ['Channels, preview and guide', 'القنوات والمعاينة ودليل البرامج'],
    'appStylePreview.screen.movies': ['Categories, search and movie posters', 'الأقسام والبحث وملصقات الأفلام'],
    'appStylePreview.screen.series': ['Series catalogue and episode badges', 'كتالوج المسلسلات وشارات الحلقات'],
    'appStylePreview.screen.movieDetails': ['Movie summary, progress and playback', 'ملخص الفيلم وتقدّم المشاهدة والتشغيل'],
    'appStylePreview.screen.seriesDetails': ['Seasons and episode selection', 'المواسم واختيار الحلقات'],
    'appStylePreview.search': ['Search', 'بحث'],
    'appStylePreview.all': ['All', 'الكل'],
    'appStylePreview.drama': ['Drama', 'دراما'],
    'appStylePreview.news': ['News', 'أخبار'],
    'appStylePreview.sports': ['Sports', 'رياضة'],
    'appStylePreview.guide': ['Program guide', 'دليل البرامج'],
    'appStylePreview.now': ['Evening news', 'أخبار المساء'],
    'appStylePreview.play': ['Play', 'تشغيل'],
    'appStylePreview.favourite': ['Favourite', 'المفضلة'],
    'appStylePreview.storyTitle': ['Story', 'القصة'],
    'appStylePreview.story': ['An old map leads to a lost city.', 'تقود خريطة قديمة إلى مدينة مفقودة.'],
    'appStylePreview.movieTitle': ['The Lost City', 'المدينة المفقودة'],
    'appStylePreview.seriesTitle': ['Edge of the Tide', 'على حافة الموج'],
    'appStylePreview.season1': ['Season 1', 'الموسم ١'],
    'appStylePreview.season2': ['Season 2', 'الموسم ٢'],
    'appStylePreview.season3': ['Season 3', 'الموسم ٣'],
    'appStylePreview.episode1': ['The Return', 'العودة'],
    'appStylePreview.episode2': ['Old Letters', 'رسائل قديمة'],
    'appStylePreview.episode3': ['At Dawn', 'عند الفجر'],
    'appStylePreview.home': ['Home', 'الرئيسية'],
    'appStylePreview.live': ['Live TV', 'البث المباشر'],
    'appStylePreview.movies': ['Movies', 'الأفلام'],
    'appStylePreview.series': ['Series', 'المسلسلات'],
    'appStylePreview.recent': ['Recently watched', 'آخر ما شاهدته'],
    'appStylePreview.episodes': ['New episodes', 'حلقات جديدة'],
    'appStylePreview.sidebar': ['Sections at the side, with recent titles below the feature.', 'أقسام جانبية وآخر ما شاهدته أسفل العرض المميّز.'],
    'appStylePreview.cinematic': ['Navigation at the top, with a larger feature and a horizontal title strip.', 'تنقّل في الأعلى وعرض مميّز أكبر وشريط أفقي للعناوين.'],
    'appStylePreview.quick-browse': ['Direct section cards, with rows for recent titles and new episodes.', 'بطاقات تفتح الأقسام مباشرة وصفوف لآخر ما شاهدته والحلقات الجديدة.'],
    'appStylePreview.conflict': ['Settings changed. Saved style: {style}. Review your selection before keeping it.', 'تغيّرت الإعدادات. النمط المحفوظ: {style}. راجع اختيارك قبل الاحتفاظ به.'],
    'settings.appearance.theme.name': ['Background', 'الخلفية'],
    'settings.appearance.theme.help': ['Choose the app background.', 'اختر خلفية التطبيق.'],
    'settings.appearance.theme.value.dark': ['Current dark', 'داكن حاليًا'],
    'settings.appearance.theme.value.black': ['Black', 'أسود'],
    'settings.appearance.theme.value.light': ['Light', 'فاتح'],
    'settings.text.family.name': ['Font family', 'نوع الخط'],
    'settings.text.family.value.system': ['System', 'النظام'],
    'settings.appearance.accent.name': ['Accent color', 'اللون المميّز'],
    'settings.appearance.accent.help': ['Changes highlights, buttons and progress bars.', 'يغيّر لون التمييز والأزرار وأشرطة التقدّم.'],
    'settings.appearance.accent.value.purple': ['Purple', 'بنفسجي'],
    'settings.appearance.accent.value.blue': ['Blue', 'أزرق'],
    'settings.appearance.accent.value.teal': ['Teal', 'أخضر مزرق'],
    'settings.appearance.accent.value.amber': ['Amber', 'كهرماني'],
    'settings.appearance.focus.name': ['Focus color', 'لون إطار التركيز'],
    'settings.appearance.focus.help': ['High contrast uses yellow for focus.', 'يستخدم التباين العالي اللون الأصفر لإطار التركيز.'],
    'settings.appearance.focus.value.theme': ['Theme', 'لون المظهر'],
    'settings.appearance.focus.value.white': ['White', 'أبيض'],
    'settings.appearance.focus.value.cyan': ['Cyan', 'سماوي'],
    'settings.appearance.focus.value.yellow': ['Yellow', 'أصفر'],
    'settings.appearance.focusWidth.name': ['Focus width', 'سُمك إطار التركيز'],
    'settings.appearance.focusWidth.help': ['Make the focus outline easier to see.', 'اجعل إطار التركيز أسهل رؤيةً.'],
    'settings.appearance.focusWidth.value.normal': ['Normal', 'عادي'],
    'settings.appearance.focusWidth.value.thick': ['Thick', 'سميك'],
    'settings.text.size.name': ['Text size', 'حجم النص'],
    'settings.text.size.help': ['Enlarge text, cards and rows. The app uses system fonts.', 'كبّر النص والبطاقات والصفوف. يستخدم التطبيق خطوط النظام.'],
    'settings.text.size.value.100': ['Standard', 'قياسي'],
    'settings.text.size.value.115': ['115%', '١١٥٪'],
    'settings.text.size.value.130': ['130%', '١٣٠٪'],
    'settings.text.weight.name': ['Text weight', 'سُمك النص'],
    'settings.text.weight.help': ['Make text heavier while keeping headings distinct.', 'اجعل النص أكثر سُمكًا مع إبقاء العناوين مميّزة.'],
    'settings.text.weight.value.default': ['Role default', 'السُمك الافتراضي'],
    'settings.text.weight.value.stronger': ['Stronger', 'أكثر سُمكًا'],
    'settings.access.motion.name': ['Motion', 'الحركة'],
    'settings.access.motion.help': ['Reduce movement and blinking while keeping focus and loading indicators visible.', 'قلّل الحركة والوميض مع إبقاء مؤشرات التركيز والتحميل ظاهرة.'],
    'settings.access.motion.value.system': ['Follow system', 'اتباع النظام'],
    'settings.access.motion.value.reduced': ['Reduced', 'حركة أقل'],
    'settings.access.motion.value.normal': ['Normal', 'عادية'],
    'settings.appearance.safeArea.name': ['Screen margins', 'هوامش الشاشة'],
    'settings.appearance.safeArea.help': ['Use wider margins if your TV cuts off the edges. Fullscreen video keeps its size.', 'وسّع الهوامش إذا كان التلفزيون يقتطع أطراف الشاشة. يبقى حجم الفيديو في وضع ملء الشاشة كما هو.'],
    'settings.appearance.safeArea.value.existing': ['Existing margins', 'الهوامش الحالية'],
    'settings.appearance.safeArea.value.wider': ['Wider margins', 'هوامش أوسع'],
    'settings.browse.density.name': ['Card size', 'حجم البطاقات'],
    'settings.browse.density.help': ['Applies the next time you open Movies or Series. Larger text limits rows to five or four cards.', 'يُطبّق عند فتح الأفلام أو المسلسلات في المرة التالية. يحدّ النص الأكبر الصفوف بخمس أو أربع بطاقات.'],
    'settings.browse.density.value.6': ['6 columns', '٦ أعمدة'],
    'settings.browse.density.value.5': ['5 columns', '٥ أعمدة'],
    'settings.browse.density.value.4': ['4 columns', '٤ أعمدة'],
    safeAreaSample: ['All four screen corners', 'زوايا الشاشة الأربع'],
    sampleHeading: ['Live preview', 'معاينة مباشرة'],
    sampleProgram: ['Between the Peaks', 'بين القمم'],
    'settings.text.size.marker': ['100%', '١٠٠٪'],
    choiceKeys: ['Use Left or Right to change the value. Press OK to keep it or Back to cancel.',
        'استخدم السهمين الأيمن والأيسر لتغيير القيمة. اضغط OK للحفظ أو رجوع للإلغاء.'],
    changeTimer: ['Change preview time', 'تغيير مدة المعاينة'],
    previousChoice: ['Previous choice', 'الاختيار السابق'],
    nextChoice: ['Next choice', 'الاختيار التالي'],
    restoreTimed: ['Restore after 15 seconds', 'استعادة بعد ١٥ ثانية'],
    restoreExtended: ['Restore after 30 seconds', 'استعادة بعد ٣٠ ثانية'],
    motionSample: ['Motion preview', 'معاينة الحركة'],
    sampleCard: ['Channel 123 · Nature TV', 'القناة ١٢٣ · Nature TV'],
    sampleField: ['Search channels', 'البحث عن القنوات'],
    samplePrompt: ['Continue watching?', 'هل تريد متابعة المشاهدة؟'],
    sampleAction: ['Continue', 'متابعة'],
    'settings.appearance.highContrast.name': ['High contrast', 'تباين عالٍ'],
    'settings.appearance.highContrast.help': [
        'Brighter secondary text and stronger focus outlines.',
        'نص ثانوي أكثر سطوعًا وإطار أوضح للعنصر المحدد.',
    ],
    on: ['On', 'تشغيل'], off: ['Off', 'إيقاف'], cancel: ['Cancel', 'إلغاء'],
    keep: ['Keep', 'احتفاظ'], restore: ['Restore', 'استعادة'], confirm: ['Confirm', 'تأكيد'],
    retry: ['Retry', 'إعادة المحاولة'], extraTime: ['More time', 'وقت إضافي'],
    noTimeout: ['No timeout', 'بلا مؤقت'], saving: ['Saving…', 'جارٍ الحفظ…'],
    previewTimed: ['Temporary preview · restores after 15 seconds.', 'معاينة مؤقتة · تتم الاستعادة بعد ١٥ ثانية.'],
    previewExtended: ['Temporary preview · restores after 30 seconds.', 'معاينة مؤقتة · تتم الاستعادة بعد ٣٠ ثانية.'],
    previewUnlimited: ['Temporary preview · choose Keep or Restore.', 'معاينة مؤقتة · اختر الاحتفاظ أو الاستعادة.'],
    previewFailed: ['Preview unavailable.', 'المعاينة غير متاحة.'],
    saveFailed: ['Could not save. Try again.', 'تعذّر الحفظ. حاول مجددًا.'],
    conflict: ['Settings changed. Review the current value and try again.', 'تغيّرت الإعدادات. راجع القيمة الحالية وحاول مجددًا.'],
    effectFailed: ['Saved. The change could not be applied.', 'تم الحفظ. تعذّر تطبيق التغيير.'],
    retryEffect: ['Retry applying', 'إعادة محاولة التطبيق'],
    next: ['Saved for next use', 'محفوظ للاستخدام التالي'],
    unavailable: ['Settings are currently unavailable.', 'الإعدادات غير متاحة حاليًا.'],
};

const LOCALE_KEYS = {
    'section.locale': 'localeSection',
    'settings.locale.language.name': 'localeLanguageName',
    'settings.locale.language.help': 'localeLanguageHelp',
    'settings.locale.language.value.en': 'localeEnglish',
    'settings.locale.language.value.ar': 'localeArabic',
    'settings.locale.language.value.tv': 'localeTv',
    'settings.locale.clock.name': 'localeClockName',
    'settings.locale.clock.help': 'localeClockHelp',
    'settings.locale.clock.value.12-hour': 'localeClock12',
    'settings.locale.clock.value.24-hour': 'localeClock24',
    'settings.locale.clock.value.locale': 'localeClockAuto',
    'settings.locale.digits.name': 'localeDigitsName',
    'settings.locale.digits.help': 'localeDigitsHelp',
    'settings.locale.digits.value.locale': 'localeDigitsAuto',
    'settings.locale.digits.value.latin': 'localeDigitsLatin',
    'settings.locale.digits.value.arabic-indic': 'localeDigitsArabic',
};

function defaultTranslate(key, language) {
    const text = LOCALE_KEYS[key] ? localeText(LOCALE_KEYS[key], {}, language) :
        TEXT[key]?.[language.startsWith('ar') ? 1 : 0] ?? mediaTrackText(key, language) ?? accountText(key, language) ?? privacyText(key, language) ?? libraryText(key, language) ?? guideText(key, language) ?? diagnosticsText(key, language) ?? familyText(key, language) ?? playlistText(key, language);
    if (text === undefined || key.startsWith('settings.locale.digits.value.')) return text;
    if (key.startsWith('settings.live.output.value.') && ['HLS (.m3u8)', 'MPEG-TS (.ts)'].includes(text)) {
        return language.startsWith('ar') ? '\u2066' + text + '\u2069' : text;
    }
    return /[0-9٠-٩]/.test(text) ? formatters(language).digits(text) : text;
}

export default class SettingsPage {
    static PAGE_ID = PAGES.SETTINGS;

    constructor({ reader, writer, applyAppearance, translate = defaultTranslate, navigation = WebOSBackHandler,
        account, library, readSummary, reviewSignOut, signOut, viewingActions, eraseLocal, guideContext, diagnostics, family, playlists, activePlaylist }) {
        this.reader = reader;
        this.writer = writer;
        this.family = family?.access;
        this.activePlaylist = activePlaylist;
        this.playlistFamily = family?.playlistFamily;
        if (family) this.familyControls = new FamilyControls(this, family);
        if (playlists) this.playlistControls = new PlaylistControls(this, playlists, family);
        this.libraryControls = new LibraryControls(this);
        this.guideControls = new GuideControls(this, guideContext);
        this.guideContext = guideContext;
        if (diagnostics) this.diagnosticsControls = new DiagnosticsControls(this, diagnostics);
        this.applyAppearance = applyAppearance;
        this.translate = translate;
        this.navigation = navigation;
        this.rowMemory = new Map();
        this.keydown = event => this._onKey(event);
        this.t = (key, fallback = key) => this.translate(key, this.language || 'en') ?? fallback;
        if (viewingActions) this.privacyControls = new PrivacyControls(this, viewingActions, eraseLocal);
        if (reviewSignOut) this.accountControls = new AccountControls(this, { account, library, readSummary, reviewSignOut, signOut });
    }

    async mount(container) {
        this.container = container;
        this.unwatchPage = this.navigation.watchPage(() => this.dismissKeyboard());
        await TemplateEngine.load('pages/settings/settings.html', container, () => this.container === container);
        if (this.container !== container) return;
        this.root = container.querySelector('.settings-page');
        const query = selector => this.root.querySelector(selector);
        this.title = query('#settings-title');
        this.location = query('.settings-page__location');
        this.layout = query('.settings-page__layout');
        this.rail = this.layout.querySelector('.settings-page__rail');
        this.railItems = this.rail.querySelector('.settings-page__sections');
        this.pane = this.layout.querySelector('.settings-page__pane');
        this.done = query('.settings-page__done');
        this.done.addEventListener('click', () => this._back());
        this.heading = query('#settings-section-title');
        this.rows = query('.settings-page__rows');
        this.status = query('.settings-page__status');
        this.picker = new SettingPicker({ translate: this.t, navigation: this.navigation });
        this.unsubscribe = this.reader?.subscribe(() => {
            this.applyAppearance?.();
            if (this.appStyleOpening && !this.picker.root) this.styleRefreshPending = true;
            else if (!this.busy && !this.picker.root) this.refresh();
        });
        this.refresh();
        document.addEventListener('keydown', this.keydown, true);
        await this.accountControls?.offer();
    }

    refresh() {
        if (!this.root) return;
        this.language = document.documentElement.lang || 'en';
        this.root.lang = this.language;
        this.root.dir = this.language.startsWith('ar') ? 'rtl' : 'ltr';
        this.title.textContent = this.t('settings');
        this.rail.setAttribute('aria-label', this.t('sections'));
        this.done.textContent = this.t('done');
        this.done.append(settingsIcon('done'));
        const focused = document.activeElement;
        const railFocus = this.sectionButtons?.includes(focused);
        const restoreFocus = !this.sectionButtons || this.root.contains(focused);
        const previous = this.sections?.findIndex(section => section.id === this.section) ?? 0;
        const snapshot = this.reader?.getSnapshot();
        this.snapshot = snapshot;
        const playlist = this.activePlaylist?.();
        const sourceSections = new Set(['library', 'guide', 'notifications', 'network']);
        const sections = (this.reader?.listSections() || []).filter(section => !playlist || !sourceSections.has(section.id));
        if (this.familyControls) sections.push({ id: 'family', items: [] });
        if (this.playlistControls) sections.push({ id: 'sources', items: [] });
        if (this.accountControls && !sections.some(section => section.id === 'account')) {
            sections.push({ id: 'account', items: [] });
        }
        if (this.diagnosticsControls) {
            for (const id of playlist ? ['about'] : ['network', 'about']) {
                if (!sections.some(section => section.id === id)) sections.push({ id, items: [] });
            }
        }
        const order = id => {
            const index = SECTION_ORDER.indexOf(id);
            return index < 0 ? SECTION_ORDER.length : index;
        };
        sections.sort((a, b) => order(a.id) - order(b.id));
        this.sections = sections;
        this.section = sections.some(section => section.id === this.section) ? this.section :
            sections[Math.max(0, Math.min(previous, sections.length - 1))]?.id;

        this.railItems.textContent = '';
        this.sectionButtons = sections.map(({ id }) => {
            const title = this.t('section.' + id, id);
            const button = this._button(title, () => this._selectSection(id));
            button.append(settingsIcon(id));
            if (id === this.section) button.setAttribute('aria-current', 'true');
            this.railItems.append(button);
            return button;
        });
        this.heading.textContent = this.section ? this.t('section.' + this.section, this.section) : '';
        this._renderRows();
        if (restoreFocus) {
            const sectionIndex = sections.findIndex(s => s.id === this.section);
            const target = focused === this.done ? this.done :
                railFocus ? this.sectionButtons[sectionIndex] : this.rowButtons[this.rowIndex];
            this._focus(target || this.done);
        }
    }

    _selectSection(id) {
        if (this.section === id) return;
        const previous = this.sections.findIndex(section => section.id === this.section);
        const next = this.sections.findIndex(section => section.id === id);
        this.sectionButtons[previous]?.removeAttribute('aria-current');
        this.sectionButtons[next].setAttribute('aria-current', 'true');
        this.section = id;
        this.rows.scrollTop = 0;
        this.heading.textContent = this.t('section.' + id, id);
        this._renderRows();
        this._focus(this.sectionButtons[next]);
    }

    _accountItems(section) {
        return [...(this.accountControls?.items(section) ?? []), ...(this.privacyControls?.items(section) ?? []), ...this.guideControls.items(section),
            ...(this.diagnosticsControls?.items(section) ?? []), ...(this.familyControls?.items(section) ?? []), ...(this.playlistControls?.items(section) ?? [])];
    }

    _renderRows() {
        const available = this.sections.find(section => section.id === this.section)?.items || [];
        const paired = available.find(item => item.id === 'player.fastSeekSeconds');
        let items = available.filter(item =>
            (!this.activePlaylist?.() || !['live.output', 'live.alternate', 'live.recentDays'].includes(item.id)) &&
            (item.id !== paired?.id || !available.some(choice => choice.id === paired.minimumFrom)) &&
            (item.id !== 'player.resumePromptSeconds' || this.snapshot.effective['player.resume'] === 'ask') &&
            (item.id !== 'guide.catchup' || this.guideContext?.catchup()));
        const screenStyles = items.filter(item => item.consumer === 'screen-style');
        const hasScreenStyles = screenStyles.length > 0;
        this.screenStyleSample?.sample.remove();
        this.screenStyleSample = null;
        this.pane.classList.toggle('settings-page__pane--screen-styles', hasScreenStyles);
        if (hasScreenStyles) {
            items = [...screenStyles, ...items.filter(item => item.consumer !== 'screen-style')];
            this.heading.textContent = this.t('screenStyle.heading');
        }
        items.push(...this._accountItems(this.section));
        const remembered = this.rowMemory.get(this.section);
        const target = remembered?.id ?? screenStyles[0]?.id ?? CONTRAST;
        const match = items.findIndex(item => item.id === target);
        this.rowIndex = match >= 0 ? match : Math.min(remembered?.index ?? 0, Math.max(0, items.length - 1));
        this.rows.textContent = '';
        this.rowButtons = items.map(item => {
            const value = item.id === 'notifications.enabled'
                ? this.guideControls.enabled(this.snapshot.effective[item.id]) : this.snapshot.effective[item.id];
            const title = this.t(item.nameKey, item.id);
            const screenStyle = item.consumer === 'screen-style';
            const help = this.t(screenStyle ? 'screenStyle.help' : item.helpKey, '');
            const partner = paired?.minimumFrom === item.id ? paired : null;
            const button = this._button('', () => {
                if (!item.run) return this._activate(item, button, title, help, partner);
                if (!this.backRequested && !this.busy && !this.picker.root && !this.picker.opening) {
                    item.run(button);
                }
            });
            button.classList.add('settings-page__row');
            button.dataset.setting = item.id;
            if (screenStyle) button.classList.add('settings-page__row--screen-style');
            button.addEventListener('focus', () => this._rememberRow(button));
            const copy = document.createElement('span');
            copy.className = 'settings-page__copy';
            const label = document.createElement('span');
            label.textContent = title;
            copy.append(label);
            if (!screenStyle) {
                const description = document.createElement('small');
                description.textContent = help;
                copy.append(description);
            }
            const state = document.createElement('span');
            state.className = 'settings-page__value';
            if (!item.run) state.textContent = partner ? this._seekLabel(value, this.snapshot.effective[partner.id]) : this._value(item, value);
            if (this.snapshot.pending?.includes(item.id)) {
                const next = screenStyle ? this._savedStyle(item, this.snapshot) : this.snapshot.saved[item.id] ?? item.defaultValue;
                state.textContent += ' · ' + this.t('next') + ' · ' + this._value(item, next);
            }
            if (item.control === 'toggle') button.setAttribute('aria-pressed', String(value));
            button.append(copy);
            if (!item.run) button.append(state);
            this.rows.append(button);
            return button;
        });
        const previewItem = screenStyles.find(item => item.id === items[this.rowIndex]?.id) || screenStyles[0];
        if (previewItem) this._showScreenStyle(previewItem.id);
        this.status.textContent = items.length ? '' : this.t('unavailable');
        this.retry = null;
        if (this.failedEffect) this._showEffectRetry();
    }

    _showScreenStyle(id) {
        const screen = this._screenKey(id);
        if (this.screenStyleSample?.sample.dataset.screen === screen) return;
        this.screenStyleSample?.sample.remove();
        this.screenStyleSample = createAppStylePreview(this.t, this.snapshot.effective[id], screen);
        this.pane.append(this.screenStyleSample.sample);
    }

    _screenKey(id) {
        return id.slice('appearance.screenStyle.'.length);
    }

    _button(label, click) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'settings-control';
        button.textContent = label;
        button.addEventListener('click', click);
        return button;
    }

    _seconds(value) {
        return this.t('playback.seconds').replace('{value}', formatters(this.language).number(value));
    }

    _seekLabel(precise, large) {
        return this.t('playback.seekPair').replace('{precise}', this._seconds(precise)).replace('{large}', this._seconds(large));
    }

    _value(item, value) {
        if (item.consumer === 'screen-style') return this.t('settings.' + APP_STYLE + '.value.' + value, String(value));
        if (item.consumer === 'browse-library') return this.libraryControls.value(item, value);
        if (item.section === 'guide') {
            const displayed = this.guideControls.value(item, value);
            if (typeof value === 'number') return displayed;
            value = displayed;
        }
        if (item.id === 'player.sleep') {
            const key = value === 'off' ? 'sleepOff' : value === 'end' ? 'sleepEnd' : 'sleepMinutes';
            return localeText(key, { minutes: typeof value === 'number' ? formatters(this.language).number(value) : '' }, this.language);
        }
        if (item.section === 'player' && typeof value === 'number') return this._seconds(value);
        if (item.id === 'live.wrap' || ['media', 'privacy'].includes(item.section) && typeof value === 'boolean') {
            return this.t('settings.' + item.id + '.value.' + value);
        }
        return typeof value === 'boolean' ? this.t(value ? 'on' : 'off') :
            this.t('settings.' + item.id + '.value.' + value, String(value));
    }

    _rememberRow(button) {
        if (!this.root) return;
        const index = this.rowButtons.indexOf(button);
        const id = button.dataset.setting;
        const previous = this.rowMemory.get(this.section);
        if (index < 0 || (previous?.index === index && previous.id === id)) return;
        this.rowIndex = index;
        this.rowMemory.set(this.section, { id, index });
        if (button.classList.contains('settings-page__row--screen-style')) this._showScreenStyle(id);
    }

    _focus(button) {
        if (!button) return;
        button.focus({ preventScroll: true });
        // Some TV windows move activeElement without dispatching focus events.
        if (document.activeElement === button) this._rememberRow(button);
        button.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
    }

    _back(event) {
        if (this.dismissKeyboard()) {
            this.navigation.expectEditorBack(event);
            return;
        }
        if (this.picker.opening) this.picker.destroy();
        this.backRequested = true;
        this.navigation.requestBack(event);
    }

    dismissKeyboard() {
        if (!this.root || !dismissEditing(this.root)) return false;
        this._focus(this.rowButtons[this.rowIndex] || this.done);
        return true;
    }

    _onKey(event) {
        if (this.picker.root) return;
        const action = mapRemoteEvent(event);
        const { BACK, OK, LEFT, RIGHT, UP, DOWN } = RemoteActions;
        if (![BACK, OK, LEFT, RIGHT, UP, DOWN].includes(action)) return;
        const active = document.activeElement;
        if (action !== BACK && active?.matches('input, textarea, [contenteditable="true"]')) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (action === BACK) {
            if (!event.repeat) this._back(event);
            return;
        }
        if (this.picker.opening || this.backRequested) return;
        if (action === OK) {
            if (!event.repeat) {
                if (this.root.contains(active)) active.click();
                else this._focus(this.rowButtons[this.rowIndex] || this.done);
            }
            return;
        }
        const rail = [...this.sectionButtons, this.done];
        const pane = this.retry ? [...this.rowButtons, this.retry] : this.rowButtons;
        const inRail = rail.includes(active);
        const toPane = getComputedStyle(this.root).direction === 'rtl' ? LEFT : RIGHT;
        if (!this.root.contains(active)) this._focus(this.rowButtons[this.rowIndex] || this.done);
        else if (inRail && action === toPane) this._focus(pane[this.rowIndex]);
        else if (!inRail && action === (toPane === LEFT ? RIGHT : LEFT)) {
            this._focus(this.sectionButtons[this.sections.findIndex(s => s.id === this.section)] || this.done);
        } else if (action === UP || action === DOWN) {
            const buttons = inRail ? rail : pane;
            const target = buttons[buttons.indexOf(active) + (action === UP ? -1 : 1)];
            this._focus(target);
            const section = this.sections[this.sectionButtons.indexOf(target)];
            if (inRail && section) this._selectSection(section.id);
        }
    }

    _request(item, value, snapshot = this.reader.getSnapshot()) {
        return { scope: item.owner, expectedRevision: snapshot.revisions[item.owner], values: { [item.id]: value } };
    }

    async _activate(item, button, title, help, partner) {
        if (this.backRequested || this.busy || this.picker.root || this.picker.opening) return;
        const snapshot = this.reader.getSnapshot();
        if (!snapshot.ready) return;
        if (item.id === APP_STYLE || item.consumer === 'screen-style') return this._chooseAppStyle(item, button, title, help, snapshot);
        if (item.consumer === 'browse-library') {
            this.libraryControls.backgrounded = false;
            return this.libraryControls.activate(item, button, title, help, snapshot);
        }
        if (item.control === 'toggle') {
            this.busy = true;
            const effective = snapshot.effective[item.id];
            const enabled = item.id === 'notifications.enabled' ? this.guideControls.enabled(effective) : effective;
            const result = await this._commit(this._request(item, !enabled, snapshot));
            if (!this.root) return;
            this.busy = false;
            this.refresh();
            if (!result.ok) this.status.textContent = this.t(result.error === 'conflict' ? 'conflict' : 'saveFailed');
            return;
        }
        if (partner) {
            let base = snapshot;
            const items = item.allowed.flatMap(precise => partner.allowed
                .filter(large => large >= precise)
                .map(large => ({ value: precise + '/' + large, label: this._seekLabel(precise, large) })));
            await this.openPicker({
                title, detail: help, invoker: button, items,
                value: (snapshot.saved[item.id] ?? item.defaultValue) + '/' + (snapshot.saved[partner.id] ?? partner.defaultValue),
                confirm: async value => {
                    const [precise, large] = value.split('/').map(Number);
                    const result = await this._commit({
                        scope: item.owner, expectedRevision: base.revisions[item.owner],
                        values: { [item.id]: precise, [partner.id]: large },
                    });
                    if (result.error === 'conflict') base = this.reader.getSnapshot();
                    return result;
                },
            });
            return;
        }
        const noProviderZone = item.id === 'guide.zone' && !this.guideContext?.providerZone();
        if (noProviderZone) {
            this.status.textContent = this.t('guide.providerUnavailable');
            return;
        }
        const saved = snapshot.saved[item.id];
        let base = snapshot;
        const cueSample = captionStyleIds.includes(item.id) ? this._captionSample(snapshot.effective) : null;
        const previews = !['locale', 'media', 'privacy', 'guide', 'notifications', 'network'].includes(item.section);
        const items = item.allowed.map(value => ({
            value, label: this._value(item, value),
            marker: item.id === 'text.size' && value === 100 ? this.t('settings.text.size.marker') : undefined,
        }));
        if (item.id === 'live.output' && !item.allowed.includes('ts')) {
            items.push({
                value: 'ts', label: this._value(item, 'ts'),
                unavailable: this.t('settings.live.output.tsUnavailable'),
            });
        }
        await this.openPicker({
            title, detail: help, invoker: button,
            sample: cueSample ?? this._choiceSample(item),
            items,
            value: item.allowed.includes(saved) ? saved :
                item.allowed.includes(snapshot.effective[item.id]) ? snapshot.effective[item.id] : item.defaultValue,
            preview: cueSample ? value => {
                captionStyle(cueSample.children[0], { ...snapshot.effective, [item.id]: value });
                return { ok: true };
            } : item.effectiveAt === 'now' && previews ? value => {
                const result = this.writer.preview(this._request(item, value, base));
                this.applyAppearance?.();
                return result;
            } : undefined,
            cancelPreview: !previews ? undefined : () => {
                this.writer.cancelPreview();
                this.applyAppearance?.();
            },
            confirm: async value => {
                const result = await this._commit(this._request(item, value, base));
                if (result.error === 'conflict') base = this.reader.getSnapshot();
                return result;
            },
        });
    }

    _savedStyle(item, snapshot) {
        const saved = snapshot.saved[item.id];
        return item.allowed.includes(saved) ? saved : item.defaultValue;
    }

    async _chooseAppStyle(item, button, title, help, snapshot) {
        let base = snapshot;
        const independent = item.consumer === 'screen-style';
        const value = this._savedStyle(item, base);
        const { sample, show } = createAppStylePreview(this.t, value, independent ? this._screenKey(item.id) : undefined);
        const current = this.t('screenStyle.current')
            .replace('{style}', this._value(item, snapshot.effective[item.id]));
        this._rememberRow(button);
        this.appStyleOpening = true;
        try {
            const opened = await this.openPicker({
                title, detail: independent ? help + '\n' + current : help, invoker: button,
                items: item.allowed.map(style => ({ value: style, label: this._value(item, style) })),
                value, sample, preview: style => {
                    if (independent) this.picker.root?.classList.remove('screen-style-save-failed');
                    return show(style);
                },
                noPreviewTimer: true,
                cancelLabel: this.t('cancel'),
                confirmLabel: independent ? this.t('screenStyle.save') : undefined,
                closeOnBackground: true,
                confirm: async selected => {
                    const root = this.picker.root;
                    if (independent) root?.classList.remove('screen-style-save-failed');
                    const result = await this._commit(this._request(item, selected, base));
                    if (independent && !result.ok) root?.classList.add('screen-style-save-failed');
                    if (result.error !== 'conflict') return result;
                    const latest = this.reader.getSnapshot();
                    if (!latest.ready || latest.revisions[item.owner] === base.revisions[item.owner]) return result;
                    const descriptor = independent
                        ? this.reader.listSections().find(section => section.id === item.section)?.items.find(row => row.id === item.id)
                        : item;
                    if (!descriptor) return result;
                    base = latest;
                    return { ...result, message: this.t('appStylePreview.conflict')
                        .replace('{style}', this._value(item, this._savedStyle(descriptor, base))) };
                },
            });
            if (opened && independent && this.picker.root) {
                const root = this.picker.root;
                root.classList.add('setting-picker--screen-style');
                root.querySelector('#setting-picker-title').dataset.eyebrow = this.t('screenStyle.eyebrow');
                const hint = document.createElement('span');
                hint.className = 'screen-style-back-hint';
                hint.textContent = this.t('screenStyle.back');
                root.querySelector('.setting-picker__actions').append(hint);
                this.location.textContent = this.t('section.appearance');
            }
        } finally {
            this.appStyleOpening = false;
            if (this.styleRefreshPending && !this.picker.root && !this.backRequested) this.refresh();
            this.styleRefreshPending = false;
        }
    }

    _captionSample(values) {
        const sample = document.createElement('figure');
        sample.className = 'settings-caption-sample';
        sample.setAttribute('aria-hidden', 'true');
        const cue = document.createElement('span');
        cue.className = 'caption-text';
        cue.dir = 'rtl';
        cue.lang = 'ar';
        cue.textContent = formatters(this.language).digits('المحطة ١ · أخبار المساء\nتبدأ النشرة عند الساعة ٢');
        captionStyle(cue, values);
        sample.append(cue);
        return sample;
    }

    _choiceSample(item) {
        if (item.id === 'browse.density' || item.owner !== 'appearance') return undefined;
        if (item.id === 'appearance.safeArea') return this._safeAreaSample();
        const sample = this._appearanceSample(item.id === 'access.motion' ? 'motionSample' : 'sampleHeading');
        if (item.id === 'appearance.focus' || item.id === 'appearance.focusWidth') {
            sample.classList.add('settings-appearance-sample--focus');
        }
        if (item.id === 'access.motion') {
            sample.classList.add('settings-appearance-sample--motion');
        }
        return sample;
    }

    _safeAreaSample() {
        const sample = document.createElement('figure');
        sample.className = 'settings-appearance-sample settings-safe-area-sample';
        const screen = this._previewScreen();
        const caption = document.createElement('figcaption');
        caption.textContent = this.t('safeAreaSample');
        sample.append(screen, caption);
        return sample;
    }

    _previewScreen() {
        const screen = document.createElement('div');
        screen.className = 'settings-safe-area-sample__screen';
        screen.setAttribute('aria-hidden', 'true');
        const bounds = document.createElement('div');
        bounds.className = 'settings-safe-area-sample__bounds';
        for (let corner = 0; corner < 4; corner += 1) bounds.append(document.createElement('span'));
        screen.append(bounds);
        return screen;
    }

    _appearanceSample(title = 'sampleHeading') {
        const sample = document.createElement('aside');
        sample.className = 'settings-appearance-sample';
        sample.setAttribute('aria-hidden', 'true');
        const content = [
            ['h3', 'heading', title],
            ['div', 'card', 'sampleCard'],
            ['div', 'field', 'sampleField'],
            ['div', 'prompt', 'samplePrompt'],
        ];
        for (const [tag, role, message] of content) {
            const element = document.createElement(tag);
            element.className = 'settings-appearance-sample__' + role;
            element.textContent = this.t(message);
            sample.append(element);
        }
        const [heading, card, field] = sample.children;
        heading.append(settingsIcon('preview'));
        const program = document.createElement('strong');
        program.textContent = this.t('sampleProgram');
        card.append(program);
        field.append(settingsIcon('search'));
        const action = document.createElement('span');
        action.className = 'settings-appearance-sample__action';
        action.textContent = this.t('sampleAction');
        action.append(settingsIcon('play'));
        sample.children[content.length - 1].append(action);
        return sample;
    }

    async openPicker(options) {
        try {
            const inline = Boolean(options.items?.length && !options.editor);
            const opened = await this.picker.open(inline ? this.layout : this.container, {
                background: this.root, inline, ...options,
                onDispose: () => {
                    this.location.textContent = '';
                    options.onDispose?.();
                },
                onClose: () => {
                    this.refresh();
                    options.onClose?.();
                },
            });
            if (opened && inline) this.location.textContent = this.heading.textContent;
            return opened;
        } catch {
            this.picker.destroy();
            if (this.root) this.status.textContent = this.t('unavailable');
            return false;
        }
    }

    async _commit(request) {
        let result;
        try { result = await this.writer.commit(request); }
        catch { result = { ok: false }; }
        if (result.ok || this.root) this.applyAppearance?.();
        if (result.ok) this.recordEffect(result);
        return result;
    }

    recordEffect(result) {
        if (!this.root) return;
        this.failedEffect = ['failed', 'rollback-failed'].includes(result.effectStatus);
        if (this.failedEffect && !this.picker.root && !this.picker.opening && !this.busy) this.refresh();
    }

    _showEffectRetry() {
        this.status.textContent = this.t('effectFailed');
        this.retry = this._button(this.t('retryEffect'), () => {
            this.writer.retryEffects();
            if (this.reader.getSnapshot().effectStatus === 'applied') {
                this.failedEffect = false;
                this.applyAppearance?.();
                this.refresh();
            }
        });
        this.rows.append(this.retry);
    }

    onBackground() {
        this.familyControls?.endManagement(true);
        this.playlistControls?.cancel(true);
        this.diagnosticsControls?.cancel(true);
        this.libraryControls.backgrounded = true;
        if (this.accountControls?.closeLibrary) {
            if (this.picker.opening) this.picker.destroy();
            else this.picker.close();
            this.accountControls.closeLibrary?.();
        } else if (this.appStyleOpening && this.picker.opening) {
            this.picker.destroy();
        } else if (this.picker?.options?.closeOnBackground) {
            this.picker.close();
        } else this.picker?.onBackground();
    }

    destroy() {
        this.familyControls?.endManagement();
        this.playlistControls?.cancel();
        this.diagnosticsControls?.cancel();
        document.removeEventListener('keydown', this.keydown, true);
        this.unsubscribe?.();
        this.unwatchPage?.();
        this.accountControls?.closeLibrary?.();
        this.picker?.destroy();
        this.screenStyleSample = null;
        if (this.container) this.container.innerHTML = '';
        this.container = null;
        this.root = null;
    }
}
