(async function () {
  const employee = await requireAuth();
  if (!employee) return;
  renderHeader(employee, "dashboard");

  const PAGE_SIZE = 50;

  // ===== عناصر عامة =====
  const tbody = document.getElementById("tickets-body");
  const loadingMsg = document.getElementById("loading-msg");
  const emptyMsg = document.getElementById("empty-msg");
  const statsRow = document.getElementById("stats-row");
  const listTitle = document.getElementById("list-title");
  const ageColHeader = document.getElementById("age-col-header");
  const searchInput = document.getElementById("search-input");
  const clearSearchBtn = document.getElementById("clear-search-btn");
  const loadMoreWrap = document.getElementById("load-more-wrap");
  const loadMoreBtn = document.getElementById("load-more-btn");

  let slaHours = DEFAULT_SLA_HOURS;
  let employeesById = {};
  let searchMode = false;
  let searchDebounce = null;
  let openOffset = 0;
  let openExhausted = false;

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

  // ===== إحصائيات (استعلامات عد خفيفة، مو مرتبطة بعدد التذاكر المحمّلة بالصفحة) =====
  async function loadStats() {
    if (searchMode) {
      statsRow.innerHTML = "";
      return;
    }
    const cutoffIso = new Date(Date.now() - slaHours * 60 * 60 * 1000).toISOString();
    const [totalRes, openRes, progressRes, overdueRes] = await Promise.all([
      supabaseClient.from("tickets").select("id", { count: "exact", head: true }).neq("status", "مغلق"),
      supabaseClient.from("tickets").select("id", { count: "exact", head: true }).eq("status", "مفتوح"),
      supabaseClient.from("tickets").select("id", { count: "exact", head: true }).eq("status", "قيد العمل"),
      supabaseClient
        .from("tickets")
        .select("id", { count: "exact", head: true })
        .neq("status", "مغلق")
        .lt("created_at", cutoffIso),
    ]);

    statsRow.innerHTML = `
      <div class="stat-box"><div class="num">${totalRes.count ?? 0}</div><div class="lbl">إجمالي المفتوحة</div></div>
      <div class="stat-box"><div class="num">${openRes.count ?? 0}</div><div class="lbl">مفتوح</div></div>
      <div class="stat-box"><div class="num">${progressRes.count ?? 0}</div><div class="lbl">قيد العمل</div></div>
      <div class="stat-box danger"><div class="num">${overdueRes.count ?? 0}</div><div class="lbl">متأخر</div></div>
    `;
  }

  // ===== قائمة التذاكر (مفتوحة مع صفحات، أو نتائج بحث) =====
  const STATUS_DOT = { "مفتوح": "ok", "قيد العمل": "warn", "مغلق": "closed" };

  function ticketRowHtml(t) {
    const dotClass = searchMode ? STATUS_DOT[t.status] || "ok" : slaBadgeClass(t.created_at, slaHours);
    const ageCell = searchMode
      ? `<span class="badge ${statusBadgeClass(t.status)}">${formatDateTime(t.created_at)}</span>`
      : `<span class="badge ${slaBadgeClass(t.created_at, slaHours)}">${formatAge(t.created_at)} - ${slaBadgeLabel(t.created_at, slaHours)}</span>`;
    return `
      <tr data-id="${t.id}">
        <td data-label="رقم التكت"><span class="dot ${dotClass}"></span>#${formatTicketNumber(t.ticket_number)}</td>
        <td data-label="رقم الطلب">${escapeHtml(t.order_number)}</td>
        <td data-label="المنصة">${escapeHtml(t.platform)}</td>
        <td data-label="العميل">${escapeHtml(t.customer_name)}</td>
        <td data-label="نوع الطلب">${escapeHtml(requestTypeLabel(t))}</td>
        <td data-label="الحالة"><span class="badge ${statusBadgeClass(t.status)}">${t.status}</span></td>
        <td data-label="${searchMode ? "تاريخ الفتح" : "مضى عليها"}">${ageCell}</td>
      </tr>
    `;
  }

  function showEmptyIfNeeded(hasAnyRows) {
    emptyMsg.style.display = hasAnyRows ? "none" : "block";
    emptyMsg.textContent = searchMode ? "لا توجد نتائج مطابقة." : "لا توجد تذاكر مفتوحة حالياً 🎉";
  }

  // تفويض حدث نقر واحد على الجدول بدل إعادة ربط كل صف (يبقى صحيح مع "تحميل المزيد")
  tbody.addEventListener("click", (e) => {
    const row = e.target.closest("tr[data-id]");
    if (row) openTicketDetail(row.dataset.id);
  });

  async function loadOpenTickets({ reset = true } = {}) {
    searchMode = false;
    listTitle.textContent = "التذاكر المفتوحة";
    ageColHeader.textContent = "مضى عليها";

    if (reset) {
      openOffset = 0;
      openExhausted = false;
      tbody.innerHTML = "";
    }

    loadingMsg.style.display = "flex";
    const { data: tickets, error } = await supabaseClient
      .from("tickets")
      .select("*")
      .neq("status", "مغلق")
      .order("created_at", { ascending: true })
      .range(openOffset, openOffset + PAGE_SIZE - 1);
    loadingMsg.style.display = "none";

    if (error) {
      showEmptyIfNeeded(false);
      emptyMsg.textContent = "حدث خطأ أثناء تحميل التذاكر.";
      loadMoreWrap.style.display = "none";
      return;
    }

    if (tickets.length < PAGE_SIZE) openExhausted = true;
    openOffset += tickets.length;

    if (reset) {
      tbody.innerHTML = tickets.map(ticketRowHtml).join("");
    } else {
      tbody.insertAdjacentHTML("beforeend", tickets.map(ticketRowHtml).join(""));
    }

    showEmptyIfNeeded(tbody.children.length > 0);
    loadMoreWrap.style.display = openExhausted ? "none" : "block";
  }

  loadMoreBtn.addEventListener("click", () => loadOpenTickets({ reset: false }));

  async function runSearch(rawQuery) {
    searchMode = true;
    listTitle.textContent = "نتائج البحث";
    ageColHeader.textContent = "تاريخ الفتح";
    loadMoreWrap.style.display = "none";
    await loadStats();

    const q = rawQuery.replace(/[,()]/g, "");
    const filters = [`order_number.ilike.%${q}%`, `customer_name.ilike.%${q}%`];
    if (/^\d+$/.test(q)) {
      filters.push(`ticket_number.eq.${parseInt(q, 10)}`);
    }

    loadingMsg.style.display = "flex";
    const { data: tickets, error } = await supabaseClient
      .from("tickets")
      .select("*")
      .or(filters.join(","))
      .order("created_at", { ascending: false })
      .limit(50);
    loadingMsg.style.display = "none";

    if (error) {
      tbody.innerHTML = "";
      showEmptyIfNeeded(false);
      emptyMsg.textContent = "حدث خطأ أثناء البحث.";
      return;
    }

    tbody.innerHTML = tickets.map(ticketRowHtml).join("");
    showEmptyIfNeeded(tickets.length > 0);
  }

  searchInput.addEventListener("input", () => {
    clearTimeout(searchDebounce);
    const q = searchInput.value.trim();
    clearSearchBtn.style.display = q ? "inline-block" : "none";
    searchDebounce = setTimeout(() => {
      if (q) runSearch(q);
      else {
        loadOpenTickets();
        loadStats();
      }
    }, 300);
  });

  clearSearchBtn.addEventListener("click", () => {
    searchInput.value = "";
    clearSearchBtn.style.display = "none";
    loadOpenTickets();
    loadStats();
  });

  // ===== نافذة: تكت جديد =====
  const newTicketModal = document.getElementById("new-ticket-modal");
  const newTicketForm = document.getElementById("new-ticket-form");
  const ntRequestType = document.getElementById("nt-request-type");
  const ntOtherField = document.getElementById("nt-other-type-field");
  const ntOtherInput = document.getElementById("nt-request-type-other");

  document.getElementById("new-ticket-btn").addEventListener("click", () => {
    newTicketForm.reset();
    ntOtherField.style.display = "none";
    document.getElementById("nt-error").textContent = "";
    openModal(newTicketModal);
  });

  ntRequestType.addEventListener("change", () => {
    const isOther = ntRequestType.value === "أخرى";
    ntOtherField.style.display = isOther ? "block" : "none";
    ntOtherInput.required = isOther;
  });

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

    closeModal(newTicketModal);
    searchInput.value = "";
    clearSearchBtn.style.display = "none";
    await Promise.all([loadOpenTickets(), loadStats()]);
    openTicketDetail(data.id);
  });

  // ===== نافذة: تفاصيل التكت =====
  const ticketDetailModal = document.getElementById("ticket-detail-modal");
  const updateForm = document.getElementById("update-form");
  let currentTicketId = null;
  let currentTicketStatus = null;

  async function openTicketDetail(ticketId) {
    currentTicketId = ticketId;
    document.getElementById("update-error").textContent = "";
    updateForm.reset();
    openModal(ticketDetailModal);

    const [{ data: ticket, error: tErr }, { data: history }] = await Promise.all([
      supabaseClient.from("tickets").select("*").eq("id", ticketId).single(),
      supabaseClient
        .from("ticket_updates")
        .select("*")
        .eq("ticket_id", ticketId)
        .order("created_at", { ascending: false }),
    ]);

    if (tErr || !ticket) {
      closeModal(ticketDetailModal);
      return;
    }

    currentTicketStatus = ticket.status;
    document.getElementById("td-title").textContent = `تكت #${formatTicketNumber(ticket.ticket_number)}`;

    const statusBadgeEl = document.getElementById("td-status-badge");
    statusBadgeEl.className = `badge ${statusBadgeClass(ticket.status)}`;
    statusBadgeEl.textContent = ticket.status;

    const slaBadgeEl = document.getElementById("td-sla-badge");
    if (ticket.status === "مغلق") {
      slaBadgeEl.style.display = "none";
    } else {
      slaBadgeEl.style.display = "inline-block";
      slaBadgeEl.className = `badge ${slaBadgeClass(ticket.created_at, slaHours)}`;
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

    const list = document.getElementById("td-timeline");
    const hist = history || [];
    if (hist.length === 0) {
      list.innerHTML = `<li>لا يوجد تحديثات بعد.</li>`;
    } else {
      list.innerHTML = hist
        .map((h) => {
          const statusLine = h.new_status
            ? `<div>تغيير الحالة: <span class="badge ${statusBadgeClass(h.new_status)}">${h.new_status}</span></div>`
            : "";
          return `
            <li>
              <div class="t-head">
                <span class="t-emp">${employeeName(h.employee_id)}</span>
                <span>${formatDateTime(h.created_at)}</span>
              </div>
              ${h.note ? `<div>${escapeHtml(h.note)}</div>` : ""}
              ${statusLine}
            </li>
          `;
        })
        .join("");
    }
  }

  updateForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errorEl = document.getElementById("update-error");
    const submitBtn = document.getElementById("update-submit-btn");
    errorEl.textContent = "";

    const note = document.getElementById("update-note").value.trim();
    const newStatus = document.getElementById("update-status").value || null;

    if (!note && !newStatus) {
      errorEl.textContent = "أدخل ملاحظة أو غيّر الحالة على الأقل.";
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "جاري الحفظ...";

    const { error } = await supabaseClient.from("ticket_updates").insert({
      ticket_id: currentTicketId,
      employee_id: employee.id,
      note: note || null,
      old_status: currentTicketStatus,
      new_status: newStatus,
    });

    submitBtn.disabled = false;
    submitBtn.textContent = "إضافة التحديث";

    if (error) {
      errorEl.textContent = "تعذر إضافة التحديث، حاول مرة أخرى.";
      return;
    }

    await openTicketDetail(currentTicketId);
    if (!searchMode) await Promise.all([loadOpenTickets(), loadStats()]);
  });

  // ===== أدوات النوافذ المنبثقة =====
  function openModal(modalEl) {
    modalEl.classList.add("open");
  }
  function closeModal(modalEl) {
    modalEl.classList.remove("open");
  }
  document.querySelectorAll("[data-close]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(document.getElementById(btn.dataset.close)));
  });
  document.querySelectorAll(".modal-overlay").forEach((overlay) => {
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) closeModal(overlay);
    });
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      document.querySelectorAll(".modal-overlay.open").forEach(closeModal);
    }
  });

  // ===== تشغيل =====
  await loadInitialData();
  await Promise.all([loadOpenTickets(), loadStats()]);
})();
