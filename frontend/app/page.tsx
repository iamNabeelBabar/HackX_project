"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const options = [
  { label: "Organization", path: "/organization", icon: "M3 21h18M5 21V3h10v18M15 9h4v12M9 7h2M9 11h2M9 15h2" },
  { label: "Individual", path: "/individual", icon: "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 7 0 0 1 16 0" },
];

export default function Home() {
  const router = useRouter();
  const [destination, setDestination] = useState("");

  return (
    <main className="grid min-h-dvh place-items-center bg-white px-5 py-10 font-sans text-zinc-950">
      <div className="w-full max-w-sm">
        <h1 aria-label="Shadow Byte AI" className="welcome-title text-center text-3xl font-semibold tracking-tight sm:text-4xl">
          {Array.from("Shadow Byte AI", (letter, index) => (
            <span key={index} aria-hidden="true" style={{ animationDelay: index * 75 + "ms" }}>
              {letter}
            </span>
          ))}
        </h1>
        <fieldset className="welcome-options mt-9 grid gap-3">
          <legend className="sr-only">Choose an account type</legend>
          {options.map(({ label, path, icon }) => (
            <label key={path} className="flex cursor-pointer items-center gap-4 rounded-2xl border border-zinc-200 p-4 font-medium transition-colors hover:border-zinc-400 has-checked:border-black has-checked:bg-zinc-50 has-focus-visible:ring-2 has-focus-visible:ring-blue-600">
              <span className="grid size-10 place-items-center rounded-xl bg-zinc-100">
                <svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d={icon} />
                </svg>
              </span>
              {label}
              <input type="radio" name="account" value={path} checked={destination === path}
                onChange={() => setDestination(path)} className="ml-auto size-5 cursor-pointer accent-black" />
            </label>
          ))}
          <button type="button" disabled={!destination} onClick={() => router.push(destination)}
            className="mt-3 flex h-13 cursor-pointer items-center justify-center gap-2 rounded-xl bg-black font-medium text-white transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:bg-zinc-200 disabled:text-zinc-600">
            Next <span aria-hidden="true">&rarr;</span>
          </button>
        </fieldset>
      </div>
    </main>
  );
}
