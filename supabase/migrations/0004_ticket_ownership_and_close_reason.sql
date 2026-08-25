-- يضيف: سبب الإغلاق التلقائي + صلاحية تعديل/حذف التكت لمنشئه فقط
-- شغّله مرة واحدة في SQL Editor

alter table tickets add column if not exists close_reason text;

create or replace function sync_ticket_on_update()
returns trigger as $$
begin
  update tickets
  set last_updated_at = new.created_at,
      status = coalesce(new.new_status, status),
      closed_at = case
        when new.new_status = 'مغلق' then new.created_at
        when new.new_status is not null then null
        else closed_at
      end,
      close_reason = case
        when new.new_status = 'مغلق' then new.note
        when new.new_status is not null then null
        else close_reason
      end
  where id = new.ticket_id;
  return new;
end;
$$ language plpgsql security definer set search_path = public;

create policy "tickets_update_own" on tickets
  for update to authenticated
  using (created_by = auth.uid() and is_approved_employee())
  with check (created_by = auth.uid());

create policy "tickets_delete_own" on tickets
  for delete to authenticated
  using (created_by = auth.uid() and is_approved_employee());

create policy "ticket_updates_delete_via_owned_ticket" on ticket_updates
  for delete to authenticated
  using (exists (select 1 from tickets t where t.id = ticket_updates.ticket_id and t.created_by = auth.uid()));
