document.addEventListener("DOMContentLoaded", async () => {
  const cfg = window.ADMIN_TABLE_CONFIG; if (!cfg) return;
  const db = window.supabaseClient, body = document.getElementById("recordsBody"), status = document.getElementById("tableStatus");
  let rows = [];
  const cols = cfg.columns.split(",");
  try {
    const { data, error } = await db.from(cfg.table).select(cfg.columns).order("created_at",{ascending:false}).limit(100);
    if (error) throw error; rows = data || []; render(rows);
  } catch(e) { status.textContent = "Could not load records: " + e.message; body.innerHTML = `<tr><td colspan="${cols.length}">Unable to load records.</td></tr>`; }
  document.getElementById("tableSearch")?.addEventListener("input", e => {
    const q = e.target.value.toLowerCase();
    render(rows.filter(row => Object.values(row).some(v => String(v ?? "").toLowerCase().includes(q))));
  });
  function render(list) {
    body.innerHTML = list.length ? list.map(row => `<tr>${cols.map(c => `<td>${esc(format(row[c],c))}</td>`).join("")}</tr>`).join("") : `<tr><td colspan="${cols.length}">No records found.</td></tr>`;
  }
});
function format(v,k){if(v==null||v==="")return "—";if(k.endsWith("_at"))return new Date(v).toLocaleString();if(typeof v==="boolean")return v?"Yes":"No";return v;}
function esc(v){return String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
