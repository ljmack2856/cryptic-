document.addEventListener("DOMContentLoaded", async () => {
  const client = window.supabaseClient;
  const { data: { session }, error } = await client.auth.getSession();
  if (error || !session) { location.replace("index.html"); return; }
  const { data: allowed, error: roleError } = await client.rpc("is_super_admin");
  if (roleError || allowed !== true) { await client.auth.signOut(); location.replace("index.html"); return; }
  document.querySelectorAll("[data-admin-email]").forEach(el => el.textContent = session.user.email || "Super admin");
  document.querySelectorAll(".signout").forEach(btn => btn.addEventListener("click", async () => {
    await client.auth.signOut(); location.replace("index.html");
  }));
  document.getElementById("adminApp")?.classList.add("ready");
});
