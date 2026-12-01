(async function () {
  const employee = await requireAuth();
  if (!employee) return;
  renderHeader(employee, "distributor");

  const PAGE_SIZE = 200;
  const REFRESH_MS = 3 * 60 * 1000;
  const WARN_DAYS = 2; // برتقالي لو مضى على الإسناد يومين أو أكثر
  const DANGER_DAYS = 5; // أحمر لو خمسة أيام أو أكثر

  const body = document.getElementById("rows-body");
  const loadingMsg = document.getElementById("loading-msg");
  const emptyMsg = document.getElementById("empty-msg");
  const moreWrap = document.getElementById("more-wrap");
  const noSheetMsg = document.getElementById("no-sheet-msg");
  const errorMsg = document.getElementById("error-msg");
  const statsRow = document.getElementById("stats-row");
  const searchInput = document.getElementById("search-input");
  const statusFilter = document.getElementById("status-filter");
  const sourceFilter = document.getElementById("source-filter");
  const updatedAt = document.getElementById("updated-at");
  const windowNote = document.getElementById("window-note");

  let allRows = [];
  let filtered = [];
  let shown = 0;

  function statBox(num, label, danger) {
    return `
      <div class="col-6 col-md-3">
        <div class="card shadow-sm h-100">
          <div class="card-body text-center py-3">
            <div class="fs-4 fw-bold ${danger ? "text-danger" : ""}">${num}</div>
            <div class="text-muted small">${label}</div>
          </div>
        </div>
      </div>`;
  }

  function dateOnly(s) {
    return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : s || "-";
  }

  function ageBadge(row) {
    if (row.status === "تم التنفيذ") return "-";
    const d = DistributorSheet.daysSince(row);
    if (d == null) return "-";
    const cls = d >= DANGER_DAYS ? "text-bg-danger" : d >= WARN_DAYS ? "text-bg-warning" : "text-bg-light border";
    return `<span class="badge ${cls}">${d} ي</span>`;
  }

  function rowHtml(r) {
    return `
      <tr>
        <td class="fw-bold">${escapeHtml(r.order)}</td>
        <td>${escapeHtml(DistributorSheet.sourceOf(r.order))}</td>
        <td>${escapeHtml(dateOnly(r.orderDate))}</td>
        <td>${escapeHtml(dateOnly(r.assignDate))}</td>
        <td>${ageBadge(r)}</td>
        <td>${escapeHtml(truncate(r.waqf, 60))}</td>
        <td>${escapeHtml(r.qty)}</td>
        <td>${DistributorSheet.statusBadge(r.status)}</td>
        <td>${escapeHtml(truncate(r.notes, 50))}</td>
      </tr>`;
  }

  function renderStats() {
    const pending = allRows.filter((r) => r.status === "قيد التنفيذ");
    const ages = pending.map((r) => DistributorSheet.daysSince(r)).filter((d) => d != null);
    const oldest = ages.length ? Math.max(...ages) : 0;
    const overdue = ages.filter((d) => d >= DANGER_DAYS).length;
    statsRow.innerHTML =
      statBox(pending.length, "قيد التنفيذ") +
      statBox(oldest + " ي", "أقدم طلب معلّق") +
      statBox(overdue, `معلّق ${DANGER_DAYS} أيام فأكثر`, true) +
      statBox(allRows.filter((r) => r.status === "تم التنفيذ").length, "تم التنفيذ");
  }

  function applyFilters() {
    const q = searchInput.value.trim().toUpperCase();
    const st = statusFilter.value;
    const src = sourceFilter.value;
    filtered = allRows.filter((r) => {
      if (st && r.status !== st) return false;
      if (src && DistributorSheet.sourceOf(r.order) !== src) return false;
      if (q && !r.order.includes(q) && !r.waqf.toUpperCase().includes(q)) return false;
      return true;
    });
    // المعلّق الأقدم أولاً، والمنفّذ الأحدث أولاً
    const key = (r) => {
      const d = DistributorSheet.parseDate(r.assignDate) || DistributorSheet.parseDate(r.orderDate);
      return d ? d.getTime() : 0;
    };
    filtered.sort(st === "تم التنفيذ" ? (a, b) => key(b) - key(a) : (a, b) => key(a) - key(b));
    shown = 0;
    body.innerHTML = "";
    renderMore();
  }

  function renderMore() {
    const next = filtered.slice(shown, shown + PAGE_SIZE);
    body.insertAdjacentHTML("beforeend", next.map(rowHtml).join(""));
    shown += next.length;
    emptyMsg.style.display = filtered.length ? "none" : "block";
    moreWrap.style.display = shown < filtered.length ? "block" : "none";
  }

  async function refresh(force) {
    errorMsg.style.display = "none";
    loadingMsg.style.display = "flex";
    try {
      const c = await DistributorSheet.load(force);
      allRows = c.rows;
      updatedAt.textContent = "آخر تحديث: " + new Date(c.fetchedAt).toLocaleTimeString("ar-SA", { hour: "2-digit", minute: "2-digit" });
      windowNote.textContent = `يعرض آخر ${DistributorSheet.WINDOW_ROWS.toLocaleString("ar-SA")} صف من الملف. يتحدث تلقائياً كل 3 دقائق.`;
      renderStats();
      applyFilters();
    } catch (err) {
      errorMsg.textContent = "تعذر قراءة ملف الموزع. تأكد أن الملف مشارك بالرابط (عرض) وحاول مرة ثانية.";
      errorMsg.style.display = "block";
    } finally {
      loadingMsg.style.display = "none";
    }
  }

  if (!(await DistributorSheet.ready())) {
    loadingMsg.style.display = "none";
    noSheetMsg.style.display = "block";
    return;
  }

  searchInput.addEventListener("input", applyFilters);
  statusFilter.addEventListener("change", applyFilters);
  sourceFilter.addEventListener("change", applyFilters);
  document.getElementById("more-btn").addEventListener("click", renderMore);
  document.getElementById("refresh-btn").addEventListener("click", () => refresh(true));

  await refresh(false);
  setInterval(() => {
    if (!document.hidden) refresh(true);
  }, REFRESH_MS);
})();
