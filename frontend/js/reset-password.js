(function () {
  const statusEl = document.getElementById("reset-status");
  const form = document.getElementById("reset-form");
  const errorEl = document.getElementById("reset-error");
  const submitBtn = document.getElementById("reset-submit-btn");
  let recoveryReady = false;

  // Supabase يقرأ التوكن من رابط الإيميل تلقائياً ويطلق هذا الحدث لو الرابط صالح
  supabaseClient.auth.onAuthStateChange((event) => {
    if (event === "PASSWORD_RECOVERY") {
      recoveryReady = true;
      statusEl.style.display = "none";
      form.style.display = "block";
    }
  });

  setTimeout(() => {
    if (!recoveryReady) {
      statusEl.textContent = "رابط الاسترجاع غير صالح أو منتهي. ارجع لصفحة الدخول واطلب رابط جديد.";
    }
  }, 4000);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errorEl.textContent = "";

    const pin = document.getElementById("new-pin").value;
    const pinConfirm = document.getElementById("new-pin-confirm").value;

    if (pin.length < 6) {
      errorEl.textContent = "كلمة المرور لازم تكون 6 خانات على الأقل.";
      return;
    }
    if (pin !== pinConfirm) {
      errorEl.textContent = "كلمتا المرور غير متطابقتين.";
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "جاري الحفظ...";

    const { error } = await supabaseClient.auth.updateUser({ password: pin });

    if (error) {
      errorEl.textContent = "تعذر تحديث كلمة المرور، حاول مرة أخرى.";
      submitBtn.disabled = false;
      submitBtn.textContent = "حفظ كلمة المرور الجديدة";
      return;
    }

    await supabaseClient.auth.signOut();
    window.location.href = "index.html?notice=reset-success";
  });
})();
