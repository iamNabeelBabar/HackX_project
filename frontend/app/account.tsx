"use client";

import { useEffect, useState } from "react";
export { Access } from "./session";
import { api, ApiError, message } from "./api-client";

export function useResource<T>(route: string | null, interval = 0, shouldPoll?: (value:T)=>boolean) {
  const [result,setResult] = useState<{route:string;data?:T;error?:string;status?:number}>();
  const [checking,setChecking]=useState(false);
  const [version,reload] = useState(0);
  useEffect(()=>{
    if (route === null) return;
    const path = route;
    let active=true;
    let timer:number;
    async function refresh() {
      try {
        const data=await api<T>(path);
        if(active){setResult({route:path,data});setChecking(false);}
        if(shouldPoll && !shouldPoll(data))return;
      } catch(error) {
        if(active) {
          setChecking(false);
          setResult({route:path,error:message(error),status:error instanceof ApiError ? error.status : undefined});
        }
      }
      if(active && interval) timer=window.setTimeout(refresh,interval);
    }
    timer=window.setTimeout(refresh,0);
    return ()=>{active=false;window.clearTimeout(timer);};
  },[route,interval,version,shouldPoll]);
  return {data:result?.route===route?result.data:undefined,error:result?.route===route?result.error:undefined,
    status:result?.route===route?result.status:undefined,
    previous:result?.route!==route?result?.data:undefined,
    checking,refresh:()=>{setChecking(true);reload(v=>v+1);}};
}
