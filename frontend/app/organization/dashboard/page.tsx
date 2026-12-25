"use client";

import { Inter } from "next/font/google";
import { Metrics, Operations } from "../../knowledge/operations";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  Bot,
  Building2,
  ChartNoAxesColumnIncreasing,
  Check,
  ChevronUp,
  CircleHelp,
  Library,
  PanelLeftClose,
  PanelLeftOpen,
  School,
  Settings,
  ShieldAlert,
  UserCheck,
  ScrollText,
  KeyRound,
} from "lucide-react";
import AIUsage from "../../knowledge/ai-usage";
import KnowledgeBase from "../../knowledge/knowledge-base";
import Logo from "../../logo";
import { ProfileMenu, useProfile } from "../../session";
import { Access, useResource } from "../../account";
import type { Registration } from "../workflow";
import OrganizationDetails from "../organization-details";
import styles from "./workspace.module.css";
import AccessRequests from "./access-requests";
import ChatPermissions from "./chat-permissions";

const inter = Inter({ subsets: ["latin"] });

const sections = [
  ["Overview", ChartNoAxesColumnIncreasing, "overview"],
  ["My Chatbots", Bot, "chatbots"],
  ["Chatbot Instructions", ScrollText, "instructions"],
  ["Knowledge Base", Library, "knowledge"],
  ["Unanswered Questions", CircleHelp, "questions"],
  ["Chatbot Permissions", KeyRound, "permissions"],
  ["Access Requests", UserCheck, "access"],
  ["Rejected Questions", ShieldAlert, "rejected"],
  ["AI Usage", ChartNoAxesColumnIncreasing, "usage"],
  ["Settings", Settings, "settings"],
] as const;

function listen(refresh: () => void) {
  window.addEventListener("hashchange", refresh);
  return () => window.removeEventListener("hashchange", refresh);
}

function currentSection() {
  return sections.find(([, , id]) => location.hash === "#" + id) ?? sections[0];
}

export default function Dashboard() {
  const { data, error } = useResource<Registration>("organization/dashboard");
  if (!data) return <Access error={error} />;
  return <Workspace key={data.request_id} org={data} />;
}

function Workspace({ org }: { org: Registration }) {
  const user = useProfile();
  const [title, Icon, view] = useSyncExternalStore(
    listen,
    currentSection,
    () => sections[0],
  );
  const drawer = useRef<HTMLDialogElement>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const openButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  function toggleSidebar() {
    setSidebarOpen(!sidebarOpen);
    requestAnimationFrame(() =>
      (sidebarOpen ? openButton : closeButton).current?.focus(),
    );
  }
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view]);
  if (!user) return null;
  const school = ["education", "school"].includes(org.organization_type);
  const OrganizationIcon = school ? School : Building2;
  const initials = user.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
  const sidebar = (mobile: boolean) => (
    <div className={styles.sidebar}>
      <div className="flex items-center justify-between">
        <Link
          href="/"
          className="flex items-center gap-2 whitespace-nowrap font-semibold tracking-tight text-[15px]"
        >
          <Logo />
          ShadowByte AI
        </Link>
        <button
          ref={mobile ? undefined : closeButton}
          className="grid size-8 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-orange-50"
          aria-label={mobile ? "Close navigation" : "Close sidebar"}
          title="Close sidebar"
          onClick={mobile ? () => drawer.current?.close() : toggleSidebar}
        >
          <PanelLeftClose size={18} />
        </button>
      </div>
      <nav aria-label="Organization workspace">
        {["Workspace", "Management"].map((label, i) => (
          <section key={label}>
            <h2>{label}</h2>
            {sections
              .slice(i * 4, i === 0 ? 4 : undefined)
              .map(([name, Symbol, id]) => (
                <a
                  key={id}
                  href={"#" + id}
                  aria-current={id === view ? "page" : undefined}
                  onClick={() => drawer.current?.close()}
                >
                  <Symbol size={18} />
                  {name}
                </a>
              ))}
          </section>
        ))}
      </nav>
      <a
        className={styles.owner}
        href="#settings"
        onClick={() => drawer.current?.close()}
      >
        <span>{initials}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{user.name}</p>
          <p className="text-xs font-medium text-orange-800">
            Organization Admin
          </p>
        </div>
        <ChevronUp size={18} />
      </a>
    </div>
  );

  return (
    <div
      className={styles.workspace + " " + inter.className}
      data-sidebar-open={sidebarOpen}
    >
      <aside
        id="workspace-sidebar"
        className={sidebarOpen ? "hidden lg:block" : "hidden"}
      >
        {sidebar(false)}
      </aside>
      <dialog
        aria-label="Workspace navigation"
        ref={drawer}
        className={styles.drawer}
      >
        {sidebar(true)}
      </dialog>
      <div className={styles.content}>
        <header className={styles.top}>
          {!sidebarOpen && (
            <button
              ref={openButton}
              className="hidden size-8 shrink-0 items-center justify-center rounded-lg hover:bg-orange-50 lg:flex"
              aria-controls="workspace-sidebar"
              aria-expanded={false}
              aria-label="Open sidebar"
              title="Open sidebar"
              onClick={toggleSidebar}
            >
              <PanelLeftOpen size={18} />
            </button>
          )}
          <button
            className="lg:hidden"
            aria-label="Open navigation"
            onClick={() => drawer.current?.showModal()}
          >
            <PanelLeftOpen size={19} />
          </button>
          <OrganizationIcon className="hidden shrink-0 sm:block" size={20} />
          <span className="truncate" title={org.organization_name}>
            {org.organization_name}
          </span>
          <span className={styles.approved}>
            <Check size={16} strokeWidth={3} /> Approved
          </span>
          <div className={"ml-auto " + styles.profile}>
            <ProfileMenu />
          </div>
        </header>
        <main className={styles.main}>
          {view === "overview" ? (
            <>
              <div className={styles.welcome}>
                <h1>Welcome, {user.name.trim().split(/\s+/)[0]}</h1>
                <p>Activity across your organization’s chatbots</p>
              </div>
              <Metrics workspace="organization" />
              <div className="flex flex-wrap items-center gap-4">
                <a className={styles.primary} href="#knowledge">
                  Create chatbot or add knowledge
                </a>
                <a className="font-semibold text-orange-800" href="#chatbots">
                  Manage & publish
                </a>
                <a className="font-semibold text-orange-800" href="#questions">
                  Review questions
                </a>
              </div>
            </>
          ) : view === "permissions" ? (
            <ChatPermissions />
          ) : view === "access" ? (
            <AccessRequests />
          ) : view === "usage" ? (
            <AIUsage workspace="organization" />
          ) : view === "knowledge" ? (
            <KnowledgeBase workspace="organization" />
          ) : view === "settings" ? (
            <section className={styles.panel + " space-y-5 p-6"}>
              <h1 className="flex items-center gap-3">
                <Icon />
                {title}
              </h1>
              <OrganizationDetails
                fields={{
                  ...org,
                  other_organization_type: org.other_organization_type ?? "",
                }}
              />
              <Link
                className="inline-block text-sm font-semibold text-orange-800"
                href="/organization"
              >
                Back to registration
              </Link>
            </section>
          ) : (
            <Operations key={view} workspace="organization" view={view} />
          )}
        </main>
      </div>
    </div>
  );
}
