-- Optional operational photos, not a public media gallery.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('vehicle-corner-photos', 'vehicle-corner-photos', false, 819200, array['image/jpeg'])
on conflict (id) do update set public = false,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- The only permitted objects are the four known slots of a real vehicle.
-- Employees can replace a slot at handover; only admins use direct deletion.
create or replace function public.app_can_access_vehicle_corner_photo(p_name text)
returns boolean language sql stable security invoker
set search_path = '' as $$
  select case when p_name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/(front-left|front-right|rear-left|rear-right)\.jpg$'
  then public.app_current_role() in ('employee', 'admin')
  and exists (select 1 from public.vehicles v where v.id = split_part(p_name, '/', 1)::uuid)
  else false end;
$$;
revoke all on function public.app_can_access_vehicle_corner_photo(text) from public, anon;
grant execute on function public.app_can_access_vehicle_corner_photo(text) to authenticated;

drop policy if exists "staff read vehicle corner photos" on storage.objects;
create policy "staff read vehicle corner photos" on storage.objects for select to authenticated
using (bucket_id = 'vehicle-corner-photos' and public.app_can_access_vehicle_corner_photo(name));
drop policy if exists "staff capture vehicle corner photos" on storage.objects;
create policy "staff capture vehicle corner photos" on storage.objects for insert to authenticated
with check (bucket_id = 'vehicle-corner-photos' and public.app_can_access_vehicle_corner_photo(name));
drop policy if exists "staff replace vehicle corner photos" on storage.objects;
create policy "staff replace vehicle corner photos" on storage.objects for update to authenticated
using (bucket_id = 'vehicle-corner-photos' and public.app_can_access_vehicle_corner_photo(name))
with check (bucket_id = 'vehicle-corner-photos' and public.app_can_access_vehicle_corner_photo(name));
drop policy if exists "admins delete vehicle corner photos" on storage.objects;
create policy "admins delete vehicle corner photos" on storage.objects for delete to authenticated
using (bucket_id = 'vehicle-corner-photos' and public.app_current_role() = 'admin');
