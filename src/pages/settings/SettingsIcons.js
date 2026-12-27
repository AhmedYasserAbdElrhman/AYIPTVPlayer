// Static line icons match the Home and Live TV controls. Labels stay in text nodes.
const icons = {
    appearance: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/>',
    typography: '<path d="M3 20 9 4l6 16M5 15h8m8 5v-8m0 4a3.5 4 0 1 1-7 0 3.5 4 0 0 1 7 0Z"/>',
    locale: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
    player: '<circle cx="12" cy="12" r="9.5"/><path d="m10 8 6 4-6 4z"/>',
    live: '<rect x="2" y="6" width="20" height="15" rx="3"/><path d="m7 2 5 4 5-4"/>',
    media: '<path d="M3 8h4l5-4v16l-5-4H3zM16 8q4 4 0 8m3-11q7 7 0 14"/>',
    library: '<path d="M3 4v16M8 4v16m5-16v16m3-15 5 14"/>',
    guide: '<rect x="3" y="4" width="18" height="17" rx="3"/><path d="M7 2v4m10-4v4M3 10h18M7 15h4"/>',
    notifications: '<path d="M18 9a6 6 0 0 0-12 0c0 6-2 6-2 8h16c0-2-2-2-2-8M10 21h4"/>',
    privacy: '<path d="M12 2 4 5v6c0 6 5 9 8 11 3-2 8-5 8-11V5zM9 12l2 2 4-4"/>',
    family: '<circle cx="9" cy="8" r="4"/><path d="M2 20c0-8 14-8 14 0m0-16c5 0 5 8 0 8m2 3c3 0 4 3 4 5"/>',
    account: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-9 16-9 16 0"/>',
    sources: '<path d="M3 5h16M3 11h11M3 17h8m8-5v8m-4-4h8"/>',
    network: '<path d="M2 8q10-9 20 0M5 12q7-6 14 0M8 16q4-3 8 0"/><circle cx="12" cy="20" r="1"/>',
    about: '<circle cx="12" cy="12" r="9.5"/><path d="M12 11v6m0-10v.5"/>',
    done: '<path d="m5 12 5 5 9-10"/>',
    preview: '<path d="M2 12Q12-3 22 12 12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    search: '<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
    play: '<path fill="currentColor" d="m6 4 13 8-13 8Z"/>',
};

export function settingsIcon(name) {
    const icon = document.createElement('span');
    icon.className = 'settings-icon';
    icon.setAttribute('aria-hidden', 'true');
    const shape = Object.prototype.hasOwnProperty.call(icons, name) ? icons[name] : icons.appearance;
    icon.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"
        stroke-linecap="round" stroke-linejoin="round">${shape}</svg>`;
    return icon;
}
