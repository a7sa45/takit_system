(async function () {
  const employee = await requireAuth();
  if (!employee) return;
  renderHeader(employee, "export");

  const form = document.getElementById("export-form");
  const fromBeginningChk = document.getElementById("from-beginning");
  const dateRangeFields = document.getElementById("date-range-fields");
  const errorEl = document.getElementById("export-error");
  const statusEl = document.getElementById("export-status");
  const exportBtn = document.getElementById("export-btn");

  fromBeginningChk.addEventListener("change", () => {
    dateRangeFields.style.display = fromBeginningChk.checked ? "none" : "grid";
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errorEl.textContent = "";
    statusEl.textContent = "";

    let fromDate = null;
    let toDate = null;

    if (!fromBeginningChk.checked) {
      const fromVal = document.getElementById("date-from").value;
      const toVal = document.getElementById("date-to").value;
      if (!fromVal || !toVal) {
        errorEl.textContent = "حدد تاريخ البداية والنهاية، أو فعّل خيار التصدير من البداية.";
        return;
      }
      fromDate = fromVal;
      toDate = toVal + "T23:59:59";
    }

    exportBtn.disabled = true;
    statusEl.textContent = "جاري تجهيز الملف...";

    try {
      let ticketsQuery = supabaseClient.from("tickets").select("*").order("ticket_number", { ascending: true });
      if (fromDate) ticketsQuery = ticketsQuery.gte("created_at", fromDate);
      if (toDate) ticketsQuery = ticketsQuery.lte("created_at", toDate);

      const { data: tickets, error: ticketsErr } = await ticketsQuery;
      if (ticketsErr) throw ticketsErr;

      if (!tickets || tickets.length === 0) {
        statusEl.textContent = "";
        errorEl.textContent = "لا توجد تذاكر ضمن المدة المحددة.";
        exportBtn.disabled = false;
        return;
      }

      const ticketIds = tickets.map((t) => t.id);
      const { data: updates, error: updatesErr } = await supabaseClient
        .from("ticket_updates")
        .select("*")
        .in("ticket_id", ticketIds)
        .order("created_at", { ascending: true });
      if (updatesErr) throw updatesErr;

      const { data: employees } = await supabaseClient.from("employees").select("id,name");
      const empMap = Object.fromEntries((employees || []).map((e) => [e.id, e.name]));
      const ticketNumberById = Object.fromEntries(tickets.map((t) => [t.id, formatTicketNumber(t.ticket_number)]));

      const ticketsSheetData = tickets.map((t) => ({
        "رقم التكت": formatTicketNumber(t.ticket_number),
        "رقم الطلب": t.order_number,
        "المنصة": t.platform,
        "اسم العميل": t.customer_name,
        "قناة التواصل": t.contact_channel,
        "نوع الطلب": requestTypeLabel(t),
        "تفاصيل": t.request_details || "",
        "الحالة": t.status,
        "فتحها": empMap[t.created_by] || "",
        "تاريخ الفتح": formatDateTime(t.created_at),
        "آخر تحديث": formatDateTime(t.last_updated_at),
        "تاريخ الإغلاق": t.closed_at ? formatDateTime(t.closed_at) : "",
      }));

      const updatesSheetData = (updates || []).map((u) => ({
        "رقم التكت": ticketNumberById[u.ticket_id] || "",
        "الموظف": empMap[u.employee_id] || "",
        "الملاحظة": u.note || "",
        "الحالة قبل": u.old_status || "",
        "الحالة بعد": u.new_status || "",
        "التاريخ": formatDateTime(u.created_at),
      }));

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(ticketsSheetData), "التذاكر");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(updatesSheetData), "سجل التحديثات");

      const rangeLabel = fromBeginningChk.checked
        ? "الكل"
        : `${document.getElementById("date-from").value}_${document.getElementById("date-to").value}`;
      XLSX.writeFile(wb, `تذاكر-وصيه-${rangeLabel}.xlsx`);

      statusEl.textContent = `تم تصدير ${tickets.length} تكت بنجاح.`;
    } catch (err) {
      errorEl.textContent = "تعذر إنشاء ملف التصدير.";
    } finally {
      exportBtn.disabled = false;
    }
  });
})();
