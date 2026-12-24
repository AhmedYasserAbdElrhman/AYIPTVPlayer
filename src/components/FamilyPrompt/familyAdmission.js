import { familyText as t } from '../../i18n/FamilyText.js';

export async function admitFamilyItem(access, target, prompt, current, { automatic = false, invoker } = {}) {
    if (!access) return current();
    if (!current()) return false;
    if (access.allows(target)) return true;
    if (automatic || access.lockReason(target) === 'unavailable' || !prompt) return false;
    const result = await prompt.open({
        title: t('unlockItem'), help: t('unlockHelp'), invoker,
        verify: (pin, open) => access.unlock(target, pin, () => current() && open()),
    });
    return result?.ok === true && current() && access.allows(target);
}
