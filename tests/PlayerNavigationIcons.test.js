import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const template = readFileSync(new URL('../src/components/VideoPlayer/VideoPlayer.html', import.meta.url), 'utf8');

for (const [control, label] of [['prev', 'previous'], ['next', 'next']]) {
    test(`the ${label} transport button uses a decorative SVG and keeps its localized name`, () => {
        const buttonPattern = new RegExp(`<button([^>]*vplayer__${control}-btn[^>]*)>([\\s\\S]*?)</button>`);
        const button = buttonPattern.exec(template);
        assert.ok(button, `Missing ${label} transport button`);

        const [, attributes, content] = button;
        const icon = /^\s*<svg([^>]*)>[\s\S]*<\/svg>\s*$/.exec(content);
        assert.ok(icon, `Expected ${label} transport button to contain only its SVG icon`);
        assert.match(icon[1], /\baria-hidden="true"/);
        assert.match(icon[1], /\bfocusable="false"/);
        assert.match(icon[1], /\bfill="currentColor"/);
        assert.match(attributes, /\btype="button"/);
        assert.match(attributes, /\btabindex="-1"/);
        assert.ok(attributes.includes(`aria-label="{{t:${label}}}"`));
    });
}
