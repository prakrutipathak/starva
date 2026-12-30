import { useState, useEffect, useCallback } from "react";
import { sb, audit } from "./lib/api.js";
import { sess, login, hashPassword, changeAppUserPassword, changeTenantPassword } from "./lib/auth.js";
import { initDb, getDb, tenantPasswordPayload } from "./lib/db.js";
import { notifyRentGenerated, notifyRentPending, summarizeSmsResult } from "./lib/notifications.js";
import { normalizePhone } from "./lib/sms.js";
import { hasMeals, tenantsWithMeals, setMealPlan, isWithoutFoodFormChecked, reloadMealPlan } from "./lib/meals.js";
import { OwnerNotifications, TenantNotificationBell } from "./NotificationsUI.jsx";
import {
  today, nowMonth, fmtCur, parseMoney, formatMoneyInput, greet, L7, roomOccupancy, canAssignRoom,
  dueDateForMonth, rentReminders, upiPayLink,
} from "./lib/utils.js";

const tenantsTbl = () => getDb().tenantsTable;
const tenantsQ = (extra = "") => {
  const { tenantsSelect } = getDb();
  return `select=${tenantsSelect}${extra ? `&${extra}` : ""}`;
};
const useW = () => {
  const [w, sw] = useState(window.innerWidth);
  useEffect(() => {
    const f = () => sw(window.innerWidth);
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);
  return w;
};

const assertRentEditable = (rec) => {
  if (rec?.admin_verified) throw new Error("Rent is already verified — unlock it before making changes.");
};

/* ─── THEME ─── */
const T = {
  bg:"#07111f", s1:"#0d1f38", s2:"#112040", border:"#1a3366",
  acc:"#f97316", aH:"#ea6c0a", aD:"rgba(249,115,22,0.12)",
  tx:"#dce7f7", mu:"#5e7aab",
  gr:"#10b981", gD:"rgba(16,185,129,0.12)",
  re:"#ef4444", rD:"rgba(239,68,68,0.12)",
  ye:"#f59e0b", yD:"rgba(245,158,11,0.12)",
  bl:"#38bdf8", bD:"rgba(56,189,248,0.12)",
  pu:"#a78bfa", pD:"rgba(167,139,250,0.12)",
};

const injectCSS = () => {
  if (document.getElementById("sl-css")) return;
  const s = document.createElement("style"); s.id = "sl-css";
  s.textContent = `
    @import url('https://fonts.googleapis.com/css2?family=Syne:wght@700;800&family=DM+Sans:wght@400;500;600&display=swap');
    *,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
    html,body{background:${T.bg};color:${T.tx};font-family:'DM Sans',sans-serif;min-height:100vh}
    input,select,textarea,button{font-family:'DM Sans',sans-serif}
    button{color:inherit}
    ::-webkit-scrollbar{width:3px;height:3px}::-webkit-scrollbar-thumb{background:${T.border};border-radius:2px}
    input[type=date]::-webkit-calendar-picker-indicator,input[type=month]::-webkit-calendar-picker-indicator{filter:invert(0.6);cursor:pointer}
    @keyframes fup{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
    @keyframes sp{to{transform:rotate(360deg)}}
    @keyframes tin{from{opacity:0;transform:translateX(110%)}to{opacity:1;transform:none}}
    .fa{animation:fup 0.2s ease}.spin{animation:sp 0.75s linear infinite}
  `;
  document.head.appendChild(s);
};

/* ─── TOAST ─── */
let _toast = null;
const toast = { ok:(m)=>_toast?.({m,t:"ok"}), err:(m)=>_toast?.({m,t:"err"}), info:(m)=>_toast?.({m,t:"info"}) };
function Toasts() {
  const [list,setList] = useState([]);
  useEffect(() => {
    _toast = (item) => {
      const id = Date.now();
      setList((p) => [...p, { ...item, id }]);
      setTimeout(() => setList((p) => p.filter((x) => x.id !== id)), 5000);
    };
    const onExt = (e) => _toast?.(e.detail);
    window.addEventListener("sl-toast", onExt);
    return () => {
      _toast = null;
      window.removeEventListener("sl-toast", onExt);
    };
  }, []);
  const col = {ok:T.gr,err:T.re,info:T.bl};
  return (
    <div style={{position:"fixed",top:16,right:16,zIndex:9999,display:"flex",flexDirection:"column",gap:8,maxWidth:340,width:"calc(100vw - 32px)"}}>
      {list.map(item=>(
        <div key={item.id} onClick={()=>setList(p=>p.filter(x=>x.id!==item.id))}
          style={{background:T.s1,border:`1px solid ${col[item.t]}50`,borderLeft:`3px solid ${col[item.t]}`,borderRadius:10,padding:"11px 15px",fontSize:13,color:T.tx,animation:"tin 0.25s ease",boxShadow:"0 6px 24px rgba(0,0,0,0.5)",cursor:"pointer",wordBreak:"break-all"}}>
          {item.t==="ok"?"✅ ":item.t==="err"?"❌ ":"ℹ️ "}{item.m}
        </div>
      ))}
    </div>
  );
}

/* ─── CONFIRM ─── */
let _cr = null;
const ask = (msg) =>
  new Promise((res) => {
    _cr = res;
    window.dispatchEvent(new CustomEvent("sl-confirm", { detail: msg }));
  });

const clickDel = (fn, ...args) => (e) => {
  e.preventDefault();
  e.stopPropagation();
  fn(...args);
};

function ConfirmDlg() {
  const [msg, setMsg] = useState(null);
  useEffect(() => {
    const onAsk = (e) => setMsg(e.detail);
    window.addEventListener("sl-confirm", onAsk);
    return () => window.removeEventListener("sl-confirm", onAsk);
  }, []);
  useEffect(() => {
    if (!msg) return;
    const onKey = (e) => {
      if (e.key === "Escape") {
        setMsg(null);
        _cr?.(false);
        _cr = null;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [msg]);
  if (!msg) return null;
  const done = (v) => {
    setMsg(null);
    _cr?.(v);
    _cr = null;
  };
  return (
    <div onClick={()=>done(false)} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:2000,padding:16}}>
      <div onClick={ev=>ev.stopPropagation()} style={{background:T.s1,border:`1px solid ${T.re}60`,borderRadius:16,padding:28,maxWidth:360,width:"100%",animation:"fup 0.2s ease"}}>
        <div style={{fontSize:32,textAlign:"center",marginBottom:14}}>⚠️</div>
        <div style={{fontSize:15,textAlign:"center",lineHeight:1.65,marginBottom:24}}>{msg}</div>
        <div style={{display:"flex",gap:10}}>
          <Btn variant="danger" full onClick={()=>done(true)}>Yes, Confirm</Btn>
          <Btn variant="ghost" full onClick={()=>done(false)}>Cancel</Btn>
        </div>
      </div>
    </div>
  );
}

/* ─── UI ATOMS ─── */
const Sp = ({s=20}) => <div style={{width:s,height:s,border:`2.5px solid ${T.border}`,borderTopColor:T.acc,borderRadius:"50%",flexShrink:0}} className="spin"/>;
const Loader = ({text="Loading…"}) => <div style={{display:"flex",flexDirection:"column",alignItems:"center",padding:"60px 0",gap:16}}><Sp s={36}/><div style={{color:T.mu,fontSize:14}}>{text}</div></div>;

function Btn({children,variant="primary",size="md",onClick,disabled,full,loading:ld,sx={},type="button"}) {
  const [hov,sh]=useState(false);
  const p={sm:"5px 12px",md:"9px 18px",lg:"12px 26px"}[size]||"9px 18px";
  const f={sm:12,md:14,lg:15}[size]||14;
  const v={
    primary:{background:hov?T.aH:T.acc,color:"#fff",border:"none"},
    ghost:{background:hov?T.s2:"transparent",color:T.tx,border:`1px solid ${T.border}`},
    outline:{background:"transparent",color:T.acc,border:`1px solid ${T.acc}`},
    danger:{background:hov?"#dc2626":T.re,color:"#fff",border:"none"},
    success:{background:hov?"#059669":T.gr,color:"#fff",border:"none"},
    warn:{background:hov?"#d97706":T.ye,color:"#000",border:"none"},
  }[variant]||{};
  return <button type={type} onClick={onClick} disabled={disabled||ld} onMouseEnter={()=>sh(true)} onMouseLeave={()=>sh(false)}
    style={{padding:p,fontSize:f,fontWeight:700,borderRadius:8,cursor:(disabled||ld)?"not-allowed":"pointer",opacity:(disabled||ld)?0.6:1,transition:"all 0.15s",whiteSpace:"nowrap",width:full?"100%":undefined,display:"inline-flex",alignItems:"center",justifyContent:"center",gap:6,...v,...sx}}>
    {ld&&<Sp s={14}/>}{children}
  </button>;
}

const Inp = ({label,value,onChange,type="text",placeholder,min,max,disabled,required}) => (
  <div style={{marginBottom:14}}>
    {label&&<div style={{fontSize:11,fontWeight:700,color:T.mu,marginBottom:5,textTransform:"uppercase",letterSpacing:0.6}}>{label}{required&&<span style={{color:T.re}}> *</span>}</div>}
    <input type={type} value={value} onChange={ev=>onChange(ev.target.value)} placeholder={placeholder} min={min} max={max} disabled={disabled}
      onWheel={type==="number"?e=>e.currentTarget.blur():undefined}
      inputMode={type==="number"?"decimal":undefined}
      style={{width:"100%",padding:"9px 13px",background:T.bg,border:`1px solid ${T.border}`,borderRadius:8,color:T.tx,fontSize:14,outline:"none",opacity:disabled?0.6:1}}/>
  </div>
);

const TA = ({label,value,onChange,rows=4,placeholder}) => (
  <div style={{marginBottom:14}}>
    {label&&<div style={{fontSize:11,fontWeight:700,color:T.mu,marginBottom:5,textTransform:"uppercase",letterSpacing:0.6}}>{label}</div>}
    <textarea rows={rows} value={value} onChange={ev=>onChange(ev.target.value)} placeholder={placeholder}
      style={{width:"100%",padding:"9px 13px",background:T.bg,border:`1px solid ${T.border}`,borderRadius:8,color:T.tx,fontSize:14,outline:"none",resize:"vertical"}}/>
  </div>
);

const DD = ({label,value,onChange,options}) => (
  <div style={{marginBottom:14}}>
    {label&&<div style={{fontSize:11,fontWeight:700,color:T.mu,marginBottom:5,textTransform:"uppercase",letterSpacing:0.6}}>{label}</div>}
    <select value={value} onChange={ev=>onChange(ev.target.value)}
      style={{width:"100%",padding:"9px 13px",background:T.bg,border:`1px solid ${T.border}`,borderRadius:8,color:T.tx,fontSize:14,outline:"none"}}>
      {options.map(o=><option key={o.value} value={o.value} style={{background:T.s1}}>{o.label}</option>)}
    </select>
  </div>
);

const Box  = ({children,sx={}}) => <div style={{background:T.s1,border:`1px solid ${T.border}`,borderRadius:12,padding:16,...sx}}>{children}</div>;
const ErrBox = ({err}) => err ? <div style={{background:T.rD,border:`1px solid ${T.re}40`,borderRadius:8,padding:"9px 13px",fontSize:13,color:T.re,marginBottom:12,wordBreak:"break-all"}}>⚠️ {err}</div> : null;

const Chip = ({children,color="orange"}) => {
  const m={orange:[T.aD,T.acc],green:[T.gD,T.gr],red:[T.rD,T.re],yellow:[T.yD,T.ye],blue:[T.bD,T.bl],purple:[T.pD,T.pu]};
  const [bg,fg]=m[color]||m.orange;
  return <span style={{background:bg,color:fg,padding:"3px 10px",borderRadius:20,fontSize:11,fontWeight:700,textTransform:"uppercase",whiteSpace:"nowrap",display:"inline-block"}}>{children}</span>;
};

function Modal({title,children,onClose}) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.8)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:1000,padding:16}} role="dialog" aria-modal="true" aria-label={title}>
      <div onClick={ev=>ev.stopPropagation()} style={{background:T.s1,border:`1px solid ${T.border}`,borderRadius:16,width:"100%",maxWidth:500,maxHeight:"92vh",overflowY:"auto",animation:"fup 0.2s ease"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"14px 20px",borderBottom:`1px solid ${T.border}`,position:"sticky",top:0,background:T.s1,zIndex:1}}>
          <div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:17}}>{title}</div>
          <button onClick={onClose} style={{background:"none",border:"none",color:T.mu,fontSize:26,cursor:"pointer",lineHeight:1}}>×</button>
        </div>
        <div style={{padding:20}}>{children}</div>
      </div>
    </div>
  );
}

