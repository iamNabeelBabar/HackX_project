export const empty = {
  organization_name:"", organization_type:"", other_organization_type:"",
  organization_description:"", country:"", organization_size:"", chatbot_purpose:"", official_email:""
};
export type Fields = typeof empty;
export type Key = keyof Fields;
export type Registration = Omit<Fields,"other_organization_type"> & {
  other_organization_type:string|null;
  request_id:string; revision:number; submitted_at:string; reviewed_at:string|null;
  status:"pending"|"approved"|"rejected"; reason:string|null;
};
export type Bot = {id:string; name:string; purpose:string};
export type Options = Record<string,string>;
export type State = {
  request:Registration|null; email:string; notifications:boolean;
  types:Options; sizes:Options; countries:Options; bots:Bot[];
};

export const primary = "inline-flex items-center justify-center gap-2 rounded-xl bg-[#d93922] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#bc2c18] disabled:opacity-60";
export const secondary = "inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-5 py-3 text-sm font-semibold text-zinc-800 transition hover:bg-zinc-50";
export const card = "mx-auto w-full rounded-[22px] border border-zinc-200/90 bg-white p-5 shadow-[0_10px_44px_-14px_#34222024,0_2px_6px_#29141106] sm:p-8 lg:p-9";
export const input = "w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-3 text-base font-normal text-zinc-900 outline-none transition placeholder:text-zinc-500 hover:border-zinc-400 focus:border-orange-500 focus:ring-3 focus:ring-orange-100 aria-invalid:border-red-500 sm:text-sm";

export function validate(data:Fields) {
  const errors: Partial<Record<Key,string>>={};
  function check(key:Key,min:number,max:number) {
    const length=data[key].trim().length;
    if(!length) errors[key]="This field is required.";
    else if(length<min || length>max) errors[key]=`Enter between ${min} and ${max} characters.`;
  }
  check("organization_name",2,150);
  if(!data.organization_type) errors.organization_type="Select an organization type.";
  if(data.organization_type==="other") check("other_organization_type",1,150);
  check("organization_description",30,1500);
  if(!data.country) errors.country="Select a country.";
  if(!data.organization_size) errors.organization_size="Select your organization size.";
  check("chatbot_purpose",20,1000);
  check("official_email",1,254);
  if(!errors.official_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.official_email.trim())) errors.official_email="Enter a valid email address.";
  return errors;
}
