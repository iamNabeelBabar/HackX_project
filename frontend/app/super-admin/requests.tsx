import { useEffect, useRef, type ReactNode } from "react";
import { Building2, ChevronRight, GraduationCap, Landmark, School, Search, X } from "lucide-react";
import * as flags from "country-flag-icons/react/3x2";
import OrganizationDetails, { countryName, organizationType } from "../organization/organization-details";
import type { Overview } from "./users";
import "./requests.css";

type Entry = Overview["requests"][number] & {other_organization_type:string};
const date = new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric"});

function Status({value}:{value:Entry["status"]}){
  return <span className={"decision "+value}>{value}</span>;
}

function Identity({item,drawer=false}:{item:Entry;drawer?:boolean}){
  const education=["school","education","university","training"].includes(item.organization_type);
  const Icon=education?(drawer?School:GraduationCap):Building2;
  return <div className="request-name">
    <span><Icon size={drawer?27:20}/></span>
    <div className="min-w-0 wrap-anywhere">
      <strong>{item.organization_name}</strong>
      {drawer?<p className="muted">Submitted by {item.owner}<br/>{date.format(new Date(item.submitted_at))} · {new Date(item.submitted_at).toLocaleTimeString("en-US",{hour:"numeric",minute:"2-digit"})}</p>:<p className="muted">{item.official_email}</p>}
    </div>
  </div>;
}

type Props={
  items:Entry[];counts:Overview["counts"];status:string;filter:(key:string)=>void;
  search:string;onSearch:(value:string)=>void;open:(id:string)=>void;loading:boolean;children:ReactNode;
};

export function Requests({items,counts,status,filter,search,onSearch,open,loading,children}:Props){
  return <section className="panel" id="approvals">
    <div className="request-tools">
      <h2 className="flex items-center gap-3"><Landmark size={23} className="text-orange-700"/>Organization requests</h2>
      <label><Search size={16}/><input type="search" aria-label="Search organizations" placeholder="Search organizations" value={search} maxLength={254} onChange={e=>onSearch(e.target.value)}/></label>
    </div>
    <div className="request-filters" role="group" aria-label="Request status">
      {["pending","approved","rejected"].map(key=><button key={key} aria-pressed={status===key} onClick={()=>filter(key)}>{key}<span>{counts[key]??0}</span></button>)}
    </div>
    <table aria-label="Organization requests" aria-busy={loading}>
      <thead><tr>{["Organization","Type","Country","Submitted","Status","Action"].map(label=><th key={label}>{label}</th>)}</tr></thead>
      <tbody>{items.map(item=>{
        const Flag=flags[item.country as keyof typeof flags];
        return <tr key={item.request_id}>
          <td><Identity item={item}/></td>
          <td data-label="Type">{organizationType(item)}</td>
          <td data-label="Country"><span className="inline-flex items-center gap-2">{Flag&&<Flag aria-hidden className="w-5 shrink-0 rounded-xs shadow-sm"/>}{countryName(item.country)}</span></td>
          <td data-label="Submitted">{date.format(new Date(item.submitted_at))}</td>
          <td data-label="Status"><Status value={item.status}/></td>
          <td><button className="outline-btn" onClick={()=>open(item.request_id)}>View details <ChevronRight size={15}/></button></td>
        </tr>;
      })}</tbody>
    </table>
    {!items.length&&<p role="status" className="muted p-8 text-center">{loading?"Loading requests…":search?"No matching organizations.":"No "+status+" requests."}</p>}
    {children}
  </section>;
}

export function RequestDrawer({item,close,children}:{item:Entry;close:()=>void;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog=ref.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  return <dialog ref={ref} aria-labelledby="request-title" className="request-drawer" onCancel={close} onClick={e=>{if(e.clientX<e.currentTarget.getBoundingClientRect().left && e.target===e.currentTarget)close();}}>
    <div className="flex items-center justify-between border-b pb-4">
      <h2 id="request-title">Request details</h2>
      <button className="icon border" aria-label="Close details" onClick={close}><X/></button>
    </div>
    <div className="flex flex-wrap items-start justify-between gap-3 py-6">
      <Identity item={item} drawer/><Status value={item.status}/>
    </div>
    <OrganizationDetails fields={item}/>
    {item.reason&&<p className="mt-5 wrap-anywhere"><strong>Rejection reason</strong><br/>{item.reason}</p>}
    {children}
    <footer><button className="outline-btn" onClick={close}>Close</button></footer>
  </dialog>;
}
