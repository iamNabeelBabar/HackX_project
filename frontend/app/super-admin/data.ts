import { ChartColumn, Users, Building2, ShieldCheck, Wallet } from "lucide-react";

export const navigation = [
  { label: "Overview", icon: ChartColumn, target: "overview" },
  { label: "User Management", icon: Users, target: "users" },
  { label: "Organizations", icon: Building2, target: "approvals" },
  { label: "AI Usage", icon: Wallet, target: "usage" },
  { label: "Chatbot Instructions", icon: ShieldCheck, target: "policies" },
] as const;
export const actions = [
  ["Manage Users", 1], ["Review Organizations", 2], ["View AI Usage", 3], ["Chatbot Instructions", 4],
] as const;
