"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Bell, SunMedium, MoonStar, House, Search, LogOut, PanelLeftOpen, ChevronsLeft, ChevronRight, ChevronDown, X, Settings, Zap } from "lucide-react";
import Link from "next/link";
import Logo from "@/app/logo";
import { api, message } from "../api-client";
import { signOut } from "../session";
import { Access, useResource } from "../account";
import { Users, Pages, type Overview } from "./users";
import { Requests, RequestDrawer } from "./requests";
import AIUsage from "../knowledge/ai-usage";
import Policies from "../knowledge/policies";
import { actions, navigation } from "./data";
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
  const [collapsed, setCollapsed] = useState(false);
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
      const index=location.hash==="#Chat%20policies"?4:navigation.findIndex(item=>encodeURIComponent(item.label)===location.hash.slice(1));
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
  const [orgSearch,setOrgSearch]=useState("");
  const [term,setTerm]=useState("");
  useEffect(()=>{
    const timer=setTimeout(()=>{setTerm(orgSearch.trim());setPage(1);},250);
    return ()=>clearTimeout(timer);
  },[orgSearch]);
  const {data:current,previous,error,refresh}=useResource<Overview>("admin/overview?status="+status+"&page="+page+"&search="+encodeURIComponent(term),15000);
  const data=current??previous;
  const queue=(current?.requests??[]).map(item=>({
    id:item.request_id,name:item.organization_name,subtitle:item.official_email,
    fields:{...item,other_organization_type:item.other_organization_type??""},
  }));
  const pending=data?.counts.pending??0;
  const selected = queue.find(item => item.id === detail);
  const results = [
    ...navigation.map(({label},index) => ({label, run:()=>navigate(index)})),
    ...queue.map(item => ({label:item.name,run:()=>open(item.id)})),
  ].filter(item => item.label.toLowerCase().includes(query.trim().toLowerCase())).slice(0,7);

  useEffect(() => {
    function dismiss(e:PointerEvent) {
      if (!(e.target as Element).closest("[data-popup]")) setMenu("");
    }
    function shortcuts(e:KeyboardEvent) {
      if(e.key === "Escape") { setMenu(""); setMobile(false); }
      if((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==="k" && search.current && !document.querySelector("dialog[open]")){
        e.preventDefault();
        setMobile(false);
        setMenu("search");
      }
    }
    const desktop = window.matchMedia("(min-width:1200px)");
    function closeDrawer() { setMobile(false); }
    desktop.addEventListener("change", closeDrawer);
    document.addEventListener("pointerdown",dismiss);
    document.addEventListener("keydown",shortcuts);
    return () => {
      desktop.removeEventListener("change", closeDrawer);
      document.removeEventListener("pointerdown",dismiss);
      document.removeEventListener("keydown",shortcuts);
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
    if (index === 2) {setOrgSearch("");setTerm("");setStatus("pending");setPage(1);}
    window.scrollTo(0,0);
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
  const overview=view==="overview";
  const nav = <nav aria-label="Super Admin">
    <div className="flex min-h-[58px] items-center justify-between gap-2">
      <div className="brand"><Logo/><span>ShadowByte AI</span></div>
      <button className="toggle" aria-label={collapsed?"Expand sidebar":"Collapse sidebar"} aria-expanded={!collapsed} onClick={()=>setCollapsed(!collapsed)}>{collapsed?<PanelLeftOpen/>:<ChevronsLeft/>}</button>
      <button className="close-nav" aria-label="Close navigation" onClick={()=>setMobile(false)}><X/></button>
    </div>
    {navigation.map(({label,icon:Icon},i) => <div key={label} >
      {i===3 && <div className="divider"/>}
      <button aria-label={label} title={label} aria-current={active===i ? "location" : undefined} onClick={()=>navigate(i)}>
        <Icon/><span>{label}</span>
      </button>
    </div>)}
    <button title="Logout" aria-label="Logout" onClick={logout} className="mt-auto"><LogOut/><span>Logout</span></button>
  </nav>;

  return <div className={"admin font-sans " + (dark?"night ":"") + (collapsed?"compact ":"") + (mobile?"drawer":"")} data-view={view}>
    <aside className="desktop">{nav}</aside>
    {mobile && <div className="mobile-nav fixed inset-0 z-40 bg-black/50" onClick={()=>setMobile(false)}>
      <aside onClick={e=>e.stopPropagation()}>{nav}</aside>
    </div>}
    <div className="workspace" inert={mobile}>
      <header className="sticky top-0 z-20 flex items-center gap-2 border-b px-3 sm:px-6">

        <button className="icon mobile-nav" aria-label="Open navigation" onClick={()=>setMobile(true)}><PanelLeftOpen/></button>
        <div className="flex min-w-0 items-center gap-2">
          {active?<button className="link shrink-0 hidden sm:block" onClick={()=>navigate(0)}>Overview</button>:<Link className="muted hidden shrink-0 items-center gap-2 sm:flex" href="/"><House size={18}/>Home</Link>}
          <ChevronRight size={15} className="muted hidden sm:block"/>
          <b className="truncate">{navigation[active].label}</b>
        </div>
        <div className="relative ml-auto" data-popup="">
          <button className="icon sm:hidden!" aria-label="Open search" onClick={()=>toggle("search")}><Search/></button>
          <div className={"searchbox " + (menu==="search"?"search-open":"")}>
            <Search className="muted" size={17}/>
            <input ref={search} aria-label="Global search" aria-keyshortcuts="Control+k Meta+k" placeholder="Search dashboard…" value={query}
              onFocus={()=>setMenu("search")} onClick={()=>setMenu("search")}
              onChange={e=>{setQuery(e.target.value);setMenu("search");}}
              onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();results[0]?.run();}}}/>
            <kbd className="hidden lg:block">Ctrl K</kbd>
          </div>
          {menu==="search" && <div className="popup search-results">
            {results.length ? results.map(({label,run},i)=><button key={i} onClick={run}>{label}</button>) : <p>No matches</p>}
          </div>}
        </div>
        <button className="icon theme-toggle" aria-label={dark?"Light mode":"Dark mode"} title={dark?"Light mode":"Dark mode"} onClick={()=>setDark(!dark)}>{dark?<SunMedium/>:<MoonStar/>}</button>
        <div className="relative" data-popup="">
          <button className="icon relative" aria-label="Notifications" aria-expanded={menu==="alerts"} onClick={()=>toggle("alerts")}><Bell/>{pending>0 && !read && <i className="absolute top-1 right-2 size-2 rounded-full bg-orange-500"/>}</button>
          {menu==="alerts" && <div className="popup">
            <b>Notifications</b>
            <button onClick={()=>navigate(2)}>{pending} organization requests pending</button>
            <button className="link" disabled={read} onClick={()=>{setRead(true);notify("Notifications marked as read");}}>{read?"All read":"Mark all as read"}</button>
          </div>}
        </div>
        <div className="relative" data-popup="">
          <button className="flex items-center gap-2 sm:border-l sm:pl-4" aria-label="Profile" aria-expanded={menu==="profile"} onClick={()=>toggle("profile")}>
            <span className="grid size-9 place-items-center rounded-full bg-orange-100 text-sm font-bold text-orange-900">SA</span><ChevronDown size={15} className="hidden sm:block"/>
          </button>
          {menu==="profile" && <div className="popup"><b>Super Admin</b>
            <Link href="/" className="flex items-center gap-2 p-2 sm:hidden"><House size={16}/>Home</Link>
            <button onClick={()=>navigate(4)}><Settings/>Chatbot Instructions</button><button onClick={logout}><LogOut/>Logout</button></div>}
        </div>
      </header>

      <main id="overview" className="mx-auto max-w-[1600px] space-y-6 p-4 sm:p-6 2xl:p-8">
        {view==="usage"&&<AIUsage workspace="platform"/>}
        {view==="policies"&&<section className="instructions mx-auto max-w-3xl space-y-5">
          <div><h1>Chatbot Instructions</h1>
            <p className="muted mt-2">Every chatbot checks each question and follow-up against your enabled restrictions before looking up an answer.</p>
          </div>
          <Policies path="api/v1/admin/policies" label="Platform restrictions" platform/>
        </section>}
        {view!=="users" && view!=="usage" && view!=="policies" && <div className="flex flex-wrap items-center justify-between gap-4">
          <div><h1 className="text-2xl font-bold tracking-tight sm:text-[28px]">{overview?"Welcome back, Super Admin":navigation[active].label}</h1>
            {view==="approvals"?<p className="muted mt-1 text-sm">Review registration requests and manage organization access.</p>:<p className="muted mt-1 text-sm">ShadowByte AI · Version 1</p>}
          </div>
          <div className="relative" data-popup="">
            <button className="primary" aria-expanded={menu==="actions"} onClick={()=>toggle("actions")}><Zap size={17}/>Quick Actions<ChevronDown size={16}/></button>
            {menu==="actions" && <div className="popup actions">{actions.map(([label,i])=>{
              const Icon=navigation[i].icon;
              return <button key={label} onClick={()=>navigate(i)}><Icon/>{label}</button>;
            })}</div>}
          </div>
        </div>}
        {overview && <Analytics accounts={data} review={navigate}/>}
        {view==="approvals" && <Requests items={queue.map(row=>row.fields)} counts={data.counts} status={status}
          filter={key=>{setStatus(key);setPage(1);}} search={orgSearch} onSearch={setOrgSearch} open={open} loading={!current}>
          {current && <Pages page={page} size={current.size} total={current.matched??current.counts[status]??0} change={setPage}/>}
        </Requests>}
        {view==="users" && <Users/>}
      </main>
    </div>
    {toast && <div role="status" className="fixed right-4 bottom-4 z-50 max-w-[90vw] rounded-xl bg-zinc-900 px-5 py-3 text-white shadow-lg wrap-anywhere">{toast}</div>}
    {selected && <RequestDrawer item={selected.fields} close={()=>setDetail("")}>
      {status==="pending" && <div className="mt-6 space-y-3">
        <button disabled={saving} className="primary" onClick={()=>decide(selected.id,"approved")}>Approve request</button>
        <textarea className="block w-full rounded-lg border p-2" aria-label="Rejection reason" placeholder="Reason required to reject" maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/>
        <button className="outline-btn disabled:opacity-50" disabled={saving||!reason.trim()} onClick={()=>decide(selected.id,"rejected")}>Reject request</button>
      </div>}
    </RequestDrawer>}
    {detail==="logout" && <Modal title="Sign out?" close={()=>setDetail("")}><p>This will end your current session.</p>
      <div className="mt-5 flex gap-3"><button className="outline-btn" onClick={()=>setDetail("")}>Cancel</button><button className="primary" onClick={async()=>{try{await signOut();}catch(e){setDetail("");notify(message(e));}}}>Logout</button></div></Modal>}
  </div>;
}
