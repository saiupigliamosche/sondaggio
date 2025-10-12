import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "./supabase";
import { PieChart, Pie, Tooltip, Cell, ResponsiveContainer } from "recharts";

/* ------------------ utils ------------------ */
function getSessionId() {
  const KEY = "pigliamosche_poll_session";
  let id = localStorage.getItem(KEY);
  if (!id) { id = crypto.randomUUID(); localStorage.setItem(KEY, id); }
  return id;
}

function useAdminMode() {
  const get = () => {
    const u = new URL(window.location.href);
    return (u.pathname === "/admin" || u.searchParams.get("admin") === "1" || window.location.hash === "#admin");
  };
  const [mode, setMode] = useState(get);
  useEffect(() => {
    const onRoute = () => setMode(get());
    window.addEventListener("hashchange", onRoute);
    window.addEventListener("popstate", onRoute);
    return () => {
      window.removeEventListener("hashchange", onRoute);
      window.removeEventListener("popstate", onRoute);
    };
  }, []);
  return mode;
}

function useWindowWidth() {
  const [w, setW] = useState(() => window.innerWidth);
  useEffect(() => {
    const onR = () => setW(window.innerWidth);
    window.addEventListener("resize", onR);
    return () => window.removeEventListener("resize", onR);
  }, []);
  return w;
}

/* --------- pastel palette (fissa) ---------- */
const PASTELS = [
  "#A8D5E2","#FBC4AB","#C1E1C1","#F7D6E0","#FFF1B6","#C7CEEA","#FFD6A5","#E2F0CB",
  "#BDE0FE","#FFCAD4","#D7E3FC","#EAD7F7","#D1F2EB","#FDE2E4","#FFE5EC","#E2ECE9",
  "#F8EDEB","#F1F0C0","#E5F9E0","#E0BBE4"
];

/* ----- label esterna leggibile ----- */
const MAX_LABELS = 12;
function OutsideLabel({ name, percent, midAngle, cx, cy, outerRadius, index }) {
  if (index >= MAX_LABELS) return null;
  const RAD = Math.PI / 180;
  const r = outerRadius + 18;
  const x = cx + r * Math.cos(-midAngle * RAD);
  const y = cy + r * Math.sin(-midAngle * RAD);
  const anchor = x > cx ? "start" : "end";
  const pct = Math.round(percent * 100);
  return (
    <text x={x} y={y} textAnchor={anchor} dominantBaseline="central"
      style={{ fontSize: 14, fill: "#222", fontWeight: 500 }}>
      {name} ({pct}%)
    </text>
  );
}

