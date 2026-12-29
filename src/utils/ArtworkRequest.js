// https://www.mediawiki.org/wiki/Common_thumbnail_sizes
const THUMB_WIDTHS = [20, 40, 60, 120, 250, 330, 500, 960, 1280, 1920, 3840];
const ROOT = 'https://upload.wikimedia.org/wikipedia/';

/** Only recognize direct, unsigned Wikimedia thumbnails. Keep the original encoded filename. */
export function wikimediaThumbnail(url) {
    if (typeof url !== 'string' || url.length > 4096 || !url.startsWith(ROOT)) return;
    const parts = url.slice(ROOT.length).split('/');
    if (parts.length !== 6) return;
    const [wiki, folder, shard, bucket, file, thumb] = parts;
    if (!/^(commons|[a-z]{2,3}(?:-[a-z]{2,8})?)$/.test(wiki) || folder !== 'thumb' ||
        !/^[a-f0-9]{2}$/.test(bucket) || shard !== bucket[0]) return;

    const size = /^([1-9]\d{0,4})px-/.exec(thumb);
    if (!size || !/^[^\\?#\s]+\.(svg|png|jpe?g|gif|webp)$/i.test(file)) return;
    try {
        if (/[\\/?#&;=@%:\x00-\x1f\x7f]/.test(decodeURIComponent(file))) return;
    } catch { return; }
    const output = /\.svg$/i.test(file) ? file + '.png' : file;
    if (thumb !== size[0] + output) return;
    const width = THUMB_WIDTHS.find(value => value >= Number(size[1])) ?? THUMB_WIDTHS[THUMB_WIDTHS.length - 1];
    return url.slice(0, url.lastIndexOf('/') + 1) + width + 'px-' + output;
}
