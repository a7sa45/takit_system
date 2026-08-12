-- نظام التذاكر الداخلي - مشروع وصيه
-- نفّذ هذا الملف كاملاً مرة واحدة في Supabase: SQL Editor > New query > Paste > Run

create extension if not exists pgcrypto;

-- ============ الموظفون ============
-- id يجب أن يطابق id المستخدم في Authentication > Users (تُنشئه أنت يدوياً)
create table employees (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  email text not null unique,
  active boolean not null default true
);

-- ============ إعدادات عامة ============
create table config (
  id int primary key default 1,
  sla_hours integer not null default 24,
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
  contact_channel text not null check (contact_channel in ('واتساب', 'اتصال', 'سوشيال ميديا', 'داخلياً')),
  request_type text not null check (request_type in ('استرجاع', 'إلغاء اشتراك', 'تعديل طلب', 'تسريع توثيق', 'إعادة توثيق', 'أخرى')),
  request_type_other text,
  request_details text,
  status text not null default 'مفتوح' check (status in ('مفتوح', 'قيد العمل', 'مغلق')),
  last_updated_at timestamptz not null default now(),
  closed_at timestamptz
);

create index tickets_status_idx on tickets (status);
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

-- عند إضافة تحديث: يحدّث التذكرة نفسها تلقائياً (آخر تحديث + الحالة + وقت الإغلاق)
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

-- الموظفون: يظهر الاسم/الإيميل قبل تسجيل الدخول (تعبئة قائمة شاشة الدخول) - لا يوجد أي بيانات حساسة في هذا الجدول
create policy "employees_select_all" on employees
  for select to anon, authenticated
  using (active = true);

-- الإعدادات: بعد تسجيل الدخول فقط
create policy "config_select_authenticated" on config
  for select to authenticated
  using (true);

-- التذاكر: قراءة وإنشاء للموظفين المسجّلين فقط، ولا تعديل مباشر (التعديل فقط عبر ticket_updates)
create policy "tickets_select_authenticated" on tickets
  for select to authenticated
  using (true);

create policy "tickets_insert_authenticated" on tickets
  for insert to authenticated
  with check (created_by = auth.uid());

-- سجل التحديثات: قراءة وإضافة فقط (سجل ثابت لا يُعدَّل ولا يُحذف)
create policy "ticket_updates_select_authenticated" on ticket_updates
  for select to authenticated
  using (true);

create policy "ticket_updates_insert_authenticated" on ticket_updates
  for insert to authenticated
  with check (employee_id = auth.uid());
