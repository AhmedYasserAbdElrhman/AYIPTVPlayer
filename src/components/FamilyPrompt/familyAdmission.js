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


/** Parental proof may use recovery. Viewing admission deliberately accepts PIN only. */
export async function proveFamilyAdmin({ prompt, current, invoker, title, help }, verify) {
    if (!prompt || !current()) return;
    const submit = kind => (secret, open) => verify(secret, kind, () => current() && open());
    const result = await prompt.open({ title, help, invoker, action: t('submit'), verify: submit('pin') });
    if (result?.recovery !== true || !current()) return result;
    return prompt.open({
        title: t('recovery'), help: t('enterRecovery'), invoker, recovery: true, verify: submit('recovery'),
    });
}

export function toggleFamilyLock({ access, target, prompt, current, invoker }) {
    const locked = access.hasLock(target);
    return proveFamilyAdmin({ prompt, current, invoker, title: t(locked ? 'unlock' : 'lock'), help: t('lockHelp') },
        (secret, kind, authorized) => access.setLock(target, !locked, secret, kind, authorized));
}
