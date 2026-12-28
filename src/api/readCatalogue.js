// Keep remote input moving while the three full Xtream lists are arriving.
const BATCH_BYTES = 96 * 1024;
const SLICE_MS = 8;

function lastSeparator(text) {
    // Fallback for pretty-printed responses, nested arrays and quoted "},{".
    let depth = 0;
    let quoted = false;
    let split = -1;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c === '\\') i++;
            else if (c === '"') quoted = false;
        } else if (c === '"') quoted = true;
        else if (c === '[' || c === '{') depth++;
        else if (c === ']' || c === '}') depth--;
        else if (c === ',' && depth === 1) split = i;
    }
    return split;
}

function takeBatch(text, items) {
    if (!/^[ \t\r\n]*\[/.test(text)) return text;
    // Native string search avoids a JS loop over tens of megabytes on webOS.
    // Only a complete top-level prefix can parse with the closing bracket.
    let split = text.lastIndexOf('},{') + 1;
    let batch;
    if (split > 0) {
        try {
            batch = JSON.parse(text.slice(0, split) + ']');
        } catch (error) {
            if (!(error instanceof SyntaxError)) throw error;
        }
    }
    if (!batch) {
        split = lastSeparator(text);
        if (split < 0) return text;
        batch = JSON.parse(text.slice(0, split) + ']');
        if (!batch.length) throw new SyntaxError('Missing catalogue item');
    }
    for (const item of batch) items.push(item);
    return '[' + text.slice(split + 1);
}

export default async function readCatalogue(response, signal) {
    if (!response.body?.getReader || typeof TextDecoder !== 'function') return response.json();

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const items = [];
    let pending = '';
    let bytes = 0;
    let deadline;
    try {
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;

            // A cached response can deliver the entire body in one read.
            for (let offset = 0; offset < value.length;) {
                const part = value.subarray(offset, offset + BATCH_BYTES - bytes);
                offset += part.length;
                bytes += part.length;
                pending += decoder.decode(part, { stream: true });
                if (bytes < BATCH_BYTES) continue;

                pending = takeBatch(pending, items);
                bytes = 0;
                // Give input one early turn, then group fast batches to avoid
                // paying the nested timer delay for every 96 KiB.
                if (deadline === undefined || performance.now() >= deadline) {
                    await new Promise(resolve => setTimeout(resolve, 0));
                    if (signal?.aborted) throw new DOMException('Catalogue read aborted', 'AbortError');
                    deadline = performance.now() + SLICE_MS;
                }
            }
        }
        const tail = JSON.parse(pending + decoder.decode());
        if (!items.length) return tail;
        if (!tail.length) throw new SyntaxError('Trailing catalogue separator');
        for (const item of tail) items.push(item);
        return items;
    } finally {
        reader.releaseLock();
    }
}
