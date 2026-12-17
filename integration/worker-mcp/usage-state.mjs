// Preserve independent provider observations. An unavailable spend-control
// state is not permission to commission work.
export function usageState(response) {
    const ordinaryUsageAllowed = typeof response?.ordinaryUsageAllowed === 'boolean'
        ? response.ordinaryUsageAllowed : null;
    const spendControlReached = typeof response?.rateLimits?.spendControlReached === 'boolean'
        ? response.rateLimits.spendControlReached : null;
    const status = ordinaryUsageAllowed === false ? 'ordinary_blocked'
        : spendControlReached === true ? 'spend_control_blocked'
        : ordinaryUsageAllowed === null || spendControlReached === null ? 'unknown'
        : 'ordinary_allowed';
    return {ordinaryUsageAllowed, spendControlReached, status};
}
