-- Profile photos. Each person may upload one JPEG at a time into their own
-- folder of the private "avatars" bucket ("<user id>/<uuid>.jpg"), and sets
-- profiles.avatar_path (already updatable by its owner) to point at it.
-- People who share a group with them can see it. Needs 20261205000000_group_appearance
-- (for private.photo_group_id, which reads the folder uuid from any such path).

alter table public.profiles
  add constraint profiles_avatar_path_format
    check (avatar_path is null or avatar_path ~ ('^' || id::text || '/[0-9a-f-]{36}\.jpg$')) not valid;

do $storage$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('avatars', 'avatars', false, 2097152, array['image/jpeg'])
  on conflict (id) do nothing;

  execute $p$
    create policy avatars_read on storage.objects for select to authenticated
      using (bucket_id = 'avatars' and (
        private.photo_group_id(name) = auth.uid() or private.shares_group_with(private.photo_group_id(name))))
  $p$;
  execute $p$
    create policy avatars_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'avatars' and private.photo_group_id(name) = auth.uid())
  $p$;
  execute $p$
    create policy avatars_delete on storage.objects for delete to authenticated
      using (bucket_id = 'avatars' and private.photo_group_id(name) = auth.uid())
  $p$;
end
$storage$;
