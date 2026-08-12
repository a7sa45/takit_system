(async function () {
  const employee = await requireAuth();
  if (!employee) return;
  renderHeader(employee, null);

  const params = new URLSearchParams(window.location.search);
  const ticketId = params.get("id");
  const loadingMsg = document.getElementById("loading-msg");
  const notFoundMsg = document.getElementById("not-found-msg");
  const content = document.getElementById("ticket-content");

  if (!ticketId) {
    loadingMsg.style.display = "none";
    notFoundMsg.style.display = "block";
    return;
  }

  let employeesById = {};

  async function loadEmployeeMap() {
    const { data } = await supabaseClient.from("employees").select("id,name");
    employeesById = Object.fromEntries((data || []).map((e) => [e.id, e.name]));
  }

  function employeeName(id) {
    return employeesById[id] || "-";
  }

  async function loadTicket() {
    const { data: ticket, error } = await supabaseClient
      .from("tickets")
      .select("*")
      .eq("id", ticketId)
      .single();

    if (error || !ticket) {
      loadingMsg.style.display = "none";
      notFoundMsg.style.display = "block";
      return null;
    }
    return ticket;
  }

  async function loadHistory() {
    const { data } = await supabaseClient
      .from("ticket_updates")
      .select("*")
      .eq("ticket_id", ticketId)
      .order("created_at", { ascending: false });
    return data || [];
  }

  function renderTicket(ticket) {
    document.getElementById("ticket-title").textContent = `تكت #${formatTicketNumber(ticket.ticket_number)}`;
    document.getElementById("m-status").innerHTML = `<span class="badge ${statusBadgeClass(ticket.status)}">${ticket.status}</span>`;
    document.getElementById("m-order").textContent = ticket.order_number;
    document.getElementById("m-platform").textContent = ticket.platform;
    document.getElementById("m-customer").textContent = ticket.customer_name;
    document.getElementById("m-channel").textContent = ticket.contact_channel;
    document.getElementById("m-type").textContent = requestTypeLabel(ticket);
    document.getElementById("m-createdby").textContent = employeeName(ticket.created_by);
    document.getElementById("m-createdat").textContent = formatDateTime(ticket.created_at);
    document.getElementById("m-updatedat").textContent = formatDateTime(ticket.last_updated_at);
    document.getElementById("m-details").textContent = ticket.request_details || "-";
  }

  function renderTimeline(history) {
    const list = document.getElementById("timeline-list");
    if (history.length === 0) {
      list.innerHTML = `<li>لا يوجد تحديثات بعد.</li>`;
      return;
    }
    list.innerHTML = history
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

  await loadEmployeeMap();
  const ticket = await loadTicket();
  if (!ticket) return;
  const history = await loadHistory();

  loadingMsg.style.display = "none";
  content.style.display = "block";
  renderTicket(ticket);
  renderTimeline(history);

  let currentStatus = ticket.status;

  document.getElementById("update-form").addEventListener("submit", async (e) => {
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
      ticket_id: ticketId,
      employee_id: employee.id,
      note: note || null,
      old_status: currentStatus,
      new_status: newStatus,
    });

    if (error) {
      errorEl.textContent = "تعذر إضافة التحديث، حاول مرة أخرى.";
      submitBtn.disabled = false;
      submitBtn.textContent = "إضافة التحديث";
      return;
    }

    window.location.reload();
  });
})();
