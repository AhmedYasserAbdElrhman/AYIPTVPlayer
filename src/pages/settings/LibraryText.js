const TYPES = {
    live: ['Live TV', 'البث المباشر'],
    movies: ['Movies', 'الأفلام'],
    series: ['Series', 'المسلسلات'],
};

const ROWS = {
    'home.start': [['Start screen', 'شاشة البدء'], ['After signing in, open this screen when there is no playback to restore.', 'افتح هذه الشاشة بعد تسجيل الدخول عند عدم وجود تشغيل لاستعادته.']],
    'home.tab': [['Home tab', 'علامة تبويب الرئيسية'], ['Choose the tab to show when Home opens.', 'اختر علامة التبويب التي تظهر عند فتح الرئيسية.']],
    'home.recentCount': [['Home recent items', 'العناصر الأخيرة في الرئيسية'], ['Choose how many items Home displays. Viewing history stays saved according to your privacy settings.', 'اختر عدد العناصر المعروضة في الرئيسية. يُحفظ سجل المشاهدة وفق إعدادات الخصوصية.']],
    'browse.artwork': [['Artwork', 'الصور'], ['Choose which external images can load in the library.', 'اختر الصور الخارجية التي يُسمح بتحميلها في المكتبة.']],
    'live.recentDays': [['Recently Added window', 'الفترة للعناصر المضافة مؤخرًا'], ['Applies the next time Live TV opens.', 'يُطبّق عند فتح البث المباشر في المرة التالية.']],
};

const GROUP_ROWS = {
    sort: [
        ['{type} sort order', 'ترتيب {type}'],
        ['Applies the next time you open this list.', 'يُطبّق عند فتح هذه القائمة في المرة التالية.'],
    ],
    startCategory: [
        ['{type} starting group', 'مجموعة بدء {type}'],
        ['Applies when opening the list. Back restores your previous selection when available.', 'يُطبّق عند فتح القائمة. يعيد زر الرجوع اختيارك السابق عند توفره.'],
    ],
    hiddenCategories: [
        ['Organize {type} groups', 'تنظيم مجموعات {type}'],
        ['Hide groups from this list and its search. Favorites and past viewing may still appear on Home.', 'أخفِ المجموعات من هذه القائمة ونتائج البحث فيها. قد تظهر المفضلة والمشاهدات السابقة في الرئيسية.'],
    ],
    lastCategory: [
        ['{type} last group', 'آخر مجموعة في {type}'],
        ['The last group selected in this list.', 'آخر مجموعة اخترتها في هذه القائمة.'],
    ],
};

const VALUES = {
    home: ['Home', 'الرئيسية'],
    recent: ['Last Watched', 'آخر المشاهدات'],
    favorites: ['Favorites', 'المفضلة'],
    watched: ['Last Watched', 'آخر المشاهدات'],
    recentlyAdded: ['Recently Added', 'المضاف مؤخرًا'],
    hidden: ['Hidden', 'مخفي'],
    normal: ['Normal', 'عادية'],
    logos: ['Channel logos only', 'شعارات القنوات فقط'],
    none: ['No external images', 'بلا صور خارجية'],
    provider: ['Provider order', 'ترتيب المزوّد'],
    name: ['Name', 'الاسم'],
    newest: ['Newest', 'الأحدث'],
    all: ['All', 'الكل'],
    last: ['Last selected group', 'آخر مجموعة مختارة'],
    category: ['Group {id}', 'المجموعة {id}'],
    days: ['{count} days', '{count} يوم'],
    groups: ['{count} hidden', '{count} مخفية'],
    noGroups: ['None', 'بدون'],
    restore: ['Restore all groups', 'استعادة كل المجموعات'],
    loading: ['Loading library choices…', 'جارٍ تحميل خيارات المكتبة…'],
    unavailable: ['Some library choices are unavailable. Open this setting again to retry.', 'بعض خيارات المكتبة غير متاحة. افتح هذا الإعداد مجددًا لإعادة المحاولة.'],
    toggleHelp: ['Select groups to hide or restore, then choose Keep.', 'حدّد المجموعات لإخفائها أو استعادتها، ثم اختر الاحتفاظ.'],
};

export function libraryText(key, language) {
    const index = language.startsWith('ar') ? 1 : 0;
    if (key === 'section.library') return ['Library', 'المكتبة'][index];
    if (key.startsWith('library.')) {
        const value = key.slice(8);
        return (TYPES[value] ?? VALUES[value])?.[index];
    }
    const match = /^settings\.(.+)\.(name|help)$/.exec(key);
    if (!match) return undefined;
    const [, id, field] = match;
    const column = field === 'name' ? 0 : 1;
    if (ROWS[id]) return ROWS[id][column][index];
    const group = /^browse\.(\w+)\.(live|movies|series)$/.exec(id);
    return group && GROUP_ROWS[group[1]]?.[column][index].replace('{type}', TYPES[group[2]][index]) || undefined;
}
