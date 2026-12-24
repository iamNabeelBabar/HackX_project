import options from "./options.json";
import type { Fields, Options } from "./workflow";

const { types, countries, sizes }: Record<string, Options> = options;

export function organizationType(fields: Fields) {
  return fields.organization_type === "other" ? fields.other_organization_type : types[fields.organization_type];
}

export function countryName(code:string) {
  return countries[code] ?? code;
}

export default function OrganizationDetails({ fields }: { fields: Fields }) {
  const details = [
    ["Official email", fields.official_email],
    ["Organization type", organizationType(fields)],
    ["Country", countryName(fields.country)],
    ["Organization size", sizes[fields.organization_size]],
    ["Organization description", fields.organization_description],
    ["Chatbot purpose", fields.chatbot_purpose],
  ];
  return (
    <dl className="grid gap-x-6 gap-y-5 border-t border-zinc-200 pt-6 text-sm sm:grid-cols-2">
      {details.map(([label, value], index) => (
        <div key={label} className={index >= 4 ? "sm:col-span-2" : ""}>
          <dt className="mb-1 font-semibold text-zinc-600">{label}</dt>
          <dd className="leading-relaxed whitespace-pre-wrap wrap-anywhere">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
