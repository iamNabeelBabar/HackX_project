"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

function Button({ href }: { href: string }) {
  return (
    <Link
      href={href}
      className={`absolute top-5 left-5 inline-flex h-11 items-center gap-2.5 rounded-full bg-[#f2f2f6] pr-7 pl-3 text-base font-medium text-zinc-950 shadow-[0_2px_4px_#18181b0d] ${href === "/" ? "" : "hover:shadow-[0_4px_12px_#18181b1a]"} focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-indigo-600 motion-safe:transition-shadow motion-safe:duration-200 sm:top-8 sm:left-8`}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="size-7 rounded-full bg-red-200 p-1">
        <path d="M20 12H4m7-7-7 7 7 7" />
      </svg>
      <span className="border-l border-zinc-300 pl-3 leading-5 font-bold">Back</span>
    </Link>
  );
}

function FlowBack({ to }: { to: "form" | "chooser" }) {
  const fromSignUp = useSearchParams().get("from") === "sign-up";
  const form = fromSignUp ? "/organization/sign-up" : "/organization/sign-in";
  const chooser = fromSignUp ? "/account-type?from=sign-up" : "/account-type";
  return <Button href={to === "form" ? form : chooser} />;
}

export default function BackLink({ to }: { to: "home" | "form" | "chooser" }) {
  if (to === "home") return <Button href="/" />;
  return (
    <Suspense fallback={<Button href={to === "form" ? "/organization/sign-in" : "/account-type"} />}>
      <FlowBack to={to} />
    </Suspense>
  );
}
