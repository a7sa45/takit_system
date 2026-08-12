(async function () {
  const employee = await requireAuth();
  if (!employee) return;
  renderHeader(employee, "new-ticket");

  const form = document.getElementById("ticket-form");
  const errorEl = document.getElementById("form-error");
  const submitBtn = document.getElementById("submit-btn");
  const requestTypeSelect = document.getElementById("request-type");
  const otherField = document.getElementById("other-type-field");
  const otherInput = document.getElementById("request-type-other");

  requestTypeSelect.addEventListener("change", () => {
    const isOther = requestTypeSelect.value === "أخرى";
    otherField.style.display = isOther ? "block" : "none";
    otherInput.required = isOther;
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errorEl.textContent = "";

    const payload = {
      order_number: document.getElementById("order-number").value.trim(),
      platform: document.getElementById("platform").value,
      customer_name: document.getElementById("customer-name").value.trim(),
      contact_channel: document.getElementById("contact-channel").value,
      request_type: requestTypeSelect.value,
      request_type_other:
        requestTypeSelect.value === "أخرى" ? otherInput.value.trim() : null,
      request_details: document.getElementById("request-details").value.trim() || null,
      created_by: employee.id,
    };

    submitBtn.disabled = true;
    submitBtn.textContent = "جاري الحفظ...";

    const { data, error } = await supabaseClient
      .from("tickets")
      .insert(payload)
      .select("id")
      .single();

    if (error) {
      errorEl.textContent = "تعذر حفظ التكت، حاول مرة أخرى.";
      submitBtn.disabled = false;
      submitBtn.textContent = "فتح التكت";
      return;
    }

    window.location.href = `ticket.html?id=${data.id}`;
  });
})();