const Logo = ({size=30}) => (
  <svg width={size} height={size} viewBox="0 0 72 72" style={{flexShrink:0}}>
    <polygon points="36,8 68,36 60,36 60,64 44,64 44,46 28,46 28,64 12,64 12,36 4,36" fill={T.s1} stroke={T.acc} strokeWidth="2"/>
    <polygon points="36,8 68,36 4,36" fill={T.acc} opacity="0.75"/>
    <rect x="30" y="48" width="12" height="14" rx="2" fill={T.acc}/>
  </svg>
);

const Stat = ({icon,label,value,sub,color}) => (
  <Box sx={{display:"flex",alignItems:"center",gap:14}}>
    <div style={{width:46,height:46,borderRadius:13,background:`${color||T.acc}20`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:22,flexShrink:0}}>{icon}</div>
    <div>
      <div style={{fontSize:10,color:T.mu,fontWeight:700,textTransform:"uppercase",letterSpacing:0.5}}>{label}</div>
      <div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:22,color:color||T.acc,lineHeight:1.2}}>{value}</div>
      {sub&&<div style={{fontSize:12,color:T.mu,marginTop:2}}>{sub}</div>}
    </div>
  </Box>
);

const TH = {padding:"10px 12px",textAlign:"left",fontSize:10,fontWeight:700,color:T.mu,textTransform:"uppercase",letterSpacing:0.5,whiteSpace:"nowrap",background:T.s2,borderBottom:`1px solid ${T.border}`};
const TD = {padding:"11px 12px",verticalAlign:"middle"};

const Hdr = ({role,onLogout,extra}) => (
  <div style={{background:T.s1,borderBottom:`1px solid ${T.border}`,height:56,display:"flex",alignItems:"center",justifyContent:"space-between",padding:"0 16px",flexShrink:0,position:"sticky",top:0,zIndex:100}}>
    <div style={{display:"flex",alignItems:"center",gap:10}}>
      <Logo size={28}/>
      <span style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:17}}>Starva <span style={{color:T.acc}}>Living</span></span>
      <span style={{fontSize:10,color:T.mu,background:T.aD,padding:"2px 7px",borderRadius:8,fontWeight:700,textTransform:"uppercase",marginLeft:4}}>{role}</span>
    </div>
    <div style={{display:"flex",alignItems:"center",gap:8}}>{extra}<Btn variant="ghost" size="sm" onClick={onLogout} sx={{color:T.re,borderColor:`${T.re}30`}}>Logout</Btn></div>
  </div>
);

function Shell({nav,active,setTab,role,onLogout,headerExtra,children}) {
  const w = useW();
  if (w < 640) return (
    <div style={{minHeight:"100vh",display:"flex",flexDirection:"column"}}>
      <Hdr role={role} onLogout={onLogout} extra={headerExtra}/>
      <main style={{flex:1,overflowY:"auto",padding:14,paddingBottom:72}}>{children}</main>
      <nav style={{position:"fixed",bottom:0,left:0,right:0,background:T.s1,borderTop:`1px solid ${T.border}`,display:"flex",height:58,zIndex:100}}>
        {nav.map(n=><button key={n.id} aria-label={n.label} aria-current={active===n.id?"page":undefined} onClick={()=>setTab(n.id)} style={{flex:1,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:1,background:"none",border:"none",cursor:"pointer",color:active===n.id?T.acc:T.mu}}>
          <span style={{fontSize:18}}>{n.icon}</span><span style={{fontSize:9,fontWeight:700,textTransform:"uppercase"}}>{n.s||n.label}</span>
        </button>)}
      </nav>
    </div>
  );
  if (w < 900) return (
    <div style={{minHeight:"100vh",display:"flex",flexDirection:"column"}}>
      <Hdr role={role} onLogout={onLogout} extra={headerExtra}/>
      <div style={{display:"flex",flex:1,overflow:"hidden"}}>
        <nav style={{width:54,background:T.s1,borderRight:`1px solid ${T.border}`,display:"flex",flexDirection:"column",gap:2,padding:"8px 4px",height:"calc(100vh - 56px)",position:"sticky",top:56}}>
          {nav.map(n=><button key={n.id} onClick={()=>setTab(n.id)} title={n.label} style={{width:"100%",padding:"10px 0",borderRadius:9,border:"none",cursor:"pointer",background:active===n.id?T.aD:"transparent",color:active===n.id?T.acc:T.mu,fontSize:20,display:"flex",alignItems:"center",justifyContent:"center"}}>{n.icon}</button>)}
        </nav>
        <main style={{flex:1,overflowY:"auto",padding:"18px 16px",height:"calc(100vh - 56px)"}}>{children}</main>
      </div>
    </div>
  );
  return (
    <div style={{minHeight:"100vh",display:"flex",flexDirection:"column"}}>
      <Hdr role={role} onLogout={onLogout} extra={headerExtra}/>
      <div style={{display:"flex",flex:1,overflow:"hidden"}}>
        <nav style={{width:196,background:T.s1,borderRight:`1px solid ${T.border}`,padding:"10px 8px",height:"calc(100vh - 56px)",position:"sticky",top:56,overflowY:"auto"}}>
          {nav.map(n=><button key={n.id} onClick={()=>setTab(n.id)} style={{width:"100%",display:"flex",alignItems:"center",gap:10,padding:"9px 11px",borderRadius:9,border:"none",cursor:"pointer",marginBottom:2,fontWeight:active===n.id?700:500,fontSize:13,background:active===n.id?T.aD:"transparent",color:active===n.id?T.acc:T.mu,borderLeft:`3px solid ${active===n.id?T.acc:"transparent"}`}}>
            <span style={{fontSize:15}}>{n.icon}</span>{n.label}
          </button>)}
        </nav>
        <main style={{flex:1,overflowY:"auto",padding:"22px 24px",height:"calc(100vh - 56px)"}}>{children}</main>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════
   LOGIN
══════════════════════════════════════════════════ */
function Login({onLogin}) {
  const [role,setRole] = useState("owner");
  const [user,setUser] = useState("");
  const [pass,setPass] = useState("");
  const [err,setErr]   = useState("");
  const [ld,setLd]     = useState(false);

  const submit = async (e) => {
    e?.preventDefault();
    if (!user.trim()||!pass) { setErr("Enter username and password."); return; }
    setErr(""); setLd(true);
    try {
      const s = await login(role, user, pass);
      sess.set(s);
      await audit(s, "login", { role });
      onLogin(s);
    } catch (ex) {
      setErr(ex.message.includes("[") ? `Connection error: ${ex.message}` : ex.message);
    }
    setLd(false);
  };

  return (
    <div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",padding:16,background:`radial-gradient(ellipse at 30% 20%, rgba(249,115,22,0.08) 0%, transparent 60%), ${T.bg}`}}>
      <div style={{width:"100%",maxWidth:420,animation:"fup 0.3s ease"}}>
        <div style={{textAlign:"center",marginBottom:28}}>
          <Logo size={64}/>
          <div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:30,marginTop:10}}>Starva <span style={{color:T.acc}}>Living</span></div>
          <div style={{color:T.mu,fontSize:13,marginTop:4}}>PG Management System</div>
        </div>
        <Box>
          <form onSubmit={submit}>
          <div style={{display:"flex",background:T.bg,borderRadius:10,padding:4,marginBottom:22,gap:3}} role="tablist">
            {[{id:"owner",label:"🏠 Owner"},{id:"tenant",label:"👤 Tenant"},{id:"cook",label:"👨‍🍳 Cook"}].map(t=>(
              <button key={t.id} type="button" onClick={()=>{setRole(t.id);setErr("");setUser("");setPass("");}}
                style={{flex:1,padding:"8px 4px",borderRadius:8,border:"none",fontWeight:700,fontSize:12,cursor:"pointer",transition:"all 0.18s",background:role===t.id?T.acc:"transparent",color:role===t.id?"#fff":T.mu}}>
                {t.label}
              </button>
            ))}
          </div>
          <Inp label="Username" required value={user} onChange={setUser} placeholder="your.username"/>
          <Inp label="Password" required value={pass} onChange={setPass} type="password" placeholder="••••••••"/>
          <ErrBox err={err}/>
          <Btn full type="submit" loading={ld} size="lg" sx={{width:"100%"}}>Sign In →</Btn>
          </form>
        </Box>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════
   DASHBOARD
══════════════════════════════════════════════════ */
function Dashboard({setTab, actor}) {
  const [data,setData] = useState(null);
  useEffect(()=>{
    (async()=>{
      try {
        const td = today();
        const mo = nowMonth();
        const [rooms,tenants,pendVerify,openFines,att,rentMo,settings] = await Promise.all([
          sb.get("rooms","select=id,name,sharing_capacity"),
          sb.get(tenantsTbl(), tenantsQ("is_active=eq.true")),
          sb.get("rent_records","select=id,total,month,tenant_paid_note,tenant_id&tenant_paid=eq.true&admin_verified=eq.false"),
          sb.get("penalties","select=id&added_to_rent=eq.false"),
          sb.get("attendance",`select=tenant_id,meal,status&date=eq.${td}`),
          sb.get("rent_records",`select=id,tenant_id,total,month,tenant_paid,admin_verified&month=eq.${mo}`),
          sb.get("settings","select=key,value"),
        ]);
        const cfg = {}; settings.forEach(({key,value})=>{cfg[key]=value;});
        const reminders = rentReminders(rentMo, cfg);
        setData({rooms,tenants,pendVerify,openFines,att,reminders,cfg});
      } catch(ex){toast.err(ex.message);}
    })();
  },[]);
  if(!data) return <Loader text="Loading dashboard…"/>;
  const {rooms,tenants,pendVerify,openFines,att,reminders}=data;
  const mealTenants=tenantsWithMeals(tenants);
  const mealIds=new Set(mealTenants.map(t=>t.id));
  const mp = meal => mealTenants.length - att.filter(a=>a.meal===meal&&a.status==="absent"&&mealIds.has(a.tenant_id)).length;
  return (
    <div className="fa">
      <div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:24,marginBottom:4}}>{greet()}, Owner 👋</div>
      <div style={{color:T.mu,fontSize:13,marginBottom:22}}>{new Date().toLocaleDateString("en-IN",{weekday:"long",day:"numeric",month:"long",year:"numeric"})}</div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:12,marginBottom:22}}>
        <Stat icon="🏠" label="Rooms" value={rooms.length}/>
        <Stat icon="👥" label="Tenants" value={tenants.length} color={T.gr}/>
        <Stat icon="🍛" label="Lunch Today" value={mp("lunch")} sub="meals" color={T.acc}/>
        <Stat icon="🍽️" label="Dinner Today" value={mp("dinner")} sub="meals" color={T.pu}/>
        <Stat icon="⏳" label="Need Verify" value={pendVerify.length} color={T.ye}/>
        <Stat icon="⚖️" label="Open Fines" value={openFines.length} color={T.re}/>
      </div>
      {reminders?.length>0&&(
        <Box sx={{marginBottom:16,background:T.yD,borderColor:`${T.ye}40`}}>
          <div style={{fontFamily:"Syne,sans-serif",fontWeight:700,fontSize:15,color:T.ye,marginBottom:10}}>🔔 Rent reminders ({reminders.length})</div>
          {reminders.slice(0,5).map(r=>(
            <div key={r.id} style={{display:"flex",justifyContent:"space-between",fontSize:13,padding:"6px 0",borderBottom:`1px solid ${T.border}20`}}>
              <span>Tenant due · {r.daysLeft<=0?"overdue":`${r.daysLeft} day(s) left`}</span>
              <Chip color="yellow">{fmtCur(r.total)}</Chip>
            </div>
          ))}
          <button onClick={()=>setTab("rent")} style={{marginTop:10,background:"none",border:"none",color:T.acc,fontSize:12,cursor:"pointer",fontWeight:700}}>Open Rent →</button>
        </Box>
      )}
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(270px,1fr))",gap:16}}>
        <Box>
          <div style={{display:"flex",justifyContent:"space-between",marginBottom:14}}>
            <div style={{fontFamily:"Syne,sans-serif",fontWeight:700,fontSize:15}}>Room Occupancy</div>
            <button onClick={()=>setTab("rooms")} style={{background:"none",border:"none",color:T.acc,fontSize:12,cursor:"pointer",fontWeight:700}}>View →</button>
          </div>
          {rooms.map(r=>{const cnt=tenants.filter(t=>t.room_id===r.id).length; return(
            <div key={r.id} style={{marginBottom:12}}>
              <div style={{display:"flex",justifyContent:"space-between",fontSize:13,marginBottom:4}}><span style={{fontWeight:600}}>{r.name}</span><span style={{color:T.mu}}>{cnt}/{r.sharing_capacity}</span></div>
              <div style={{height:5,background:T.border,borderRadius:3}}><div style={{height:"100%",width:`${r.sharing_capacity?Math.min(cnt/r.sharing_capacity*100,100):0}%`,background:cnt>=r.sharing_capacity?T.re:T.acc,borderRadius:3,transition:"width 0.4s"}}/></div>
            </div>
          );})}
          {rooms.length===0&&<div style={{color:T.mu,fontSize:13}}>No rooms yet.</div>}
        </Box>
        <Box>
          <div style={{display:"flex",justifyContent:"space-between",marginBottom:14}}>
            <div style={{fontFamily:"Syne,sans-serif",fontWeight:700,fontSize:15}}>Pending Verifications</div>
            <button onClick={()=>setTab("rent")} style={{background:"none",border:"none",color:T.acc,fontSize:12,cursor:"pointer",fontWeight:700}}>Manage →</button>
          </div>
          {pendVerify.length===0?<div style={{color:T.gr,fontSize:13}}>✅ All verified!</div>
            :pendVerify.slice(0,5).map(r=>(
              <div key={r.id} style={{display:"flex",justifyContent:"space-between",padding:"7px 0",borderBottom:`1px solid ${T.border}20`,fontSize:13}}>
                <div><div style={{fontWeight:600,color:T.ye}}>{r.month}</div><div style={{fontSize:11,color:T.mu}}>{r.tenant_paid_note||"No note"}</div></div>
                <Chip color="yellow">{fmtCur(r.total)}</Chip>
              </div>
            ))}
        </Box>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════
   ROOMS
