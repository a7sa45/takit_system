(function () {
  const form = document.getElementById("register-form");
  const errorEl = document.getElementById("register-error");
  const submitBtn = document.getElementById("register-submit-btn");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errorEl.textContent = "";

    const name = document.getElementById("reg-name").value.trim();
    const email = document.getElementById("reg-email").value.trim();
    const pin = document.getElementById("reg-pin").value;
    const pinConfirm = document.getElementById("reg-pin-confirm").value;

    if (pin.length < 6) {
      errorEl.textContent = "كلمة المرور لازم تكون 6 خانات على الأقل.";
      return;
    }
    if (pin !== pinConfirm) {
      errorEl.textContent = "كلمتا المرور غير متطابقتين.";
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "جاري إنشاء الحساب...";

    try {
      const data = await registerEmployee(name, email, pin);
      if (data.session) {
        // نضيف صف الموظف الآن وإحنا موثّقين (بحالة بانتظار الموافقة)، عشان يظهر عند الأدمن فوراً
        await supabaseClient.from("employees").insert({
          id: data.user.id,
          name,
          email: data.user.email,
          active: false,
        });
        await supabaseClient.auth.signOut();
      }
      window.location.href = "index.html?notice=registered";
    } catch (err) {
      const msg = err.message || "";
      if (msg.includes("registered")) {
        errorEl.textContent = "هذا الإيميل مسجّل مسبقاً.";
      } else if (msg.includes("invalid")) {
        errorEl.textContent = "تأكد أن الإيميل صحيح.";
      } else if (msg.includes("rate limit")) {
        errorEl.textContent = "محاولات كثيرة خلال وقت قصير، حاول بعد شوي.";
      } else {
        errorEl.textContent = "تعذر إنشاء الحساب، حاول مرة أخرى.";
      }
      submitBtn.disabled = false;
      submitBtn.textContent = "إنشاء حساب";
    }
  });
})();
