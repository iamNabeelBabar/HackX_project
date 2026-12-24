"use client";

import { useState, useSyncExternalStore } from "react";
import { Clock3 } from "lucide-react";
import Link from "next/link";
import RegistrationForm from "./registration";
import options from "./options.json";
import { card, secondary, type Fields } from "./workflow";

const key = "organization-demo-pending";

function readPending() {
  try {
    return sessionStorage.getItem(key) === "true";
  } catch {
    return false;
  }
}

function subscribe(refresh: () => void) {
  window.addEventListener("pageshow", refresh);
  return () => window.removeEventListener("pageshow", refresh);
}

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

export default function RegistrationDemo() {
  const saved = useSyncExternalStore(subscribe, readPending, () => false);
  const [pending, setPending] = useState<boolean | null>(null);

  function changeStatus(value: boolean) {
    setPending(value);
    try {
      sessionStorage.setItem(key, String(value));
    } catch {
      // Keep the preview usable when browser storage is blocked.
    }
  }

  if (pending ?? saved) {
    return (
      <section role="status" className={card + " max-w-lg text-center"}>
        <Clock3 className="mx-auto mb-4 rounded-full bg-orange-50 p-3 text-orange-700" size={54} />
        <h1 className="text-2xl font-semibold">Request pending</h1>
        <p className="mt-3 leading-6 text-zinc-700">
          Once the super admin approves your request, return here to create your organization&apos;s chatbot.
        </p>
        <p className="my-5 text-sm text-zinc-500">Demo only. No request was sent.</p>
        <div className="flex flex-wrap justify-center gap-3">
          <Link className={secondary} href="/account-type">Back to account types</Link>
          <button className={secondary} onClick={() => changeStatus(false)}>Reset demo</button>
        </div>
      </section>
    );
  }

  return (
    <RegistrationForm
      state={{ ...options, request: null, email: "", notifications: false, bots: [] }}
      demoSuggest={suggest}
      onSave={() => changeStatus(true)}
    />
  );
}