/* ------------------ component ------------------ */
export default function App() {
  /* stato base */
  const [items, setItems] = useState([]);
  const [votes, setVotes] = useState([]);
  const [ann, setAnn] = useState([]);
  const [errors, setErrors] = useState([]);
  const [loading, setLoading] = useState(true);

  /* UI */
  const [filter, setFilter] = useState("");
  const [newItem, setNewItem] = useState("");

  /* admin */
  const adminMode = useAdminMode();
  const [meEmail, setMeEmail] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminEmail, setAdminEmail] = useState("");
  const [annBody, setAnnBody] = useState("");
  const [editing, setEditing] = useState({}); // { [id]: "nuovo nome" }
  const [tab, setTab] = useState("annunci"); // "annunci" | "giochi" | "voti" | "export"
  const [pendingMail, setPendingMail] = useState("");

  /* session id pubblico */
  const sessionIdRef = useRef("");
  useEffect(() => { sessionIdRef.current = getSessionId(); }, []);

  /* -------- auth callback handler (magic link, tutti i casi) -------- */
  useEffect(() => {
    const url = new URL(window.location.href);
    const code = url.searchParams.get("code");
    const token_hash = url.searchParams.get("token_hash");
    const type = url.searchParams.get("type") || "magiclink";

    // Fallback: alcuni client mettono i token nel fragment (#access_token=...&refresh_token=...)
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const access_token = hash.get("access_token");
    const refresh_token = hash.get("refresh_token");

    (async () => {
      try {
        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession({ code });
          if (error) console.error("exchangeCodeForSession", error);
        } else if (token_hash) {
          const { error } = await supabase.auth.verifyOtp({ token_hash, type });
          if (error) console.error("verifyOtp", error);
        } else if (access_token && refresh_token) {
          const { error } = await supabase.auth.setSession({ access_token, refresh_token });
          if (error) console.error("setSession (hash tokens)", error);
        }
      } finally {
        if (code || token_hash || access_token || refresh_token) {
          // ripulisci URL e resta su /admin
          window.history.replaceState({}, "", url.origin + "/admin");
        }
      }
    })();
  }, []);

  /* fetch iniziale + auth */
  async function fetchAll() {
    setLoading(true);
    const errs = [];
    try {
      const { data, error } = await supabase.from("poll_items").select("id,name").order("name");
      if (error) throw error; setItems(data || []);
    } catch (e) { errs.push("poll_items: " + e.message); }
    try {
      const { data, error } = await supabase.from("votes").select("item_id,session_id");
      if (error) throw error; setVotes(data || []);
    } catch (e) { errs.push("votes: " + e.message); }
    try {
      const { data, error } = await supabase
        .from("announcements").select("id,body,author,created_at")
        .order("created_at", { ascending: false }).limit(50);
      if (error) throw error; setAnn(data || []);
    } catch (e) { errs.push("announcements: " + e.message); }

    try {
      const { data: { session } } = await supabase.auth.getSession();
      setMeEmail(session?.user?.email || null);
      const { data: flag } = await supabase.rpc("is_admin");
      setIsAdmin(Boolean(flag));
    } catch (_) { /* non blocca la parte pubblica */ }

    setErrors(errs);
    setLoading(false);
  }
  useEffect(() => { fetchAll(); }, []);

  /* auth listener robusto */
  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange(async (_evt, session) => {
      setMeEmail(session?.user?.email || null);
      const { data: flag } = await supabase.rpc("is_admin");
      setIsAdmin(Boolean(flag));
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  /* realtime */
  useEffect(() => {
    const ch = supabase.channel("rt")
      .on("postgres_changes", { event: "*", schema: "public", table: "poll_items" }, fetchAll)
      .on("postgres_changes", { event: "*", schema: "public", table: "votes" }, fetchAll)
      .on("postgres_changes", { event: "*", schema: "public", table: "announcements" }, fetchAll)
      .subscribe();
    return () => supabase.removeChannel(ch);
  }, []);

  /* derived */
  const counts = useMemo(() => {
    const m = new Map(items.map(it => [it.id, 0]));
    for (const v of votes) m.set(v.item_id, (m.get(v.item_id) || 0) + 1);
    return m;
  }, [items, votes]);

  const pieData = useMemo(() => {
    return items
      .map(it => ({ id: it.id, name: it.name, value: counts.get(it.id) || 0 }))
      .filter(x => x.value > 0)
      .sort((a,b)=>b.value-a.value);
  }, [items, counts]);

  const totalVotes = useMemo(() => pieData.reduce((s,x)=>s+x.value, 0), [pieData]);
  const top3 = useMemo(() => pieData.slice(0, 3), [pieData]);

  const myVotes = useMemo(
    () => new Set(votes.filter(v => v.session_id === sessionIdRef.current).map(v => v.item_id)),
    [votes]
  );
  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? items.filter(i => i.name.toLowerCase().includes(q)) : items;
  }, [items, filter]);

  /* actions pubblico */
  async function toggleVote(itemId) {
    if (myVotes.has(itemId)) {
      await supabase.from("votes").delete().eq("item_id", itemId).eq("session_id", sessionIdRef.current);
    } else {
      await supabase.from("votes").insert({ item_id: itemId, session_id: sessionIdRef.current });
    }
  }
  async function addItem() {
    const name = newItem.trim(); if (!name) return;
    const { error } = await supabase.from("poll_items").insert({ name });
    if (error?.code === "23505") alert("Nome già presente");
    setNewItem("");
  }

  /* admin: auth */
  async function adminLogin() {
    const email = (adminEmail || pendingMail).trim();
    if (!email) return;
    const origin = window.location.origin;
    const redirect = `${origin}/admin`;
    await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect } });
    alert("Ti ho inviato il magic link via email.");
  }
  async function adminLogout() { await supabase.auth.signOut(); setMeEmail(null); setIsAdmin(false); }

  /* admin: annunci */
  async function postAnnouncement() {
    const body = annBody.trim(); if (!body) return;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session || !isAdmin) return alert("Solo admin");
    await supabase.from("announcements").insert({ body, author: meEmail });
    setAnnBody("");
  }

  /* admin: giochi (rename/delete) via RPC */
  function startEdit(it){ setEditing(p=>({ ...p, [it.id]: it.name })); }
  function cancelEdit(it){ setEditing(p=>{ const c={...p}; delete c[it.id]; return c; }); }
  async function saveEdit(it){
    const name=(editing[it.id]||"").trim(); if(!name) return cancelEdit(it);
    const { error } = await supabase.rpc("rename_item", { p_item: it.id, p_new_name: name });
    if (error?.code === "23505") alert("Nome già presente");
    cancelEdit(it);
  }
  async function deleteItem(it){
    if (!confirm(`Eliminare "${it.name}"?`)) return;
    await supabase.rpc("delete_item_and_votes", { p_item: it.id });
  }

  /* admin: voti (reset) */
  async function resetAllVotes(){
    if (!confirm("Confermi l’azzeramento di TUTTI i voti?")) return;
    await supabase.rpc("reset_all_votes");
  }
  async function resetVotesFor(itemId, name){
    if (!confirm(`Azzero i voti per "${name}"?`)) return;
    await supabase.rpc("reset_votes_for_item", { p_item: itemId });
  }

  /* export CSV (giochi + conteggi) */
  function exportCSV(){
    const rows = [["Game","Votes"]];
    for (const it of items) rows.push([it.name, counts.get(it.id) || 0]);
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g,'""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "pigliamosche_poll.csv"; a.click();
    URL.revokeObjectURL(url);
  }

  /* responsive chart */
  const winW = useWindowWidth();
  const isNarrow = winW < 900;
  const chartHeight = isNarrow ? 480 : 420;
  const outerR = isNarrow ? 170 : 160;
  const chartMargin = isNarrow
    ? { top: 24, right: 40, bottom: 24, left: 40 }
    : { top: 24, right: 80, bottom: 24, left: 80 };

  /* -------------------- UI -------------------- */
  return (
    <>
      {/* Patch cross-browser + layout centrato */}
      <style>{`
        html, body, #root { min-height: 100%; }
        body { margin: 0; display: block; background: #ffffff; color: #213547; }
        .page { max-width: 1100px; margin: 0 auto; padding: 16px;
          font-family: system-ui, -apple-system, Segoe UI, Roboto, Arial, "Helvetica Neue", "Noto Sans"; }
        .card { background:#fff; border:1px solid #ddd; border-radius:12px; padding:12px; margin-bottom:16px; }
        .tabs { display:flex; gap:8px; border-bottom:1px solid #eee; margin-bottom:8px; }
        .tab { padding:6px 10px; border:1px solid #ddd; border-bottom:none; border-radius:8px 8px 0 0; background:#f6f6f8; cursor:pointer; }
        .tab.active { background:#fff; font-weight:600; }
      `}</style>

      <div className="page">
        <header style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:12 }}>
          <h1 style={{ fontSize: 40, margin: 0 }}>Pigliamosche · Sondaggio Giochi</h1>
          <div style={{ fontSize: 12, opacity:.7 }}>
            {loading ? "caricamento…" : `giochi: ${items.length} · voti: ${votes.length}`}
            {errors.length > 0 && <span style={{ color: "#b00", marginLeft: 8 }}>ERR</span>}
          </div>
        </header>

        {errors.length > 0 && (
          <div className="card" style={{ background:"#ffe9e9", borderColor:"#ffb3b3", fontSize:12 }}>
            <strong>Problemi di caricamento:</strong> {errors.join(" · ")}
            <button onClick={fetchAll} style={{ marginLeft: 8 }}>Reload dati</button>
          </div>
        )}

        {/* Admin header */}
        {adminMode && (
          <div className="card" style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:8 }}>
            <div style={{ fontWeight:600 }}>Area Admin</div>
            <div style={{ display:"flex", gap:8, alignItems:"center" }}>
              {isAdmin ? (
                <>
                  <span style={{ fontSize:12, opacity:.7 }}>{meEmail}</span>
                  <button onClick={adminLogout}>Logout</button>
                </>
              ) : (
                <>
                  <input
                    placeholder="email admin"
                    value={adminEmail}
                    onChange={e=>setAdminEmail(e.target.value)}
                    onBlur={e=>setPendingMail(e.target.value)}
                    style={{ height:28 }}
                  />
                  <button onClick={adminLogin}>Invia magic link</button>
                </>
              )}
            </div>
          </div>
        )}

        {/* Grafico + Top3 */}
        <section className="card">
          <div style={{ display:"grid", gridTemplateColumns: isNarrow ? "1fr" : "1.2fr 1fr", gap:16 }}>
            {/* NOTA: overflow visible per non tagliare le etichette su Safari/Firefox */}
            <div style={{ width:"100%", height: chartHeight, display:"flex", alignItems:"center", justifyContent:"center", overflow:"visible" }}>
              {totalVotes === 0 ? (
                <div style={{ textAlign:"center", color:"#555" }}>
                  <div style={{ fontWeight:600, marginBottom:6 }}>Nessun voto ancora</div>
                  <div>Spunta uno o più giochi nella lista qui sotto</div>
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart margin={chartMargin} style={{ overflow: "visible" }}>
                    <Pie
                      data={pieData}
                      dataKey="value"
                      nameKey="name"
                      outerRadius={outerR}
                      labelLine={true}
                      label={<OutsideLabel />}
                    >
                      {pieData.map((_,i)=><Cell key={i} fill={PASTELS[i % PASTELS.length]} />)}
                    </Pie>
                    <Tooltip formatter={(v)=>[`${v} voti`, ""]}/>
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>
            <div>
              <h3 style={{ marginTop:0 }}>Top 3</h3>
              {top3.length === 0 ? <p style={{ fontSize:13, color:"#666" }}>Ancora nessun voto.</p> : (
                <ol>
                  {top3.map(t=>(
                    <li key={t.id} style={{ display:"flex", justifyContent:"space-between" }}>
                      <span>{t.name}</span><span style={{ fontSize:13, color:"#666" }}>{t.value} voti</span>
                    </li>
                  ))}
                </ol>
              )}
              <p style={{ fontSize:12, color:"#666" }}>Totale voti: {totalVotes}</p>
            </div>
          </div>
        </section>

        {/* Lista pubblica */}
        <section className="card">
          <h3 style={{ marginTop:0 }}>Vota (puoi selezionare più giochi)</h3>
          <div style={{ display:"flex", gap:8, alignItems:"center", marginBottom:8 }}>
            <input placeholder="Filtra giochi…" value={filter} onChange={e=>setFilter(e.target.value)} />
            <span style={{ fontSize:12, color:"#666" }}>{filtered.length} risultati</span>
          </div>
          <div style={{ display:"grid", gridTemplateColumns: isNarrow ? "1fr" : "1fr 1fr", gap:8 }}>
            {filtered.map(it=>{
              const checked = myVotes.has(it.id);
              const c = counts.get(it.id) || 0;
              const isEditing = Object.prototype.hasOwnProperty.call(editing, it.id);
              const editValue = isEditing ? editing[it.id] : it.name;
              return (
                <div key={it.id} style={{ display:"flex", justifyContent:"space-between", alignItems:"center",
                  border:"1px solid #eee", borderRadius:8, padding:8, gap:8 }}>
                  <label style={{ display:"flex", alignItems:"center", flex:1 }}>
                    <input type="checkbox" checked={checked} onChange={()=>toggleVote(it.id)} style={{ marginRight:8 }}/>
                    {isEditing ? (
                      <input value={editValue} onChange={e=>setEditing(p=>({ ...p, [it.id]: e.target.value }))}
                        style={{ fontWeight:600, width:"100%" }}/>
                    ) : (<strong>{it.name}</strong>)}
                  </label>
                  <div style={{ display:"flex", alignItems:"center", gap:8 }}>
                    <span style={{ fontSize:12, color:"#666" }}>{c} voti</span>
                    {isAdmin && (isEditing ? (
                      <>
                        <button onClick={()=>saveEdit(it)}>Salva</button>
                        <button onClick={()=>cancelEdit(it)}>Annulla</button>
                      </>
                    ) : (
                      <>
                        <button onClick={()=>startEdit(it)}>Modifica</button>
                        <button onClick={()=>deleteItem(it)}>Elimina</button>
                      </>
                    ))}
                    {isAdmin && c>0 && (
                      <button onClick={()=>resetVotesFor(it.id, it.name)} title="Azzera voti gioco">Reset voti</button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Aggiungi gioco */}
          <div style={{ display:"flex", gap:8, marginTop:12 }}>
            <input
              placeholder="Nuovo gioco"
              value={newItem}
              onChange={e=>setNewItem(e.target.value)}
              onKeyDown={e=>{ if(e.key==="Enter") addItem(); }}
              style={{ flex:1 }}
            />
            <button onClick={addItem}>Aggiungi</button>
          </div>
        </section>

        {/* Admin panel: visibile solo su /admin */}
        {adminMode && (
          <section className="card">
            <div className="tabs">
              {["annunci","giochi","voti","export"].map(t=>(
                <div key={t} className={`tab ${tab===t ? "active" : ""}`} onClick={()=>setTab(t)}>{t}</div>
              ))}
            </div>

            {!isAdmin ? (
              <div style={{ fontSize:13, color:"#444" }}>
                Non sei autenticato come admin. Inserisci la tua mail nell’header e usa il magic link.
              </div>
            ) : (
              <>
                {tab === "annunci" && (
                  <>
                    <div style={{ display:"flex", gap:8 }}>
                      <textarea
                        placeholder="Scrivi un annuncio (visibile a tutti)"
                        value={annBody}
                        onChange={e=>setAnnBody(e.target.value)}
                        style={{ flex:1, minHeight:80 }}
                      />
                      <button onClick={postAnnouncement}>Pubblica</button>
                    </div>
                    <div style={{ marginTop:8 }}>
                      {ann.length === 0 ? <p style={{ fontSize:13, color:"#666" }}>Nessun annuncio ancora.</p> :
                        ann.map(a=>(
                          <div key={a.id} style={{ padding:8, border:"1px solid #eee", borderRadius:8, marginBottom:8 }}>
                            <div style={{ fontSize:11, color:"#777", display:"flex", justifyContent:"space-between" }}>
                              <span>{new Date(a.created_at).toLocaleString()}</span><span>{a.author || "admin"}</span>
                            </div>
                            <div style={{ marginTop:4, whiteSpace:"pre-wrap" }}>{a.body}</div>
                          </div>
                        ))
                      }
                    </div>
                  </>
                )}

                {tab === "giochi" && (
                  <div style={{ display:"grid", gridTemplateColumns: isNarrow ? "1fr" : "1fr 1fr", gap:8 }}>
                    {items.map(it=>{
                      const isEditing = Object.prototype.hasOwnProperty.call(editing, it.id);
                      const editValue = isEditing ? editing[it.id] : it.name;
                      return (
                        <div key={it.id} style={{ border:"1px solid #eee", borderRadius:8, padding:8, display:"flex", gap:8, alignItems:"center" }}>
                          {isEditing ? (
                            <input value={editValue} onChange={e=>setEditing(p=>({ ...p, [it.id]: e.target.value }))} style={{ flex:1 }}/>
                          ) : (<strong style={{ flex:1 }}>{it.name}</strong>)}
                          {isEditing ? (
                            <>
                              <button onClick={()=>saveEdit(it)}>Salva</button>
                              <button onClick={()=>cancelEdit(it)}>Annulla</button>
                            </>
                          ) : (
                            <>
                              <button onClick={()=>startEdit(it)}>Modifica</button>
                              <button onClick={()=>deleteItem(it)}>Elimina</button>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {tab === "voti" && (
                  <div>
                    <button onClick={resetAllVotes} style={{ background:"#fff3f3", borderColor:"#ffbcbc" }}>
                      Azzera TUTTI i voti
                    </button>
                    <p style={{ fontSize:12, color:"#666", marginTop:8 }}>
                      Puoi anche azzerare i voti del singolo gioco dalla lista principale (pulsante “Reset voti”).
                    </p>
                  </div>
                )}

                {tab === "export" && (
                  <div>
                    <button onClick={exportCSV}>Scarica CSV (giochi + conteggio voti)</button>
                    <p style={{ fontSize:12, color:"#666", marginTop:8 }}>
                      Il CSV contiene due colonne: “Game” e “Votes”.
                    </p>
                  </div>
                )}
              </>
            )}
          </section>
        )}
      </div>
    </>
  );
}
