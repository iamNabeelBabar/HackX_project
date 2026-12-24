"use client";

import { AccountBar, sessionChanged } from "../session";
import { Access, useResource } from "../account";
import Logo from "@/app/logo";

import { Check, Clock4, LockKeyhole } from "lucide-react";
import Link from "next/link";
import RegistrationForm from "./registration";
import options from "./options.json";
import type { Fields, Registration } from "./workflow";

const steps = [
  { label: "Submitted", Icon: Check, style: "bg-green-100 text-green-700" },
  { label: "Admin review", Icon: Clock4, style: "border-[3px] border-[#bf4000] bg-[#ffead8] shadow-[inset_0_0_0_3px_white]", current: true },
  { label: "Dashboard", Icon: LockKeyhole, style: "bg-zinc-100 text-zinc-600" },
];

const action = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-2 font-bold tracking-tight transition-colors sm:basis-0 sm:text-base";

function suggest(fields: Fields) {
  const description = fields.organization_description;
  const goal = /school|student|course|education|university/i.test(description)
    ? "help students explore courses, check admission requirements and find application deadlines"
    : /shop|retail|store|product|commerce/i.test(description)
      ? "help shoppers compare products, track orders and request returns"
      : /clinic|health|patient|dental/i.test(description)
        ? "help patients find clinic hours, book appointments and contact the care team"
        : "answer common questions about services and direct visitors to the right team";
  return "Use the chatbot to " + goal + " at " + fields.organization_name.trim() + ".";
}

type RegistrationState={email:string;kind:string;request:Registration|null};
const awaitingReview=(state:RegistrationState)=>state.request?.status==="pending";

export default function RegistrationFlow() {
  const {data,error,refresh,checking}=useResource<RegistrationState>("organization",10000,awaitingReview);
  if(!data)return <Access error={error}/>;
  const current=data.request;
  if (current?.status==="approved") return (
    <section className="w-full max-w-lg rounded-3xl bg-white p-8 text-center shadow-lg wrap-anywhere">
      <div className="mb-5"><AccountBar href="/account-type" label="Back to account types"/></div>
      <Check className="mx-auto mb-4 size-12 rounded-full bg-green-100 p-2 text-green-800" />
      <h1 role="status" className="text-2xl font-bold">Registration approved</h1>
      <p className="my-5">{current.organization_name} can now access the dashboard.</p>
      <Link className={action + " bg-zinc-950 px-5 text-white"} href="/organization/dashboard">Go to dashboard</Link>
    </section>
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
      suggestPurpose={suggest}
      onSave={()=>{sessionChanged();window.location.replace("/organization");}}
    />
  );
}
