// دوال مساعدة عامة مشتركة بين الصفحات

function formatTicketNumber(n) {
  return String(n).padStart(4, "0");
}

function formatDateTime(iso) {
  if (!iso) return "-";
  const d = new Date(iso);
  return d.toLocaleString("ar-SA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// الفرق بين الآن ووقت الإنشاء كنص عربي مقروء
function formatAge(iso) {
  const ms = Date.now() - new Date(iso).getTime();
  const hours = ms / 1000 / 60 / 60;
  if (hours < 1) return `${Math.max(1, Math.round(ms / 1000 / 60))} د`;
  if (hours < 24) return `${Math.round(hours)} س`;
  const days = Math.floor(hours / 24);
  const remHours = Math.round(hours % 24);
  return `${days} ي ${remHours} س`;
}

function ageHours(iso) {
  return (Date.now() - new Date(iso).getTime()) / 1000 / 60 / 60;
}

// أخضر: أقل من 50% من SLA، برتقالي: بين 50% و100%، أحمر: تجاوز SLA
function slaBadgeClass(iso, slaHours) {
  const h = ageHours(iso);
  if (h >= slaHours) return "danger";
  if (h >= slaHours * 0.5) return "warn";
  return "ok";
}

function slaBadgeLabel(iso, slaHours) {
  const cls = slaBadgeClass(iso, slaHours);
  if (cls === "danger") return "متأخر";
  if (cls === "warn") return "قريب من الموعد";
  return "ضمن الوقت";
}

const SLA_BOOTSTRAP_BADGE = { ok: "text-bg-success", warn: "text-bg-warning", danger: "text-bg-danger" };

// كلاس Bootstrap لعرض شارة SLA (استخدم slaBadgeClass للنقطة الملوّنة بالجدول)
function slaBootstrapBadgeClass(iso, slaHours) {
  return SLA_BOOTSTRAP_BADGE[slaBadgeClass(iso, slaHours)];
}

const STATUS_BADGE = {
  "مفتوح": "text-bg-primary",
  "قيد العمل": "text-bg-warning",
  "مغلق": "text-bg-secondary",
};

function statusBadgeClass(status) {
  return STATUS_BADGE[status] || "text-bg-primary";
}

const STATUS_DOT = { "مفتوح": "ok", "قيد العمل": "warn", "مغلق": "closed" };

function statusDotClass(status) {
  return STATUS_DOT[status] || "ok";
}

function requestTypeLabel(ticket) {
  if (ticket.request_type === "أخرى" && ticket.request_type_other) {
    return `أخرى: ${ticket.request_type_other}`;
  }
  return ticket.request_type;
}

function truncate(str, maxLen) {
  if (!str) return "-";
  return str.length > maxLen ? str.slice(0, maxLen) + "…" : str;
}

function escapeHtml(str) {
  if (str == null) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
