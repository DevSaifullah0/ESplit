-- Group appearance: a colour, an emoji and an optional photo per group.
-- Purely cosmetic; nothing about money or membership depends on them.

alter table public.groups
  add column color text null
    check (color in ('emerald', 'mint', 'ocean', 'indigo', 'berry', 'coral', 'amber', 'slate')),
  add column emoji text null
    check (emoji is null or char_length(emoji) between 1 and 16),
  -- Object path in the private "group-photos" bucket: "<group id>/<uuid>.jpg".
  add column photo_path text null
    check (photo_path is null or photo_path ~ ('^' || id::text || '/[0-9a-f-]{36}\.jpg$'));

-- The group a photo object belongs to, from its path; null for any other path.
create function private.photo_group_id(p_name text) returns uuid
language sql immutable set search_path = '' as $$
  select case when p_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$' then split_part(p_name, '/', 1)::uuid end;
$$;

-- Sets the caller's group's colour, emoji and photo (null clears each one).
-- Admins only, like the group's name and description.
create function public.set_group_appearance(p_group_id uuid, p_color text, p_emoji text, p_photo_path text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_uid();
  g public.groups;
begin
  perform private.require_writable_member(p_group_id, true);
  if p_photo_path is not null and private.photo_group_id(p_photo_path) is distinct from p_group_id then
    perform private.fail('INVALID_INPUT');
  end if;
  update public.groups
     set color = p_color,
         emoji = nullif(btrim(p_emoji), ''),
         photo_path = p_photo_path
   where id = p_group_id
  returning * into g;
  perform private.audit(g.id, uid, 'group', g.id, 'updated', jsonb_build_object('name', g.name));
  return to_jsonb(g);
exception
  when check_violation then
    perform private.fail('INVALID_INPUT');
end $$;

-- Storage policies run as the signed-in user, so they need the path helper.
revoke execute on function private.photo_group_id(text) from public, anon;
grant execute on function private.photo_group_id(text) to authenticated;
revoke execute on function public.set_group_appearance(uuid, text, text, text) from public, anon;
grant execute on function public.set_group_appearance(uuid, text, text, text) to authenticated;

-- Photo storage. Skipped where there is no Supabase storage schema (the plain
-- Postgres used by the database tests).
do $storage$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('group-photos', 'group-photos', false, 2097152, array['image/jpeg'])
  on conflict (id) do nothing;

  -- Members of the group can see its photo; only its admins can add or remove one.
  execute $p$
    create policy group_photos_read on storage.objects for select to authenticated
      using (bucket_id = 'group-photos' and private.is_active_member(private.photo_group_id(name)))
  $p$;
  execute $p$
    create policy group_photos_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'group-photos' and private.is_group_admin(private.photo_group_id(name)))
  $p$;
  execute $p$
    create policy group_photos_delete on storage.objects for delete to authenticated
      using (bucket_id = 'group-photos' and private.is_group_admin(private.photo_group_id(name)))
  $p$;
end
$storage$;
