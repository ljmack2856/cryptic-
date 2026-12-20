document.addEventListener("DOMContentLoaded", async () => {
  const db = window.supabaseClient;
  const status = document.getElementById("pageStatus");
  async function count(table, id) {
    const { count, error } = await db.from(table).select("*", { count: "exact", head: true });
    if (error) throw error; document.getElementById(id).textContent = count ?? 0;
  }
  async function pending(table, id) {
    const { count, error } = await db.from(table).select("*", { count: "exact", head: true }).eq("status", "pending");
    if (error) throw error; document.getElementById(id).textContent = count ?? 0;
  }
  try {
    await Promise.all([
      count("profiles","usersCount"), count("deposits","depositsCount"),
      pending("deposits","pendingDeposits"), count("withdrawals","withdrawalsCount"),
      pending("withdrawals","pendingWithdrawals"), count("transactions","transactionsCount")
    ]);
    const { data, error } = await db.from("deposits").select("created_at,user_id,method,amount,status").order("created_at",{ascending:false}).limit(8);
    if (error) throw error;
    const body = document.getElementById("recentDeposits");
    body.innerHTML = data.length ? data.map(r => `<tr><td>${esc(date(r.created_at))}</td><td>${esc(short(r.user_id))}</td><td>${esc(r.method)}</td><td>${esc(r.amount)}</td><td><span class="badge">${esc(r.status)}</span></td></tr>`).join("") : `<tr><td colspan="5">No deposits found.</td></tr>`;
  } catch (e) { status.textContent = "Could not load dashboard data: " + e.message; }
});
function esc(v){return String(v ?? "—").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function date(v){return v?new Date(v).toLocaleString():"—";}
function short(v){return v?String(v).slice(0,8)+"…":"—";}
