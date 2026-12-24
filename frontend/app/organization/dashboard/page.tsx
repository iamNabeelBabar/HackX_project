"use client";

import Link from "next/link";
import Logo from "@/app/logo";
import { useRequests } from "../demo-requests";
import OrganizationDetails from "../organization-details";
import { card, secondary } from "../workflow";

export default function Dashboard() {
  const { current, loading, blocked } = useRequests();
  return (
    <main className="min-h-dvh bg-[#fff9f4] px-4 py-10 font-sans text-zinc-950">
      <section className={card + " max-w-3xl"}>
        <Link href="/" className="inline-flex items-center gap-2 font-bold"><Logo /> Shadow Byte AI</Link>
        <h1 className="mt-6 text-3xl font-bold tracking-tight">Organization dashboard</h1>
        {loading ? <p role="status">Loading…</p> : current?.approved ? (
          <>
            <div className="my-6 flex flex-wrap items-center gap-3">
              <h2 className="text-xl font-semibold wrap-anywhere">{current.organization_name}</h2>
              <span className="rounded-full bg-green-100 px-3 py-1 text-sm font-semibold text-green-800">Approved</span>
            </div>
            <OrganizationDetails fields={current} />
          </>
        ) : (
          <>
            <p className="my-5">{blocked ? "Enable browser storage to access this demo." : "Open the dashboard from an approved registration in the applicant tab."}</p>
            <Link href="/organization" className={secondary}>View registration</Link>
          </>
        )}
      </section>
    </main>
  );
}
