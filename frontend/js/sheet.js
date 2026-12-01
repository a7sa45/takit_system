// قراءة ملف الموزع (Google Sheet) للقراءة فقط - لا نكتب ولا نعدّل شي فيه.
// رقم الملف يُحفظ في جدول config (عمود distributor_sheet_id) ويُقرأ بعد تسجيل الدخول.
//
// نقرأ نطاقات كنص خام عبر export?format=csv (الاستعلام gviz يفقد أرقام الطلبات النصية مثل SHOP-123
// لأن العمود فيه أرقام ونصوص مختلطة). نقرأ آخر WINDOW_ROWS صف للقائمة، والأقدم نبحث عنه برقم الطلب.

const DistributorSheet = (function () {
  const WINDOW_ROWS = 6000;
  const TTL_MS = 3 * 60 * 1000;
  const STORE_KEY = "distributor_cache_v2";

  let sheetId = null;
  let idChecked = false;
  let cache = null; // { rows, byOrder, fetchedAt }
  let inflight = null;

  function parseCsv(text) {
    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(field);
        field = "";
      } else if (ch === "\n") {
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
      } else if (ch !== "\r") {
        field += ch;
      }
    }
    if (field.length || row.length) {
      row.push(field);
      rows.push(row);
    }
    return rows;
  }

  // قراءة نطاق كنص خام (export) - ما تفقد أرقام الطلبات النصية مثل SHOP-123
  async function readRange(range) {
    const res = await fetch(`https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&range=${range}`);
    if (!res.ok) throw new Error("sheet " + res.status);
    return parseCsv(await res.text());
  }

  // عدّ الصفوف (استعلام خفيف)
  async function countRows() {
    const qs = new URLSearchParams({ tqx: "out:csv", tq: "select count(F)" });
    const res = await fetch(`https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?${qs}`);
    if (!res.ok) throw new Error("sheet " + res.status);
    const rows = parseCsv(await res.text());
    return parseInt(rows[1] && rows[1][0], 10) || 0;
  }

  function normOrder(v) {
    let s = String(v == null ? "" : v).trim().replace(/^#/, "").toUpperCase();
    if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, "");
    return s;
  }

  function toRow(c) {
    return {
      order: normOrder(c[0]),
      orderDate: (c[1] || "").trim(),
      assignDate: (c[2] || "").trim(),
      waqf: (c[3] || "").trim(),
      qty: (c[4] || "").trim(),
      status: (c[5] || "").trim(),
      notes: (c[6] || "").trim(),
    };
  }

  function buildCache(rows, fetchedAt) {
    const byOrder = new Map();
    for (const r of rows) byOrder.set(r.order, r); // آخر ظهور للرقم هو الأحدث
    return { rows, byOrder, fetchedAt };
  }

  // يرجع true لو فيه رقم ملف مضبوط بإعدادات النظام
  async function ready() {
    if (idChecked) return !!sheetId;
    idChecked = true;
    try {
      const { data } = await supabaseClient.from("config").select("distributor_sheet_id").eq("id", 1).maybeSingle();
      sheetId = data && data.distributor_sheet_id ? data.distributor_sheet_id.trim() : null;
    } catch (_) {
      sheetId = null;
    }
    return !!sheetId;
  }

  async function load(force) {
    if (!(await ready())) throw new Error("no-sheet");

    if (!force && cache && Date.now() - cache.fetchedAt < TTL_MS) return cache;

    if (!force && !cache) {
      try {
        const saved = JSON.parse(sessionStorage.getItem(STORE_KEY) || "null");
        if (saved && saved.id === sheetId && Date.now() - saved.fetchedAt < TTL_MS) {
          cache = buildCache(saved.rows, saved.fetchedAt);
          return cache;
        }
      } catch (_) {
        // نتجاهل التخزين التالف
      }
    }

    if (inflight) return inflight;
    inflight = (async () => {
      const total = await countRows();
      const start = Math.max(2, total - WINDOW_ROWS + 1);
      const rows = (await readRange(`A${start}:G`)).map(toRow).filter((r) => r.order);
      cache = buildCache(rows, Date.now());
      try {
        sessionStorage.setItem(STORE_KEY, JSON.stringify({ id: sheetId, rows, fetchedAt: cache.fetchedAt }));
      } catch (_) {
        // لو التخزين ممتلئ نكمل بدونه
      }
      return cache;
    })();
    try {
      return await inflight;
    } finally {
      inflight = null;
    }
  }

  // بحث فوري داخل النافذة المحمّلة فقط (بدون أي طلب شبكة)
  function lookupCached(orderNumber) {
    if (!cache) return null;
    return cache.byOrder.get(normOrder(orderNumber)) || null;
  }

  // فهرس رقم الطلب -> رقم الصف لكل الملف (عمود A فقط ~700KB)، يُبنى مرة واحدة عند أول بحث عن طلب قديم
  let columnIndexPromise = null;
  function getColumnIndex() {
    if (!columnIndexPromise) {
      columnIndexPromise = readRange("A2:A")
        .then((rows) => {
          const idx = new Map();
          rows.forEach((r, i) => {
            const k = normOrder(r[0]);
            if (k) idx.set(k, i + 2); // آخر ظهور = الأحدث
          });
          return idx;
        })
        .catch((e) => {
          columnIndexPromise = null; // نسمح بإعادة المحاولة
          throw e;
        });
    }
    return columnIndexPromise;
  }

  // بحث برقم الطلب: النافذة الحديثة أولاً، ثم كل الملف (سلة وشوبيفاي)
  async function lookup(orderNumber) {
    const key = normOrder(orderNumber);
    if (!key) return null;
    const c = await load();
    if (c.byOrder.has(key)) return c.byOrder.get(key);
    const idx = await getColumnIndex();
    const rowNum = idx.get(key);
    if (!rowNum) return null;
    const rows = await readRange(`A${rowNum}:G${rowNum}`);
    return rows[0] ? toRow(rows[0]) : null;
  }

  const STATUS_BADGE = {
    "قيد التنفيذ": "text-bg-warning",
    "تم التنفيذ": "text-bg-success",
    "تم التوثيق": "text-bg-info",
  };

  function statusBadge(status) {
    const cls = STATUS_BADGE[status] || "text-bg-secondary";
    return `<span class="badge ${cls}">${escapeHtml(status || "-")}</span>`;
  }

  // تاريخ بصيغة ISO أو dd/mm/yyyy إلى Date (أو null)
  function parseDate(s) {
    if (!s) return null;
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
      const d = new Date(s);
      return isNaN(d) ? null : d;
    }
    const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) {
      const d = new Date(+m[3], +m[2] - 1, +m[1]);
      return isNaN(d) ? null : d;
    }
    return null;
  }

  function daysSince(row) {
    const d = parseDate(row.assignDate) || parseDate(row.orderDate);
    if (!d) return null;
    return Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000));
  }

  // مصدر الطلب من شكل الرقم: SHOP-xxxx = شوبيفاي، 9 أرقام = سلة، غير كذا = أخرى
  function sourceOf(order) {
    const o = normOrder(order);
    if (/^SHOP-/.test(o)) return "Shopify";
    if (/^\d{9}$/.test(o)) return "سلة";
    return "أخرى";
  }

  // رابط فتح الملف (بعد ready())
  function sheetUrl() {
    return sheetId ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/edit` : "#";
  }

  return { ready, sheetUrl, load, lookup, lookupCached, statusBadge, daysSince, parseDate, sourceOf, WINDOW_ROWS };
})();
