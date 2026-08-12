// أدوات تسجيل الدخول/الجلسة + الشريط العلوي المشترك بين الصفحات

const NAV_LINKS = [
  { href: "dashboard.html", label: "لوحة التحكم", key: "dashboard" },
  { href: "new-ticket.html", label: "تكت جديد", key: "new-ticket" },
  { href: "search.html", label: "بحث", key: "search" },
  { href: "export.html", label: "تصدير Excel", key: "export" },
];

async function fetchActiveEmployees() {
  const { data, error } = await supabaseClient
    .from("employees")
    .select("name,email")
    .eq("active", true)
    .order("name");
  if (error) throw error;
  return data;
}

async function loginWithPin(email, pin) {
  const { data, error } = await supabaseClient.auth.signInWithPassword({
    email,
    password: pin,
  });
  if (error) throw error;
  return data;
}

async function logout() {
  await supabaseClient.auth.signOut();
  sessionStorage.removeItem("employee");
  window.location.href = "index.html";
}

// يتأكد أن فيه جلسة صالحة، ويرجع بيانات الموظف الحالي (name/email/id)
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

  const { data: emp, error } = await supabaseClient
    .from("employees")
    .select("id,name,email")
    .eq("id", session.user.id)
    .single();

  if (error || !emp) {
    await logout();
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
