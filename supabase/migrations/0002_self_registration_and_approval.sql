-- يرقّي المشروع الحالي لدعم: تسجيل الموظف بنفسه + موافقة الأدمن من Table Editor + استرجاع كلمة مرور حقيقي
-- شغّله مرة واحدة في SQL Editor

alter table employees alter column active set default false;

drop policy if exists "employees_select_all" on employees;
create policy "employees_select_active_or_self" on employees
  for select to anon, authenticated
  using (active = true or id = auth.uid());

create policy "employees_insert_self_pending" on employees
  for insert to authenticated
  with check (id = auth.uid() and active = false);

create or replace function is_approved_employee()
returns boolean as $$
  select exists (
    select 1 from employees where id = auth.uid() and active = true
  );
$$ language sql stable security definer set search_path = public;

drop policy if exists "config_select_authenticated" on config;
create policy "config_select_approved_employee" on config
  for select to authenticated
  using (is_approved_employee());

drop policy if exists "tickets_select_authenticated" on tickets;
create policy "tickets_select_approved_employee" on tickets
  for select to authenticated
  using (is_approved_employee());

drop policy if exists "tickets_insert_authenticated" on tickets;
create policy "tickets_insert_approved_employee" on tickets
  for insert to authenticated
  with check (created_by = auth.uid() and is_approved_employee());

drop policy if exists "ticket_updates_select_authenticated" on ticket_updates;
create policy "ticket_updates_select_approved_employee" on ticket_updates
  for select to authenticated
  using (is_approved_employee());

drop policy if exists "ticket_updates_insert_authenticated" on ticket_updates;
create policy "ticket_updates_insert_approved_employee" on ticket_updates
  for insert to authenticated
  with check (employee_id = auth.uid() and is_approved_employee());