══════════════════════════════════════════════════ */
function Rooms() {
  const [rooms,setRooms]=useState([]);const [tenants,setTenants]=useState([]);const [ld,setLd]=useState(true);
  const [modal,setModal]=useState(null);const [form,setForm]=useState({name:"",floor:"",sharing_capacity:"2"});const [err,setErr]=useState("");const [sv,setSv]=useState(false);
  const load=useCallback(async()=>{setLd(true);try{const[r,t]=await Promise.all([sb.get("rooms","select=*&order=name"),sb.get(tenantsTbl(),tenantsQ("is_active=eq.true"))]);setRooms(r);setTenants(t);}catch(ex){toast.err(ex.message);}setLd(false);},[]);
  useEffect(()=>{load();},[load]);
  const save=async()=>{
    if(!form.name.trim()){setErr("Room name required.");return;}setSv(true);setErr("");
    try{
      if(modal.room) await sb.patch("rooms",`id=eq.${modal.room.id}`,{name:form.name.trim(),floor:form.floor,sharing_capacity:parseInt(form.sharing_capacity)||2});
      else await sb.post("rooms",{name:form.name.trim(),floor:form.floor,sharing_capacity:parseInt(form.sharing_capacity)||2});
      toast.ok(modal.room?"Room updated!":"Room added!");setModal(null);load(); await audit({type:"owner"}, modal.room?"room_update":"room_create",{name:form.name});
    }catch(ex){setErr(ex.message);}setSv(false);
  };
  const del=async r=>{
    if(tenants.some(t=>t.room_id===r.id)){toast.err("Remove all tenants first.");return;}
    const ok=await ask(`Delete room "${r.name}"?`);if(!ok)return;
    try{await sb.del("rooms",`id=eq.${r.id}`);toast.ok("Room deleted.");load();}catch(ex){toast.err(ex.message);}
  };
  if(ld) return <Loader/>;
  return (
    <div className="fa">
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:20}}>
        <div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:22}}>Rooms ({rooms.length})</div>
        <Btn onClick={()=>{setForm({name:"",floor:"",sharing_capacity:"2"});setErr("");setModal({});}}>+ Add Room</Btn>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(240px,1fr))",gap:14}}>
        {rooms.map(r=>{const occ=tenants.filter(t=>t.room_id===r.id);const full=occ.length>=r.sharing_capacity;return(
          <Box key={r.id}>
            <div style={{display:"flex",justifyContent:"space-between",marginBottom:12}}>
              <div><div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:17}}>{r.name}</div>{r.floor&&<div style={{fontSize:12,color:T.mu}}>{r.floor}</div>}</div>
              <Chip color={full?"red":"green"}>{full?"Full":"Available"}</Chip>
            </div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:12}}>
              <div style={{background:T.bg,borderRadius:8,padding:"8px 12px"}}><div style={{fontSize:10,color:T.mu,fontWeight:700,textTransform:"uppercase"}}>Sharing</div><div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:22,color:T.acc}}>{r.sharing_capacity}</div></div>
              <div style={{background:T.bg,borderRadius:8,padding:"8px 12px"}}><div style={{fontSize:10,color:T.mu,fontWeight:700,textTransform:"uppercase"}}>Occupied</div><div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:22,color:occ.length>0?T.gr:T.mu}}>{occ.length}</div></div>
            </div>
            <div style={{height:5,background:T.border,borderRadius:3,marginBottom:10}}><div style={{height:"100%",width:`${r.sharing_capacity?Math.min(occ.length/r.sharing_capacity*100,100):0}%`,background:full?T.re:T.acc,borderRadius:3}}/></div>
            {occ.length>0&&<div style={{fontSize:12,color:T.mu,marginBottom:12}}>{occ.map(t=>t.name?.split(" ")[0]).join(", ")}</div>}
            <div style={{display:"flex",gap:8}}>
              <Btn variant="outline" size="sm" onClick={()=>{setForm({name:r.name,floor:r.floor||"",sharing_capacity:String(r.sharing_capacity)});setErr("");setModal({room:r});}}>✏️ Edit</Btn>
              <Btn variant="ghost" size="sm" onClick={clickDel(del,r)} sx={{color:T.re,borderColor:`${T.re}30`}}>🗑️ Delete</Btn>
            </div>
          </Box>
        );})}
        {rooms.length===0&&<div style={{color:T.mu,fontSize:14}}>No rooms yet.</div>}
      </div>
      {modal&&<Modal title={modal.room?"Edit Room":"Add Room"} onClose={()=>setModal(null)}>
        <Inp label="Room Name" required value={form.name} onChange={v=>setForm({...form,name:v})} placeholder="e.g. Room 101"/>
        <Inp label="Floor (optional)" value={form.floor} onChange={v=>setForm({...form,floor:v})} placeholder="e.g. Ground Floor"/>
        <DD label="Sharing Capacity" value={form.sharing_capacity} onChange={v=>setForm({...form,sharing_capacity:v})} options={[1,2,3,4,5,6,7,8].map(n=>({value:String(n),label:`${n} Person${n>1?"s":""}`}))}/>
        <ErrBox err={err}/>
        <div style={{display:"flex",gap:10}}><Btn full onClick={save} loading={sv}>{modal.room?"Update":"Add Room"}</Btn><Btn variant="ghost" full onClick={()=>setModal(null)}>Cancel</Btn></div>
      </Modal>}
    </div>
  );
}

/* ══════════════════════════════════════════════════
   TENANTS
══════════════════════════════════════════════════ */
function Tenants() {
  const [tenants,setTenants]=useState([]);const [rooms,setRooms]=useState([]);const [search,setSearch]=useState("");const [ld,setLd]=useState(true);
  const [modal,setModal]=useState(null);  const [form,setForm]=useState({name:"",phone:"",email:"",room_id:"",username:"",password:"",rent_amount:"",join_date:today(),without_food:false});const [err,setErr]=useState("");const [sv,setSv]=useState(false);
  const load=useCallback(async()=>{setLd(true);try{await reloadMealPlan();const[t,r]=await Promise.all([sb.get(tenantsTbl(),`${tenantsQ()}&order=name`),sb.get("rooms","select=*&order=name")]);setTenants(t);setRooms(r);}catch(ex){toast.err(ex.message);}setLd(false);},[]);
  useEffect(()=>{load();},[load]);
  const active=tenants.filter(t=>t.is_active);const inactive=tenants.filter(t=>!t.is_active);
  const avail=rooms.filter(r=>canAssignRoom(active, r, modal?.tenant?.id));
  const save=async()=>{
    const isEdit=!!modal?.tenant;
    if(!form.name.trim()||!form.room_id||!form.username.trim()||!form.rent_amount||!form.phone.trim()){setErr("All * fields required.");return;}
    if(!normalizePhone(form.phone)){setErr("Enter a valid 10-digit mobile number for SMS reminders.");return;}
    const rent=parseMoney(form.rent_amount);
    if(rent==null){setErr("Enter a valid monthly rent (numbers only, e.g. 8000).");return;}
    if(!isEdit&&!form.password){setErr("Password required for new tenant.");return;}
    if(!isEdit&&active.some(t=>t.username.toLowerCase()===form.username.trim().toLowerCase())){setErr("Username already taken.");return;}
    const room=rooms.find(r=>r.id===form.room_id);
    if(!canAssignRoom(active, room, modal?.tenant?.id)){setErr(`Room "${room?.name}" is full.`);return;}
    setSv(true);setErr("");
    try{
      const base={name:form.name.trim(),phone:form.phone,email:form.email,room_id:form.room_id,rent_amount:rent,join_date:form.join_date};
      let tenantId;
      if(isEdit){
        const patch={...base};
        Object.assign(patch, tenantPasswordPayload(form.password, getDb().passwordField, hashPassword));
        await sb.patch("tenants",`id=eq.${modal.tenant.id}`,patch);
        tenantId=modal.tenant.id;
      } else {
        const created=await sb.post("tenants",{...base,username:form.username.trim(),...tenantPasswordPayload(form.password,getDb().passwordField,hashPassword),is_active:true});
        tenantId=created.id;
      }
      await setMealPlan(tenantId,!form.without_food);
      toast.ok(isEdit?"Updated!":"Tenant added!");setModal(null);load();
      await audit({type:"owner"}, isEdit?"tenant_update":"tenant_create",{username:form.username});
    }catch(ex){setErr(ex.message);}setSv(false);
  };
  const checkout=async t=>{const ok=await ask(`Check out "${t.name}"?`);if(!ok)return;try{await sb.patch("tenants",`id=eq.${t.id}`,{is_active:false});toast.ok("Checked out.");load();}catch(ex){toast.err(ex.message);}};
  const del=async t=>{const ok=await ask(`Permanently DELETE "${t.name}"? All their records will be deleted.`);if(!ok)return;try{await sb.del("tenants",`id=eq.${t.id}`);toast.ok("Deleted.");load();}catch(ex){toast.err(ex.message);}};
  const filtered=active.filter(t=>t.name.toLowerCase().includes(search.toLowerCase())||t.username.toLowerCase().includes(search.toLowerCase()));
  if(ld) return <Loader/>;
  return (
    <div className="fa">
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:18}}>
        <div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:22}}>Tenants</div>
        <Btn onClick={()=>{setForm({name:"",phone:"",email:"",room_id:"",username:"",password:"",rent_amount:"",join_date:today(),without_food:false});setErr("");setModal({});}}>+ Add Tenant</Btn>
      </div>
      <input value={search} onChange={ev=>setSearch(ev.target.value)} placeholder="🔍  Search…" style={{width:"100%",maxWidth:300,padding:"8px 13px",background:T.s1,border:`1px solid ${T.border}`,borderRadius:8,color:T.tx,fontSize:14,outline:"none",marginBottom:16}}/>
      <div style={{display:"flex",flexDirection:"column",gap:10}}>
        {filtered.map(t=>{const room=rooms.find(r=>r.id===t.room_id);return(
          <Box key={t.id} sx={{display:"flex",alignItems:"center",gap:12,flexWrap:"wrap"}}>
            <div style={{width:44,height:44,borderRadius:"50%",background:T.aD,display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:18,color:T.acc,flexShrink:0}}>{t.name[0].toUpperCase()}</div>
            <div style={{flex:1,minWidth:140}}><div style={{fontWeight:700,fontSize:15}}>{t.name}</div><div style={{fontSize:12,color:T.mu,marginTop:2}}>{t.phone&&`📱 ${t.phone}  `}@{t.username}</div></div>
            <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
              <Chip color="blue">{room?.name||"—"}</Chip><Chip color="green">{fmtCur(t.rent_amount)}/mo</Chip>
              {!hasMeals(t)&&<Chip color="yellow">Without food</Chip>}
              <Btn variant="outline" size="sm" onClick={()=>{setForm({name:t.name,phone:t.phone||"",email:t.email||"",room_id:t.room_id||"",username:t.username,password:"",rent_amount:formatMoneyInput(t.rent_amount),join_date:t.join_date||today(),without_food:isWithoutFoodFormChecked(t)});setErr("");setModal({tenant:t});}}>✏️ Edit</Btn>
              <Btn variant="ghost" size="sm" onClick={()=>checkout(t)}>Checkout</Btn>
              <Btn variant="ghost" size="sm" onClick={clickDel(del,t)} sx={{color:T.re,borderColor:`${T.re}30`}}>🗑️</Btn>
            </div>
          </Box>
        );})}
        {filtered.length===0&&<div style={{color:T.mu,fontSize:14}}>No active tenants.</div>}
      </div>
      {inactive.length>0&&<div style={{marginTop:26}}>
        <div style={{fontFamily:"Syne,sans-serif",fontWeight:700,fontSize:15,color:T.mu,marginBottom:12}}>Past Tenants ({inactive.length})</div>
        {inactive.map(t=>{const room=rooms.find(r=>r.id===t.room_id);return(
          <Box key={t.id} sx={{display:"flex",alignItems:"center",gap:12,marginBottom:8,opacity:0.65}}>
            <div style={{width:36,height:36,borderRadius:"50%",background:T.border,display:"flex",alignItems:"center",justifyContent:"center",color:T.mu,fontWeight:700}}>{t.name[0]}</div>
            <div style={{flex:1}}><div style={{fontSize:14,fontWeight:600}}>{t.name}</div><div style={{fontSize:12,color:T.mu}}>{room?.name} · {t.join_date}</div></div>
            <Chip color="red">Inactive</Chip>
            <Btn variant="ghost" size="sm" onClick={clickDel(del,t)} sx={{color:T.re,borderColor:`${T.re}30`}}>🗑️</Btn>
          </Box>
        );})}
      </div>}
      {modal&&<Modal title={modal.tenant?"Edit Tenant":"Add Tenant"} onClose={()=>setModal(null)}>
        <Inp label="Full Name" required value={form.name} onChange={v=>setForm({...form,name:v})} placeholder="e.g. Rahul Sharma"/>
        <Inp label="Mobile (SMS)" required value={form.phone} onChange={v=>setForm({...form,phone:v})} placeholder="9876543210"/>
        <Inp label="Email" value={form.email} onChange={v=>setForm({...form,email:v})} placeholder="rahul@email.com"/>
        <DD label="Assign Room" value={form.room_id} onChange={v=>setForm({...form,room_id:v})} options={[{value:"",label:"Select room…"},...avail.map(r=>{const cnt=roomOccupancy(active,r.id,modal?.tenant?.id);return {value:r.id,label:`${r.name} — ${cnt}/${r.sharing_capacity} occupied`};})]}/>
        <Inp label="Individual Monthly Rent (₹)" required value={form.rent_amount} onChange={v=>setForm({...form,rent_amount:v.replace(/[^\d.]/g,"")})} type="text" placeholder="e.g. 8000"/>
        <Inp label="Joining Date" value={form.join_date} onChange={v=>setForm({...form,join_date:v})} type="date"/>
        <div style={{marginBottom:14}}>
          <div style={{fontSize:11,color:T.mu,fontWeight:700,textTransform:"uppercase",marginBottom:8}}>Meal plan</div>
          <label style={{display:"flex",alignItems:"center",gap:10,marginBottom:8,cursor:"pointer",fontSize:14}}>
            <input type="radio" name="meal_plan" checked={!form.without_food} onChange={()=>setForm({...form,without_food:false})} style={{accentColor:T.acc}}/>
            <span><strong>With food</strong> — present/absent for lunch &amp; dinner</span>
          </label>
          <label style={{display:"flex",alignItems:"center",gap:10,cursor:"pointer",fontSize:14}}>
            <input type="radio" name="meal_plan" checked={form.without_food} onChange={()=>setForm({...form,without_food:true})} style={{accentColor:T.acc}}/>
            <span><strong>Without food</strong> — no meal attendance</span>
          </label>
        </div>
        <div style={{background:T.aD,borderRadius:8,padding:"8px 12px",marginBottom:14,fontSize:12,color:T.acc,fontWeight:600}}>🔐 Login Credentials</div>
        <Inp label="Username" required value={form.username} onChange={v=>setForm({...form,username:v})} placeholder="e.g. rahul.sharma" disabled={!!modal.tenant}/>
        <Inp label={modal.tenant?"New Password (leave blank to keep)":"Password"} required={!modal.tenant} value={form.password} onChange={v=>setForm({...form,password:v})} type="password" placeholder={modal.tenant?"Only fill to change":"Set a password"}/>
        <ErrBox err={err}/>
        <div style={{display:"flex",gap:10}}><Btn full onClick={save} loading={sv}>{modal.tenant?"Update":"Add Tenant"}</Btn><Btn variant="ghost" full onClick={()=>setModal(null)}>Cancel</Btn></div>
      </Modal>}
    </div>
  );
}

