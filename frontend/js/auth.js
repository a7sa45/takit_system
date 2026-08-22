// أدوات تسجيل الدخول/التسجيل/الجلسة + الشريط العلوي المشترك بين الصفحات

const NAV_LINKS = [
  { href: "dashboard.html", label: "الرئيسية", key: "dashboard" },
  { href: "export.html", label: "تصدير Excel", key: "export" },
];

async function loginWithPin(email, pin) {
  const { data, error } = await supabaseClient.auth.signInWithPassword({
    email,
    password: pin,
  });
  if (error) throw error;
  return data;
}

async function registerEmployee(name, email, pin) {
  const { data, error } = await supabaseClient.auth.signUp({
    email,
    password: pin,
    options: { data: { name } },
  });
  if (error) throw error;
  return data;
}

async function requestPasswordReset(email) {
  await supabaseClient.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin + "/reset-password.html",
  });
}

async function logout() {
  await supabaseClient.auth.signOut();
  sessionStorage.removeItem("employee");
  window.location.href = "index.html";
}

async function signOutToLogin(notice) {
  await supabaseClient.auth.signOut();
  sessionStorage.removeItem("employee");
  window.location.href = notice ? `index.html?notice=${notice}` : "index.html";
}

// يتأكد أن فيه جلسة صالحة وموظف مفعّل (تمت الموافقة عليه)، ويرجع بياناته
// يُستدعى في أول كل صفحة محمية
async function requireAuth() {
  const { data: sessionData } = await supabaseClient.auth.getSession();
  const session = sessionData?.session;
  if (!session) {
    window.location.href = "index.html";
    return null;
  }

  const cached = sessionStorage.getItem("employee");
  if (cached) {
    return JSON.parse(cached);
  }

  let { data: emp } = await supabaseClient
    .from("employees")
    .select("id,name,email,active")
    .eq("id", session.user.id)
    .maybeSingle();

  // أول دخول للحساب: أنشئ صف الموظف بحالة "بانتظار الموافقة"
  if (!emp) {
    const name = session.user.user_metadata?.name || session.user.email;
    const { data: created, error: insertError } = await supabaseClient
      .from("employees")
      .insert({ id: session.user.id, name, email: session.user.email, active: false })
      .select("id,name,email,active")
      .single();
    if (insertError) {
      await signOutToLogin("pending");
      return null;
    }
    emp = created;
  }

  if (!emp.active) {
    await signOutToLogin("pending");
    return null;
  }

  sessionStorage.setItem("employee", JSON.stringify(emp));
  return emp;
}

function renderHeader(employee, activeKey) {
  const el = document.getElementById("app-header");
  if (!el) return;

  const navHtml = NAV_LINKS.map(
    (l) =>
      `<a href="${l.href}" class="${l.key === activeKey ? "active" : ""}">${l.label}</a>`
  ).join("");

  el.innerHTML = `
    <div class="brand">نظام تذاكر وصيه</div>
    <nav>${navHtml}</nav>
    <div class="user-box">
      <span>${employee.name}</span>
      <button id="logout-btn" type="button">تسجيل خروج</button>
    </div>
  `;

  document.getElementById("logout-btn").addEventListener("click", logout);
}
