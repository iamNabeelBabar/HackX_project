import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  CartesianGrid,
  PieChart,
  Pie,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowUpRight,
  ChartNoAxesColumnIncreasing,
  ChartPie,
  ChevronRight,
  Layers,
  MessageCircleQuestionMark,
  TrendingUp,
  CircleCheck,
  CircleHelp,
  Bot,
  ClipboardCheck,
  ClipboardClock,
  Flag,
  Library,
  MessagesSquare,
  UserRound,
  Users,
} from "lucide-react";
import { useResource } from "../account";
import { MetricTotals, type Summary } from "../knowledge/operations";
import type { Overview } from "./users";

type AnalyticsData = Summary & {
  today: string;
  daily_sessions: number[];
  new_chatbots: number;
  new_conversations: number;
  new_knowledge: number;
} & (
    | {
        user_growth: number[];
        new_users: number;
        new_individuals: number;
        new_organizations: number;
      }
    | { conversation_growth: number[]; pending_access: number }
  );

const axis = { tickLine: false, axisLine: false, fontSize: 12, stroke: "var(--muted)" };
const tooltip = {
  contentStyle: {
    background: "var(--surface)",
    border: "1px solid var(--line)",
    borderRadius: 10,
    color: "var(--ink)",
  },
  itemStyle: { color: "var(--ink)" },
};

