-- يضيف عمود رقم ملف الموزع (Google Sheet) لجدول الإعدادات
-- شغّله مرة واحدة في SQL Editor، وبعده شغّل سطر update الخاص برقم ملفك (يُرسَل لك بالمحادثة)
-- نخزّن الرقم هنا بدل الكود عشان ما يظهر في ملفات الموقع العامة، ويقرأه الموظفون المفعّلون فقط (RLS)

alter table config add column if not exists distributor_sheet_id text;
