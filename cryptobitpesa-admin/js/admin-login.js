document.addEventListener("DOMContentLoaded", async () => {
  const client = window.supabaseClient;
  const status = document.getElementById("loginStatus");
  const { data: { session } } = await client.auth.getSession();
  if (session) {
    const { data, error } = await client.rpc("is_super_admin");
    if (!error && data === true) location.href = "overview.html";
  }
  document.getElementById("loginForm").addEventListener("submit", async e => {
    e.preventDefault(); status.textContent = "Signing in…";
    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;
    const { error } = await client.auth.signInWithPassword({ email, password });
    if (error) { status.textContent = error.message; return; }
    const { data, error: roleError } = await client.rpc("is_super_admin");
    if (roleError || data !== true) {
      await client.auth.signOut();
      status.textContent = "This account is not registered as a super administrator.";
      return;
    }
    location.href = "overview.html";
  });
});
