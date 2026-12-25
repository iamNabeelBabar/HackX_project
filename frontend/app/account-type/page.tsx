"use client";

import { api, message } from "../api-client";
import { AccountBar, sessionChanged, useProfile } from "../session";
import { useState } from "react";
import { useRouter } from "next/navigation";

const title = "Shadow Byte AI";

const options = [
  { label: "Organization", path: "/organization", icon: "M3 21h18M5 21V3h10v18M15 9h4v12M9 7h2M9 11h2M9 15h2" },
  { label: "Individual", path: "/individual", icon: "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 7 0 0 1 16 0" },
];

export default function Home() {
  const router = useRouter();
  const profile=useProfile();
  const [destination, setDestination] = useState("");

  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  return (
    <main className="relative grid min-h-dvh place-items-center bg-white px-5 py-24 font-sans text-zinc-950">
      <div className="absolute inset-x-5 top-5 sm:inset-x-8"><AccountBar/></div>
      <div className="w-full max-w-sm">
        <h1
          aria-label={title}
          className="welcome-title text-center text-3xl font-semibold tracking-tight sm:text-4xl"
        >
          {Array.from(title, (letter, index) => (
            <span
              key={index}
              aria-hidden="true"
              className={index >= title.indexOf("AI") ? "text-[#818cf8]" : undefined}
              style={{ animationDelay: index * 75 + "ms" }}
            >
              {letter}
            </span>
          ))}
        </h1>
        <p className="mt-3 text-center text-sm text-zinc-600">Choose how you’ll use your account.</p>
        <fieldset disabled={busy} className="welcome-options mt-9 grid gap-3">
          <legend className="sr-only">Choose an account type</legend>
          {options.map(({ label, path, icon }) => (
            <label key={path} className="flex cursor-pointer items-center gap-4 rounded-2xl border border-zinc-200 p-4 font-medium transition-colors hover:border-zinc-400 has-checked:border-green-600 has-checked:hover:border-green-600 has-checked:bg-zinc-50 has-focus-visible:ring-2 has-focus-visible:ring-blue-600">
              <span className="grid size-10 place-items-center rounded-xl bg-zinc-100">
                <svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d={icon} />
                </svg>
              </span>
              {label}
              <input type="radio" name="account" value={path} checked={destination === path}
                onChange={() => setDestination(path)} className="ml-auto size-5 shrink-0 cursor-pointer appearance-none rounded-full border-2 border-zinc-300 bg-white bg-clip-content p-0.5 checked:border-transparent checked:bg-red-500 forced-colors:appearance-auto" />
            </label>
          ))}
          <button type="button" disabled={!destination||busy} onClick={async () => {
              if(destination==="/organization" || profile?.kind!=="unselected"){router.push(destination);return;}
              setBusy(true);
              try{
                await api("individual",{});
                sessionChanged();
                // Reload the server-backed profile after the role change and keep the chooser in history.
                // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                window.location.assign("/individual");
              }catch(e){setError(message(e));setBusy(false);}
            }}
            className="next-button mt-3 flex h-11 cursor-pointer items-center justify-center gap-2.5 rounded-xl text-base font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-rose-700">
            {busy?"Saving…":"Next"}
            <span className="grid size-5 place-items-center rounded-full bg-rose-600 motion-safe:transition-transform motion-safe:duration-300">
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 12h16m-7-7 7 7-7 7" />
              </svg>
            </span>
          </button>
        </fieldset>
        {destination==="/individual" && <p className="mt-3 text-center text-sm text-zinc-600">Manage a private knowledge base for each of your chatbots. {profile?.kind==="organization"?"Your organization will stay connected.":"You can return here and choose Organization."}</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </main>
  );
}