/* ══════════════════════════════════════════════════
   ATTENDANCE (owner)
══════════════════════════════════════════════════ */
function Attendance() {
  const [date,setDate]=useState(today());const [meal,setMeal]=useState("lunch");
  const [tenants,setTenants]=useState([]);const [rooms,setRooms]=useState([]);const [amap,setAmap]=useState({});const [ld,setLd]=useState(true);const [tog,setTog]=useState({});
  const mealTenants=tenantsWithMeals(tenants);
  const excluded=tenants.filter(t=>!hasMeals(t));
  useEffect(()=>{Promise.all([sb.get(tenantsTbl(),`${tenantsQ("is_active=eq.true")}&order=name`),sb.get("rooms","select=id,name")]).then(([t,r])=>{setTenants(t);setRooms(r);}).catch(ex=>toast.err(ex.message));},[]);
  const loadA=useCallback(async()=>{setLd(true);try{const rows=await sb.get("attendance",`select=tenant_id,meal,status&date=eq.${date}`);const m={};rows.forEach(a=>{m[`${a.tenant_id}_${a.meal}`]=a.status;});setAmap(m);}catch(ex){toast.err(ex.message);}setLd(false);},[date]);
  useEffect(()=>{loadA();},[loadA]);
  const get=(tid,m)=>amap[`${tid}_${m}`]??"present";
  const pc=m=>mealTenants.filter(t=>get(t.id,m)==="present").length;
  const toggle=async(tid,m)=>{
    const key=`${tid}_${m}`,cur=get(tid,m),next=cur==="present"?"absent":"present";
    setTog(p=>({...p,[key]:true}));setAmap(p=>({...p,[key]:next}));
    try{await sb.upsert("attendance",{tenant_id:tid,date,meal:m,status:next,updated_at:new Date().toISOString()},"tenant_id,date,meal");}
    catch(ex){setAmap(p=>({...p,[key]:cur}));toast.err(ex.message);}
    setTog(p=>({...p,[key]:false}));
  };
  const markAll=async(m,status)=>{
    if(!mealTenants.length)return;const prev={...amap};const upd={};mealTenants.forEach(t=>{upd[`${t.id}_${m}`]=status;});setAmap(p=>({...p,...upd}));
    try{await Promise.all(mealTenants.map(t=>sb.upsert("attendance",{tenant_id:t.id,date,meal:m,status,updated_at:new Date().toISOString()},"tenant_id,date,meal")));toast.ok(`All ${status} for ${m}.`);}
    catch(ex){setAmap(prev);toast.err(ex.message);}
  };
  return (
    <div className="fa">
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:18,flexWrap:"wrap",gap:12}}>
        <div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:22}}>Attendance</div>
        <input type="date" value={date} onChange={ev=>setDate(ev.target.value)} style={{padding:"8px 12px",background:T.s1,border:`1px solid ${T.border}`,borderRadius:8,color:T.tx,fontSize:13}}/>
      </div>
      <div style={{display:"flex",background:T.bg,borderRadius:10,padding:4,marginBottom:18,width:"fit-content",gap:3}}>
        {["lunch","dinner"].map(m=><button key={m} onClick={()=>setMeal(m)} style={{padding:"8px 24px",borderRadius:8,border:"none",cursor:"pointer",fontWeight:700,fontSize:13,background:meal===m?(m==="lunch"?T.acc:T.pu):"transparent",color:meal===m?"#fff":T.mu}}>{m==="lunch"?"🍛 Lunch":"🍽️ Dinner"}</button>)}
      </div>
      <Box sx={{marginBottom:18,background:T.s2,borderColor:`${meal==="lunch"?T.acc:T.pu}40`}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:14}}>
          <div>
            <div style={{fontSize:11,color:T.mu,fontWeight:700,textTransform:"uppercase",letterSpacing:0.6,marginBottom:4}}>{meal==="lunch"?"🍛 Lunch":"🍽️ Dinner"} · {date}</div>
            <div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:52,color:meal==="lunch"?T.acc:T.pu,lineHeight:1}}>{ld?"—":pc(meal)}</div>
            <div style={{color:T.mu,fontSize:13,marginTop:4}}>meals to prepare</div>
          </div>
          <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><Btn variant="success" size="sm" onClick={()=>markAll(meal,"present")}>All Present</Btn><Btn variant="ghost" size="sm" onClick={()=>markAll(meal,"absent")}>All Absent</Btn></div>
        </div>
      </Box>
      {excluded.length>0&&<div style={{background:T.yD,border:`1px solid ${T.ye}40`,borderRadius:8,padding:"10px 12px",fontSize:13,color:T.ye,marginBottom:14}}>{excluded.length} tenant(s) on <strong>without food</strong> — not shown here. Manage in <strong>Tenants</strong>.</div>}
      {ld?<Loader/>:(
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(190px,1fr))",gap:10}}>
          {mealTenants.map(t=>{const isP=get(t.id,meal)==="present",key=`${t.id}_${meal}`,room=rooms.find(r=>r.id===t.room_id);return(
            <div key={t.id} onClick={()=>!tog[key]&&toggle(t.id,meal)} style={{background:isP?T.gD:T.rD,border:`1px solid ${isP?T.gr:T.re}40`,borderRadius:11,padding:"11px 14px",cursor:tog[key]?"wait":"pointer",display:"flex",alignItems:"center",gap:10,userSelect:"none",transition:"all 0.15s",opacity:tog[key]?0.7:1}}>
              <div style={{width:38,height:38,borderRadius:"50%",background:isP?`${T.gr}25`:`${T.re}25`,display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:16,color:isP?T.gr:T.re,flexShrink:0}}>{t.name[0]}</div>
              <div style={{flex:1,minWidth:0}}><div style={{fontWeight:700,fontSize:13,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{t.name}</div><div style={{fontSize:11,color:T.mu}}>{room?.name}</div></div>
              <div style={{fontSize:10,fontWeight:800,padding:"3px 7px",borderRadius:10,background:isP?`${T.gr}20`:`${T.re}20`,color:isP?T.gr:T.re,flexShrink:0}}>{tog[key]?"…":isP?"✓ IN":"✗ OUT"}</div>
            </div>
          );})}
          {mealTenants.length===0&&<div style={{color:T.mu,fontSize:14}}>{tenants.length?"No tenants on the meal plan.":"No active tenants."}</div>}
        </div>
      )}
    </div>
  );
}