export function Analytics(
  props: { accounts: Overview; review: (index: number) => void } | { workspace: "organization" },
) {
  const accounts = "accounts" in props ? props.accounts : null;
  const workspace = accounts ? "platform" : "organization";
  const { data, error, refresh } = useResource<AnalyticsData>(
    "api/v1/dashboard?workspace=" + workspace,
    30000,
  );
  if (error || (data && !(accounts ? "user_growth" in data : "conversation_growth" in data)))
    return (
      <p role="alert">
        {error || "Dashboard charts are unavailable. Check the API version."}{" "}
        <button className="link" onClick={refresh}>
          Retry
        </button>
      </p>
    );
  if (!data) return <p role="status">Loading activity…</p>;

  const day = (daysAgo: number) => new Date(Date.parse(data.today) - daysAgo * 86400000);
  const org = "conversation_growth" in data;
  const accent = org ? "#059669" : "#f66a21";
  const growth = (org ? data.conversation_growth : data.user_growth).map((users, i, days) => ({
    users,
    date: day(days.length - 1 - i).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }),
  }));
  const usage = data.daily_sessions.map((sessions, i, days) => ({
    sessions,
    day: day(days.length - 1 - i).toLocaleDateString("en-US", {
      weekday: "short",
      timeZone: "UTC",
    }),
  }));
  const organizations = accounts?.counts.approved ?? 0;
  const split = org
    ? [
        { name: "Active", value: data.active, fill: accent },
        { name: "Inactive", value: data.chatbots - data.active, fill: "var(--ink)" },
      ]
    : [
        { name: "Individuals", value: accounts?.individuals ?? 0, fill: "#ff7000" },
        { name: "Organizations", value: organizations, fill: "url(#organizationShare)" },
      ];
  const total = split[0].value + split[1].value;
  const largest = split[0].value > split[1].value ? split[0] : split[1];
  const percentage = (value: number) => Number(((100 * value) / total).toFixed(1)) + "%";
  const first = org
    ? ([
        ["Answered", data.answered, CircleCheck, "#059669", null],
        ["Unanswered", data.unanswered, CircleHelp, "#4277dc", null],
        ["Rejected", data.rejected, Flag, "#df4560", null],
      ] as const)
    : ([
        ["Total Users", accounts!.total, UserRound, "#6256ff", data.new_users],
        ["Individual Accounts", accounts!.individuals, UserRound, "#09953b", data.new_individuals],
        ["Organizations", organizations, Layers, "#ed6600", data.new_organizations],
      ] as const);
  const metrics = [
    ...first,
    ["AI Assistants", data.chatbots, Bot, "#099d88", data.new_chatbots],
    ["Total Conversations", data.conversations, MessagesSquare, "#4277dc", data.new_conversations],
    ["Knowledge Resources", data.knowledge, Library, "#8954da", data.new_knowledge],
  ] as const;
  const actions = org
    ? ([
        [
          "Pending Access Requests",
          data.pending_access,
          ClipboardClock,
          accent,
          "Review requests",
          "access",
        ],
        [
          "Unanswered Questions",
          data.unanswered,
          CircleHelp,
          "#078577",
          "Review questions",
          "questions",
        ],
      ] as const)
    : ([
        [
          "Pending Organization Approvals",
          accounts!.counts.pending ?? 0,
          Users,
          "#dc4900",
          "Review requests",
          2,
        ],
        ["Rejected Questions", data.rejected, MessageCircleQuestionMark, "#e44028", "Manage instructions", 4],
      ] as const);

  return (
    <>
      <section id="analytics" aria-label={org ? "Organization analytics" : "Platform analytics"}>
        <div className="hero-grid">
          <article className="panel" id="growth">
            {org ? (
              <>
                <h2>Conversation Growth</h2>
                <p className="muted mb-4 text-xs">{growth[0].date} – {growth.at(-1)?.date}</p>
              </>
            ) : (
              <h2><TrendingUp />User Growth<small>{growth[0].date} – {growth.at(-1)?.date}</small></h2>
            )}
            <div className="plot">
              <ResponsiveContainer>
                <AreaChart data={growth} margin={{ left: 0, right: 14, top: 8 }}>
                  <defs>
                    <linearGradient id="growthFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={accent} stopOpacity={0.28} />
                      <stop offset="100%" stopColor={accent} stopOpacity={0.04} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="4 4" />
                  <XAxis
                    {...axis}
                    dataKey="date"
                    interval="preserveStartEnd"
                    minTickGap={org ? 32 : 6}
                    dy={6}
                  />
                  <YAxis
                    {...axis}
                    allowDecimals={false}
                    domain={
                      growth[0].users === growth.at(-1)?.users ? [0, "auto"] : ["auto", "auto"]
                    }
                    width="auto"
                  />
                  <Tooltip {...tooltip} />
                  <Area
                    name={org ? "Conversations" : "Users"}
                    dataKey="users"
                    stroke={accent}
                    strokeWidth={3}
                    dot={{ fill: "var(--surface)", r: 4, strokeWidth: 2 }}
                    type="linear"
                    fill="url(#growthFill)"
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </article>
          <article className="panel action-center">
            <h2 className="flex items-center gap-3">
              <ClipboardCheck color={accent} />
              Action Center
            </h2>
            {actions.map(([name, value, Icon, color, label, target]) => (
              <button
                className="review"
                key={name}
                onClick={() => {
                  if (typeof target === "string") location.hash = target;
                  else if ("review" in props) props.review(target);
                }}
              >
                <span className="glyph" style={{ background: org ? color + "18" : undefined, color }}>
                  <Icon />
                </span>
                <span>
                  {name}
                  <span className="link mt-2 flex items-center gap-2">
                    {label} {org && <ArrowUpRight size={18} />}
                  </span>
                </span>
                <strong>{value.toLocaleString("en-US")}</strong>
                {!org && <ChevronRight size={16} />}
              </button>
            ))}
          </article>
        </div>
        <div className="summary-grid">
          {(org ? ["Questions", "Workspace usage"] : ["Accounts", "Platform Usage"]).map(
            (title, group) => (
              <article
                key={title}
                className="panel summaries"
                id={group ? "resources" : "accounts"}
              >
                <h2>{!org && (group ? <Layers /> : <Users />)}{title}</h2>
                {metrics
                  .slice(group * 3, group * 3 + 3)
                  .map(([name, value, Icon, color, change]) => (
                    <div className="stat" key={name}>
                      <span className="glyph" style={{ background: org ? color + "19" : undefined, color }}>
                        <Icon size={21} />
                      </span>
                      <div>
                        {name}
                        {change !== null && (
                          <p>
                            <b className="good">+{change.toLocaleString("en-US")}</b> this month
                          </p>
                        )}
                      </div>
                      <strong>{value.toLocaleString("en-US")}</strong>
                    </div>
                  ))}
              </article>
            ),
          )}
          <article className="panel">
            <h2>{org ? "Chatbot Distribution" : <><ChartPie />Account Distribution</>}</h2>
            <p className={org ? "muted text-xs" : "sr-only"}>
              {org ? "Active vs inactive chatbots" : "Individuals vs approved organizations"}
            </p>
            {total === 0 ? (
              <p className="muted">
                {org ? "No chatbots yet." : "No individual or approved organization accounts yet."}
              </p>
            ) : (
              <div className="distribution">
                <div className="min-w-0 flex-1 h-full">
                  {!org && <div className="share" aria-hidden="true">
                    <strong>{percentage(largest.value)}</strong>{largest.name}
                  </div>}
                  <ResponsiveContainer>
                    <PieChart>
                      {!org && <defs>
                        <linearGradient id="organizationShare">
                          <stop stopColor="#5843ff" />
                          <stop offset="50%" stopColor="#167aff" />
                          <stop offset="100%" stopColor="#00d5ed" />
                        </linearGradient>
                      </defs>}
                      <Pie
                        data={split}
                        dataKey="value"
                        innerRadius={org ? "67%" : "74%"}
                        outerRadius="97%"
                        stroke="none"
                        startAngle={90}
                        endAngle={-270}
                        isAnimationActive={false}
                      />
                      <Tooltip {...tooltip} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div>
                  {split.map((s) => (
                    <div className="my-4" key={s.name}>
                      {org ? (
                        <><b><i style={{ background: s.fill }} />{percentage(s.value)}</b><br />{s.name}</>
                      ) : (
                        <><i />{s.name}<b>{percentage(s.value)}</b></>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </article>
          <article className="panel" id="assistants">
            <h2>{!org && <ChartNoAxesColumnIncreasing />}AI Assistant Activity</h2>
            <p className="muted mb-4 text-xs">
              {usage.some((d) => d.sessions) ? "Sessions" : "No sessions"} in the past week · UTC
            </p>
            <div className="plot">
              <ResponsiveContainer>
                <BarChart data={usage} margin={{ left: 0, top: 8 }}>
                  <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="4 4" />
                  <XAxis {...axis} dataKey="day" dy={6} />
                  <YAxis
                    {...axis}
                    allowDecimals={false}
                    domain={[0, Math.max(1, ...data.daily_sessions)]}
                    width="auto"
                  />
                  <Tooltip {...tooltip} cursor={{ fill: "var(--line)" }} />
                  <Bar
                    dataKey="sessions"
                    name="Sessions"
                    fill={org ? "#00875e" : "#ef5900"}
                    radius={[5, 5, 0, 0]}
                    maxBarSize={38}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </article>
        </div>
      </section>
      <details className="platform-details">
        <summary className="link cursor-pointer mb-3">
          {org ? "All organization metrics" : "All platform metrics"}
        </summary>
        <MetricTotals data={data} />
      </details>
    </>
  );
}
