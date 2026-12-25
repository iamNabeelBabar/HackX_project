"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ChevronDown, LogOut } from "lucide-react";
import Loading from "./loading";
import { api, ApiError, message } from "./api-client";

type Profile = {email:string;name:string;path:string;admin:boolean;kind:string;session_seconds:number};
const Session = createContext<Profile|null>(null);
export const useProfile = () => useContext(Session);
const signalKey = "shadowbyte:session-change";

// Only permit the local shared chat route and an optional conversation UUID.
export function chatTarget(value: string | null) {
  const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
  const ids = value?.split("#");
  return ids && ids.length <= 2 && ids.every(id => uuid.test(id)) ? ids.join("#") : "";
}

export function sessionChanged() {
  try { localStorage.setItem(signalKey, String(Date.now())); } catch { /* Focus refresh still works. */ }
}

export async function signOut() {
  await api("auth/logout",{});
  sessionChanged();
  window.location.replace("/");
}

export function SessionProvider({children}:{children:ReactNode}) {
  const path = usePathname();
  const router = useRouter();
  const [user,setUser]=useState<Profile|null>();
  const [error,setError]=useState("");
  const authPage=path==="/organization/sign-in" || path==="/organization/sign-up";
  const protectedPage=!authPage && ["/account-type","/individual","/organization","/organization/dashboard","/super-admin"].includes(path);

  useEffect(()=>{
    let generation=0;
    let expiry:number;
    async function check(){
      const current=++generation;
      try {
        const profile=await api<Profile>("auth/me");
        if(current!==generation)return;
        clearTimeout(expiry);
        if(profile.session_seconds>0){
          expiry=window.setTimeout(()=>{setUser(undefined);void check();},profile.session_seconds*1000);
        }
        setUser(profile);setError("");
      } catch(e){
        if(current!==generation)return;
        if(e instanceof ApiError && e.status===401){setUser(null);setError("");}
        else setError(message(e));
      }
    }
    function restore(event:PageTransitionEvent){if(event.persisted)window.location.reload();}
    function sync(event:StorageEvent){if(event.key===signalKey)window.location.reload();}
    function visible(){if(!document.hidden)void check();}
    const timer=window.setTimeout(check,0);
    window.addEventListener("pageshow",restore);
    window.addEventListener("storage",sync);
    document.addEventListener("visibilitychange",visible);
    return ()=>{
      generation++;
      clearTimeout(timer);
      clearTimeout(expiry);
      window.removeEventListener("pageshow",restore);
      window.removeEventListener("storage",sync);
      document.removeEventListener("visibilitychange",visible);
    };
  },[path]);

  let redirect="";
  if(protectedPage && user===null)redirect="/organization/sign-in";
  if(user){
    const chooser=path==="/account-type" || path==="/organization";
    const individual=path==="/individual" && user.kind!=="unselected";
    const dashboard=path==="/organization/dashboard" && user.kind==="organization";
    if(user.admin){
      if(authPage || (protectedPage && path!=="/super-admin"))redirect="/super-admin";
    } else if(authPage || (protectedPage && !chooser && !individual && !dashboard)){
      redirect=path==="/organization/sign-up"?"/account-type":user.path;
    }
  }
  useEffect(()=>{
    if (!redirect) return;
    const target = authPage && chatTarget(new URLSearchParams(location.search).get("chat"));
    router.replace(target ? "/chat/" + target : redirect);
  },[authPage,redirect,router]);
  if((protectedPage || authPage) && (user===undefined || redirect)){
    return <Access error={error}/>;
  }
  return <Session.Provider key={user?.email??"guest"} value={user??null}>{children}</Session.Provider>;
}

export function Access({error}:{error?:string}) {
  if(!error)return <Loading/>;
  return <div className="grid min-h-[60dvh] place-items-center p-5 font-sans text-zinc-900">
    <section className="max-w-md rounded-2xl border border-zinc-200 bg-white p-6 text-center text-sm shadow-sm">
      <p role="alert">{error}</p><div className="mt-5 flex justify-center gap-5">
        <Link href="/" className="underline">Back home</Link>
        <button className="cursor-pointer font-semibold text-orange-800" onClick={()=>location.reload()}>Try again</button>
      </div>
    </section>
  </div>;
}

export function ProfileMenu(){
  const user=useProfile();
  const ref=useRef<HTMLDetailsElement>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    if(ref.current)ref.current.open=false;
    function close(e:PointerEvent){
      if(ref.current && !ref.current.contains(e.target as Node))ref.current.open=false;
    }
    document.addEventListener("pointerdown",close);
    return ()=>document.removeEventListener("pointerdown",close);
  },[]);
  if(!user)return null;
  return <details ref={ref} className="relative z-30 text-sm font-medium text-zinc-900" onKeyDown={e=>{
    if(e.key==="Escape" && ref.current){ref.current.open=false;ref.current.querySelector("summary")?.focus();}
  }}>
    <summary aria-label="Account menu" className="flex cursor-pointer list-none items-center gap-2 rounded-full border border-zinc-200 bg-white py-1 pr-2.5 pl-1 shadow-sm">
      <span className="grid size-8 place-items-center rounded-full bg-orange-100 font-semibold text-orange-900">{user.name.trim().split(/\s+/).slice(0,2).map(part=>part[0]).join("").toUpperCase()}</span>
      <span className="hidden max-w-36 truncate sm:block">{user.name}</span><ChevronDown size={15}/>
    </summary>
    <div className="absolute right-0 mt-2 w-64 max-w-[88vw] rounded-2xl border border-zinc-200 bg-white p-2 text-left whitespace-normal shadow-lg">
      <div className="border-b border-zinc-100 p-3 wrap-anywhere"><b>{user.name}</b><p className="mt-1 text-xs text-zinc-600">{user.email}</p></div>
      <Link href="/" className="block rounded-lg p-3 hover:bg-zinc-50">Home</Link>
      <button disabled={busy} className="flex w-full cursor-pointer items-center gap-2 rounded-lg p-3 text-red-700 hover:bg-red-50" onClick={async()=>{
        setBusy(true);
        try{await signOut();}catch(e){setError(message(e));setBusy(false);}
      }}><LogOut size={16}/>{busy?"Signing out…":"Logout"}</button>
      {error&&<p role="alert" className="p-2 text-red-700">{error}</p>}
    </div>
  </details>;
}

export function AccountBar({href="/",label="Back home",onBack}:{href?:string;label?:string;onBack?:()=>void}){
  const style="inline-flex min-h-10 items-center gap-2 rounded-full border border-zinc-200 bg-white px-4 text-sm font-medium shadow-sm hover:bg-zinc-50";
  const content=<><ArrowLeft size={16}/>{label}</>;
  return <nav aria-label="Account navigation" className="relative z-10 flex w-full items-center justify-between gap-2 font-sans text-zinc-900">
    {onBack?<button className={style} type="button" onClick={onBack}>{content}</button>:<Link href={href} className={style}>{content}</Link>}
    <ProfileMenu/>
  </nav>;
}
