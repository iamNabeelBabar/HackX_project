"use client";

import { Inter } from "next/font/google";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  ArrowRight, Bell, Bot, Building2, ChartNoAxesColumnIncreasing, Check, ChevronUp,
  CircleHelp, Library, Lightbulb, MessageCircle, MessageSquare, PanelLeftClose, PanelLeftOpen, School,
  Settings, TrendingUp, Users,
} from "lucide-react";
import Logo from "../../logo";
import { ProfileMenu, useProfile } from "../../session";
import { Access, useResource } from "../../account";
import type { Registration } from "../workflow";
import OrganizationDetails from "../organization-details";
import schoolhouse from "./schoolhouse.png";
import styles from "./workspace.module.css";

const inter = Inter({ subsets: ["latin"] });

const sections = [
  ["Overview", ChartNoAxesColumnIncreasing, "overview"],
  ["My Chatbots", Bot, "chatbots"],
  ["Knowledge Base", Library, "knowledge"],
  ["Conversations", MessageSquare, "conversations"],
  ["Unanswered Questions", CircleHelp, "questions"],
  ["Team Members", Users, "team"],
  ["Analytics", TrendingUp, "analytics"],
  ["Settings", Settings, "settings"],
] as const;

const emptyViews = {
  knowledge: "Document uploads are not available yet. You can prepare your FAQs, policies and guides in the meantime.",
  conversations: "No conversations yet. Your chatbot needs to be published before it can receive messages.",
  questions: "No unanswered questions yet.",
  analytics: "There is no conversation data to analyze yet.",
};

function listen(refresh:()=>void){
  window.addEventListener("hashchange",refresh);
  return ()=>window.removeEventListener("hashchange",refresh);
}

function currentSection(){
  return sections.find(([, ,id])=>location.hash==="#"+id)??sections[0];
}

type Draft={name:string;purpose:string};

export default function Dashboard() {
  const {data,error}=useResource<Registration>("organization/dashboard");
  if(!data)return <Access error={error}/>;
  return <Workspace key={data.request_id} org={data}/>;
}

