-- Google sign-in: Supabase puts the Google name in full_name / name, not
-- display_name. Use it for the new profile instead of the email's first part.
create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      nullif(left(btrim(new.raw_user_meta_data->>'display_name'), 80), ''),
      nullif(left(btrim(new.raw_user_meta_data->>'full_name'), 80), ''),
      nullif(left(btrim(new.raw_user_meta_data->>'name'), 80), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'User'
    )
  );
  return new;
end $$;
