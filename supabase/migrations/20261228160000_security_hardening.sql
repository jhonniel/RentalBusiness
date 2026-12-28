-- Security hardening: bookings, waivers, identity documents, and audit logs are written only by the server.
-- Deploy the matching app code before pasting this file. Older app versions write these rows with the customer session.
-- Safe to re-run.

-- Customers keep reading their own rows. Direct writes through the public Supabase API are removed.
revoke insert, update, delete, truncate on public.rental_requests from anon, authenticated;
revoke update (status) on public.rental_requests from authenticated;
revoke insert, update, delete, truncate on public.rental_items from anon, authenticated;
revoke insert, update, delete, truncate on public.rental_status_history from anon, authenticated;
revoke insert, update, delete, truncate on public.waiver_acceptances from anon, authenticated;
revoke insert, update, delete, truncate on public.rental_identity_verifications from anon, authenticated;

drop policy if exists rental_requests_insert_own on public.rental_requests;
drop policy if exists rental_requests_update_own_open on public.rental_requests;
drop policy if exists rental_requests_cancel_own on public.rental_requests;
drop policy if exists rental_items_insert_own on public.rental_items;
drop policy if exists rental_status_history_insert_own on public.rental_status_history;
drop policy if exists waiver_acceptances_insert_own on public.waiver_acceptances;
drop policy if exists rental_identity_insert_own on public.rental_identity_verifications;
drop policy if exists rental_identity_update_own on public.rental_identity_verifications;

do $$
begin
  if to_regclass('public.rental_addon_items') is not null then
    revoke insert, update, delete, truncate on public.rental_addon_items from anon, authenticated;
    drop policy if exists rental_addon_items_insert_own on public.rental_addon_items;
  end if;
end $$;

grant select, insert, update, delete on public.rental_requests to service_role;
grant select, insert, update, delete on public.rental_items to service_role;
grant select, insert, update, delete on public.rental_status_history to service_role;
grant select, insert, update, delete on public.waiver_acceptances to service_role;
grant select, insert, update, delete on public.rental_identity_verifications to service_role;
grant select, insert on public.audit_logs to service_role;

-- Internal functions that run with owner rights are callable only by the server.
revoke all on function public.write_audit_log(text, text, text, jsonb, jsonb, inet, jsonb) from public, anon, authenticated;
grant execute on function public.write_audit_log(text, text, text, jsonb, jsonb, inet, jsonb) to service_role;

revoke all on function public.sync_rental_request_totals(bigint) from public, anon, authenticated;
grant execute on function public.sync_rental_request_totals(bigint) to service_role;

-- Private documents are uploaded by the server after image checks. Customers may still read their own.
drop policy if exists private_documents_own_or_admin_write on storage.objects;
drop policy if exists private_documents_admin_write on storage.objects;
create policy private_documents_admin_write
on storage.objects
for all
to authenticated
using (bucket_id = 'private-documents' and public.is_admin())
with check (bucket_id = 'private-documents' and public.is_admin());
