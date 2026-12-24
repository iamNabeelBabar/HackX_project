"use client";

import Link from "next/link";
import Logo from "@/app/logo";
import { AccountBar } from "../../session";
import { Access, useResource } from "../../account";
import type { Registration } from "../workflow";
import OrganizationDetails from "../organization-details";
import { card } from "../workflow";

export default function Dashboard() {
  const {data:current,error}=useResource<Registration>("organization/dashboard");
  if(!current)return <Access error={error}/>;
  return (
    <main className="min-h-dvh bg-[#fff9f4] px-4 py-10 font-sans text-zinc-950">
      <div className="mx-auto mb-5 max-w-3xl"><AccountBar href="/organization" label="Back to registration"/></div>
      <section className={card + " max-w-3xl"}>
        <Link href="/" className="inline-flex items-center gap-2 font-bold"><Logo /> Shadow Byte AI</Link>
        <h1 className="mt-6 text-3xl font-bold tracking-tight">Organization dashboard</h1>

            <div className="my-6 flex flex-wrap items-center gap-3">
              <h2 className="text-xl font-semibold wrap-anywhere">{current.organization_name}</h2>
              <span className="rounded-full bg-green-100 px-3 py-1 text-sm font-semibold text-green-800">Approved</span>
            </div>
            <OrganizationDetails fields={{...current,other_organization_type:current.other_organization_type??""}} />

      </section>
    </main>
  );
}
