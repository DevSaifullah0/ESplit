import { useEffect } from 'react';
import { fetchGroupBundle, GroupBundle, Member } from '../data/api';
import { supabase } from '../data/supabase';
import { invalidate } from '../state/invalidate';
import { Resource, useResource } from '../state/useResource';

/**
 * A group's data. Pass `expenseId` on screens about one expense: the bundle
 * then includes it even when it's older than the first page of expenses.
 */
export function useGroup(groupId: string, expenseId?: string): Resource<GroupBundle> {
  return useResource(expenseId ? `group:${groupId}:expense:${expenseId}` : `group:${groupId}`, () =>
    fetchGroupBundle(groupId, expenseId),
  );
}

/** Realtime is only a hint to refetch; the server fetch stays the source of truth. */
export function useGroupRealtime(groupId: string) {
  useEffect(() => {
    const filter = `group_id=eq.${groupId}`;
    const ping = () => {
      invalidate(`group:${groupId}`);
      invalidate('groups');
    };
    const channel = supabase()
      .channel(`group-${groupId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expenses', filter }, ping)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'settlements', filter }, ping)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_members', filter }, ping)
      .subscribe();
    return () => {
      supabase().removeChannel(channel);
    };
  }, [groupId]);
}

export function nameMap(members: Member[]): (id: string) => string {
  const m = new Map(members.map(x => [x.user_id, x.profile?.display_name ?? 'Former member']));
  return id => m.get(id) ?? 'Former member';
}

export function activeMembers(members: Member[]): Member[] {
  return members
    .filter(m => m.status === 'active')
    .sort((a, b) => (a.profile?.display_name ?? '').localeCompare(b.profile?.display_name ?? ''));
}

/** "2026-12-03" -> "3 Dec 2026" without timezone shifts. */
export function formatDay(isoDate: string): string {
  const [y, mo, d] = isoDate.slice(0, 10).split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d} ${months[mo - 1]} ${y}`;
}
