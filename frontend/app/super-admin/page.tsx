"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Bell, Sun, Moon, Search, LogOut, Menu, PanelLeft, ChevronRight, ChevronDown, X, Settings, Zap, ArrowUpRight, Check, ShieldCheck } from "lucide-react";
import Logo from "@/app/logo";
import Link from "next/link";
import { approveRequest, useRequests } from "@/app/organization/demo-requests";
import OrganizationDetails from "@/app/organization/organization-details";
import { actions, navigation, reports, organizations, activity } from "./data";
import { Analytics, Statistics } from "./charts";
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
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [dark, setDark] = useState(false);
  const [active, setActive] = useState(0);
  const [menu, setMenu] = useState("");
  const [query, setQuery] = useState("");
  const [read, setRead] = useState(false);
  const [toast, setToast] = useState("");
  const [approved, setApproved] = useState<string[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [history, setHistory] = useState(false);
  const [detail, setDetail] = useState("");
  const timer = useRef<number>(0);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (menu === "search") search.current?.focus();
  }, [menu]);
  const {requests, blocked} = useRequests();
  const queue = [
    ...requests.map(item => ({id:item.id, name:item.organization_name, subtitle:item.official_email,
      approved:item.approved, fields:item, purpose:item.chatbot_purpose})),
    ...organizations.map(([name,subtitle,purpose]) => ({id:name,name,subtitle,purpose,fields:null,approved:approved.includes(name)})),
  ];
  const pending = queue.filter(item => !item.approved);
  const shown = queue.filter(item => item.approved === history);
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

  function notify(message:string) {
    setToast(message);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(()=>setToast(""),3200);
  }
  function open(id:string) {
    setMenu(""); setQuery(""); setDetail(id);
  }
  function navigate(index:number) {
    setActive(index); setMenu(""); setMobile(false); setQuery("");
    const {target,label} = navigation[index];
    if (index === 2) setHistory(false);
    if (target) {
      const section = document.getElementById(target);
      section?.scrollIntoView({block:"start"});
      if (index !== 0 && section) {
        section.tabIndex = -1;
        section.focus({preventScroll:true});
      }
    }
    else notify(label + " is outside this overview demo.");
  }
  function logout() {
    setMenu(""); setMobile(false); setDetail("logout");
  }
  function approve(id:string) {
    const item = pending.find(row=>row.id === id);
    if(!item) return;
    setDetail("");
    try {
      if(item.fields) approveRequest(id);
      else setApproved(previous=>[...previous,id]);
      notify(item.name + " approved");
    } catch { notify("Could not approve this request. Check browser storage."); }
  }
  function toggle(name:string) { setMenu(menu === name ? "" : name); }
  const nav = <nav aria-label="Super Admin">
    <div className="brand"><Logo/><span>ShadowByte AI</span></div>
    <div className="role"><ShieldCheck size={17}/><span>Super Admin</span></div>
    {navigation.map(({label,icon:Icon},i) => <div key={label}>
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
        <button className="icon desktop" aria-label={collapsed?"Expand sidebar":"Collapse sidebar"} aria-expanded={!collapsed} onClick={()=>setCollapsed(!collapsed)}><PanelLeft/></button>
        <button className="icon mobile-nav" aria-label="Open navigation" onClick={()=>setMobile(true)}><Menu/></button>
        <div className="flex min-w-0 items-center gap-2">
          <button className="muted hidden xl:block" onClick={()=>navigate(0)}>Dashboard</button>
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
            <button onClick={()=>navigate(2)}>{pending.length} organization requests pending</button>
            <button onClick={()=>navigate(7)}>23 reports awaiting review</button>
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
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div><h1 className="text-2xl font-bold tracking-tight sm:text-[28px]">Welcome back, Super Admin</h1>
            <p className="muted mt-1 text-sm">ShadowByte AI · Version 1 <span className="demo">Demo</span></p>
          </div>
          <div className="relative" data-popup="">
            <button className="primary" aria-expanded={menu==="actions"} onClick={()=>toggle("actions")}><Zap size={17}/>Quick Actions<ChevronDown size={16}/></button>
            {menu==="actions" && <div className="popup actions">{actions.map(([label,i])=>{
              const Icon=navigation[i].icon;
              return <button key={label} onClick={()=>navigate(i)}><Icon/>{label}</button>;
            })}</div>}
          </div>
        </div>
        <Statistics count={pending.length} review={navigate}/>
        <Analytics/>
        <div className="grid gap-4 xl:grid-cols-[1.35fr_1fr]">
          <section className="panel" id="approvals">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2>{history?"Approved Organizations":"Pending Approvals"}</h2>
              <button className="link" onClick={()=>{setHistory(!history);setExpanded(false);}}>{history?"Pending":"Approved"} ({history?pending.length:queue.length-pending.length})</button>
            </div>
            {blocked && <p>Browser storage unavailable. Only sample requests are shown.</p>}
            {!shown.length && <p className="muted">No {history?"approved":"pending"} organizations.</p>}
            {shown.slice(0,expanded?shown.length:3).map(item=><div className="row" key={item.id}>
              <div className="mr-auto min-w-0 flex-1 basis-32 wrap-anywhere"><b>{item.name}</b><p className="muted text-xs">{item.subtitle}</p></div>
              <button className="outline-btn" onClick={()=>open(item.id)}>View</button>
              {!history && <button className="primary" onClick={()=>approve(item.id)}>Approve</button>}
            </div>)}
            {shown.length>3 && <button className="link mt-3" onClick={()=>setExpanded(!expanded)}>{expanded?"Show fewer":"View all ("+shown.length+")"}</button>}
          </section>
          <section className="panel" id="activity"><h2 className="mb-3">Recent Platform Activity</h2>
            {activity.map(([Icon,text,time])=><div className="row" key={text}><Icon className="muted" size={18}/>
              <div className="min-w-0 flex-1">{text}<p className="muted text-xs">{time}</p></div></div>)}
          </section>
          <section className="panel" id="reports"><h2 className="mb-3">Recent Reports</h2>
            {reports.map(([name,priority,status])=><div className="row" key={name}>
              <div className="mr-auto flex-1 basis-40"><b>{name}</b><p className="muted text-xs">{priority} priority · {status}</p></div>
              <button className="link flex items-center gap-1" onClick={()=>open(name)}>View Details<ArrowUpRight size={14}/></button>
            </div>)}
          </section>
          <section className="panel"><h2 className="mb-3">Platform Health</h2>
            {["API","AI Services","Database","Storage"].map(service=><div className="row justify-between" key={service}>{service} Status
              <span className="good flex items-center gap-1"><Check size={16}/>Operational</span></div>)}
          </section>
        </div>
      </main>
    </div>
    {toast && <div role="status" className="fixed right-4 bottom-4 z-50 max-w-[90vw] rounded-xl bg-zinc-900 px-5 py-3 text-white shadow-lg wrap-anywhere">{toast}</div>}
    {selected && <Modal title={selected.name} close={()=>setDetail("")}>
      {selected.fields?<OrganizationDetails fields={selected.fields}/>:<><p className="muted">{selected.subtitle}</p><h3 className="mt-5">Chatbot purpose</h3><p>{selected.purpose}</p></>}
      {!selected.approved && <button className="primary mt-6" onClick={()=>approve(selected.id)}>Approve request</button>}
    </Modal>}
    {report && <Modal title={report[0]} close={()=>setDetail("")}><p className="muted mb-3">{report[1]} priority · {report[2]}</p>{report[3]}</Modal>}
    {detail==="logout" && <Modal title="Leave the demo?" close={()=>setDetail("")}><p>Sample dashboard changes will reset.</p>
      <div className="mt-5 flex gap-3"><button className="outline-btn" onClick={()=>setDetail("")}>Cancel</button><Link className="primary" href="/">Logout</Link></div></Modal>}
  </div>;
}