/* ══════════════════════════════════════════════════
   RENT
══════════════════════════════════════════════════ */
function Rent({isOwner=false,tenantId=null,user}) {
  const [month,setMonth]=useState(nowMonth());const [records,setRecords]=useState([]);const [tenants,setTenants]=useState([]);const [rooms,setRooms]=useState([]);
  const [cfg,setCfg]=useState({rent_due_day:"5",owner_upi:""});const [ld,setLd]=useState(true);const [genCfm,setGenCfm]=useState(false);
  const [payM,setPayM]=useState(null);const [payNote,setPayNote]=useState("");const [fp,setFp]=useState(false);
  const load=useCallback(async()=>{
    setLd(true);
    try{
      const qs=tenantId?`select=*&month=eq.${month}&tenant_id=eq.${tenantId}&order=created_at`:`select=*&month=eq.${month}&order=created_at`;
      const[recs,t,r,s]=await Promise.all([sb.get("rent_records",qs),isOwner?sb.get(tenantsTbl(),"select=id,name,room_id,rent_amount,is_active"):Promise.resolve([]),isOwner?sb.get("rooms","select=id,name"):Promise.resolve([]),sb.get("settings","select=key,value")]);
      setRecords(recs);setTenants(t);setRooms(r);const o={};s.forEach(({key,value})=>{o[key]=value;});setCfg(o);
    }catch(ex){toast.err(ex.message);}setLd(false);
  },[month,isOwner,tenantId]);
  useEffect(()=>{load();},[load]);
  const activeTenants=tenants.filter(t=>t.is_active);
  const hasRecord=new Set(records.map(r=>r.tenant_id));
  const missingRent=activeTenants.filter(t=>!hasRecord.has(t.id));
  const createRentFor=async(list)=>{
    if(!list.length)return;
    try{
      const created=await Promise.all(list.map(t=>{const rent=parseMoney(t.rent_amount)??0;return sb.post("rent_records",{tenant_id:t.id,month,base_rent:rent,ac_share:0,penalty_total:0,total:rent,due_date:dueDateForMonth(month,cfg.rent_due_day),tenant_paid:false,admin_verified:false});}));
      const byTenant=new Map(created.map(r=>[r.tenant_id,r.total]));
      try{
        const sms=await notifyRentGenerated(month,list,byTenant);
        toast.ok(`Rent created for ${list.length} tenant(s). ${summarizeSmsResult(sms)}.`);
        if(sms.failed.length) toast.err(sms.failed.slice(0,2).map(f=>`${f.name}: ${f.reason}`).join("; "));
      }catch(nx){
        toast.ok(`Rent created for ${list.length} tenant(s).`);
        toast.err(`Rent saved but SMS failed: ${nx.message}`);
      }
      setGenCfm(false);load();
      await audit({type:"owner"},"rent_generate",{month,count:list.length});
    }catch(ex){toast.err(ex.message);}
  };
  const generate=async()=>{
    if(!missingRent.length){toast.info("All active tenants already have rent for this month.");setGenCfm(false);return;}
    await createRentFor(missingRent);
  };
  const markPaid=async id=>{try{await sb.patch("rent_records",`id=eq.${id}`,{tenant_paid:true,tenant_paid_at:new Date().toISOString(),tenant_paid_note:payNote.trim()||null});toast.ok("Marked paid! Owner will verify.");setPayM(null);setPayNote("");load();await audit(user,"rent_mark_paid",{id});}catch(ex){toast.err(ex.message);}};
  const resetPaid=async id=>{const rec=records.find(r=>r.id===id);if(rec?.admin_verified){toast.err("Cannot reset — already verified.");return;}try{await sb.patch("rent_records",`id=eq.${id}`,{tenant_paid:false,tenant_paid_at:null,tenant_paid_note:null,admin_verified:false,admin_verified_at:null});toast.ok("Reset.");load();}catch(ex){toast.err(ex.message);}};
  const verify=async id=>{
    const rec=records.find(r=>r.id===id);
    const t=gt(rec?.tenant_id);
    const ok=await ask(`Are you sure you want to verify rent for ${t?.name||"this tenant"} (${fmtCur(rec?.total)}) for ${month}?`);
    if(!ok)return;
    try{await sb.patch("rent_records",`id=eq.${id}`,{admin_verified:true,admin_verified_at:new Date().toISOString()});toast.ok("Verified — marked as paid.");load();await audit({type:"owner"},"rent_verify",{id});}catch(ex){toast.err(ex.message);}
  };
  const unverify=async id=>{
    const rec=records.find(r=>r.id===id);
    const t=gt(rec?.tenant_id);
    const ok=await ask(`Are you sure you want to unverify rent for ${t?.name||"this tenant"} (${fmtCur(rec?.total)}) for ${month}?`);
    if(!ok)return;
    try{await sb.patch("rent_records",`id=eq.${id}`,{admin_verified:false,admin_verified_at:null});toast.ok("Unverified.");load();}catch(ex){toast.err(ex.message);}
  };
  const delRecord=async id=>{const ok=await ask("Delete this rent record?");if(!ok)return;try{await sb.del("rent_records",`id=eq.${id}`);toast.ok("Deleted.");load();}catch(ex){toast.err(ex.message);}};
  const notifyPending=async()=>{try{const r=await notifyRentPending(month);if(r.sent>0)toast.ok(summarizeSmsResult(r));else toast.info("No pending rent for this month.");if(r.failed.length)toast.err(r.failed.slice(0,2).map(f=>`${f.name}: ${f.reason}`).join("; "));}catch(ex){toast.err(ex.message);}};
  const pc=records.filter(r=>r.tenant_paid&&!r.admin_verified).length;
  const shown=fp?records.filter(r=>r.tenant_paid&&!r.admin_verified):records;
  const gt=tid=>tenants.find(t=>t.id===tid);
  const gr=tid=>{const t=gt(tid);return t?rooms.find(r=>r.id===t.room_id):null;};
  const rentStatus=rec=>{
    if(rec.admin_verified) return {label:"✓ Paid",color:"green"};
    if(rec.tenant_paid) return {label:"⏳ Pending verify",color:"yellow"};
    return {label:"Unpaid",color:"red"};
  };
  if(ld) return <Loader/>;
  return (
    <div className="fa">
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:18,flexWrap:"wrap",gap:10}}>
        <div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:22}}>Rent · {month}</div>
        {isOwner&&<div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          <Btn onClick={()=>setGenCfm(true)}>⚡ Generate</Btn>
          <Btn variant="warn" onClick={notifyPending}>📱 SMS rent pending</Btn>
        </div>}
      </div>
      <div style={{display:"flex",gap:10,alignItems:"center",marginBottom:16,flexWrap:"wrap"}}>
        <input type="month" value={month} onChange={ev=>setMonth(ev.target.value)} style={{padding:"8px 12px",background:T.s1,border:`1px solid ${T.border}`,borderRadius:8,color:T.tx,fontSize:14}}/>
        {isOwner&&pc>0&&<button onClick={()=>setFp(!fp)} style={{background:fp?T.yD:T.aD,border:`1px solid ${fp?T.ye:T.acc}40`,borderRadius:8,padding:"8px 13px",color:fp?T.ye:T.acc,fontWeight:700,fontSize:13,cursor:"pointer"}}>{fp?"Show All":`⚠️ ${pc} Need Verify`}</button>}
      </div>
      {isOwner&&genCfm&&<Box sx={{marginBottom:16,background:T.yD,borderColor:`${T.ye}40`}}>
        <div style={{fontWeight:700,marginBottom:6}}>Create rent for {month}?</div>
        <div style={{fontSize:13,color:T.mu,marginBottom:8}}>Creates records only for tenants who do not have rent this month ({missingRent.length}):</div>
        <div style={{fontSize:13,marginBottom:14,lineHeight:1.6}}>{missingRent.map(t=>t.name).join(", ")||"—"}</div>
        <div style={{display:"flex",gap:10}}><Btn onClick={generate}>Confirm</Btn><Btn variant="ghost" onClick={()=>setGenCfm(false)}>Cancel</Btn></div>
      </Box>}
      {isOwner&&missingRent.length>0&&<Box sx={{marginBottom:16,background:T.aD,borderColor:`${T.acc}40`}}>
        <div style={{fontWeight:700,marginBottom:8,color:T.acc}}>No rent for {month} ({missingRent.length})</div>
        <div style={{fontSize:13,color:T.mu,marginBottom:12}}>These tenants have no bill this month (e.g. after delete). Create rent individually or use Generate.</div>
        <div style={{display:"flex",flexDirection:"column",gap:8}}>
          {missingRent.map(t=>(
            <div key={t.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap"}}>
              <span style={{fontWeight:600}}>{t.name} <span style={{color:T.mu,fontWeight:400}}>· {fmtCur(t.rent_amount)}</span></span>
              <Btn size="sm" onClick={()=>createRentFor([t])}>Create rent</Btn>
            </div>
          ))}
        </div>
      </Box>}
      {shown.length===0&&!isOwner?<div style={{color:T.mu,fontSize:14}}>No rent bill for {month}. Ask the owner to create your rent record.</div>:shown.length===0?<div style={{color:T.mu,fontSize:14}}>No rent records for {month}. Use Generate or Create rent above for missing tenants.</div>:(
        <div style={{overflowX:"auto",borderRadius:12,border:`1px solid ${T.border}`}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:13,minWidth:isOwner?700:400}}>
            <thead><tr>
              {isOwner&&<><th style={TH}>Tenant</th><th style={TH}>Room</th></>}
              <th style={TH}>Base</th><th style={TH}>AC</th><th style={TH}>Fine</th><th style={TH}>Total</th><th style={TH}>Status</th>
              {isOwner&&<th style={TH}>Verify</th>}
              <th style={TH}>Actions</th>
            </tr></thead>
            <tbody>{shown.map(rec=>{const t=gt(rec.tenant_id),room=gr(rec.tenant_id);const upi=!isOwner&&!rec.tenant_paid?upiPayLink(cfg.owner_upi,rec.total,`Rent ${month}`):null;return(
              <tr key={rec.id} style={{borderBottom:`1px solid ${T.border}20`}}>
                {isOwner&&<><td style={TD}><div style={{fontWeight:700}}>{t?.name||"—"}</div></td><td style={TD}><span style={{color:T.mu}}>{room?.name||"—"}</span></td></>}
                <td style={TD}>{fmtCur(rec.base_rent)}</td>
                <td style={TD}><span style={{color:rec.ac_share>0?T.bl:T.mu}}>{rec.ac_share>0?fmtCur(rec.ac_share):"—"}</span></td>
                <td style={TD}><span style={{color:rec.penalty_total>0?T.re:T.mu}}>{rec.penalty_total>0?fmtCur(rec.penalty_total):"—"}</span></td>
                <td style={TD}><span style={{fontFamily:"Syne,sans-serif",fontWeight:800,color:T.acc}}>{fmtCur(rec.total)}</span></td>
                <td style={TD}>
                  {(()=>{const s=rentStatus(rec);return <Chip color={s.color}>{s.label}</Chip>;})()}
                  {rec.tenant_paid&&rec.tenant_paid_note&&<div style={{fontSize:10,color:T.mu,marginTop:3,maxWidth:150}}>{rec.tenant_paid_note}</div>}
                </td>
                {isOwner&&<td style={TD}>{rec.tenant_paid&&!rec.admin_verified?<Btn variant="success" size="sm" onClick={()=>verify(rec.id)}>✓ Verify</Btn>:rec.admin_verified?<Btn variant="ghost" size="sm" onClick={()=>unverify(rec.id)}>Unverify</Btn>:<span style={{color:T.mu,fontSize:12}}>Awaiting</span>}</td>}
                <td style={TD}><div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
                  {upi&&<a href={upi} style={{padding:"5px 12px",background:T.aD,border:`1px solid ${T.acc}40`,borderRadius:8,color:T.acc,fontSize:12,fontWeight:700,textDecoration:"none"}}>UPI Pay</a>}
                  {!isOwner&&!rec.tenant_paid&&<Btn variant="success" size="sm" onClick={()=>setPayM(rec.id)}>💳 Paid</Btn>}
                  {!isOwner&&rec.tenant_paid&&!rec.admin_verified&&<Btn variant="ghost" size="sm" onClick={()=>resetPaid(rec.id)}>Undo</Btn>}
                  {isOwner&&rec.tenant_paid&&<Btn variant="ghost" size="sm" onClick={()=>resetPaid(rec.id)}>Reset</Btn>}
                  {isOwner&&<Btn variant="ghost" size="sm" onClick={clickDel(delRecord,rec.id)} sx={{color:T.re,borderColor:`${T.re}30`}}>🗑️</Btn>}
                </div></td>
              </tr>
            );})}
            </tbody>
          </table>
        </div>
      )}
      {payM&&<Modal title="Mark as Paid" onClose={()=>{setPayM(null);setPayNote("");}}>
        <div style={{background:T.gD,border:`1px solid ${T.gr}30`,borderRadius:8,padding:"10px 13px",fontSize:13,color:T.gr,marginBottom:14}}>Add GPay TXN ID so owner can verify easily.</div>
        <TA label="Payment Note (optional)" value={payNote} onChange={setPayNote} rows={3} placeholder="e.g. GPay TXN: 123456789"/>
        <div style={{display:"flex",gap:10}}><Btn full onClick={()=>markPaid(payM)}>Confirm Payment</Btn><Btn variant="ghost" full onClick={()=>{setPayM(null);setPayNote("");}}>Cancel</Btn></div>
      </Modal>}
    </div>
  );
}

