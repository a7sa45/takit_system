(function () {
  const form = document.getElementById("forgot-form");
  const submitBtn = document.getElementById("forgot-submit-btn");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("forgot-email").value.trim();

    submitBtn.disabled = true;
    submitBtn.textContent = "جاري الإرسال...";

    try {
      await requestPasswordReset(email);
    } catch (_) {
      // نتجاهل الخطأ ونعرض نفس الرسالة دايماً حتى لا نكشف وجود الإيميل من عدمه
    }

    window.location.href = "index.html?notice=reset-sent";
  });
})();