function Workspace({org}:{org:Registration}){
  const user=useProfile();
  const [title,Icon,view]=useSyncExternalStore(listen,currentSection,()=>sections[0]);
  const drawer=useRef<HTMLDialogElement>(null);
  const [sidebarOpen,setSidebarOpen]=useState(true);
  const openButton=useRef<HTMLButtonElement>(null);
  const closeButton=useRef<HTMLButtonElement>(null);
  function toggleSidebar(){
    setSidebarOpen(!sidebarOpen);
    requestAnimationFrame(()=>(sidebarOpen?openButton:closeButton).current?.focus());
  }
  const editor=useRef<HTMLDialogElement>(null);
  const alerts=useRef<HTMLDialogElement>(null);
  const [failure,setFailure]=useState("");
  const storageKey="shadowbyte:chatbot-draft:"+org.request_id;
  const [draft,setDraft]=useState<Draft|null>(()=>{
    try {
      const saved=JSON.parse(sessionStorage.getItem(storageKey)??"null");
      if(typeof saved?.name==="string" && typeof saved.purpose==="string")return saved;
    } catch { /* Storage may be blocked. Saving reports the error. */ }
    return null;
  });
  useEffect(()=>{window.scrollTo(0,0);},[view]);
  if(!user)return null;
  const school=["education","school"].includes(org.organization_type);
  const OrganizationIcon=school?School:Building2;
  const initials=user.name.trim().split(/\s+/).slice(0,2).map(part=>part[0]).join("").toUpperCase();
  const audience=school?"students and parents":"your visitors";
  const steps=[
    ["Create your first chatbot",draft?draft.name+" is saved as a draft in this browser tab.":"Set up a chatbot for your "+(school?"school":"organization")+" to answer common questions from "+audience+"."],
    [school?"Add school documents":"Add organization documents", school?"Upload key resources like admissions, fee structure, policies and handbooks.":"Prepare your guides, policies and frequently asked questions."],
    ["Test and share your chatbot","Try it out, make sure it answers correctly, and then share it with your "+(school?"school community.":"audience.")],
  ];
  const metrics=[
    ["Chatbots",Bot,draft?1:0,"chatbots","bg-orange-50 text-orange-700"],
    ["Conversations",MessageCircle,0,"conversations","bg-green-50 text-green-700"],
    ["Unanswered questions",CircleHelp,0,"questions","bg-violet-50 text-violet-700"],
  ] as const;
  const create=<button className={styles.primary} onClick={()=>{setFailure("");editor.current?.querySelector("form")?.reset();editor.current?.showModal();}}>
    {draft?"Edit draft":"Create chatbot"} <ArrowRight size={18}/>
  </button>;
  const sidebar=(mobile:boolean)=><div className={styles.sidebar}>
    <div className="flex items-center justify-between">
      <Link href="/" className="flex items-center gap-2 whitespace-nowrap font-semibold tracking-tight text-[15px]"><Logo/>ShadowByte AI</Link>
      <button ref={mobile?undefined:closeButton} className="grid size-8 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-orange-50"
        aria-label={mobile?"Close navigation":"Close sidebar"} title="Close sidebar"
        onClick={mobile?()=>drawer.current?.close():toggleSidebar}><PanelLeftClose size={18}/></button>
    </div>
    <nav aria-label="Organization workspace">
      {["Workspace","Management"].map((label,i)=><section key={label}>
        <h2>{label}</h2>
        {sections.slice(i*4,i*4+4).map(([name,Symbol,id])=>
          <a key={id} href={"#"+id} aria-current={id===view?"page":undefined} onClick={()=>drawer.current?.close()}>
            <Symbol size={18}/>{name}
          </a>)}
      </section>)}
    </nav>
    <a className={styles.owner} href="#settings" onClick={()=>drawer.current?.close()}>
      <span>{initials}</span>
      <div className="min-w-0 flex-1"><p className="truncate font-medium">{user.name}</p><p className="text-xs font-medium text-orange-800">Organization Admin</p></div>
      <ChevronUp size={18}/>
    </a>
  </div>;

  return <div className={styles.workspace+" "+inter.className} data-sidebar-open={sidebarOpen}>
    <aside id="workspace-sidebar" className={sidebarOpen?"hidden lg:block":"hidden"}>{sidebar(false)}</aside>
    <dialog aria-label="Workspace navigation" ref={drawer} className={styles.drawer}>{sidebar(true)}</dialog>
    <div className={styles.content}>
      <header className={styles.top}>
        {!sidebarOpen&&<button ref={openButton} className="hidden size-8 shrink-0 items-center justify-center rounded-lg hover:bg-orange-50 lg:flex"
          aria-controls="workspace-sidebar" aria-expanded={false} aria-label="Open sidebar"
          title="Open sidebar" onClick={toggleSidebar}><PanelLeftOpen size={18}/></button>}
        <button className="lg:hidden" aria-label="Open navigation" onClick={()=>drawer.current?.showModal()}><PanelLeftOpen size={19}/></button>
        <OrganizationIcon className="hidden shrink-0 sm:block" size={20}/>
        <span className="truncate" title={org.organization_name}>{org.organization_name}</span>
        <span className={styles.approved}><Check size={16} strokeWidth={3}/> Approved</span>
        <button aria-label="Notifications" className="ml-auto p-1" onClick={()=>alerts.current?.showModal()}><Bell size={19}/></button>
        <div className={styles.profile}><ProfileMenu/></div>
      </header>
      <main className={styles.main}>
        {view==="overview"?<>
          <div className={styles.welcome}>
            <h1>Welcome, {user.name.trim().split(/\s+/)[0]}</h1>
            <p>Your {school?"school":"organization"} is approved. {draft?"Continue setting up your chatbot.":"Set up your first chatbot."}</p>
          </div>
          <section className={styles.guide+" "+styles.panel}>
            <div>
              <div className="flex items-center justify-between gap-3"><h2>Getting started</h2><span className="text-xs text-slate-600">{draft?1:0} of 3 complete</span></div>
              <progress aria-label="Getting started" max={3} value={draft?1:0}/>
              <ol>{steps.map(([heading,description],index)=><li key={heading} aria-current={index===(draft?1:0)?"step":undefined}>
                <span>{index===0&&draft?<Check size={17}/>:index+1}</span>
                <div><h3>{heading}</h3><p>{description}</p>{index===0&&create}</div>
              </li>)}</ol>
            </div>
            <Image src={schoolhouse} alt="" sizes="(min-width: 1024px) 40vw, (min-width: 700px) 46vw, 80vw" preload/>
          </section>
          <div className={styles.metrics}>{metrics.map(([label,Symbol,count,id,color])=>
            <a className={styles.panel} key={id} href={"#"+id}>
              <span className={color}><Symbol size={21}/></span>
              <div><h3>{label}</h3><strong>{count}</strong></div>
            </a>)}</div>
          <div className={styles.tip}><Lightbulb size={19} className="shrink-0 text-orange-700"/>
            {school?<p>Try an admissions chatbot to answer questions about fees, deadlines, and enrollment.</p>:<p>Start with the questions your visitors ask most often.</p>}
          </div>
        </>:<section className={styles.panel+" space-y-5 p-6"}>
          <a href="#overview" className="text-sm font-semibold text-orange-800">← Back to overview</a>
          <h1 className="flex items-center gap-3"><Icon/>{title}</h1>
          {view==="settings"?<>
            <OrganizationDetails fields={{...org,other_organization_type:org.other_organization_type??""}}/>
            <Link className="inline-block text-sm font-semibold text-orange-800" href="/organization">Back to registration</Link>
          </>:view==="chatbots"?<>
            {draft?<div className="wrap-anywhere"><h2>{draft.name}</h2><p className="text-sm text-slate-500">Local draft · This tab only</p><p className="mt-3">{draft.purpose}</p></div>:<p>Create your first chatbot draft.</p>}
            {create}
          </>:view==="team"?<p className="wrap-anywhere">{user.name} · Organization Admin<br/>{user.email}</p>:<p>{emptyViews[view]}</p>}
        </section>}
      </main>
    </div>
    <dialog ref={alerts} className={styles.modal} aria-label="Notifications">
      <h2>Notifications</h2><p className="my-4 wrap-anywhere">Registration approved for {org.organization_name}.</p>
      <button className={styles.primary} onClick={()=>alerts.current?.close()}>Close</button>
    </dialog>
    <dialog ref={editor} aria-labelledby="draft-title" className={styles.modal}>
      <form key={JSON.stringify(draft)} className="grid gap-4" onSubmit={event=>{
        event.preventDefault();
        const fields=new FormData(event.currentTarget);
        const next={name:String(fields.get("name")).trim(),purpose:String(fields.get("purpose")).trim()};
        if(!next.name||!next.purpose){setFailure("Enter a name and purpose.");return;}
        try{
          sessionStorage.setItem(storageKey,JSON.stringify(next));
          setDraft(next);
          editor.current?.close();
        }catch{setFailure("Unable to save this draft. Check your browser storage settings.");}
      }}>
        <h2 id="draft-title">{draft?"Edit draft":"Create chatbot"}</h2>
        <p className="text-sm text-slate-600">Drafts stay in this tab until you close it. Document uploads and publishing are not available yet.</p>
        <label>Chatbot name<input required maxLength={120} name="name" placeholder={school?"Admissions assistant":"Support assistant"} defaultValue={draft?.name}/></label>
        <label>Purpose<textarea required rows={5} maxLength={1000} name="purpose" defaultValue={draft?.purpose??org.chatbot_purpose}/></label>
        {failure&&<p role="alert" className="text-red-700">{failure}</p>}
        <div className="flex justify-end gap-5"><button type="button" onClick={()=>editor.current?.close()}>Cancel</button><button className={styles.primary}>Save draft</button></div>
      </form>
    </dialog>
  </div>;
}
