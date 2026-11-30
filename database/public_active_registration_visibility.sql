-- Public tournament pages must show current participants only.
-- Rejected and withdrawn entries remain in the database for the admin audit trail.

begin;

-- The live project has an older column order than the local reference view.
-- Preserve that exact order and add only the active-entry condition.
do $repair$
declare
  definition text;
  updated_definition text;
begin
  definition := rtrim(pg_get_viewdef('public.public_tournament_registration_list'::regclass, true), E';\n ');

  if definition ilike '%registration_status%Withdrawn%' then
    return;
  end if;

  updated_definition := regexp_replace(
    definition,
    '\mwhere\M',
    'WHERE coalesce(registrations.registration_status::text, ''Pending'') not in (''Rejected'', ''Withdrawn'') AND',
    1,
    1,
    'i'
  );

  if updated_definition = definition then
    raise exception 'Could not find the public list WHERE clause. No changes made.';
  end if;

  execute 'create or replace view public.public_tournament_registration_list with (security_invoker = true) as ' || updated_definition;
end;
$repair$;

grant select on public.public_tournament_registration_list to anon, authenticated;
notify pgrst, 'reload schema';
commit;

select 'Public tournament list now excludes withdrawn and rejected entries' as status;
