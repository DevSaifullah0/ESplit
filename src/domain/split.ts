export type Share = { user_id: string; share_minor: bigint };

/** Stable participant order used for remainder allocation (matches Postgres uuid order). */
export function stableOrder(userIds: readonly string[]): string[] {
  return [...new Set(userIds.map(id => id.toLowerCase()))].sort();
}

/**
 * Equal split: base = floor(T / N); the first (T mod N) participants in
 * stable order get base + 1. The result always sums to T exactly.
 */
export function equalSplit(total: bigint, userIds: readonly string[]): Share[] {
  const ids = stableOrder(userIds);
  if (ids.length === 0) {
    throw new Error('Equal split needs at least one participant');
  }
  if (total <= 0n) {
    throw new Error('Total must be positive');
  }
  const n = BigInt(ids.length);
  const base = total / n;
  const remainder = total % n;
  return ids.map((user_id, i) => ({
    user_id,
    share_minor: BigInt(i) < remainder ? base + 1n : base,
  }));
}

export type CustomSplitCheck =
  | { ok: true }
  | { ok: false; reason: 'EMPTY' | 'NEGATIVE' | 'TOTAL_MISMATCH'; difference: bigint };

/**
 * Custom split: shares are taken exactly as entered and must sum to total.
 * `difference` = total - sum (positive: still unallocated; negative: over).
 */
export function checkCustomSplit(total: bigint, shares: readonly Share[]): CustomSplitCheck {
  if (shares.length === 0) {
    return { ok: false, reason: 'EMPTY', difference: total };
  }
  if (shares.some(s => s.share_minor < 0n)) {
    return { ok: false, reason: 'NEGATIVE', difference: 0n };
  }
  const sum = shares.reduce((acc, s) => acc + s.share_minor, 0n);
  return sum === total ? { ok: true } : { ok: false, reason: 'TOTAL_MISMATCH', difference: total - sum };
}
