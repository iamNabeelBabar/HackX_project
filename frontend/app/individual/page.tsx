"use client";
import { AccountBar } from "../session";
import { Rubik } from "next/font/google";

const rubik = Rubik({ subsets: ["latin"] });

const accents = ["bg-indigo-400", "bg-teal-400", "bg-orange-300", "bg-purple-400"];

function DashboardPreview() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 mx-auto max-w-6xl select-none px-5 pt-32 blur-[6px] sm:px-10 sm:pt-40"
    >
      <div className="flex items-center gap-4 py-6">
        <div className="h-8 w-40 rounded-lg bg-slate-800" />
        <div className="ml-auto h-10 w-28 rounded-xl bg-indigo-500" />
        <div className="size-10 rounded-full bg-violet-200" />
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {accents.map((accent) => (
          <div key={accent} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-md">
            <div className={`size-9 rounded-xl ${accent}`} />
            <div className="mt-5 h-3 w-2/3 rounded bg-slate-300" />
            <div className="mt-3 h-5 w-1/3 rounded bg-slate-700" />
          </div>
        ))}
      </div>
      <div className="mt-5 grid gap-5 md:grid-cols-[2fr_1fr]">
        <div className="rounded-3xl bg-white p-6 shadow-lg">
          <div className="h-5 w-32 rounded bg-slate-700" />
          <svg viewBox="0 0 600 200" preserveAspectRatio="none" className="mt-8 h-48 w-full">
            <defs>
              <linearGradient id="area" x2="0" y2="1">
                <stop stopColor="#818cf8" stopOpacity=".55" />
                <stop offset="1" stopColor="#818cf8" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d="M0 158 Q50 70 110 120 T230 96 T350 78 T480 52 T600 20 V200 H0Z" fill="url(#area)" stroke="#6366f1" strokeWidth="6" strokeDasharray="670 1100" />
          </svg>
        </div>
        <div className="space-y-6 rounded-3xl bg-white p-6 shadow-lg">
          <div className="h-5 w-28 rounded bg-slate-700" />
          {accents.map((accent) => (
            <div key={accent} className="flex items-center gap-4">
              <div className={`size-9 rounded-full ${accent}`} />
              <div className="flex-1">
                <div className="h-3 w-3/4 rounded bg-slate-600" />
                <div className="mt-2 h-2 w-1/2 rounded bg-slate-300" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <main className="relative isolate grid min-h-dvh place-items-center overflow-hidden bg-slate-50 px-5 py-24 font-sans text-zinc-950">
      <DashboardPreview />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,white_8%,rgba(255,255,255,0.88)_30%,rgba(238,242,255,0.35)_78%)]" />
      <div className="absolute inset-x-5 top-5 sm:inset-x-8"><AccountBar href="/account-type" label="Back to account types"/></div>
      <div className="relative text-center"><p className="mb-2 text-sm font-medium text-slate-600">Individual workspace</p><h1 className={`${rubik.className} relative text-center text-[clamp(2rem,10vw,5.5rem)] leading-tight font-semibold tracking-[-0.055em]`}>
        Coming <span className="text-orange-600">Soon.</span>
      </h1></div>
    </main>
  );
}
