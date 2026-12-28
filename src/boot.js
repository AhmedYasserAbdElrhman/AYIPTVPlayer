import { createApp } from './main.js';

function start() {
    createApp().init();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
