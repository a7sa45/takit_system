(async function () {
  const employee = await requireAuth();
  if (!employee) return;
  renderHeader(employee, "dashboard");

  const tbody = document.getElementById("tickets-body");
  const loadingMsg = document.getElementById("loading-msg");
  const emptyMsg = document.getElementById("empty-msg");
  const statsRow = document.getElementById("stats-row");

  let slaHours = DEFAULT_SLA_HOURS;
  try {
    const { data } = await supabaseClient.from("config").select("sla_hours").eq("id", 1).single();
    if (data?.sla_hours) slaHours = data.sla_hours;
  } catch (_) {
    // نستخدم القيمة الافتراضية لو تعذر الجلب
  }

  const { data: tickets, error } = await supabaseClient
    .from("tickets")
    .select("*")
    .neq("status", "مغلق")
    .order("created_at", { ascending: true });

  loadingMsg.style.display = "none";

  if (error) {
    tbody.innerHTML = "";
    emptyMsg.style.display = "block";
    emptyMsg.textContent = "حدث خطأ أثناء تحميل التذاكر.";
    return;
  }

  if (!tickets || tickets.length === 0) {
    emptyMsg.style.display = "block";
    statsRow.innerHTML = "";
    return;
  }

  const openCount = tickets.filter((t) => t.status === "مفتوح").length;
  const progressCount = tickets.filter((t) => t.status === "قيد العمل").length;
  const overdueCount = tickets.filter((t) => slaBadgeClass(t.created_at, slaHours) === "danger").length;

  statsRow.innerHTML = `
    <div class="stat-box"><div class="num">${tickets.length}</div><div class="lbl">إجمالي المفتوحة</div></div>
    <div class="stat-box"><div class="num">${openCount}</div><div class="lbl">مفتوح</div></div>
    <div class="stat-box"><div class="num">${progressCount}</div><div class="lbl">قيد العمل</div></div>
    <div class="stat-box danger"><div class="num">${overdueCount}</div><div class="lbl">متأخر</div></div>
  `;

  tbody.innerHTML = tickets
    .map((t) => {
      const sla = slaBadgeClass(t.created_at, slaHours);
      const slaLabel = slaBadgeLabel(t.created_at, slaHours);
      return `
        <tr data-id="${t.id}">
          <td>#${formatTicketNumber(t.ticket_number)}</td>
          <td>${escapeHtml(t.order_number)}</td>
          <td>${escapeHtml(t.platform)}</td>
          <td>${escapeHtml(t.customer_name)}</td>
          <td>${escapeHtml(requestTypeLabel(t))}</td>
          <td><span class="badge ${statusBadgeClass(t.status)}">${t.status}</span></td>
          <td><span class="badge ${sla}">${formatAge(t.created_at)} - ${slaLabel}</span></td>
          <td><a href="ticket.html?id=${t.id}">فتح ›</a></td>
        </tr>
      `;
    })
    .join("");

  tbody.querySelectorAll("tr").forEach((row) => {
    row.addEventListener("click", () => {
      window.location.href = `ticket.html?id=${row.dataset.id}`;
    });
  });
})();
