(async function () {
  const employee = await requireAuth();
  if (!employee) return;
  renderHeader(employee, "dashboard");

  const PAGE_SIZE = 50;

  // ===== عناصر عامة =====
  const tbody = document.getElementById("tickets-body");
  const tableHead = document.getElementById("table-head");
  const loadingMsg = document.getElementById("loading-msg");
  const emptyMsg = document.getElementById("empty-msg");
  const statsRow = document.getElementById("stats-row");
  const listTitle = document.getElementById("list-title");
  const searchInput = document.getElementById("search-input");
  const clearSearchBtn = document.getElementById("clear-search-btn");
  const loadMoreWrap = document.getElementById("load-more-wrap");
  const loadMoreBtn = document.getElementById("load-more-btn");
  const onlyMineToggle = document.getElementById("only-mine-toggle");
  const statusTabs = document.getElementById("status-tabs");

  let slaHours = DEFAULT_SLA_HOURS;
  let employeesById = {};
  let searchMode = false;
  let searchDebounce = null;
  let currentTab = "open"; // "open" | "closed"
  let onlyMine = false;
  let offset = 0;
  let exhausted = false;

  function employeeName(id) {
    return employeesById[id] || "-";
  }

  async function loadInitialData() {
    const [{ data: cfg }, { data: emps }] = await Promise.all([
      supabaseClient.from("config").select("sla_hours").eq("id", 1).single(),
      supabaseClient.from("employees").select("id,name"),
    ]);
    if (cfg?.sla_hours) slaHours = cfg.sla_hours;
    employeesById = Object.fromEntries((emps || []).map((e) => [e.id, e.name]));
  }

  // ===== إحصائيات =====
  function statBox(num, label, danger) {
    return `
      <div class="col-6 col-md-3">
        <div class="card shadow-sm h-100">
          <div class="card-body text-center py-3">
            <div class="fs-4 fw-bold ${danger ? "text-danger" : ""}">${num}</div>
            <div class="text-muted small">${label}</div>
          </div>
        </div>
      </div>
    `;
  }

  async function loadStats() {
    if (searchMode || currentTab !== "open") {
      statsRow.innerHTML = "";
      return;
    }
    const cutoffIso = new Date(Date.now() - slaHours * 60 * 60 * 1000).toISOString();
    let totalQ = supabaseClient.from("tickets").select("id", { count: "exact", head: true }).neq("status", "مغلق");
    let openQ = supabaseClient.from("tickets").select("id", { count: "exact", head: true }).eq("status", "مفتوح");
    let progressQ = supabaseClient.from("tickets").select("id", { count: "exact", head: true }).eq("status", "قيد العمل");
    let overdueQ = supabaseClient
      .from("tickets")
      .select("id", { count: "exact", head: true })
      .neq("status", "مغلق")
      .lt("created_at", cutoffIso);

    if (onlyMine) {
      totalQ = totalQ.eq("created_by", employee.id);
      openQ = openQ.eq("created_by", employee.id);
      progressQ = progressQ.eq("created_by", employee.id);
      overdueQ = overdueQ.eq("created_by", employee.id);
    }

    const [totalRes, openRes, progressRes, overdueRes] = await Promise.all([totalQ, openQ, progressQ, overdueQ]);

    statsRow.innerHTML =
      statBox(totalRes.count ?? 0, "إجمالي المفتوحة") +
      statBox(openRes.count ?? 0, "مفتوح") +
      statBox(progressRes.count ?? 0, "قيد العمل") +
      statBox(overdueRes.count ?? 0, "متأخر", true);
  }

  // ===== رأس الجدول (يتغيّر حسب التبويب/البحث) =====
  function renderTableHead() {
    if (searchMode) {
      tableHead.innerHTML = `<tr><th>رقم التكت</th><th>رقم الطلب</th><th>المنصة</th><th>العميل</th><th>نوع الطلب</th><th>الحالة</th><th>تاريخ الفتح</th><th>الموزع</th></tr>`;
    } else if (currentTab === "closed") {
      tableHead.innerHTML = `<tr><th>رقم التكت</th><th>رقم الطلب</th><th>العميل</th><th>نوع الطلب</th><th>تاريخ الإغلاق</th><th>سبب الإغلاق</th></tr>`;
    } else {
      tableHead.innerHTML = `<tr><th>رقم التكت</th><th>رقم الطلب</th><th>المنصة</th><th>العميل</th><th>نوع الطلب</th><th>الحالة</th><th>مضى عليها</th><th>الموزع</th></tr>`;
    }
  }

  // ===== صفوف الجدول =====
  function ticketRowHtml(t) {
    if (!searchMode && currentTab === "closed") {
      return `
        <tr data-id="${t.id}">
          <td><span class="dot closed"></span>#${formatTicketNumber(t.ticket_number)}</td>
          <td>${escapeHtml(t.order_number)}</td>
          <td>${escapeHtml(t.customer_name)}</td>
          <td>${escapeHtml(requestTypeLabel(t))}</td>
          <td>${formatDateTime(t.closed_at)}</td>
          <td>${escapeHtml(truncate(t.close_reason, 70))}</td>
        </tr>
      `;
    }

    const dotClass = searchMode ? statusDotClass(t.status) : slaBadgeClass(t.created_at, slaHours);
    const ageCell = searchMode
      ? `<span class="badge ${statusBadgeClass(t.status)}">${formatDateTime(t.created_at)}</span>`
      : `<span class="badge ${slaBootstrapBadgeClass(t.created_at, slaHours)}">${formatAge(t.created_at)} - ${slaBadgeLabel(t.created_at, slaHours)}</span>`;
    return `
      <tr data-id="${t.id}">
        <td><span class="dot ${dotClass}"></span>#${formatTicketNumber(t.ticket_number)}</td>
        <td>${escapeHtml(t.order_number)}</td>
        <td>${escapeHtml(t.platform)}</td>
        <td>${escapeHtml(t.customer_name)}</td>
        <td>${escapeHtml(requestTypeLabel(t))}</td>
        <td><span class="badge ${statusBadgeClass(t.status)}">${t.status}</span></td>
        <td>${ageCell}</td>
        <td class="dist-cell" data-order="${escapeHtml(t.order_number)}"><span class="text-muted">…</span></td>
      </tr>
    `;
  }

  // يعبّي عمود "الموزع" من ملف الموزع (قراءة فقط) بعد ما تظهر القائمة
  async function fillDistributorCells() {
    if (!searchMode && currentTab === "closed") return;
    const cells = [...tbody.querySelectorAll(".dist-cell:not([data-done])")];
    if (!cells.length) return;
    const setAll = (html) =>
      cells.forEach((c) => {
        c.innerHTML = html;
        c.dataset.done = "1";
      });
    try {
      if (!(await DistributorSheet.ready())) return setAll("-");
      await DistributorSheet.load();
      cells.forEach((c) => {
        const r = DistributorSheet.lookupCached(c.dataset.order);
        c.innerHTML = r ? DistributorSheet.statusBadge(r.status) : '<span class="text-muted">-</span>';
        c.dataset.done = "1";
      });
    } catch (_) {
      setAll('<span class="text-muted">-</span>');
    }
  }

  function showEmptyIfNeeded(hasAnyRows) {
    emptyMsg.style.display = hasAnyRows ? "none" : "block";
    if (searchMode) emptyMsg.textContent = "لا توجد نتائج مطابقة.";
    else if (currentTab === "closed") emptyMsg.textContent = "لا توجد تذاكر مغلقة.";
    else emptyMsg.textContent = "لا توجد تذاكر مفتوحة حالياً";
  }

  tbody.addEventListener("click", (e) => {
    const row = e.target.closest("tr[data-id]");
    if (row) openTicketDetail(row.dataset.id);
  });

  async function loadTicketsList({ reset = true } = {}) {
    searchMode = false;
    listTitle.textContent = currentTab === "closed" ? "التذاكر المغلقة" : "التذاكر المفتوحة";
    renderTableHead();

    if (reset) {
      offset = 0;
      exhausted = false;
      tbody.innerHTML = "";
    }

    loadingMsg.style.display = "flex";
    let q = supabaseClient.from("tickets").select("*");
    q = currentTab === "closed" ? q.eq("status", "مغلق") : q.neq("status", "مغلق");
    if (onlyMine) q = q.eq("created_by", employee.id);
    q =
      currentTab === "closed"
        ? q.order("closed_at", { ascending: false })
        : q.order("created_at", { ascending: true });
    q = q.range(offset, offset + PAGE_SIZE - 1);

    const { data: tickets, error } = await q;
    loadingMsg.style.display = "none";

    if (error) {
      showEmptyIfNeeded(false);
      emptyMsg.textContent = "حدث خطأ أثناء تحميل التذاكر.";
      loadMoreWrap.style.display = "none";
      return;
    }

    if (tickets.length < PAGE_SIZE) exhausted = true;
    offset += tickets.length;

    if (reset) {
      tbody.innerHTML = tickets.map(ticketRowHtml).join("");
    } else {
      tbody.insertAdjacentHTML("beforeend", tickets.map(ticketRowHtml).join(""));
    }

    showEmptyIfNeeded(tbody.children.length > 0);
    loadMoreWrap.style.display = exhausted ? "none" : "block";
    fillDistributorCells();
  }

  loadMoreBtn.addEventListener("click", () => loadTicketsList({ reset: false }));

  statusTabs.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-status]");
    if (!btn || btn.classList.contains("active")) return;
    statusTabs.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentTab = btn.dataset.status;
    searchInput.value = "";
    clearSearchBtn.style.display = "none";
    loadTicketsList();
    loadStats();
  });

  onlyMineToggle.addEventListener("change", () => {
    onlyMine = onlyMineToggle.checked;
    if (searchMode) runSearch(searchInput.value.trim());
    else {
      loadTicketsList();
      loadStats();
    }
  });

  async function runSearch(rawQuery) {
    searchMode = true;
    listTitle.textContent = "نتائج البحث";
    renderTableHead();
    loadMoreWrap.style.display = "none";
    await loadStats();

    const q = rawQuery.replace(/[,()]/g, "");
    const filters = [`order_number.ilike.%${q}%`, `customer_name.ilike.%${q}%`];
    if (/^\d+$/.test(q)) {
      filters.push(`ticket_number.eq.${parseInt(q, 10)}`);
    }

    loadingMsg.style.display = "flex";
    let sq = supabaseClient.from("tickets").select("*").or(filters.join(","));
    if (onlyMine) sq = sq.eq("created_by", employee.id);
    sq = sq.order("created_at", { ascending: false }).limit(50);

    const { data: tickets, error } = await sq;
    loadingMsg.style.display = "none";

    if (error) {
      tbody.innerHTML = "";
      showEmptyIfNeeded(false);
      emptyMsg.textContent = "حدث خطأ أثناء البحث.";
      return;
    }

    tbody.innerHTML = tickets.map(ticketRowHtml).join("");
    showEmptyIfNeeded(tickets.length > 0);
    fillDistributorCells();
  }

  searchInput.addEventListener("input", () => {
    clearTimeout(searchDebounce);
    const q = searchInput.value.trim();
    clearSearchBtn.style.display = q ? "inline-block" : "none";
    searchDebounce = setTimeout(() => {
      if (q) runSearch(q);
      else {
        loadTicketsList();
        loadStats();
      }
    }, 300);
  });

  clearSearchBtn.addEventListener("click", () => {
    searchInput.value = "";
    clearSearchBtn.style.display = "none";
    loadTicketsList();
    loadStats();
  });

  // ===== لوحة: تكت جديد =====
  const newTicketPanel = new bootstrap.Offcanvas(document.getElementById("new-ticket-panel"));
  const newTicketForm = document.getElementById("new-ticket-form");
  const ntRequestType = document.getElementById("nt-request-type");
  const ntOtherField = document.getElementById("nt-other-type-field");
  const ntOtherInput = document.getElementById("nt-request-type-other");

  document.getElementById("new-ticket-btn").addEventListener("click", () => {
    newTicketForm.reset();
    ntOtherField.style.display = "none";
    document.getElementById("nt-error").textContent = "";
    newTicketPanel.show();
  });

  ntRequestType.addEventListener("change", () => {
    const isOther = ntRequestType.value === "أخرى";
    ntOtherField.style.display = isOther ? "block" : "none";
    ntOtherInput.required = isOther;
  });

  async function refreshListAndStats() {
    if (searchMode) await runSearch(searchInput.value.trim());
    else await Promise.all([loadTicketsList(), loadStats()]);
  }

  newTicketForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errorEl = document.getElementById("nt-error");
    const submitBtn = document.getElementById("nt-submit-btn");
    errorEl.textContent = "";

    const payload = {
      order_number: document.getElementById("nt-order-number").value.trim(),
      platform: document.getElementById("nt-platform").value,
      customer_name: document.getElementById("nt-customer-name").value.trim(),
      contact_channel: document.getElementById("nt-contact-channel").value,
      request_type: ntRequestType.value,
      request_type_other: ntRequestType.value === "أخرى" ? ntOtherInput.value.trim() : null,
      request_details: document.getElementById("nt-request-details").value.trim() || null,
      created_by: employee.id,
    };

    submitBtn.disabled = true;
    submitBtn.textContent = "جاري الحفظ...";

    const { data, error } = await supabaseClient.from("tickets").insert(payload).select("id").single();

    submitBtn.disabled = false;
    submitBtn.textContent = "فتح التكت";

    if (error) {
      errorEl.textContent = "تعذر حفظ التكت، حاول مرة أخرى.";
      return;
    }

    newTicketPanel.hide();
    searchInput.value = "";
    clearSearchBtn.style.display = "none";
    currentTab = "open";
    statusTabs.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b.dataset.status === "open"));
    await Promise.all([loadTicketsList(), loadStats()]);
    openTicketDetail(data.id);
  });

  // ===== لوحة: تفاصيل التكت =====
  const ticketDetailPanel = new bootstrap.Offcanvas(document.getElementById("ticket-detail-panel"));
  const updateForm = document.getElementById("update-form");
  const updateStatusSelect = document.getElementById("update-status");
  const updateNoteField = document.getElementById("update-note");
  const updateNoteLabel = document.getElementById("update-note-label");
  const viewMode = document.getElementById("td-view-mode");
  const editMode = document.getElementById("td-edit-mode");
  const ownerActions = document.getElementById("td-owner-actions");
  let currentTicket = null;

  updateStatusSelect.addEventListener("change", () => {
    if (updateStatusSelect.value === "مغلق") {
      updateNoteField.required = true;
      updateNoteField.placeholder = "اشرح وش صار بالضبط ووش تم عمله لحل الطلب...";
      updateNoteLabel.textContent = "سبب الإغلاق (مطلوب)";
    } else {
      updateNoteField.required = false;
      updateNoteField.placeholder = "وين وصل تنفيذ الطلب...";
      updateNoteLabel.textContent = "ملاحظة";
    }
  });

  let distributorReq = 0;
  let currentHistory = [];
  const DIST_NOTE_PREFIX = "[ملف الموزع]";

  // آخر حالة موزع مسجّلة بسجل التكت (السجل مرتب من الأحدث للأقدم)
  function lastRecordedDistributorStatus() {
    for (const h of currentHistory) {
      if (h.note && h.note.startsWith(DIST_NOTE_PREFIX)) {
        const m = h.note.match(/الحالة:\s*(.+?)(?:\s*\(|$)/);
        const arrow = h.note.match(/←\s*(.+?)(?:\s*\(|$)/);
        return ((arrow && arrow[1]) || (m && m[1]) || "").trim();
      }
    }
    return null;
  }

  // يسجّل في سجل التكت أول حالة للموزع، وأي تغيّر بعدها (فقط للتذاكر المفتوحة)
  async function logDistributorStatus(ticket, row, reqId) {
    if (ticket.status === "مغلق" || !row.status) return;
    const last = lastRecordedDistributorStatus();
    if (last === row.status) return;
    const note = last
      ? `${DIST_NOTE_PREFIX} تغيّرت حالة الطلب عند الموزع: ${last} ← ${row.status}`
      : `${DIST_NOTE_PREFIX} الحالة: ${row.status}`;
    if (reqId !== distributorReq) return;
    const { data, error } = await supabaseClient
      .from("ticket_updates")
      .insert({ ticket_id: ticket.id, employee_id: employee.id, note })
      .select()
      .single();
    if (error || !data || reqId !== distributorReq) return;
    currentHistory = [data, ...currentHistory];
    renderTimeline();
    document.getElementById("td-updatedat").textContent = formatDateTime(data.created_at);
  }

  // حالة الطلب عند الموزع (قراءة من الملف، بدون أي تعديل عليه)
  async function showDistributorStatus(ticket) {
    const wrap = document.getElementById("td-distributor-wrap");
    const box = document.getElementById("td-distributor");
    const link = document.getElementById("td-distributor-link");
    const reqId = ++distributorReq;
    try {
      if (!(await DistributorSheet.ready())) {
        wrap.style.display = "none";
        return;
      }
      wrap.style.display = "block";
      link.href = DistributorSheet.sheetUrl();
      box.innerHTML = '<span class="text-muted">جاري الفحص...</span>';
      const r = await DistributorSheet.lookup(ticket.order_number);
      if (reqId !== distributorReq) return; // فتح الموظف تكت ثاني بالأثناء
      if (!r) {
        box.innerHTML = '<span class="text-muted">هذا الطلب غير موجود في ملف الموزع.</span>';
        return;
      }
      const d = r.assignDate && /^\d{4}-\d{2}-\d{2}/.test(r.assignDate) ? r.assignDate.slice(0, 10) : r.assignDate || "-";
      box.innerHTML = `
        <div>${DistributorSheet.statusBadge(r.status)}
          <span class="text-muted ms-2">تاريخ الإسناد: ${escapeHtml(d)} · عدد المصاحف: ${escapeHtml(r.qty || "-")}</span></div>
        ${r.notes ? `<div class="mt-1">ملاحظات الموزع: ${escapeHtml(r.notes)}</div>` : ""}`;
      await logDistributorStatus(ticket, r, reqId);
    } catch (_) {
      if (reqId === distributorReq) box.innerHTML = '<span class="text-muted">تعذر قراءة ملف الموزع.</span>';
    }
  }

  async function openTicketDetail(ticketId) {
    document.getElementById("update-error").textContent = "";
    updateForm.reset();
    updateStatusSelect.dispatchEvent(new Event("change"));
    viewMode.style.display = "block";
    editMode.style.display = "none";
    ticketDetailPanel.show();

    const [{ data: ticket, error: tErr }, { data: history }] = await Promise.all([
      supabaseClient.from("tickets").select("*").eq("id", ticketId).single(),
      supabaseClient
        .from("ticket_updates")
        .select("*")
        .eq("ticket_id", ticketId)
        .order("created_at", { ascending: false }),
    ]);

    if (tErr || !ticket) {
      ticketDetailPanel.hide();
      return;
    }

    currentTicket = ticket;
    const isOwner = ticket.created_by === employee.id;
    ownerActions.classList.toggle("d-flex", isOwner);
    ownerActions.classList.toggle("d-none", !isOwner);

    document.getElementById("td-title").textContent = `تكت #${formatTicketNumber(ticket.ticket_number)}`;

    const statusBadgeEl = document.getElementById("td-status-badge");
    statusBadgeEl.className = `badge ${statusBadgeClass(ticket.status)}`;
    statusBadgeEl.textContent = ticket.status;

    const slaBadgeEl = document.getElementById("td-sla-badge");
    if (ticket.status === "مغلق") {
      slaBadgeEl.style.display = "none";
    } else {
      slaBadgeEl.style.display = "inline-block";
      slaBadgeEl.className = `badge ${slaBootstrapBadgeClass(ticket.created_at, slaHours)}`;
      slaBadgeEl.textContent = slaBadgeLabel(ticket.created_at, slaHours);
    }

    document.getElementById("td-age-hint").textContent = `فتحت قبل ${formatAge(ticket.created_at)} · ${formatDateTime(ticket.created_at)}`;
    document.getElementById("td-order").textContent = ticket.order_number;
    document.getElementById("td-platform").textContent = ticket.platform;
    document.getElementById("td-customer").textContent = ticket.customer_name;
    document.getElementById("td-channel").textContent = ticket.contact_channel;
    document.getElementById("td-type").textContent = requestTypeLabel(ticket);
    document.getElementById("td-createdby").textContent = employeeName(ticket.created_by);
    document.getElementById("td-createdat").textContent = formatDateTime(ticket.created_at);
    document.getElementById("td-updatedat").textContent = formatDateTime(ticket.last_updated_at);
    document.getElementById("td-details").textContent = ticket.request_details || "-";

    const closeReasonWrap = document.getElementById("td-close-reason-wrap");
    if (ticket.status === "مغلق" && ticket.close_reason) {
      closeReasonWrap.style.display = "block";
      document.getElementById("td-close-reason").textContent = ticket.close_reason;
    } else {
      closeReasonWrap.style.display = "none";
    }

    const copyBtn = document.getElementById("td-order-copy");
    copyBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(ticket.order_number);
        copyBtn.title = "تم النسخ ✓";
        setTimeout(() => (copyBtn.title = "نسخ رقم الطلب"), 1500);
      } catch (_) {
        // تجاهل لو المتصفح رفض صلاحية النسخ
      }
    };

    document.getElementById("td-whatsapp-btn").onclick = () => {
      const link = `${window.location.origin}/dashboard.html?ticket=${ticket.id}`;
      const lines = [
        `🎫 تكت #${formatTicketNumber(ticket.ticket_number)}`,
        `رقم الطلب: ${ticket.order_number} (${ticket.platform})`,
        `العميل: ${ticket.customer_name}`,
        `نوع الطلب: ${requestTypeLabel(ticket)}`,
        `الرابط: ${link}`,
      ];
      window.open(`https://wa.me/?text=${encodeURIComponent(lines.join("\n"))}`, "_blank");
    };

    currentHistory = history || [];
    renderTimeline();
    showDistributorStatus(ticket);
  }

  function renderTimeline() {
    const list = document.getElementById("td-timeline");
    const hist = currentHistory;
    if (hist.length === 0) {
      list.innerHTML = `<li class="list-group-item text-muted small">لا يوجد تحديثات بعد.</li>`;
      return;
    }
    list.innerHTML = hist
      .map((h) => {
        const statusLine = h.new_status
          ? `<div class="mt-1">تغيير الحالة: <span class="badge ${statusBadgeClass(h.new_status)}">${h.new_status}</span></div>`
          : "";
        const isDist = h.note && h.note.startsWith(DIST_NOTE_PREFIX);
        return `
          <li class="list-group-item ${isDist ? "bg-info-subtle" : ""}">
            <div class="d-flex justify-content-between small text-muted">
              <span class="fw-bold text-dark">${isDist ? "ملف الموزع (سُجّل عند فتح " + escapeHtml(employeeName(h.employee_id)) + " للتكت)" : employeeName(h.employee_id)}</span>
              <span>${formatDateTime(h.created_at)}</span>
            </div>
            ${h.note ? `<div class="mt-1">${escapeHtml(h.note)}</div>` : ""}
            ${statusLine}
          </li>
        `;
      })
      .join("");
  }

  updateForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errorEl = document.getElementById("update-error");
    const submitBtn = document.getElementById("update-submit-btn");
    errorEl.textContent = "";

    const note = updateNoteField.value.trim();
    const newStatus = updateStatusSelect.value || null;

    if (newStatus === "مغلق" && !note) {
      errorEl.textContent = "لازم تكتب سبب الإغلاق قبل إغلاق التكت.";
      return;
    }
    if (!note && !newStatus) {
      errorEl.textContent = "أدخل ملاحظة أو غيّر الحالة على الأقل.";
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "جاري الحفظ...";

    const { error } = await supabaseClient.from("ticket_updates").insert({
      ticket_id: currentTicket.id,
      employee_id: employee.id,
      note: note || null,
      old_status: currentTicket.status,
      new_status: newStatus,
    });

    submitBtn.disabled = false;
    submitBtn.textContent = "إضافة التحديث";

    if (error) {
      errorEl.textContent = "تعذر إضافة التحديث، حاول مرة أخرى.";
      return;
    }

    await openTicketDetail(currentTicket.id);
    await refreshListAndStats();
  });

  // ===== تعديل التكت (منشئه فقط) =====
  const editForm = document.getElementById("edit-ticket-form");
  const etRequestType = document.getElementById("et-request-type");
  const etOtherField = document.getElementById("et-other-type-field");
  const etOtherInput = document.getElementById("et-request-type-other");

  etRequestType.addEventListener("change", () => {
    const isOther = etRequestType.value === "أخرى";
    etOtherField.style.display = isOther ? "block" : "none";
  });

  document.getElementById("td-edit-btn").addEventListener("click", () => {
    if (!currentTicket) return;
    document.getElementById("et-order-number").value = currentTicket.order_number;
    document.getElementById("et-platform").value = currentTicket.platform;
    document.getElementById("et-customer-name").value = currentTicket.customer_name;
    document.getElementById("et-contact-channel").value = currentTicket.contact_channel;
    etRequestType.value = currentTicket.request_type;
    etOtherInput.value = currentTicket.request_type_other || "";
    etOtherField.style.display = currentTicket.request_type === "أخرى" ? "block" : "none";
    document.getElementById("et-request-details").value = currentTicket.request_details || "";
    document.getElementById("et-error").textContent = "";

    viewMode.style.display = "none";
    editMode.style.display = "block";
  });

  document.getElementById("et-cancel-btn").addEventListener("click", () => {
    editMode.style.display = "none";
    viewMode.style.display = "block";
  });

  editForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errorEl = document.getElementById("et-error");
    const submitBtn = document.getElementById("et-submit-btn");
    errorEl.textContent = "";

    const payload = {
      order_number: document.getElementById("et-order-number").value.trim(),
      platform: document.getElementById("et-platform").value,
      customer_name: document.getElementById("et-customer-name").value.trim(),
      contact_channel: document.getElementById("et-contact-channel").value,
      request_type: etRequestType.value,
      request_type_other: etRequestType.value === "أخرى" ? etOtherInput.value.trim() : null,
      request_details: document.getElementById("et-request-details").value.trim() || null,
    };

    submitBtn.disabled = true;
    submitBtn.textContent = "جاري الحفظ...";

    const { error: updateErr } = await supabaseClient.from("tickets").update(payload).eq("id", currentTicket.id);

    if (updateErr) {
      errorEl.textContent = "تعذر حفظ التعديلات، حاول مرة أخرى.";
      submitBtn.disabled = false;
      submitBtn.textContent = "حفظ التعديلات";
      return;
    }

    await supabaseClient.from("ticket_updates").insert({
      ticket_id: currentTicket.id,
      employee_id: employee.id,
      note: "تم تعديل بيانات التكت",
      old_status: null,
      new_status: null,
    });

    submitBtn.disabled = false;
    submitBtn.textContent = "حفظ التعديلات";

    editMode.style.display = "none";
    viewMode.style.display = "block";
    await openTicketDetail(currentTicket.id);
    await refreshListAndStats();
  });

  document.getElementById("td-delete-btn").addEventListener("click", async () => {
    if (!currentTicket) return;
    const confirmed = window.confirm(
      `متأكد إنك تبي تحذف التكت #${formatTicketNumber(currentTicket.ticket_number)}؟ هذا الإجراء لا يمكن التراجع عنه ويحذف كل سجل تحديثاته.`
    );
    if (!confirmed) return;

    const { error } = await supabaseClient.from("tickets").delete().eq("id", currentTicket.id);
    if (error) {
      alert("تعذر حذف التكت، حاول مرة أخرى.");
      return;
    }

    ticketDetailPanel.hide();
    await refreshListAndStats();
  });

  // ===== تشغيل =====
  await loadInitialData();
  renderTableHead();
  await Promise.all([loadTicketsList(), loadStats()]);

  // فتح تكت مباشرة لو وصل رابط فيه ?ticket=<id> (من زر مشاركة واتساب)
  const deepLinkTicketId = new URLSearchParams(window.location.search).get("ticket");
  if (deepLinkTicketId) openTicketDetail(deepLinkTicketId);
})();
