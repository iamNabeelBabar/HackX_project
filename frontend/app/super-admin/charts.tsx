import {
  AreaChart, Area, BarChart, Bar, CartesianGrid, PieChart, Pie, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from "recharts";
import { ArrowUpRight } from "lucide-react";
import { metrics, trends } from "./data";

export function Statistics({ count, review }: { count: number; review: (index:number) => void }) {
  return <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
    {metrics.map(([name, value, Icon, color, change], i) => (
      <article key={name} id={i === 5 ? "resources" : undefined} className="panel metric">
        <div className="flex items-center gap-2">
          <span className="glyph" style={{background: color + "19", color}}><Icon size={18}/></span>
          <h3>{name}</h3>
        </div>
        <strong className="mt-2 block text-[28px] leading-tight tracking-tight">{i === 6 ? count : value}</strong>
        {i < 6 ? <>
          <div className="mt-2 text-xs"><b className="good">{change}</b> <span className="muted">this month</span></div>
          <svg aria-hidden="true" viewBox="0 0 88 26" className="spark">
            <polyline points={trends[i%4].map((y,x) => x*7.8 + "," + (25-y)).join(" ")}
              stroke={color} strokeWidth="2" strokeLinejoin="round" fill="none"/>
          </svg>
        </> : <button onClick={() => review(i === 6 ? 2 : 7)} className="link mt-2 flex items-center gap-1 text-xs">
          Review {i === 6 ? "requests" : "reports"} <ArrowUpRight size={14}/>
        </button>}
      </article>
    ))}
  </div>;
}

const growth = [8100,8540,8440,9100,9400,9320,10020,10440,10300,11040,11340,11280,12030,12480]
  .map((users,i) => ({users, date: "Dec " + (i+1)}));
const usage = [720,1010,850,1250,1080,1350,1520]
  .map((sessions,i) => ({sessions, day:["Mon","Tue","Wed","Thu","Fri","Sat","Sun"][i]}));
const split = [
  {name:"Individuals", value:12232, fill:"#5369df"},
  {name:"Organizations", value:248, fill:"#fa732e"},
];
const axis = {tickLine:false, axisLine:false, fontSize:11, stroke:"var(--muted)"};
const tooltip = {contentStyle:{background:"var(--surface)",border:"1px solid var(--line)",borderRadius:10,color:"var(--ink)"},itemStyle:{color:"var(--ink)"}};

export function Analytics() {
  return <section id="analytics">
    <h2 className="mb-3">Analytics Overview</h2>
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-[1.4fr_1fr_1.1fr]">
      <article className="panel md:col-span-2 xl:col-span-1" id="growth">
        <h3>User Growth</h3><p className="muted mb-4 text-xs">December 1–14</p>
        <div className="h-48">
          <ResponsiveContainer>
            <AreaChart data={growth} margin={{left:-20,right:8,top:8}}>
              <defs><linearGradient id="growthFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f96a25" stopOpacity={0.28}/><stop offset="100%" stopColor="#f96a25" stopOpacity={0}/>
              </linearGradient></defs>
              <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="4 4"/>
              <XAxis {...axis} dataKey="date" interval="preserveStartEnd" minTickGap={16} dy={6}/>
              <YAxis {...axis} domain={[8000,13000]} tickFormatter={v => v/1000+"k"}/>
              <Tooltip {...tooltip}/>
              <Area name="Users" dataKey="users" stroke="#f66a21" strokeWidth={3} type="monotone" fill="url(#growthFill)" isAnimationActive={false}/>
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </article>
      <article className="panel">
        <h3>Account Distribution</h3><p className="muted text-xs">Individuals vs organizations</p>
        <div className="relative h-40">
          <ResponsiveContainer>
            <PieChart><Pie data={split} dataKey="value" innerRadius={51} outerRadius={69} stroke="none" startAngle={90} endAngle={-270} isAnimationActive={false}/>
              <Tooltip {...tooltip}/></PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 grid place-content-center text-center"><b className="text-xl">12,480</b><span className="muted text-xs">Accounts</span></div>
        </div>
        {split.map(s => <div key={s.name} className="flex items-center gap-2 text-xs leading-6">
          <span className="size-2 rounded-full" style={{background:s.fill}}/>{s.name}<b className="ml-auto">{(100*s.value/12480).toFixed(1)}%</b>
        </div>)}
      </article>
      <article className="panel" id="assistants">
        <h3>AI Assistant Activity</h3><p className="muted mb-4 text-xs">Sessions in the past week</p>
        <div className="h-48">
          <ResponsiveContainer>
            <BarChart data={usage} margin={{left:-22,top:8}}>
              <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="4 4"/>
              <XAxis {...axis} dataKey="day" dy={6}/>
              <YAxis {...axis}/>
              <Tooltip {...tooltip} cursor={{fill:"var(--line)"}}/>
              <Bar dataKey="sessions" name="Sessions" fill="#159f90" radius={[5,5,0,0]} maxBarSize={28} isAnimationActive={false}/>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </article>
    </div>
  </section>;
}

