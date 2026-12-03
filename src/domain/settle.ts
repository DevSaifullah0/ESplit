// Suggests who should pay whom, from server-computed net balances.
// Net convention (same as the database): positive = the group owes this member,
// negative = this member owes the group. A settlement from A to B raises A's
// net and lowers B's net by the amount.

export type NetBalance = { user_id: string; net_minor: bigint };
export type Transfer = { from_user_id: string; to_user_id: string; amount_minor: bigint };

/**
 * Greedy matching of largest debtor with largest creditor. Deterministic:
 * ties are broken by user id. Produces at most N-1 transfers that bring every
 * balance to zero (when balances sum to zero).
 */
export function suggestTransfers(balances: readonly NetBalance[]): Transfer[] {
  const byAmountThenId = (a: { amt: bigint; id: string }, b: { amt: bigint; id: string }) =>
    a.amt === b.amt ? (a.id < b.id ? -1 : 1) : a.amt > b.amt ? -1 : 1;

  const debtors = balances
    .filter(b => b.net_minor < 0n)
    .map(b => ({ id: b.user_id, amt: -b.net_minor }))
    .sort(byAmountThenId);
  const creditors = balances
    .filter(b => b.net_minor > 0n)
    .map(b => ({ id: b.user_id, amt: b.net_minor }))
    .sort(byAmountThenId);

  const out: Transfer[] = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const amount = debtors[i].amt < creditors[j].amt ? debtors[i].amt : creditors[j].amt;
    out.push({ from_user_id: debtors[i].id, to_user_id: creditors[j].id, amount_minor: amount });
    debtors[i].amt -= amount;
    creditors[j].amt -= amount;
    if (debtors[i].amt === 0n) {
      i++;
    }
    if (creditors[j].amt === 0n) {
      j++;
    }
  }
  return out;
}

/** Applies a settlement to balances (used to preview the effect before saving). */
export function applySettlement(balances: readonly NetBalance[], t: Transfer): NetBalance[] {
  return balances.map(b =>
    b.user_id === t.from_user_id
      ? { ...b, net_minor: b.net_minor + t.amount_minor }
      : b.user_id === t.to_user_id
      ? { ...b, net_minor: b.net_minor - t.amount_minor }
      : b,
  );
}
