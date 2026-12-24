"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Bell, Sun, Moon, Search, LogOut, Menu, PanelLeft, ChevronRight, ChevronDown, X, Settings, Zap, ArrowUpRight, ShieldCheck } from "lucide-react";
import Link from "next/link";
import Logo from "@/app/logo";
import { api, message } from "../api-client";
import { signOut } from "../session";
import { Access, useResource } from "../account";
import { Users, Pages, type Overview } from "./users";
import OrganizationDetails from "@/app/organization/organization-details";
import { actions, navigation, reports, activity } from "./data";
import { Analytics } from "./charts";
import "./dashboard.css";

function Modal({ title, close, children }: {title:string; close:()=>void; children:ReactNode}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} aria-labelledby="detail-title" onCancel={close} className="panel m-auto max-h-[85dvh] w-[min(92vw,540px)] backdrop:bg-black/50">
    <div className="mb-4 flex items-center justify-between gap-3"><h2 id="detail-title" className="wrap-anywhere">{title}</h2>
      <button aria-label="Close" className="icon" onClick={close}><X/></button></div>
    {children}
  </dialog>;
}

export default function SuperAdmin() {
  const [collapsed, setCollapsed] = useState(true);
  const [mobile, setMobile] = useState(false);
  const [dark, setDark] = useState(false);
  const [active, setActive] = useState(0);

  const [menu, setMenu] = useState("");
  const [query, setQuery] = useState("");
  const [read, setRead] = useState(false);
  const [toast, setToast] = useState("");
  const [status,setStatus]=useState("pending");
  const [page,setPage]=useState(1);
  const [reason,setReason]=useState("");
  const [saving,setSaving]=useState(false);
  const [detail, setDetail] = useState("");
  useEffect(()=>{
    function restore(){
      const index=navigation.findIndex(item=>encodeURIComponent(item.label)===location.hash.slice(1));
      setActive(Math.max(0,index));setMenu("");setDetail("");setMobile(false);
    }
    const timer=setTimeout(restore,0);
    window.addEventListener("popstate",restore);
    return ()=>{clearTimeout(timer);window.removeEventListener("popstate",restore);};
  },[]);
  const destination=useRef("");
  const timer = useRef<number>(0);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (menu === "search") search.current?.focus();
  }, [menu]);
  const {data,error,refresh}=useResource<Overview>("admin/overview?status="+status+"&page="+page,15000);
  const queue=(data?.requests??[]).map(item=>({
    id:item.request_id,name:item.organization_name,subtitle:item.official_email,
    fields:{...item,other_organization_type:item.other_organization_type??""},
  }));
  const pending=data?.counts.pending??0;
  const selected = queue.find(item => item.id === detail);
  const report = reports.find(([name]) => name === detail);
  const results = [
    ...navigation.map(({label},index) => ({label, run:()=>navigate(index)})),
    ...queue.map(item => ({label:item.name,run:()=>open(item.id)})),
    ...reports.map(([label]) => ({label,run:()=>open(label)})),
  ].filter(item => item.label.toLowerCase().includes(query.trim().toLowerCase())).slice(0,7);

  useEffect(() => {
    function dismiss(e:PointerEvent) {
      if (!(e.target as Element).closest("[data-popup]")) setMenu("");
    }
    function escape(e:KeyboardEvent) {
      if(e.key === "Escape") { setMenu(""); setMobile(false); }
    }
    const desktop = window.matchMedia("(min-width:1024px)");
    function closeDrawer() { setMobile(false); }
    desktop.addEventListener("change", closeDrawer);
    document.addEventListener("pointerdown",dismiss);
    document.addEventListener("keydown",escape);
    return () => {
      desktop.removeEventListener("change", closeDrawer);
      document.removeEventListener("pointerdown",dismiss);
      document.removeEventListener("keydown",escape);
      clearTimeout(timer.current);
    };
  }, []);

  useEffect(()=>{
    if(data && destination.current){
      document.getElementById(destination.current)?.scrollIntoView({block:"start"});
      destination.current="";
    }
  },[data]);

  if(!data)return <Access error={error}/>;
  function notify(message:string) {
    setToast(message);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(()=>setToast(""),3200);
  }
  function open(id:string) {
    setMenu(""); setQuery(""); setReason(""); setDetail(id);
  }
  function navigate(index:number) {
    if(index!==active)window.history.pushState(null,"",index?"#"+encodeURIComponent(navigation[index].label):location.pathname);
    setActive(index); setMenu(""); setMobile(false); setQuery("");
    const {target,label} = navigation[index];
    if (index === 2 && status!=="pending") {destination.current="approvals";setStatus("pending");setPage(1);}
    if (target) requestAnimationFrame(()=>{
      if(["assistants","resources"].includes(target))document.getElementById(target)?.scrollIntoView();
      else window.scrollTo(0,0);
    });
    else notify(label + " is outside this overview demo.");
  }
  function logout() {
    setMenu(""); setMobile(false); setDetail("logout");
  }
  async function decide(id:string,decision:"approved"|"rejected") {
    const item=queue.find(row=>row.id===id);
    if(!item || saving)return;
    setSaving(true);
    try {
      await api("admin/requests/"+id,{revision:item.fields.revision,status:decision,reason});
      setDetail("");notify(item.name+" "+decision);
      if(queue.length===1&&page>1){destination.current="approvals";setPage(page-1);}
      refresh();
    } catch(e){setDetail("");notify(message(e));refresh();}
    finally{setSaving(false);}
  }
  function toggle(name:string) { setMenu(menu === name ? "" : name); }
  const view=navigation[active].target;
  const overview=!["users","approvals","reports","activity"].includes(view??"");
  const nav = <nav aria-label="Super Admin">
    <button className="desktop toggle" aria-label={collapsed?"Expand sidebar":"Collapse sidebar"} aria-expanded={!collapsed} onClick={()=>setCollapsed(!collapsed)}><PanelLeft/></button>
    <div className="brand"><Logo/><span>ShadowByte AI</span></div>
    <div className="role"><ShieldCheck size={17}/><span>Super Admin</span></div>
    {navigation.map(({label,icon:Icon},i) => <div key={label} className={[3,6,9].includes(i)?"extra":""}>
      {[1,6,10].includes(i) && <div className="divider"/>}
      <button aria-label={label} title={label} aria-current={active===i ? "location" : undefined} onClick={()=>navigate(i)}>
        <Icon/><span>{label}</span>
      </button>
    </div>)}
    <button title="Logout" aria-label="Logout" onClick={logout} className="mt-auto"><LogOut/><span>Logout</span></button>
  </nav>;

  return <div className={"admin font-sans " + (dark?"night ":"") + (collapsed?"compact ":"") + (mobile?"drawer":"")}>
    <aside className="desktop">{nav}</aside>
    {mobile && <div className="mobile-nav fixed inset-0 z-40 bg-black/50" onClick={()=>setMobile(false)}>
      <aside onClick={e=>e.stopPropagation()}>{nav}</aside>
      <button className="absolute top-4 right-3 text-white" aria-label="Close navigation"><X/></button>
    </div>}
    <div className="workspace" inert={mobile}>
      <header className="sticky top-0 z-20 flex items-center gap-2 border-b px-3 sm:px-6">

        <button className="icon mobile-nav" aria-label="Open navigation" onClick={()=>setMobile(true)}><Menu/></button>
        <div className="flex min-w-0 items-center gap-2">
          {active?<button className="muted shrink-0" onClick={()=>navigate(0)}>← Overview</button>:<Link className="muted shrink-0" href="/">← Home</Link>}
          <ChevronRight size={15} className="muted hidden xl:block"/>
          <b className="truncate">{navigation[active].label}</b>
        </div>
        <div className="relative ml-auto" data-popup="">
          <button className="icon sm:hidden!" aria-label="Open search" onClick={()=>toggle("search")}><Search/></button>
          <div className={"searchbox " + (menu==="search"?"search-open":"")}>
            <Search className="muted" size={17}/>
            <input ref={search} aria-label="Global search" placeholder="Search dashboard…" value={query}
              onFocus={()=>setMenu("search")} onClick={()=>setMenu("search")}
              onChange={e=>{setQuery(e.target.value);setMenu("search");}}
              onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();results[0]?.run();}}}/>
          </div>
          {menu==="search" && <div className="popup search-results">
            {results.length ? results.map(({label,run},i)=><button key={i} onClick={run}>{label}</button>) : <p>No matches</p>}
          </div>}
        </div>
        <button className="icon" aria-label={dark?"Light mode":"Dark mode"} onClick={()=>setDark(!dark)}>{dark?<Sun/>:<Moon/>}</button>
        <div className="relative" data-popup="">
          <button className="icon relative" aria-label="Notifications" aria-expanded={menu==="alerts"} onClick={()=>toggle("alerts")}><Bell/>{!read && <i className="absolute top-1 right-2 size-2 rounded-full bg-orange-500"/>}</button>
          {menu==="alerts" && <div className="popup">
            <b>Notifications</b>
            <button onClick={()=>navigate(2)}>{pending} organization requests pending</button>
            <button onClick={()=>navigate(7)}>23 sample reports awaiting review</button>
            <button className="link" disabled={read} onClick={()=>{setRead(true);notify("Notifications marked as read");}}>{read?"All read":"Mark all as read"}</button>
          </div>}
        </div>
        <div className="relative" data-popup="">
          <button className="flex items-center gap-2" aria-label="Profile" aria-expanded={menu==="profile"} onClick={()=>toggle("profile")}>
            <span className="grid size-9 place-items-center rounded-full bg-orange-100 text-sm font-bold text-orange-900">SA</span><ChevronDown size={15} className="hidden sm:block"/>
          </button>
          {menu==="profile" && <div className="popup"><b>Super Admin</b>
            <button onClick={()=>navigate(10)}><Settings/>Settings</button><button onClick={logout}><LogOut/>Logout</button></div>}
        </div>
      </header>

      <main id="overview" className="mx-auto max-w-[1600px] space-y-6 p-4 sm:p-6 2xl:p-8">
        {view!=="users" && <div className="flex flex-wrap items-center justify-between gap-4">
          <div><h1 className="text-2xl font-bold tracking-tight sm:text-[28px]">{overview?"Welcome back, Super Admin":navigation[active].label}</h1>
            <p className="muted mt-1 text-sm">ShadowByte AI · Version 1 <span className="demo" title="Accounts and approvals are live. Charts and platform usage are samples.">Demo</span></p>
          </div>
          <div className="relative" data-popup="">
            <button className="primary" aria-expanded={menu==="actions"} onClick={()=>toggle("actions")}><Zap size={17}/>Quick Actions<ChevronDown size={16}/></button>
            {menu==="actions" && <div className="popup actions">{actions.map(([label,i])=>{
              const Icon=navigation[i].icon;
              return <button key={label} onClick={()=>navigate(i)}><Icon/>{label}</button>;
            })}</div>}
          </div>
        </div>}
        {overview && <Analytics totals={[data.total,data.individuals,data.counts.approved??0]} count={pending} review={navigate}/>}
          {view==="approvals" && <section className="panel" id="approvals">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2>Organization requests</h2>
              {["pending","approved","rejected"].map(key=><button key={key} aria-pressed={key===status} className="link capitalize aria-pressed:underline" onClick={()=>{if(status!==key||page!==1)destination.current="approvals";setStatus(key);setPage(1);}}>{key} ({data.counts[key]??0})</button>)}
            </div>
            {!queue.length && <p className="muted">No {status} organizations.</p>}
            {queue.map(item=><div className="row" key={item.id}>
              <div className="mr-auto min-w-0 flex-1 basis-32 wrap-anywhere"><b>{item.name}</b><p className="muted text-xs">{item.subtitle}</p></div>
              <button className="outline-btn" onClick={()=>open(item.id)}>View</button>
              {status==="pending" && <button disabled={saving} className="primary" onClick={()=>decide(item.id,"approved")}>Approve</button>}
            </div>)}
            <Pages page={page} size={data.size} total={data.counts[status]??0} change={value=>{destination.current="approvals";setPage(value);}}/>
          </section>}
          {view==="activity" && <section className="panel" id="activity"><h2 className="mb-3">Sample Platform Activity</h2>
            {activity.map(([Icon,text,time])=><div className="row" key={text}><Icon className="muted" size={18}/>
              <div className="min-w-0 flex-1">{text}<p className="muted text-xs">{time}</p></div></div>)}
          </section>}
          {view==="reports" && <section className="panel" id="reports"><h2 className="mb-3">Recent Reports · Sample</h2>
            {reports.map(([name,priority,status])=><div className="row" key={name}>
              <div className="mr-auto flex-1 basis-40"><b>{name}</b><p className="muted text-xs">{priority} priority · {status}</p></div>
              <button className="link flex items-center gap-1" onClick={()=>open(name)}>View Details<ArrowUpRight size={14}/></button>
            </div>)}
          </section>}
        {view==="users" && <Users/>}
      </main>
    </div>
    {toast && <div role="status" className="fixed right-4 bottom-4 z-50 max-w-[90vw] rounded-xl bg-zinc-900 px-5 py-3 text-white shadow-lg wrap-anywhere">{toast}</div>}
    {selected && <Modal title={selected.name} close={()=>setDetail("")}>
      <p className="mb-4 wrap-anywhere">Submitted by {selected.fields.owner} ({selected.fields.email}) on {new Date(selected.fields.submitted_at).toLocaleString()}</p>
      <OrganizationDetails fields={selected.fields}/>
      {selected.fields.reason && <p className="mt-4 wrap-anywhere">Rejected · {selected.fields.reason}</p>}
      {status==="pending" && <div className="mt-6 space-y-3">
        <button disabled={saving} className="primary" onClick={()=>decide(selected.id,"approved")}>Approve request</button>
        <textarea className="block w-full rounded-lg border p-2" aria-label="Rejection reason" placeholder="Reason required to reject" maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/>
        <button className="outline-btn disabled:opacity-50" disabled={saving||!reason.trim()} onClick={()=>decide(selected.id,"rejected")}>Reject request</button>
      </div>}
    </Modal>}
    {report && <Modal title={report[0]} close={()=>setDetail("")}><p className="muted mb-3">{report[1]} priority · {report[2]}</p>{report[3]}</Modal>}
    {detail==="logout" && <Modal title="Sign out?" close={()=>setDetail("")}><p>This will end your current session.</p>
      <div className="mt-5 flex gap-3"><button className="outline-btn" onClick={()=>setDetail("")}>Cancel</button><button className="primary" onClick={async()=>{try{await signOut();}catch(e){setDetail("");notify(message(e));}}}>Logout</button></div></Modal>}
  </div>;
}
