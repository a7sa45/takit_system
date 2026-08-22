-- فهارس إضافية لتحمّل حجم أكبر من التذاكر (مثلاً ~100 تكت باليوم) بدون تباطؤ
-- شغّله مرة واحدة في SQL Editor

drop index if exists tickets_status_idx;

create index if not exists tickets_status_created_at_idx on tickets (status, created_at);
create index if not exists tickets_created_at_idx on tickets (created_at);
