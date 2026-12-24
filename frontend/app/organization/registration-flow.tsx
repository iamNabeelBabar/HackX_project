"use client";

import { AccountBar, sessionChanged } from "../session";
import { Access, useResource } from "../account";
import Logo from "@/app/logo";

import { ArrowRight, Check, Clock4, LockKeyhole } from "lucide-react";
import Link from "next/link";
import RegistrationForm from "./registration";
import options from "./options.json";
import type { Registration } from "./workflow";

const steps = [
  { label: "Submitted", Icon: Check, style: "bg-green-100 text-green-700" },
  { label: "Admin review", Icon: Clock4, style: "border-[3px] border-[#bf4000] bg-[#ffead8] shadow-[inset_0_0_0_3px_white]", current: true },
  { label: "Dashboard", Icon: LockKeyhole, style: "bg-zinc-100 text-zinc-600" },
];

const action = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-2 font-bold tracking-tight transition-colors sm:basis-0 sm:text-base";

type RegistrationState={email:string;kind:string;request:Registration|null};
const awaitingReview=(state:RegistrationState)=>state.request?.status==="pending";

export default function RegistrationFlow() {
  const {data,error,refresh,checking}=useResource<RegistrationState>("organization",10000,awaitingReview);
  if(!data)return <Access error={error}/>;
  const current=data.request;
  if (current?.status==="approved") return (
    <>
      <div className="absolute inset-x-4 top-5 sm:inset-x-10 sm:top-7 [&_nav>a]:border-0 [&_nav>a]:bg-transparent [&_nav>a]:px-0 [&_nav>a]:shadow-none [&_summary]:border-0 [&_summary]:bg-transparent [&_summary]:shadow-none">
        <AccountBar href="/account-type" label="Back to account types"/>
      </div>
      <section aria-labelledby="approved-title" className="w-full max-w-[550px] rounded-3xl border border-[#eaded6] bg-white px-5 py-8 text-center text-slate-950 shadow-[0_12px_28px_-12px_#773b1926] sm:p-10">
        <div aria-hidden="true" className="relative mx-auto mb-6 grid size-20 place-items-center rounded-full bg-emerald-50 text-emerald-600 sm:size-24">
          <Check strokeWidth={3.5} className="size-[72%] rounded-full bg-emerald-100 p-3"/>
          <span className="absolute -right-4 -top-1 text-2xl">✦</span><span className="absolute -left-5 bottom-3">✦</span>
          <span className="absolute -left-2 top-2 text-amber-500">✦</span><span className="absolute -right-6 bottom-5 text-amber-500">✦</span>
        </div>
        <h1 id="approved-title" className="text-2xl font-extrabold tracking-tight sm:text-[28px]">Registration approved</h1>
        <p className="mt-4 leading-relaxed text-slate-800 wrap-anywhere"><strong>{current.organization_name}</strong> is ready.<br/>Open your dashboard to create your first chatbot.</p>
        <Link className={action+" mt-7 w-full bg-[#c43d04] py-3.5 text-white shadow-lg shadow-orange-800/10 hover:bg-orange-800"} href="/organization/dashboard">Go to dashboard <ArrowRight size={20}/></Link>
      </section>
    </>
  );

  if (current?.status==="pending") {
    return (
      <section aria-labelledby="review-title" className="relative w-full max-w-[580px] rounded-3xl border border-[#e4d4c9] bg-white px-4 py-6 text-center text-[#10121e] shadow-[0_14px_40px_#6431151c] sm:px-8">
        <div className="mb-5"><AccountBar href="/account-type" label="Back to account types"/></div>
        <div className="flex items-center justify-center gap-2 text-xl font-extrabold tracking-tight">
          <Logo />
          Shadow Byte AI
        </div>
        <div className="mx-auto mt-5 grid size-14 place-items-center rounded-full bg-[#ffead8] text-[#bc4000] ring-6 ring-[#fff8f2]">
          <Clock4 aria-hidden="true" className="size-3/5" strokeWidth={2.3} />
        </div>
        <h1 id="review-title" className="mt-3 text-2xl leading-tight font-extrabold tracking-[-0.04em] text-balance sm:text-3xl">
          Your request is under review
        </h1>
        <p className="mx-auto mt-2 max-w-[440px] text-sm leading-relaxed tracking-tight text-[#23232a] sm:text-base">
          You can return at any time. Once the Super Admin approves your request, you can open your dashboard here.
        </p>
        <ol aria-label="Organization registration progress" className="relative mt-5 grid grid-cols-3 text-xs font-semibold text-zinc-600 before:absolute before:inset-x-[16.67%] before:top-5 before:h-0.5 before:bg-stone-400 sm:text-base sm:before:top-6">
          {steps.map(({label, Icon, style, current}) => (
            <li key={label} aria-current={current ? "step" : undefined} className={current ? "font-extrabold text-[#b63b00]" : ""}>
              <span className={`relative mx-auto mb-2 grid size-10 place-items-center rounded-full ring-4 ring-white sm:size-12 ${style}`}>
                <Icon aria-hidden="true" className="size-[56%]" strokeWidth={Icon === Check ? 3 : 2.4} />
              </span>
              {label}
            </li>
          ))}
        </ol>
        <div className="mt-6 flex justify-center gap-5">
          <button className={action+" bg-zinc-950 px-6 text-white"} disabled={checking} onClick={refresh}>{checking?"Checking…":"Check status"}</button>
        </div>
      </section>
    );
  }

  return (
    <RegistrationForm
      state={{ ...options, request: current, email: data.email, notifications: true, bots: [] }}
      converting={data.kind==="individual"}
      onSave={()=>{sessionChanged();window.location.replace("/organization");}}
    />
  );
}
