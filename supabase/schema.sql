-- نظام التذاكر الداخلي - مشروع وصيه
-- نفّذ هذا الملف كاملاً مرة واحدة في Supabase: SQL Editor > New query > Paste > Run

create extension if not exists pgcrypto;

-- ============ الموظفون ============
-- الموظف يسجّل حساب بنفسه (id يطابق حساب Authentication تلقائياً)
-- active تبقى false لين الأدمن يوافق عليه يدوياً من Table Editor
create table employees (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  email text not null unique,
  active boolean not null default false
);

-- ============ إعدادات عامة ============
create table config (
  id int primary key default 1,
  sla_hours integer not null default 24,
  -- رقم ملف الموزع (Google Sheet) للقراءة فقط، يُعبَّأ يدوياً: update config set distributor_sheet_id = '...' where id = 1;
  distributor_sheet_id text,
  constraint config_single_row check (id = 1)
);
insert into config (id, sla_hours) values (1, 24);

-- ============ التذاكر ============
create sequence ticket_seq start 1;

create table tickets (
  id uuid primary key default gen_random_uuid(),
  ticket_number integer not null default nextval('ticket_seq') unique,
  created_at timestamptz not null default now(),
  created_by uuid not null references employees(id),
  order_number text not null,
  platform text not null check (platform in ('سلة', 'Shopify', 'Stripe')),
  customer_name text not null,
  contact_channel text not null check (contact_channel in ('واتساب', 'اتصال', 'سوشيال ميديا', 'إيميل', 'داخلياً')),
  request_type text not null check (request_type in ('استرجاع', 'إلغاء اشتراك', 'تعديل طلب', 'تسريع توثيق', 'إعادة توثيق', 'إضافة اسم للتوثيق', 'أخرى')),
  request_type_other text,
  request_details text,
  status text not null default 'مفتوح' check (status in ('مفتوح', 'قيد العمل', 'مغلق')),
  last_updated_at timestamptz not null default now(),
  closed_at timestamptz,
  close_reason text
);

-- يخدم شاشة "التذاكر المفتوحة" (فلترة بالحالة + ترتيب بالأقدم) بكفاءة حتى مع تراكم آلاف التذاكر
create index tickets_status_created_at_idx on tickets (status, created_at);
-- يخدم فرز/تصفية التصدير بحسب مدى تاريخ
create index tickets_created_at_idx on tickets (created_at);
create index tickets_order_number_idx on tickets (order_number);
create index tickets_customer_name_idx on tickets (customer_name);

-- ============ سجل تحديثات التذكرة (History) ============
create table ticket_updates (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references tickets(id) on delete cascade,
  created_at timestamptz not null default now(),
  employee_id uuid not null references employees(id),
  note text,
  old_status text check (old_status is null or old_status in ('مفتوح', 'قيد العمل', 'مغلق')),
  new_status text check (new_status is null or new_status in ('مفتوح', 'قيد العمل', 'مغلق'))
);

create index ticket_updates_ticket_id_idx on ticket_updates (ticket_id);

-- عند إضافة تحديث: يحدّث التذكرة نفسها تلقائياً (آخر تحديث + الحالة + وقت وسبب الإغلاق)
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

create trigger trg_sync_ticket_on_update
after insert on ticket_updates
for each row execute function sync_ticket_on_update();

-- ============ صلاحيات الوصول (Row Level Security) ============
alter table employees enable row level security;
alter table config enable row level security;
alter table tickets enable row level security;
alter table ticket_updates enable row level security;

-- الموظفون: أي شخص (حتى قبل الدخول) يشوف الموظفين المفعّلين فقط، وكل موظف يشوف صفّه هو حتى لو لسه بانتظار الموافقة
create policy "employees_select_active_or_self" on employees
  for select to anon, authenticated
  using (active = true or id = auth.uid());

-- يسمح للموظف يُنشئ صفّه بنفسه أول ما يسجّل دخول لأول مرة، وبحالة "غير مفعّل" دايماً بغض النظر عما يرسله
create policy "employees_insert_self_pending" on employees
  for insert to authenticated
  with check (id = auth.uid() and active = false);

-- دالة مساعدة: هل صاحب الجلسة الحالية موظف تمت الموافقة عليه؟
create or replace function is_approved_employee()
returns boolean as $$
  select exists (
    select 1 from employees where id = auth.uid() and active = true
  );
$$ language sql stable security definer set search_path = public;

-- الإعدادات: للموظفين المفعّلين فقط
create policy "config_select_approved_employee" on config
  for select to authenticated
  using (is_approved_employee());

-- التذاكر: قراءة وإنشاء للموظفين المفعّلين فقط، ولا تعديل مباشر (التعديل فقط عبر ticket_updates)
create policy "tickets_select_approved_employee" on tickets
  for select to authenticated
  using (is_approved_employee());

create policy "tickets_insert_approved_employee" on tickets
  for insert to authenticated
  with check (created_by = auth.uid() and is_approved_employee());

-- تعديل/حذف التكت: يقتصر على الموظف اللي فتح التكت نفسه
create policy "tickets_update_own" on tickets
  for update to authenticated
  using (created_by = auth.uid() and is_approved_employee())
  with check (created_by = auth.uid());

create policy "tickets_delete_own" on tickets
  for delete to authenticated
  using (created_by = auth.uid() and is_approved_employee());

-- سجل التحديثات: قراءة وإضافة فقط (سجل ثابت لا يُعدَّل)
create policy "ticket_updates_select_approved_employee" on ticket_updates
  for select to authenticated
  using (is_approved_employee());

create policy "ticket_updates_insert_approved_employee" on ticket_updates
  for insert to authenticated
  with check (employee_id = auth.uid() and is_approved_employee());

-- يسمح فقط بحذف سجل التحديثات كجزء من حذف تكت يملكه نفس الموظف (cascade)
create policy "ticket_updates_delete_via_owned_ticket" on ticket_updates
  for delete to authenticated
  using (exists (select 1 from tickets t where t.id = ticket_updates.ticket_id and t.created_by = auth.uid()));
