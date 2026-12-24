/** Targets contain only verified source identity and stable catalogue identifiers. */
export function familyTarget(access, type, item, category = false) {
    const id = category ? item?.category_id ?? item?.id : type === 'series'
        ? item?.series_id ?? item?.seriesId ?? item?.id
        : item?.stream_id ?? item?.contentId ?? item?.id;
    const categoryId = item?.category_id ?? item?.categoryId;
    return {
        sourceId: access.sourceId,
        type, id: id == null ? '' : String(id),
        categoryId: categoryId == null ? undefined : String(categoryId), category,
    };
}

export function familyPlayTarget(access, info) {
    const type = info.contentType === 'episode' ? 'series' : info.contentType === 'catchup' ? 'live' : info.contentType;
    if (info.contentType === 'catchup') return familyTarget(access, type, { ...info, contentId: info.archiveChannelId });
    return familyTarget(access, type, info);
}

export function familySavedTarget(access, item) {
    if (item.contentType) return familyPlayTarget(access, item);
    return familyTarget(access, item.type, { id: item.id.split(':')[1], categoryId: item.categoryId });
}
