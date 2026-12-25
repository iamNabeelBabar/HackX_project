"use client";


import { chatTarget, sessionChanged } from "../session";
import Loading from "../loading";
import GoogleIcon from "../google-icon";
import Logo from "@/app/logo";
import Link from "next/link";
import { api, message, server } from "../api-client";
import { useSearchParams } from "next/navigation";
import { Suspense, useRef, useState } from "react";

const field = "h-[clamp(34px,5.5dvh,40px)] w-full rounded-lg border border-transparent bg-[#f5f6f9] px-3 text-base font-normal outline-none placeholder:text-zinc-500 focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 sm:text-sm";
const action = "cursor-pointer font-semibold text-black";
const primary = "h-[clamp(34px,5.5dvh,40px)] w-full cursor-pointer rounded-lg bg-black font-medium text-white disabled:bg-zinc-500";
const artwork = "bg-black bg-[url('/ribbon.png')] bg-cover bg-left";

export default function AuthForm({ signUp }: { signUp: boolean }) {
  return <Suspense fallback={<Loading/>}><Form signUp={signUp}/></Suspense>;
}

function Form({signUp}:{signUp:boolean}) {
  const params=useSearchParams();
  const chat=chatTarget(params.get("chat"));
  const query=chat ? "?chat="+encodeURIComponent(chat) : "";
  const [reset,setReset]=useState(false);
  const [busy,setBusy]=useState(false);
  const [sent,setSent]=useState("");
  const [error,setError]=useState(params.has("error") ? params.get("error")==="existing" ? "Use your original sign-in method for this email." : "Google sign-in failed or was cancelled. Check your test user access and try again." : "");
  const needsCode=signUp||reset;
  async function submit(form:HTMLFormElement,resend=false) {
    if(busy)return;
    const values=new FormData(form);
    const email=String(values.get("email")).trim();
    const password=String(values.get("password"));
    setError("");setBusy(true);
    try {
      if(needsCode && (resend || sent!==email)){
        await api("auth/code",{email,purpose:signUp?"signup":"reset"});
        setSent(email);
        return;
      }
      const path=signUp?"signup":reset?"reset":"signin";
      const result=await api<{path:string}>("auth/"+path,{email,password,code:values.get("code"),name:values.get("name"),accepted});
      sessionChanged();
      window.location.replace(chat ? "/chat/"+chat : result.path);
    } catch(e){setError(message(e));} finally{setBusy(false);}
  }
  const terms = useRef<HTMLDialogElement>(null);
  const [read, setRead] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [visible, setVisible] = useState(false);

  return (
    <main className={`grid min-h-dvh place-items-center px-2 py-[2dvh] font-sans text-sm text-zinc-950 sm:px-[3vw] ${artwork}`}>
      <div className="grid w-full max-w-[1200px] rounded-[30px] bg-white p-1 shadow-2xl md:min-h-[min(87dvh,820px)] md:grid-cols-2 md:p-1.5">
        <aside className={`relative flex min-h-0 flex-col justify-between overflow-hidden rounded-[25px] p-2 text-white md:p-7 ${artwork}`}>
          <Link href="/" className="inline-flex w-fit items-center gap-2 rounded-full border border-white/40 bg-black/40 px-4 py-2 text-sm font-medium backdrop-blur-sm">
            <span aria-hidden="true">&larr;</span> Back
          </Link>
          <div className="absolute inset-x-0 bottom-0 hidden bg-linear-to-t from-black/85 to-transparent px-9 pt-24 pb-10 md:block">
            <p className="font-serif text-[clamp(3rem,5vw,5rem)] leading-[0.96] tracking-[-0.045em]">
              Get<br />Everything<br />You Want
            </p>
            <p className="mt-4 max-w-72 text-sm leading-relaxed text-white/90">
              Work hard, trust the process, and stick to the plan.
            </p>
          </div>
        </aside>
        <section className="flex flex-col items-center justify-between gap-[clamp(8px,1.6dvh,20px)] px-4 py-[clamp(8px,2dvh,28px)] sm:px-8">
          <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight [@media(max-height:620px)]:hidden">
            <Logo />
            Shadow Byte AI
          </Link>
          <div className="w-full max-w-[352px]">
            <h1 className="text-center font-serif text-[clamp(1.625rem,min(3.3vw,5dvh),2.75rem)] leading-tight tracking-[-0.045em]">
              {signUp ? "Create your account" : reset?"Reset password":"Welcome Back"}
            </h1>
            {chat && !reset ? <p className="mt-2 text-center text-sm text-zinc-600">You’ll return to the chatbot after signing {signUp ? "up" : "in"}. No workspace setup required.</p> : !signUp && (
              <p className="mt-1.5 text-center text-[13px] text-zinc-600">
                {reset?"Enter your email and a new password.":"Enter your email and password to access your account."}
              </p>
            )}
            <form className="mt-[clamp(10px,2dvh,24px)] space-y-[clamp(6px,calc(4dvh-16px),16px)]" method="post" onSubmit={(event) => {
              event.preventDefault();
              void submit(event.currentTarget);
            }}>
              {signUp && (
                <label className="grid gap-1 text-[13px] [@media(max-height:660px)]:[&>span]:sr-only font-medium">
                  <span>Full name</span>
                  <input className={field} name="name" maxLength={120} autoComplete="name" placeholder="Enter your full name" required pattern=".*\S.*" title="Enter your name" />
                </label>
              )}
              <label className="grid gap-1 text-[13px] [@media(max-height:660px)]:[&>span]:sr-only font-medium">
                <span>Email address</span>
                <input className={field} type="email" name="email" onChange={()=>setSent("")} autoComplete="email" placeholder="Enter your email" required />
              </label>
              <div>
                <label htmlFor="password" className="mb-1 block text-[13px] font-medium [@media(max-height:660px)]:sr-only">Password</label>
                <div className="relative">
                  <input id="password" name="password" minLength={needsCode?12:1} maxLength={128} className={`${field} pr-12`} type={visible ? "text" : "password"}
                    autoComplete={needsCode ? "new-password" : "current-password"}
                    placeholder={needsCode ? "At least 12 characters" : "Enter your password"} required />
                  <button type="button" aria-label={visible ? "Hide password" : "Show password"}
                    className="absolute inset-y-0 right-0 grid w-11 cursor-pointer place-items-center rounded-xl text-zinc-500"
                    onClick={() => setVisible(!visible)}>
                    <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round">
                      <path d="M2 12Q12-4 22 12Q12 28 2 12Z" />
                      <circle cx="12" cy="12" r="3" />
                      {visible && <path d="M3 3l18 18" />}
                    </svg>
                  </button>
                </div>
                {!signUp && (
                  <button type="button" disabled={busy} onClick={()=>{setReset(!reset);setSent("");setError("");}} className="mt-2 ml-auto block text-xs text-zinc-600">
                    {reset?"Back to sign in":"Forgot password?"}
                  </button>
                )}
              </div>
              {signUp && (
                <div className="flex items-start gap-2.5 pb-1.5">
                  <span className="group relative mt-0.5 flex size-4 cursor-pointer shrink-0 rounded-sm"
                    tabIndex={read ? undefined : 0} aria-describedby={read ? undefined : "terms-hint"}>
                    <input id="accept" type="checkbox" className="size-4 accent-rose-800 disabled:pointer-events-none" disabled={!read} required
                      checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />
                    {!read && (
                      <span id="terms-hint" role="tooltip" className="invisible absolute bottom-full -left-2 z-10 w-56 max-w-[75vw] pb-2 group-hover:visible group-focus:visible">
                        <span className="flex items-center gap-2 rounded-lg bg-zinc-900 px-3 py-2 text-xs leading-4 text-white shadow-lg">
                          <span aria-hidden="true" className="grid size-4 shrink-0 place-items-center rounded-full border font-semibold">i</span>
                          Read the terms to enable this checkbox.
                        </span>
                      </span>
                    )}
                  </span>
                  <div>
                    <label className="cursor-pointer" htmlFor="accept">I agree to the </label>
                    <button type="button" className="font-semibold text-orange-700" onClick={() => terms.current?.showModal()}>Terms of Service</button>
                  </div>
                </div>
              )}
              {needsCode && sent && <label className="block">Check {sent} for your six-digit code.
                <input name="code" autoComplete="one-time-code" inputMode="numeric" className={field} pattern="[0-9]{6}" required/>
                <button type="button" disabled={busy} className="underline" onClick={e=>void submit(e.currentTarget.form!,true)}>Resend code</button>
              </label>}
              {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
              <button className={`${primary} next-button`} disabled={busy || (signUp && !accepted)}>
                {busy?"Please wait…":needsCode&&!sent?"Send verification code":reset?"Reset password":signUp?"Sign Up":"Sign In"}
              </button>
            </form>

            <button disabled={busy || (signUp && !accepted)} onClick={()=>window.location.assign(server+"/auth/google"+query)} className="cursor-pointer disabled:opacity-50 mt-[clamp(8px,calc(3dvh-11px),12px)] flex h-[clamp(34px,5.5dvh,40px)] w-full items-center justify-center gap-2 rounded-lg border border-zinc-200 font-medium text-zinc-700 shadow-xs">
              <GoogleIcon/>
              Sign {signUp ? "up" : "in"} with Google
            </button>
          </div>
        <p className="text-center text-[13px] text-zinc-600">
          {signUp ? "Already have an account?" : "Don’t have an account?"}{" "}
          <Link className={action} href={(signUp ? "/organization/sign-in" : "/organization/sign-up")+query}>
            {signUp ? "Sign in" : "Sign up"}
          </Link>
        </p>
        </section>
      </div>
      {signUp && (
        <dialog ref={terms} aria-labelledby="terms-title" className="m-auto w-[90%] max-w-sm rounded-2xl bg-white p-6 text-zinc-950 shadow-xl backdrop:bg-black/30">
          <h2 id="terms-title" className="text-xl font-semibold">Account registration</h2>
          <p className="my-5 leading-6">Your name, email and sign-in activity are saved with your account. Organization registrations are reviewed by the Super Admin.</p>
          <button className={primary} onClick={() => {
            setRead(true);
            terms.current?.close();
          }}>Return to sign up</button>
        </dialog>
      )}
    </main>
  );
}
