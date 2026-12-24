import { Fragment, useEffect, useState } from "react";
import { useResource } from "../account";
import { History, Mail, Search, Shield, SlidersHorizontal, UsersRound } from "lucide-react";
import GoogleIcon from "../google-icon";
import "./users.css";
import type { Registration } from "../organization/workflow";

type User={id:number;name:string;email:string;kind:string;method:string;created:string;last_login:string};
export type Overview={
  total:number;matched:number;individuals:number;size:number;
  counts:Record<string,number>;
  users:User[];
  requests:(Registration & {owner:string;email:string})[];
};

export function Pages({page,total,size,change}:{page:number;total:number;size:number;change:(value:number)=>void}){
  if(total<=size && page===1)return null;
  return <div className="mt-4 flex items-center justify-end gap-4">
    <button disabled={page<=1} className="link disabled:opacity-40" onClick={()=>change(page-1)}>Previous</button>
    Page {page}
    <button disabled={page*size>=total} className="link disabled:opacity-40" onClick={()=>change(page+1)}>Next</button>
  </div>;
}

function Logins({id}:{id:number}){
  const [page,setPage]=useState(1);
  const {data,error}=useResource<{created:string;method:string}[]>("admin/users/"+id+"/logins?page="+page);
  if(!data)return <p>{error||"Loading sign-ins…"}</p>;
  return <div className="mt-3 space-y-1">
    {data.map(({created,method},index)=><p key={index}>{new Date(created).toLocaleString()} · {method}</p>)}
    <Pages page={page} size={20} total={page*20+(data.length===20?1:0)} change={setPage}/>
  </div>;
}

const date = new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric"});
const roles=["Super Admin","individual","organization","unselected"];

export function Users(){
  const [selected,select]=useState<number>();
  const [search,setSearch]=useState("");
  const [filters,showFilters]=useState(false);
  const [params,setParams]=useState({search:"",role:"",method:"",page:1});
  useEffect(()=>{
    const timer=setTimeout(()=>setParams(old=>old.search===search?old:{...old,search,page:1}),250);
    return ()=>clearTimeout(timer);
  },[search]);
  const query=new URLSearchParams({...params,page:String(params.page)});
  const {data,error,refresh}=useResource<Pick<Overview,"users"|"total"|"size">>("admin/users?"+query,15000);
  return <section id="users" className="panel">
    <div className="directory-tools">
      <h1><span><UsersRound size={21}/></span>Registered users <small>{data?.total??"…"}</small></h1>
      <label><Search size={17}/><input type="search" maxLength={254} aria-label="Search users" placeholder="Search users" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <button aria-expanded={filters} onClick={()=>showFilters(!filters)}><SlidersHorizontal size={16}/>Filter{params.role||params.method?" •":""}</button>
    </div>
    {filters && <div className="mb-4 flex flex-wrap justify-end gap-3">
      <select aria-label="Role" value={params.role} onChange={e=>setParams({...params,role:e.target.value,page:1})}>
        <option value="">All roles</option>{roles.map(role=><option key={role} value={role}>{role[0].toUpperCase()+role.slice(1)}</option>)}
      </select>
      <select aria-label="Sign-in method" value={params.method} onChange={e=>setParams({...params,method:e.target.value,page:1})}>
        <option value="">All sign-in methods</option><option>Google</option><option>Email</option>
      </select>
      <button className="link" onClick={()=>{setSearch("");setParams({role:"",method:"",search:"",page:1});}}>Clear all</button>
    </div>}
    <table aria-label="Registered users">
      <thead><tr>{["User","Role","Sign-in method","Joined","Last sign-in","Action"].map(label=><th key={label}>{label}</th>)}</tr></thead>
      <tbody>{data?.users.map(user=>{
        const admin=user.kind==="Super Admin";
        const login=new Date(user.last_login);
        return <Fragment key={user.id}><tr>
          <td><div className="identity"><span aria-hidden>{user.name.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join("").toUpperCase()}</span>
            <div><strong>{user.name}</strong><p className="muted">{user.email}</p></div></div></td>
          <td data-label="Role"><span className={admin?"badge owner":"badge"}>{admin&&<Shield size={15}/>}{user.kind}</span></td>
          <td data-label="Sign-in method"><span className="method">{user.method==="Google"?<GoogleIcon/>:<Mail size={16}/>}{user.method}</span></td>
          <td data-label="Joined">{date.format(new Date(user.created))}</td>
          <td data-label="Last sign-in"><div>{date.format(login)}<p className="muted">{login.toLocaleTimeString("en-US")}</p></div></td>
          <td><button className="history" aria-expanded={selected===user.id} onClick={()=>select(selected===user.id?undefined:user.id)}><History size={16}/>Sign-in history</button></td>
        </tr>
        {selected===user.id&&<tr><td colSpan={6}><Logins id={user.id}/></td></tr>}
        </Fragment>;
      })}</tbody>
    </table>
    {!data?.users.length && <p className="p-5 text-center muted" role="status">{error||(!data?"Loading users…":"No users found.")} {error&&<button className="link" onClick={refresh}>Retry</button>}</p>}
    {data&&<Pages page={params.page} total={data.total} size={data.size} change={page=>setParams({...params,page})}/>}
  </section>;
}