/* ══════════════════════════════════════════════════
   AC BILLS
══════════════════════════════════════════════════ */
function ACBills() {
  const [bills,setBills]=useState([]);const [rooms,setRooms]=useState([]);const [tenants,setTenants]=useState([]);
  const [modal,setModal]=useState(false);const [form,setForm]=useState({room_id:"",month:nowMonth(),total_bill:""});const [err,setErr]=useState("");const [ld,setLd]=useState(true);const [sv,setSv]=useState(false);
  const load=useCallback(async()=>{setLd(true);try{const[b,r,t]=await Promise.all([sb.get("ac_bills","select=*&order=created_at.desc"),sb.get("rooms","select=id,name,sharing_capacity&order=name"),sb.get(tenantsTbl(),"select=id,room_id&is_active=eq.true")]);setBills(b);setRooms(r);setTenants(t);}catch(ex){toast.err(ex.message);}setLd(false);},[]);
  useEffect(()=>{load();},[load]);
  const sr=rooms.find(r=>r.id===form.room_id);const ac=sr?tenants.filter(t=>t.room_id===sr.id).length:0;const prev=sr&&form.total_bill&&ac>0?Math.ceil((parseMoney(form.total_bill)??0)/ac):null;
  const save=async()=>{
    if(!form.room_id||!form.total_bill){setErr("All fields required.");return;}if(ac===0){setErr("No active tenants in this room.");return;}
    setSv(true);setErr("");
    try{const bill=parseMoney(form.total_bill);if(bill==null){setErr("Enter a valid bill amount.");return;}const pp=Math.ceil(bill/ac);await sb.post("ac_bills",{room_id:form.room_id,month:form.month,total_bill:bill,actual_tenants:ac,per_person:pp,applied_to_rent:false});toast.ok("AC bill saved!");setModal(false);setForm({room_id:"",month:form.month,total_bill:""});load();}
    catch(ex){setErr(ex.message);}setSv(false);
  };
  const apply=async bill=>{
    const rt=tenants.filter(t=>t.room_id===bill.room_id);if(!rt.length){toast.err("No active tenants.");return;}
    try{const recs=await sb.get("rent_records",`select=id,ac_share,total,admin_verified&month=eq.${bill.month}&tenant_id=in.(${rt.map(t=>t.id).join(",")})`);if(!recs.length){toast.err("No rent records for this month. Generate rent first!");return;}
    if(recs.some(r=>r.admin_verified)){toast.err("Cannot apply — some rent records are already verified.");return;}
    await Promise.all(recs.map(r=>sb.patch("rent_records",`id=eq.${r.id}`,{ac_share:(r.ac_share||0)+bill.per_person,total:r.total+bill.per_person})));
    await sb.patch("ac_bills",`id=eq.${bill.id}`,{applied_to_rent:true});toast.ok(`${fmtCur(bill.per_person)}/person applied!`);load();}
    catch(ex){toast.err(ex.message);}
  };
  const del=async bill=>{const ok=await ask(`Delete AC bill for ${bill.month}?`);if(!ok)return;try{await sb.del("ac_bills",`id=eq.${bill.id}`);toast.ok("Deleted.");load();}catch(ex){toast.err(ex.message);}};
  if(ld) return <Loader/>;
  return (
    <div className="fa">
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16}}><div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:22}}>AC Bills</div><Btn onClick={()=>{setErr("");setModal(true);}}>+ Add AC Bill</Btn></div>
      <div style={{background:T.bD,border:`1px solid ${T.bl}30`,borderRadius:10,padding:"11px 15px",fontSize:13,color:T.bl,marginBottom:18}}>💡 Split by <strong>actual occupancy</strong> — if 3 of 4 beds filled, divides by 3, not 4.</div>
      <div style={{display:"flex",flexDirection:"column",gap:14}}>
        {bills.map(b=>{const room=rooms.find(r=>r.id===b.room_id);return(
          <Box key={b.id}>
            <div style={{display:"flex",justifyContent:"space-between",marginBottom:14,flexWrap:"wrap",gap:10}}>
              <div><div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:17}}>{room?.name||"—"} · {b.month}</div><div style={{fontSize:12,color:T.mu,marginTop:2}}>Split among {b.actual_tenants} actual tenant{b.actual_tenants!==1?"s":""}</div></div>
              <Chip color={b.applied_to_rent?"green":"yellow"}>{b.applied_to_rent?"✓ Applied":"Not Applied"}</Chip>
            </div>
            <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:10,marginBottom:14}}>
              {[["❄️ Total",fmtCur(b.total_bill),T.bl],[`÷ ${b.actual_tenants}`,b.actual_tenants+" tenants",T.mu],["= Per Person",fmtCur(b.per_person),T.acc]].map(([lbl,val,col])=>(
                <div key={lbl} style={{background:T.bg,borderRadius:8,padding:"9px 12px"}}><div style={{fontSize:10,color:T.mu,fontWeight:700,marginBottom:3}}>{lbl}</div><div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:17,color:col}}>{val}</div></div>
              ))}
            </div>
            <div style={{display:"flex",gap:8}}>
              {!b.applied_to_rent&&<Btn size="sm" onClick={()=>apply(b)}>Apply to Rent · {b.month}</Btn>}
              <Btn variant="ghost" size="sm" onClick={clickDel(del,b)} sx={{color:T.re,borderColor:`${T.re}30`}}>🗑️ Delete</Btn>
            </div>
          </Box>
        );})}
        {bills.length===0&&<div style={{color:T.mu,fontSize:14}}>No AC bills yet.</div>}
      </div>
      {modal&&<Modal title="Add AC Bill" onClose={()=>setModal(false)}>
        <DD label="Room" value={form.room_id} onChange={v=>setForm({...form,room_id:v})} options={[{value:"",label:"Select room…"},...rooms.map(r=>{const cnt=tenants.filter(t=>t.room_id===r.id).length;return {value:r.id,label:`${r.name} (${cnt} active / ${r.sharing_capacity} cap)` };})]}/>
        <Inp label="Month" value={form.month} onChange={v=>setForm({...form,month:v})} type="month"/>
        <Inp label="Total AC Bill (₹)" required value={form.total_bill} onChange={v=>setForm({...form,total_bill:v.replace(/[^\d.]/g,"")})} type="text" placeholder="e.g. 2400"/>
        {prev!==null&&<div style={{background:T.aD,border:`1px solid ${T.acc}30`,borderRadius:10,padding:14,marginBottom:14}}><div style={{fontSize:12,color:T.mu,marginBottom:4}}>{sr?.name} — {ac} actual tenants:</div><div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:26,color:T.acc}}>{fmtCur(prev)} <span style={{fontSize:14,color:T.mu,fontWeight:400}}>per person</span></div></div>}
        {form.room_id&&ac===0&&<div style={{background:T.rD,borderRadius:8,padding:"8px 12px",fontSize:13,color:T.re,marginBottom:14}}>⚠️ No active tenants in this room.</div>}
        <ErrBox err={err}/><div style={{display:"flex",gap:10}}><Btn full onClick={save} loading={sv}>Save Bill</Btn><Btn variant="ghost" full onClick={()=>setModal(false)}>Cancel</Btn></div>
      </Modal>}
    </div>
  );
}

/* ══════════════════════════════════════════════════
   PENALTIES
══════════════════════════════════════════════════ */
function Penalties() {
  const [pens,setPens]=useState([]);const [tenants,setTenants]=useState([]);const [modal,setModal]=useState(false);
  const [form,setForm]=useState({tenant_id:"",amount:"",reason:"",month:nowMonth()});const [err,setErr]=useState("");const [ld,setLd]=useState(true);const [sv,setSv]=useState(false);
  const load=useCallback(async()=>{setLd(true);try{const[p,t]=await Promise.all([sb.get("penalties","select=*&order=created_at.desc"),sb.get(tenantsTbl(),`${tenantsQ()}&is_active=eq.true&order=name`)]);setPens(p);setTenants(t);}catch(ex){toast.err(ex.message);}setLd(false);},[]);
  useEffect(()=>{load();},[load]);
  const save=async()=>{
    if(!form.tenant_id||!form.amount||!form.reason.trim()){setErr("All fields required.");return;}setSv(true);setErr("");
    try{const amount=parseMoney(form.amount);if(amount==null){setErr("Enter a valid fine amount.");return;}await sb.post("penalties",{tenant_id:form.tenant_id,amount,reason:form.reason.trim(),month:form.month,added_to_rent:false});toast.ok("Fine issued!");setModal(false);setForm({tenant_id:"",amount:"",reason:"",month:nowMonth()});load();}
    catch(ex){setErr(ex.message);}setSv(false);
  };
  const apply=async pen=>{
    try{const recs=await sb.get("rent_records",`select=id,penalty_total,total,admin_verified&tenant_id=eq.${pen.tenant_id}&month=eq.${pen.month}`);if(!recs.length){toast.err("No rent record for this month. Generate rent first!");return;}const rec=recs[0];
    try{assertRentEditable(rec);}catch(ex){toast.err(ex.message);return;}
    await sb.patch("rent_records",`id=eq.${rec.id}`,{penalty_total:(rec.penalty_total||0)+pen.amount,total:rec.total+pen.amount});
    await sb.patch("penalties",`id=eq.${pen.id}`,{added_to_rent:true});toast.ok(`${fmtCur(pen.amount)} added to rent!`);load();}
    catch(ex){toast.err(ex.message);}
  };
  const del=async pen=>{const t=tenants.find(t=>t.id===pen.tenant_id);const ok=await ask(`Delete fine for "${t?.name||"—"}"?`);if(!ok)return;try{await sb.del("penalties",`id=eq.${pen.id}`);toast.ok("Deleted.");load();}catch(ex){toast.err(ex.message);}};
  if(ld) return <Loader/>;
  return (
    <div className="fa">
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16}}><div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:22}}>Fines & Penalties</div><Btn onClick={()=>{setErr("");setModal(true);}}>+ Issue Fine</Btn></div>
      {pens.length===0?<div style={{color:T.mu,fontSize:14}}>No fines issued yet.</div>:(
        <div style={{display:"flex",flexDirection:"column",gap:12}}>
          {pens.map(p=>{const t=tenants.find(t=>t.id===p.tenant_id);return(
            <Box key={p.id} sx={{borderColor:p.added_to_rent?T.border:`${T.re}40`}}>
              <div style={{display:"flex",alignItems:"flex-start",gap:12,flexWrap:"wrap"}}>
                <div style={{width:42,height:42,borderRadius:"50%",background:T.rD,display:"flex",alignItems:"center",justifyContent:"center",fontSize:20,flexShrink:0}}>⚖️</div>
                <div style={{flex:1,minWidth:150}}><div style={{fontWeight:700,fontSize:15}}>{t?.name||"—"}</div><div style={{fontSize:13,marginTop:2}}>{p.reason}</div><div style={{fontSize:11,color:T.mu,marginTop:2}}>Month: {p.month} · {p.created_at?.split("T")[0]}</div></div>
                <div style={{display:"flex",flexDirection:"column",alignItems:"flex-end",gap:8}}>
                  <span style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:22,color:T.re}}>{fmtCur(p.amount)}</span>
                  <Chip color={p.added_to_rent?"green":"red"}>{p.added_to_rent?"✓ Added to Rent":"Not Applied"}</Chip>
                  <div style={{display:"flex",gap:8}}>
                    {!p.added_to_rent&&<Btn variant="danger" size="sm" onClick={()=>apply(p)}>Add to Rent</Btn>}
                    <Btn variant="ghost" size="sm" onClick={clickDel(del,p)} sx={{color:T.re,borderColor:`${T.re}30`}}>🗑️ Delete</Btn>
                  </div>
                </div>
              </div>
            </Box>
          );})}
        </div>
      )}
      {modal&&<Modal title="Issue Fine" onClose={()=>setModal(false)}>
        <DD label="Tenant" value={form.tenant_id} onChange={v=>setForm({...form,tenant_id:v})} options={[{value:"",label:"Select tenant…"},...tenants.map(t=>({value:t.id,label:t.name}))]}/>
        <Inp label="Fine Amount (₹)" required value={form.amount} onChange={v=>setForm({...form,amount:v.replace(/[^\d.]/g,"")})} type="text" placeholder="e.g. 500"/>
        <Inp label="Month" value={form.month} onChange={v=>setForm({...form,month:v})} type="month"/>
        <TA label="Reason" required value={form.reason} onChange={v=>setForm({...form,reason:v})} rows={3} placeholder="e.g. Damage to property…"/>
        <ErrBox err={err}/><div style={{display:"flex",gap:10}}><Btn full onClick={save} loading={sv}>Issue Fine</Btn><Btn variant="ghost" full onClick={()=>setModal(false)}>Cancel</Btn></div>
      </Modal>}
    </div>
  );
}

