(async function () {
  const employee = await requireAuth();
  if (!employee) return;
  renderHeader(employee, "search");

  const form = document.getElementById("search-form");
  const input = document.getElementById("search-input");
  const tbody = document.getElementById("results-body");
  const emptyMsg = document.getElementById("results-empty");

  function renderResults(tickets) {
    if (!tickets || tickets.length === 0) {
      tbody.innerHTML = "";
      emptyMsg.style.display = "block";
      emptyMsg.textContent = "لا توجد نتائج مطابقة.";
      return;
    }
    emptyMsg.style.display = "none";
    tbody.innerHTML = tickets
      .map(
        (t) => `
          <tr data-id="${t.id}">
            <td>#${formatTicketNumber(t.ticket_number)}</td>
            <td>${escapeHtml(t.order_number)}</td>
            <td>${escapeHtml(t.platform)}</td>
            <td>${escapeHtml(t.customer_name)}</td>
            <td>${escapeHtml(requestTypeLabel(t))}</td>
            <td><span class="badge ${statusBadgeClass(t.status)}">${t.status}</span></td>
            <td>${formatDateTime(t.created_at)}</td>
            <td><a href="ticket.html?id=${t.id}">فتح ›</a></td>
          </tr>
        `
      )
      .join("");
    tbody.querySelectorAll("tr").forEach((row) => {
      row.addEventListener("click", () => {
        window.location.href = `ticket.html?id=${row.dataset.id}`;
      });
    });
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const raw = input.value.trim();
    if (!raw) return;

    // إزالة رموز قد تكسر صيغة فلتر PostgREST
    const q = raw.replace(/[,()]/g, "");
    const filters = [`order_number.ilike.%${q}%`, `customer_name.ilike.%${q}%`];

    if (/^\d+$/.test(q)) {
      filters.push(`ticket_number.eq.${parseInt(q, 10)}`);
    }

    const { data, error } = await supabaseClient
      .from("tickets")
      .select("*")
      .or(filters.join(","))
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      emptyMsg.style.display = "block";
      emptyMsg.textContent = "حدث خطأ أثناء البحث.";
      tbody.innerHTML = "";
      return;
    }

    renderResults(data);
  });
})();
