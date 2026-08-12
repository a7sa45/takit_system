-- يضيف خيار "داخلياً" لقناة التواصل (للمشاريع اللي شغّلت schema.sql قبل هذا التعديل)
-- شغّله مرة واحدة في SQL Editor

alter table tickets drop constraint tickets_contact_channel_check;

alter table tickets add constraint tickets_contact_channel_check
  check (contact_channel in ('واتساب', 'اتصال', 'سوشيال ميديا', 'داخلياً'));