/* ══════════════════════════════════════════════════
   INFO
══════════════════════════════════════════════════ */
function Info({ownerMode=false}) {
  const [cfg,setCfg]=useState({});const [ld,setLd]=useState(true);const [sv,setSv]=useState(false);
  useEffect(()=>{sb.get("settings","select=key,value").then(rows=>{const o={};rows.forEach(({key,value})=>{o[key]=value||"";});setCfg(o);setLd(false);}).catch(ex=>{toast.err(ex.message);setLd(false);});},[]);
  const set=(k,v)=>setCfg(p=>({...p,[k]:v}));
  const saveAll=async()=>{setSv(true);try{await Promise.all(Object.entries(cfg).map(([key,value])=>sb.upsert("settings",{key,value:""+value},"key")));toast.ok("Saved!");}catch(ex){toast.err(ex.message);}setSv(false);};
  if(ld) return <Loader/>;
  return (
    <div className="fa">
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:20}}><div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:22}}>Info & Rules</div>{ownerMode&&<Btn onClick={saveAll} loading={sv}>Save All</Btn>}</div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(260px,1fr))",gap:16,marginBottom:16}}>
        <Box>
          <div style={{fontFamily:"Syne,sans-serif",fontWeight:700,fontSize:15,color:T.acc,marginBottom:14}}>🏠 Owner Contact</div>
          {ownerMode?<><Inp label="Owner Name" value={cfg.owner_name||""} onChange={v=>set("owner_name",v)} placeholder="Your name"/><Inp label="Phone / WhatsApp" value={cfg.owner_phone||""} onChange={v=>set("owner_phone",v)} placeholder="+91 98765 43210"/><Inp label="UPI / GPay ID" value={cfg.owner_upi||""} onChange={v=>set("owner_upi",v)} placeholder="owner@ybl"/></>
          :<><div style={{fontSize:14,fontWeight:700,marginBottom:10}}>{cfg.owner_name||"—"}</div>
            {cfg.owner_phone&&<a href={`tel:${cfg.owner_phone}`} style={{display:"flex",alignItems:"center",gap:8,padding:"10px 13px",background:T.gD,border:`1px solid ${T.gr}30`,borderRadius:8,color:T.gr,fontWeight:700,fontSize:14,textDecoration:"none",marginBottom:8}}>📞 {cfg.owner_phone}</a>}
            {cfg.owner_phone&&<a href={`https://wa.me/${cfg.owner_phone?.replace(/\D/g,"")}`} target="_blank" rel="noreferrer" style={{display:"flex",alignItems:"center",gap:8,padding:"10px 13px",background:T.gD,border:`1px solid ${T.gr}30`,borderRadius:8,color:T.gr,fontWeight:700,fontSize:14,textDecoration:"none",marginBottom:8}}>💬 WhatsApp</a>}
            {cfg.owner_upi&&<div style={{background:T.aD,borderRadius:8,padding:"8px 12px",fontSize:13,color:T.acc}}>💳 Pay via: <strong>{cfg.owner_upi}</strong></div>}
          </>}
        </Box>
        <Box>
          <div style={{fontFamily:"Syne,sans-serif",fontWeight:700,fontSize:15,color:T.bl,marginBottom:14}}>👨‍🍳 Cook Contact</div>
          {ownerMode?<><Inp label="Cook Name" value={cfg.cook_name||""} onChange={v=>set("cook_name",v)} placeholder="Cook's name"/><Inp label="Cook Phone" value={cfg.cook_phone||""} onChange={v=>set("cook_phone",v)} placeholder="+91 98765 43210"/><Inp label="Meal Timings" value={cfg.cook_meal_info||""} onChange={v=>set("cook_meal_info",v)} placeholder="Lunch 12–2 PM, Dinner 8–10 PM"/></>
          :<><div style={{fontSize:14,fontWeight:700,marginBottom:8}}>{cfg.cook_name||"—"}</div>
            {cfg.cook_meal_info&&<div style={{fontSize:13,color:T.mu,marginBottom:8}}>⏰ {cfg.cook_meal_info}</div>}
            {cfg.cook_phone&&<a href={`tel:${cfg.cook_phone}`} style={{display:"flex",alignItems:"center",gap:8,padding:"10px 13px",background:T.bD,border:`1px solid ${T.bl}30`,borderRadius:8,color:T.bl,fontWeight:700,fontSize:14,textDecoration:"none"}}>📞 {cfg.cook_phone}</a>}
          </>}
        </Box>
      </div>
      <Box>
        <div style={{fontFamily:"Syne,sans-serif",fontWeight:700,fontSize:15,color:T.pu,marginBottom:14}}>📜 House Rules</div>
        {ownerMode?<TA value={cfg.rule_book||""} onChange={v=>set("rule_book",v)} rows={10} placeholder="Enter house rules…"/>
          :<div style={{whiteSpace:"pre-line",fontSize:14,lineHeight:1.8}}>{cfg.rule_book||"No rules posted yet."}</div>}
      </Box>
    </div>
  );
}

/* ══════════════════════════════════════════════════
   SETTINGS
══════════════════════════════════════════════════ */
function Settings() {
  const [cfg,setCfg]=useState({});const [op,setOp]=useState("");const [cp,setCp]=useState("");const [ld,setLd]=useState(true);
  useEffect(()=>{sb.get("settings","select=key,value").then(rows=>{const o={};rows.forEach(({key,value})=>{o[key]=value||"";});setCfg(o);setLd(false);}).catch(ex=>{toast.err(ex.message);setLd(false);});},[]);
  const saveCfg=async()=>{try{await Promise.all(Object.entries(cfg).map(([key,value])=>sb.upsert("settings",{key,value:""+value},"key")));toast.ok("Saved!");}catch(ex){toast.err(ex.message);}};
  const chPass=async(role,pass,reset)=>{if(!pass.trim()||pass.length<6){toast.err("Password must be at least 6 characters.");return;}try{await changeAppUserPassword(role,pass.trim());toast.ok("Password updated!");reset("");}catch(ex){toast.err(ex.message);}};
  if(ld) return <Loader/>;
  return (
    <div className="fa">
      <div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:22,marginBottom:22}}>Settings</div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(260px,1fr))",gap:16}}>
        <Box><div style={{fontFamily:"Syne,sans-serif",fontWeight:700,fontSize:15,marginBottom:14}}>💰 Rent Settings</div><Inp label="Due Day (1-31)" value={cfg.rent_due_day||"5"} onChange={v=>setCfg({...cfg,rent_due_day:v})} type="number" min="1" max="31"/><Inp label="Reminder Days Before Due" value={cfg.reminder_days||"3"} onChange={v=>setCfg({...cfg,reminder_days:v})} type="number"/><Btn full onClick={saveCfg}>Save Settings</Btn></Box>
        <Box><div style={{fontFamily:"Syne,sans-serif",fontWeight:700,fontSize:15,marginBottom:14}}>🔐 Owner Password</div><Inp label="New Password" value={op} onChange={setOp} type="password" placeholder="Enter new password"/><Btn full onClick={()=>chPass("owner",op,setOp)}>Update Owner Password</Btn></Box>
        <Box><div style={{fontFamily:"Syne,sans-serif",fontWeight:700,fontSize:15,marginBottom:14}}>👨‍🍳 Cook Password</div><Inp label="New Password" value={cp} onChange={setCp} type="password" placeholder="Enter new password"/><Btn full onClick={()=>chPass("cook",cp,setCp)}>Update Cook Password</Btn></Box>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════
   COOK PANEL
══════════════════════════════════════════════════ */
function CookPanel({onLogout}) {
  const [date,setDate]=useState(today());const [meal,setMeal]=useState("lunch");
  const [tenants,setTenants]=useState([]);const [rooms,setRooms]=useState([]);const [amap,setAmap]=useState({});const [ld,setLd]=useState(true);
  const mealTenants=tenantsWithMeals(tenants);
  useEffect(()=>{Promise.all([sb.get(tenantsTbl(),`${tenantsQ("is_active=eq.true")}&order=name`),sb.get("rooms","select=id,name")]).then(([t,r])=>{setTenants(t);setRooms(r);}).catch(ex=>toast.err(ex.message));},[]);
  useEffect(()=>{setLd(true);sb.get("attendance",`select=tenant_id,meal,status&date=eq.${date}`).then(rows=>{const m={};rows.forEach(a=>{m[`${a.tenant_id}_${a.meal}`]=a.status;});setAmap(m);setLd(false);}).catch(ex=>{toast.err(ex.message);setLd(false);});},[date]);
  const get=(tid,m)=>amap[`${tid}_${m}`]??"present";
  const pl=m=>mealTenants.filter(t=>get(t.id,m)==="present");
  const al=m=>mealTenants.filter(t=>get(t.id,m)==="absent");
  return (
    <div style={{minHeight:"100vh",background:T.bg,display:"flex",flexDirection:"column"}}>
      <Hdr role="Cook" onLogout={onLogout}/>
      <main style={{flex:1,overflowY:"auto",padding:18,maxWidth:780,margin:"0 auto",width:"100%"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:18,flexWrap:"wrap",gap:12}}>
          <div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:22}}>Meal Count</div>
          <input type="date" value={date} onChange={ev=>setDate(ev.target.value)} style={{padding:"8px 12px",background:T.s1,border:`1px solid ${T.border}`,borderRadius:8,color:T.tx,fontSize:13}}/>
        </div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14,marginBottom:20}}>
          {[{m:"lunch",icon:"🍛",label:"Lunch",col:T.acc},{m:"dinner",icon:"🍽️",label:"Dinner",col:T.pu}].map(({m,icon,label,col})=>(
            <div key={m} onClick={()=>setMeal(m)} style={{background:meal===m?`${col}18`:T.s1,border:`2px solid ${meal===m?col:T.border}`,borderRadius:16,padding:"22px 14px",textAlign:"center",cursor:"pointer",transition:"all 0.2s"}}>
              <div style={{fontSize:36}}>{icon}</div>
              <div style={{fontSize:11,color:T.mu,fontWeight:700,textTransform:"uppercase",marginTop:8}}>{label} — Meals for</div>
              <div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:56,color:col,lineHeight:1.1,marginTop:4}}>{ld?"—":pl(m).length}</div>
              <div style={{fontSize:13,color:T.mu,marginTop:4}}>{al(m).length} absent · {mealTenants.length} on meal plan</div>
            </div>
          ))}
        </div>
        <div style={{display:"flex",background:T.bg,borderRadius:10,padding:4,marginBottom:14,width:"fit-content",gap:3}}>
          {["lunch","dinner"].map(m=><button key={m} onClick={()=>setMeal(m)} style={{padding:"8px 22px",borderRadius:8,border:"none",cursor:"pointer",fontWeight:700,fontSize:13,background:meal===m?(m==="lunch"?T.acc:T.pu):"transparent",color:meal===m?"#fff":T.mu}}>{m==="lunch"?"🍛 Lunch":"🍽️ Dinner"}</button>)}
        </div>
        {ld?<Loader/>:(
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14}}>
            <Box><div style={{fontFamily:"Syne,sans-serif",fontWeight:700,color:T.gr,marginBottom:12}}>✅ Present ({pl(meal).length})</div>{pl(meal).length===0?<div style={{color:T.mu,fontSize:13}}>No one present</div>:pl(meal).map(t=>{const room=rooms.find(r=>r.id===t.room_id);return <div key={t.id} style={{display:"flex",justifyContent:"space-between",padding:"7px 0",borderBottom:`1px solid ${T.border}20`,fontSize:14}}><span style={{fontWeight:600}}>{t.name}</span><span style={{fontSize:12,color:T.mu}}>{room?.name}</span></div>;})}</Box>
            <Box><div style={{fontFamily:"Syne,sans-serif",fontWeight:700,color:T.re,marginBottom:12}}>❌ Absent ({al(meal).length})</div>{al(meal).length===0?<div style={{color:T.mu,fontSize:13}}>No one absent</div>:al(meal).map(t=>{const room=rooms.find(r=>r.id===t.room_id);return <div key={t.id} style={{display:"flex",justifyContent:"space-between",padding:"7px 0",borderBottom:`1px solid ${T.border}20`,fontSize:14,opacity:0.75}}><span>{t.name}</span><span style={{fontSize:12,color:T.mu}}>{room?.name}</span></div>;})}</Box>
          </div>
        )}
      </main>
    </div>
  );
}

