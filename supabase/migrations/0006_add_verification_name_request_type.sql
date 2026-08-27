-- يضيف نوع طلب جديد "إضافة اسم للتوثيق"
-- شغّله مرة واحدة في SQL Editor

alter table tickets drop constraint tickets_request_type_check;

alter table tickets add constraint tickets_request_type_check
  check (request_type in ('استرجاع', 'إلغاء اشتراك', 'تعديل طلب', 'تسريع توثيق', 'إعادة توثيق', 'إضافة اسم للتوثيق', 'أخرى'));
