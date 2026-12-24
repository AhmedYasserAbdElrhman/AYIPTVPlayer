/** Xtream can deny API access in a successful HTTP response. */
export function providerDenied(data) {
    return [0, '0', false].includes(data?.user_info?.auth ?? data?.auth);
}