/* ══════════════════════════════════════════════════
   TENANT MEALS
══════════════════════════════════════════════════ */
function TenantMeals({tenant}) {
  const [date,setDate]=useState(today());const [amap,setAmap]=useState({});const [hist,setHist]=useState([]);const [tog,setTog]=useState({});
  const days=L7();
  const onMeals=hasMeals(tenant);
  const loadDay=useCallback(async()=>{if(!onMeals)return;const rows=await sb.get("attendance",`select=meal,status&tenant_id=eq.${tenant.id}&date=eq.${date}`);const m={};rows.forEach(a=>{m[a.meal]=a.status;});setAmap(m);},[date,tenant.id,onMeals]);
  const loadHist=useCallback(async()=>{if(!onMeals)return;const rows=await sb.get("attendance",`select=date,meal,status&tenant_id=eq.${tenant.id}&date=gte.${days[0]}&date=lte.${days[6]}`);setHist(rows);},[tenant.id,onMeals,days]);
  useEffect(()=>{loadDay();loadHist();},[loadDay,loadHist]);
  const get=m=>amap[m]??"present";
  const gh=(d,m)=>{const r=hist.find(a=>a.date===d&&a.meal===m);return r?r.status:"present";};
  const td=today();
  const canEdit=date===td;
  const toggle=async m=>{
    if(!canEdit){toast.info("You can only change today's meals.");return;}
    const c=get(m),next=c==="present"?"absent":"present";
    setTog(p=>({...p,[m]:true}));setAmap(p=>({...p,[m]:next}));
    try{await sb.upsert("attendance",{tenant_id:tenant.id,date,meal:m,status:next,updated_at:new Date().toISOString()},"tenant_id,date,meal");loadHist();}
    catch(ex){setAmap(p=>({...p,[m]:c}));toast.err(ex.message);}
    setTog(p=>({...p,[m]:false}));
  };
  if(!onMeals) return (
    <div className="fa">
      <div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:22,marginBottom:12}}>Meals</div>
      <Box>
        <div style={{fontSize:15,fontWeight:700,marginBottom:8}}>🚫 Without food plan</div>
        <p style={{fontSize:14,color:T.mu,lineHeight:1.6,margin:0}}>You are not on the PG meal plan, so present/absent is not used for you. Contact the owner if this should change.</p>
      </Box>
    </div>
  );
  return (
    <div className="fa">
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16,flexWrap:"wrap",gap:10}}>
        <div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:22}}>My Meals</div>
        <input type="date" value={date} max={td} onChange={ev=>setDate(ev.target.value)} style={{padding:"7px 11px",background:T.s1,border:`1px solid ${T.border}`,borderRadius:8,color:T.tx,fontSize:13}}/>
      </div>
      {!canEdit&&<div style={{background:T.bD,border:`1px solid ${T.bl}30`,borderRadius:8,padding:"8px 12px",fontSize:13,color:T.bl,marginBottom:14}}>Viewing {date} — tap today&apos;s date to change attendance.</div>}
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,marginBottom:20}}>
        {[{m:"lunch",icon:"🍛",label:"Lunch"},{m:"dinner",icon:"🍽️",label:"Dinner"}].map(({m,icon,label})=>{const isP=get(m)==="present";return(
          <div key={m} onClick={()=>!tog[m]&&toggle(m)} style={{background:isP?T.gD:T.rD,border:`2px solid ${isP?T.gr:T.re}`,borderRadius:16,padding:"20px 14px",textAlign:"center",cursor:!canEdit?"default":tog[m]?"wait":"pointer",transition:"all 0.2s",userSelect:"none",opacity:tog[m]?0.7:canEdit?1:0.85}} role="button" aria-label={`${label} ${isP?"present":"absent"}`} aria-disabled={!canEdit}>
            <div style={{fontSize:36}}>{tog[m]?"⏳":icon}</div>
            <div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:15,marginTop:8}}>{label}</div>
            <div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:20,color:isP?T.gr:T.re,marginTop:4}}>{isP?"✓ Present":"✗ Absent"}</div>
            <div style={{fontSize:11,color:T.mu,marginTop:6}}>{canEdit?"Tap to toggle":"View only"}</div>
          </div>
        );})}
      </div>
      <Box>
        <div style={{fontFamily:"Syne,sans-serif",fontWeight:700,fontSize:15,marginBottom:14}}>Last 7 Days</div>
        <div style={{overflowX:"auto"}}>
          <table style={{width:"100%",borderCollapse:"collapse",textAlign:"center",minWidth:300}}>
            <thead><tr>
              <td style={{fontSize:11,color:T.mu,paddingBottom:8,textAlign:"left",paddingRight:10}}>Meal</td>
              {days.map(d=><td key={d} style={{fontSize:11,color:d===td?T.acc:T.mu,fontWeight:d===td?800:400,paddingBottom:8}}>{new Date(d+"T12:00:00").toLocaleDateString("en-IN",{weekday:"short"})}{d===td&&<div style={{fontSize:9,color:T.acc}}>Today</div>}</td>)}
            </tr></thead>
            <tbody>{["lunch","dinner"].map(m=>(
              <tr key={m}>
                <td style={{textAlign:"left",paddingRight:10,fontSize:16,paddingBottom:4}}>{m==="lunch"?"🍛":"🍽️"}</td>
                {days.map(d=>{const isP=gh(d,m)==="present";return<td key={d} style={{padding:"3px"}}><div style={{width:30,height:30,borderRadius:7,background:isP?T.gD:T.rD,border:`1px solid ${isP?T.gr:T.re}40`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:12,margin:"0 auto",color:isP?T.gr:T.re}}>{isP?"✓":"✗"}</div></td>;})}
              </tr>
            ))}</tbody>
          </table>
        </div>
      </Box>
    </div>
  );
}

/* ══════════════════════════════════════════════════
   TENANT PROFILE
══════════════════════════════════════════════════ */
function TenantProfile({tenant}) {
  const [room,setRoom]=useState(null);const [totals,setTotals]=useState({paid:0,pending:0});
  const [oldP,setOldP]=useState("");const [newP,setNewP]=useState("");const [pwLd,setPwLd]=useState(false);
  useEffect(()=>{
    if(tenant.room_id) sb.get("rooms",`select=name,sharing_capacity&id=eq.${tenant.room_id}`).then(r=>{if(r.length>0)setRoom(r[0]);});
    sb.get("rent_records",`select=admin_verified,total&tenant_id=eq.${tenant.id}`).then(recs=>{setTotals({paid:recs.filter(r=>r.admin_verified).reduce((s,r)=>s+r.total,0),pending:recs.filter(r=>!r.admin_verified).reduce((s,r)=>s+r.total,0)});});
  },[tenant]);
  const changePw=async()=>{
    if(!oldP||!newP||newP.length<6){toast.err("Enter current and new password (min 6 chars).");return;}
    setPwLd(true);
    try{await changeTenantPassword(tenant.id,oldP,newP);toast.ok("Password updated!");setOldP("");setNewP("");}
    catch(ex){toast.err(ex.message);}
    setPwLd(false);
  };
  return (
    <div className="fa">
      <div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:22,marginBottom:18}}>My Profile</div>
      <Box>
        <div style={{display:"flex",alignItems:"center",gap:16,marginBottom:20,flexWrap:"wrap"}}>
          <div style={{width:62,height:62,borderRadius:"50%",background:T.aD,display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:26,color:T.acc,flexShrink:0}}>{tenant.name[0].toUpperCase()}</div>
          <div><div style={{fontFamily:"Syne,sans-serif",fontWeight:800,fontSize:20}}>{tenant.name}</div><div style={{color:T.mu,fontSize:13}}>@{tenant.username}</div></div>
        </div>
        {[["📱 Phone",tenant.phone||"—"],["✉️ Email",tenant.email||"—"],["🏠 Room",room?.name||"—"],["👥 Type",room?`${room.sharing_capacity}-sharing`:"—"],["🍽️ Meals",hasMeals(tenant)?"With food":"Without food"],["💰 My Rent",fmtCur(tenant.rent_amount)+"/month"],["📅 Joined",tenant.join_date||"—"],["✅ Total Paid",fmtCur(totals.paid)],["⏳ Outstanding",fmtCur(totals.pending)]].map(([lbl,val])=>(
          <div key={lbl} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"9px 0",borderBottom:`1px solid ${T.border}20`}}>
            <div style={{fontSize:13,color:T.mu}}>{lbl}</div><div style={{fontSize:14,fontWeight:700}}>{val}</div>
          </div>
        ))}
      </Box>
      <Box sx={{marginTop:16}}>
        <div style={{fontFamily:"Syne,sans-serif",fontWeight:700,fontSize:15,marginBottom:14}}>🔐 Change Password</div>
        <Inp label="Current Password" value={oldP} onChange={setOldP} type="password"/>
        <Inp label="New Password" value={newP} onChange={setNewP} type="password"/>
        <Btn full onClick={changePw} loading={pwLd}>Update Password</Btn>
      </Box>
      {hasMeals(tenant)&&<Box sx={{marginTop:16}}>
        <div style={{fontFamily:"Syne,sans-serif",fontWeight:700,fontSize:15,marginBottom:8}}>📱 Meal shortcut</div>
        <p style={{fontSize:13,color:T.mu,marginBottom:12,lineHeight:1.5}}>Add <strong style={{color:T.acc}}>/widget.html</strong> to your phone home screen for quick lunch &amp; dinner toggles.</p>
        <a href="/widget.html" style={{display:"inline-block",padding:"10px 16px",background:T.acc,color:"#fff",borderRadius:8,fontWeight:700,textDecoration:"none",fontSize:13}}>Open meal widget</a>
      </Box>}
    </div>
  );
}

/* ══════════════════════════════════════════════════
   PANELS
══════════════════════════════════════════════════ */
function OwnerPanel({onLogout,user}) {
  const [tab,setTab]=useState("dashboard");
  const nav=[{id:"dashboard",icon:"📊",label:"Dashboard",s:"Home"},{id:"rooms",icon:"🏠",label:"Rooms",s:"Rooms"},{id:"tenants",icon:"👥",label:"Tenants",s:"People"},{id:"meals",icon:"🍽️",label:"Meals",s:"Meals"},{id:"rent",icon:"💰",label:"Rent",s:"Rent"},{id:"acbills",icon:"❄️",label:"AC Bills",s:"AC"},{id:"fines",icon:"⚖️",label:"Fines",s:"Fines"},{id:"notify",icon:"📱",label:"SMS",s:"SMS"},{id:"info",icon:"📋",label:"Info",s:"Info"},{id:"settings",icon:"⚙️",label:"Settings",s:"More"}];
  return (
    <Shell nav={nav} active={tab} setTab={setTab} role="Owner" onLogout={onLogout}>
      {tab==="dashboard"&&<Dashboard setTab={setTab} actor={user}/>}
      {tab==="rooms"&&<Rooms/>}
      {tab==="tenants"&&<Tenants/>}
      {tab==="meals"&&<Attendance/>}
      {tab==="rent"&&<Rent isOwner user={user}/>}
      {tab==="acbills"&&<ACBills/>}
      {tab==="fines"&&<Penalties/>}
      {tab==="notify"&&<OwnerNotifications tenantsTbl={tenantsTbl} tenantsQ={tenantsQ}/>}
      {tab==="info"&&<Info ownerMode/>}
      {tab==="settings"&&<Settings/>}
    </Shell>
  );
}

function TenantPanel({user,onLogout}) {
  const [tab,setTab]=useState("meals");const [tenant,setTenant]=useState(null);const [ld,setLd]=useState(true);
  useEffect(()=>{sb.get(tenantsTbl(),`${tenantsQ()}&id=eq.${user.id}&is_active=eq.true`).then(rows=>{if(rows.length>0)setTenant(rows[0]);setLd(false);}).catch(ex=>{toast.err(ex.message);setLd(false);});},[user.id]);
  useEffect(()=>{if(tenant&&!hasMeals(tenant))setTab(t=>t==="meals"?"rent":t);},[tenant]);
  if(ld) return <div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center"}}><Loader text="Loading profile…"/></div>;
  if(!tenant) return <div style={{padding:40,color:T.re}}>Session expired. Please log in again.</div>;
  const onMeals=hasMeals(tenant);
  const nav=onMeals?[{id:"meals",icon:"🍽️",label:"Meals",s:"Meals"},{id:"rent",icon:"💰",label:"Rent",s:"Rent"},{id:"info",icon:"📋",label:"Info",s:"Info"},{id:"profile",icon:"👤",label:"Profile",s:"Me"}]:[{id:"rent",icon:"💰",label:"Rent",s:"Rent"},{id:"info",icon:"📋",label:"Info",s:"Info"},{id:"profile",icon:"👤",label:"Profile",s:"Me"}];
  return (
    <Shell nav={nav} active={tab} setTab={setTab} role="Tenant" onLogout={onLogout} headerExtra={<TenantNotificationBell tenantId={user.id}/>}>
      {tab==="meals"&&onMeals&&<TenantMeals tenant={tenant}/>}
      {tab==="rent"&&<Rent tenantId={tenant.id} user={user}/>}
      {tab==="info"&&<Info ownerMode={false}/>}
      {tab==="profile"&&<TenantProfile tenant={tenant}/>}
    </Shell>
  );
}

/* ══════════════════════════════════════════════════
   APP ROOT
══════════════════════════════════════════════════ */
export default function App() {
  const [user,setUser]=useState(null);const [booting,setBooting]=useState(true);
  useEffect(()=>{injectCSS();initDb().finally(()=>{const s=sess.get();if(s)setUser(s);setBooting(false);});},[]);
  const login=s=>setUser(s);const logout=()=>{sess.del();setUser(null);};
  if(booting) return <div style={{minHeight:"100vh",background:T.bg,display:"flex",alignItems:"center",justifyContent:"center"}}><Sp s={44}/></div>;
  return <>
    <Toasts/><ConfirmDlg/>
    {!user&&<Login onLogin={login}/>}
    {user?.type==="owner"&&<OwnerPanel onLogout={logout} user={user}/>}
    {user?.type==="cook"&&<CookPanel onLogout={logout}/>}
    {user?.type==="tenant"&&<TenantPanel user={user} onLogout={logout}/>}
  </>;
}
