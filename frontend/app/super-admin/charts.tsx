import {
  AreaChart, Area, BarChart, Bar, CartesianGrid, PieChart, Pie, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from "recharts";
import { ArrowUpRight, ClipboardCheck } from "lucide-react";
import { metrics } from "./data";

const growth = [9350,9650,9950,10200,10400,10700,10950,11200,11550,11800,12050,12300,12600,12750]
  .map((users,i) => ({users, date: "Dec " + (i+1)}));
const usage = [460,580,720,900,1100,1300,1560]
  .map((sessions,i) => ({sessions, day:["Mon","Tue","Wed","Thu","Fri","Sat","Sun"][i]}));
const split = [
  {name:"Individuals", value:12232, fill:"#ff7000"},
  {name:"Organizations", value:248, fill:"var(--ink)"},
];
const axis = {tickLine:false, axisLine:false, fontSize:12, stroke:"var(--muted)"};
const tooltip = {contentStyle:{background:"var(--surface)",border:"1px solid var(--line)",borderRadius:10,color:"var(--ink)"},itemStyle:{color:"var(--ink)"}};

export function Analytics({count,review,totals}:{count:number;review:(index:number)=>void;totals:number[]}) {
  return <section id="analytics">
    <div className="hero-grid">
      <article className="panel" id="growth">
        <h3>User Growth</h3><p className="muted mb-4 text-xs">December 1–14</p>
        <div className="plot">
          <ResponsiveContainer>
            <AreaChart data={growth} margin={{left:-12,right:14,top:8}}>
              <defs><linearGradient id="growthFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f96a25" stopOpacity={0.28}/><stop offset="100%" stopColor="#f96a25" stopOpacity={0.04}/>
              </linearGradient></defs>
              <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="4 4"/>
              <XAxis {...axis} dataKey="date" interval="preserveStartEnd" ticks={["Dec 1","Dec 3","Dec 5","Dec 7","Dec 9","Dec 11","Dec 14"]} minTickGap={16} dy={6}/>
              <YAxis {...axis} domain={[9000,13000]} ticks={[9000,10000,11000,12000,13000]} tickFormatter={v => v/1000+"k"}/>
              <Tooltip {...tooltip}/>
              <Area name="Users" dataKey="users" stroke="#f66a21" strokeWidth={3} dot={{fill:"var(--surface)",r:4,strokeWidth:2}} type="linear" fill="url(#growthFill)" isAnimationActive={false}/>
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </article>
      <article className="panel action-center">
        <h3 className="flex items-center gap-3"><ClipboardCheck color="#f60"/>Action Center</h3>
        {metrics.slice(6).map(([name,value,Icon,color],i)=>
          <button className="review" key={name} onClick={()=>review(i?7:2)}>
            <span className="glyph" style={{background:color+"18",color}}><Icon/></span>
            <span>{name}<span className="link mt-2 flex items-center gap-2">Review {i?"reports":"requests"} <ArrowUpRight size={18}/></span></span>
            <strong>{i?value:count}</strong>
          </button>)}
      </article>
    </div>
    <div className="summary-grid">
      {["Accounts","Platform usage"].map((title,group)=>
        <article key={title} className="panel summaries" id={group?"resources":"accounts"}>
          <h3>{title}</h3>
          {metrics.slice(group*3,group*3+3).map(([name,value,Icon,color,change],i)=>
            <div className="stat" style={{"--metric":color} as React.CSSProperties} key={name}>
              <span className="glyph" style={{background:color+"19",color}}><Icon size={21}/></span>
              <span>{name}</span>
              <div className="text-right"><strong>{group?value:totals[i].toLocaleString("en-US")}</strong>
                <p className={group?"muted text-xs":"good text-xs"}>{group?<><b className="good">{change}</b> this month</>:"Live"}</p>
              </div>
            </div>)}
        </article>)}
      <article className="panel">
        <h3>Account Distribution</h3><p className="muted text-xs">Individuals vs organizations</p>
        <div className="distribution"><div className="min-w-0 flex-1 h-full">
          <ResponsiveContainer>
            <PieChart><Pie data={split} dataKey="value" innerRadius="67%" outerRadius="97%" stroke="none" startAngle={90} endAngle={-270} isAnimationActive={false}/>
              <Tooltip {...tooltip}/></PieChart>
          </ResponsiveContainer>
        </div>
        <div>{split.map(s=><div className="my-4" key={s.name}>
          <b><i style={{background:s.fill}}/>{Math.round(100*s.value/12480)}%</b><br/>{s.name}
        </div>)}</div></div>
      </article>
      <article className="panel" id="assistants">
        <h3>AI Assistant Activity</h3><p className="muted mb-4 text-xs">Sessions in the past week</p>
        <div className="plot">
          <ResponsiveContainer>
            <BarChart data={usage} margin={{left:-22,top:8}}>
              <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="4 4"/>
              <XAxis {...axis} dataKey="day" dy={6}/>
              <YAxis {...axis}/>
              <Tooltip {...tooltip} cursor={{fill:"var(--line)"}}/>
              <Bar dataKey="sessions" name="Sessions" fill="#ef5900" radius={[5,5,0,0]} maxBarSize={38} isAnimationActive={false}/>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </article>
    </div>
  </section>;
}
