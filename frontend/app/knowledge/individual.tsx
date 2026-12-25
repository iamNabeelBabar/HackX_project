"use client";
import { useState } from "react";
import {
  ChartColumn,
  Library,
  Bot,
  CircleHelp,
  ScrollText,
  ShieldAlert,
  LayoutDashboard,
} from "lucide-react";
import KnowledgeBase from "./knowledge-base";
import AIUsage from "./ai-usage";
import { Metrics, Operations } from "./operations";

const screens = [
  ["knowledge", "Knowledge Base", Library],
  ["overview", "Overview", LayoutDashboard],
  ["chatbots", "My Chatbots", Bot],
  ["instructions", "Chatbot Instructions", ScrollText],
  ["questions", "Unanswered Questions", CircleHelp],
  ["rejected", "Rejected Questions", ShieldAlert],
  ["usage", "AI Usage", ChartColumn],
] as const;

export default function PersonalKnowledge() {
  const [view, select] = useState<(typeof screens)[number][0]>("knowledge");
  return (
    <div className="grid items-start gap-6 xl:grid-cols-[200px_minmax(0,1fr)]">
      <nav
        aria-label="Individual workspace"
        className="flex flex-wrap gap-1 border-b border-stone-200 pb-3 xl:flex-col xl:border-b-0"
      >
        {screens.map(([key, name, Icon]) => (
          <button
            key={key}
            aria-pressed={view === key}
            onClick={() => select(key)}
            className="flex items-center gap-2 rounded-lg px-2 py-2.5 text-left text-[13px] font-semibold text-slate-600 hover:bg-orange-50 aria-pressed:bg-orange-100 aria-pressed:text-orange-900 cursor-pointer"
          >
            <Icon size={16} />
            {name}
          </button>
        ))}
      </nav>
      <div className="min-w-0">
        {view === "usage" ? (
          <AIUsage workspace="individual" />
        ) : view === "knowledge" ? (
          <KnowledgeBase workspace="individual" />
        ) : view === "overview" ? (
          <>
            <h1 className="mb-5 text-3xl font-semibold tracking-tight">
              Overview
            </h1>
            <Metrics workspace="individual" />
          </>
        ) : (
          <Operations key={view} workspace="individual" view={view} />
        )}
      </div>
    </div>
  );
}
