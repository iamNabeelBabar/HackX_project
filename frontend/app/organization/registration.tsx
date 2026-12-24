"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Select from "react-select";
import * as flags from "country-flag-icons/react/3x2";
import { ArrowRight, Building2, Info, LoaderCircle, Sparkles } from "lucide-react";
import { api, ApiError, message } from "../api-client";
import { card, empty, input, primary, secondary, validate, type Fields, type Key, type Options, type Registration, type State } from "./workflow";

function countryLabel({value, label}: {value: string; label: string}) {
  const Flag = flags[value as keyof typeof flags];
  return (
    <span className="flex items-center gap-2.5">
      {Flag && <Flag aria-hidden="true" className="w-6 shrink-0 rounded-sm shadow-sm" />}
      <span className="truncate">{label}</span>
    </span>
  );
}

const labels: Fields = {
  organization_name:"Organization Name", organization_type:"Organization Type",
  other_organization_type:"Specify Organization Type", organization_description:"Organization Description",
  country:"Country", organization_size:"Organization Size", chatbot_purpose:"Purpose of Chatbot",
  official_email:"Official Email Address"
};

function Field({name,error,children,wide=false}:{name:Key;error?:string;children:ReactNode;wide?:boolean}) {
  return <div className={wide?"min-w-0 sm:col-span-2":"min-w-0"}>
    <label htmlFor={name} className="mb-1.5 block text-sm font-semibold">{labels[name]} <span className="text-red-600">*</span></label>
    {children}
    {error && <p id={name+"-error"} role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
  </div>;
}

function initial(state:State):Fields {
  const r=state.request;
  if(!r) return {...empty, official_email:state.email};
  return Object.fromEntries(Object.keys(empty).map(k=>[k,r[k as Key]??""])) as Fields;
}

export default function RegistrationForm({state,onSave,demoSuggest}: {state:State} & (
  | {demoSuggest:(fields:Fields)=>string;onSave:(fields:Fields)=>void}
  | {demoSuggest?:undefined;onSave:(r:Registration)=>void}
)) {
  const router=useRouter();
  const [form,setForm]=useState(()=>initial(state));
  const [errors,setErrors]=useState<Partial<Fields>>({});
  const [busy,setBusy]=useState<"ai"|"submit"|null>(null);
  const [generated,setGenerated]=useState("");
  const [failure,setFailure]=useState("");
  const [aiError,setAiError]=useState("");
  const validation=validate(form);
  const ready=!validation.organization_name&&!validation.organization_type&&!validation.other_organization_type&&!validation.organization_description;
  const hint=ready?"Generate a chatbot purpose based on your organization description.":"Please complete your organization details first.";
  function update(key:Key,value:string){
    setForm(prev=>({...prev,[key]:value,...(key==="organization_type"?{other_organization_type:""}:{})}));
    setErrors(prev=>({...prev,[key]:undefined}));
    setFailure("");
    setAiError("");
  }
  const details={
    organization_name:form.organization_name.trim(),organization_type:form.organization_type,
    other_organization_type:form.other_organization_type.trim()||null,
    organization_description:form.organization_description.trim(),
    country:form.country||null,organization_size:form.organization_size||null
  };
  async function suggest(){
    if(!ready||busy) return;
    if(form.chatbot_purpose.trim() && generated!==form.chatbot_purpose && !confirm("Replace your edited purpose with a new suggestion?"))return;
    setBusy("ai"); setAiError("");
    try{
      const {purpose}=demoSuggest ? {purpose:demoSuggest(form)} : await api<{purpose:string}>("suggest",details);
      update("chatbot_purpose",purpose);setGenerated(purpose);
    }catch{
      setAiError("Unable to generate a recommendation. Please try again or enter your purpose manually.");
    }finally{setBusy(null);}
  }
  function report(issues:Partial<Fields>){
    setErrors(issues);
    const first=Object.keys(labels).find(k=>issues[k as Key]);
    if(first) requestAnimationFrame(()=>document.getElementById(first)?.focus());
  }
  async function submit(){
    if(busy)return;
    if(Object.keys(validation).length){report(validation);return;}
    if(demoSuggest){
      try { onSave(form); }
      catch { setFailure("Could not save your request. Enable browser storage or free up space and try again."); }
      return;
    }
    setBusy("submit");setFailure("");
    try{
      const revision=state.request?.revision;
      onSave(await api<Registration>("organization"+(revision?"?revision="+revision:""),{
        ...details,official_email:form.official_email.trim(),chatbot_purpose:form.chatbot_purpose.trim()
      }));
    }catch(error){
      setFailure(message(error));
      if(error instanceof ApiError) report(error.fields);
    }finally{setBusy(null);}
  }
  function attributes(k:Key){
    return {id:k,required:true,value:form[k],"aria-invalid":!!errors[k],"aria-describedby":errors[k]?k+"-error":undefined,
      onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement>)=>update(k,e.target.value)};
  }
  function search(k:"organization_type"|"country",options:Options,placeholder:string){
    const choices=Object.entries(options).map(([value,label])=>({value,label})).sort((a,b)=>a.label.localeCompare(b.label,"en"));
    return <Field name={k} error={errors[k]}>
      <Select instanceId={k} inputId={k} placeholder={placeholder} options={choices} isDisabled={!!busy}
        formatOptionLabel={k === "country" ? countryLabel : undefined}
        value={choices.find(o=>o.value===form[k])??null} onChange={o=>update(k,o?.value??"")}
        aria-invalid={!!errors[k]} aria-required required menuPlacement="auto" maxMenuHeight={220}
        styles={{
          control:(base,s)=>({...base,cursor:"pointer",minHeight:46,borderRadius:12,borderColor:errors[k]?"#ef4444":s.isFocused?"#f97316":"#d4d4d8",boxShadow:s.isFocused?"0 0 0 3px #ffedd5":"none"}),
          valueContainer:b=>({...b,paddingLeft:12}),indicatorSeparator:()=>({display:"none"}),
          option:(b,s)=>({...b,background:s.isSelected?"#c4321b":s.isFocused?"#fff2e7":"white",cursor:"pointer"}),
          menu:b=>({...b,zIndex:10}),placeholder:b=>({...b,color:"#71717a"})
        }}/>
    </Field>;
  }
  function area(k:"organization_description"|"chatbot_purpose",max:number,placeholder:string,help:string){
    const ai=k==="chatbot_purpose";
    return <Field wide name={k} error={errors[k]}>
      <div className={`rounded-xl border bg-white transition focus-within:ring-3 focus-within:ring-orange-100 ${errors[k]?"border-red-500":"border-zinc-300 focus-within:border-orange-500"}`}>
        {ai && <div className="flex justify-end px-2 pt-2">
          <span className="group relative" tabIndex={ready?undefined:0} title={hint}>
            <button type="button" disabled={!ready||!!busy} onClick={suggest} className="inline-flex items-center gap-1.5 rounded-lg bg-orange-50 px-3 py-1.5 text-xs font-semibold text-orange-800 transition enabled:hover:bg-orange-100 disabled:opacity-70">
              {busy==="ai"?<LoaderCircle size={15} className="animate-spin"/>:<Sparkles size={15}/>}
              {busy==="ai"?"Generating...":demoSuggest?"Suggest purpose":generated?"Regenerate":"Suggest with AI"}
            </button>
            <span role="tooltip" className="invisible absolute right-0 bottom-full z-10 mb-1 w-52 rounded-lg bg-zinc-900 p-2 text-xs text-white group-hover:visible group-focus:visible">{hint}</span>
          </span>
        </div>}
        <textarea {...attributes(k)} maxLength={max} placeholder={placeholder}
          className={`block w-full resize-y px-3.5 text-base leading-5 outline-none sm:text-sm ${ai?"min-h-16 pt-1":"min-h-24 pt-3"}`}/>
        <div className="px-3 pb-1.5 text-right text-xs tabular-nums text-zinc-500">{form[k].length} / {max}</div>
      </div>
      <p className="mt-1 text-xs leading-5 text-zinc-600">{help}</p>
      {ai&&aiError&&<p role="alert" className="text-sm text-red-700">{aiError}</p>}
    </Field>;
  }
  function cancel(){
    if(JSON.stringify(form)!==JSON.stringify(initial(state))&&!confirm("Discard unsaved changes?"))return;
    router.push("/account-type"+window.location.search);
  }
  return <div className={card+" max-w-[880px]"}>
    <div className="flex items-center gap-3">
      <Building2 className="shrink-0 text-orange-600" size={28}/>
      <h1 className="text-2xl font-bold tracking-tight sm:text-[28px]">Register Your Organization</h1>
    </div>
    <p className="mt-2 text-sm leading-6 text-zinc-600">{"Tell us how you plan to use Shadow Byte AI."} {demoSuggest && "Use sample details only. Requests are stored in this browser and visible to anyone using its admin demo."}</p>
    {state.request?.reason&&<p className="mt-4 rounded-xl bg-red-50 p-3 text-red-800 wrap-anywhere">Rejection Reason: {state.request.reason}</p>}
    <form noValidate onSubmit={e=>{e.preventDefault();void submit();}}>
      <fieldset disabled={!!busy} className="mt-6 grid min-w-0 gap-x-5 gap-y-4 sm:grid-cols-2">
        <Field name="organization_name" error={errors.organization_name}><input {...attributes("organization_name")} autoComplete="organization" className={input} maxLength={150} placeholder="Enter your organization name"/></Field>
        {search("organization_type",state.types,"Select organization type")}
        {form.organization_type==="other"&&<Field wide name="other_organization_type" error={errors.other_organization_type}><input {...attributes("other_organization_type")} maxLength={150} className={input} placeholder="Enter your organization type"/></Field>}
        {area("organization_description",1500,"Briefly describe what your organization does, the services or products you provide, and the audience you serve.","Enter at least 30 characters to help tailor the suggestion.")}
        {search("country",state.countries,"Select your country")}
        <Field name="organization_size" error={errors.organization_size}>
          <select {...attributes("organization_size")} className={input}>
            <option value="">Select number of employees</option>
            {Object.entries(state.sizes).map(([id,label])=><option key={id} value={id}>{label}</option>)}
          </select>
        </Field>
        {area("chatbot_purpose",1000,"Describe how your chatbot should help visitors (at least 20 characters).","Tell us what your chatbot should help users with and what kind of questions it should answer.")}
        <Field wide name="official_email" error={errors.official_email}>
          <input {...attributes("official_email")} type="email" autoComplete="email" maxLength={254} className={input} placeholder="name@company.com"/>
          <p className="mt-1 text-xs leading-5 text-zinc-600">{state.notifications?"We will use this email to send updates about your organization registration request.":"Use your organization email if available."}</p>
        </Field>
      </fieldset>
      <div className="my-5 flex gap-3 rounded-xl border border-orange-100 bg-orange-50/80 p-4 text-sm">
        <Info size={18} className="mt-0.5 shrink-0 text-orange-700"/>
        <div><strong>What happens next?</strong><p className="mt-1 leading-5 text-zinc-700">Your organization request will be reviewed by our Super Admin. Once approved, you can return here to open your organization dashboard. {state.notifications?"We will notify you by email when your request is reviewed.":"Check this page for updates."}</p></div>
      </div>
      {failure&&<p role="alert" className="mb-3 text-red-700">{failure}</p>}
      <div className="flex flex-wrap justify-between gap-3">
        <button type="button" className={secondary} disabled={!!busy} onClick={cancel}>Cancel</button>
        <button className={primary} disabled={!!busy}>{busy==="submit"?<><LoaderCircle size={17} className="animate-spin"/>Submitting Request...</>:<>Submit Request <ArrowRight size={17}/></>}</button>
      </div>
    </form>
  </div>;
}
