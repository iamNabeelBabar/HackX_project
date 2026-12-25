import { ChartNoAxesColumnIncreasing, Users, Layers, MessageSquareMore, Sparkles } from "lucide-react";

export const navigation = [
  { label: "Overview", icon: ChartNoAxesColumnIncreasing, target: "overview" },
  { label: "User Management", icon: Users, target: "users" },
  { label: "Organizations", icon: Layers, target: "approvals" },
  { label: "AI Usage", icon: Sparkles, target: "usage" },
  { label: "Chatbot Instructions", icon: MessageSquareMore, target: "policies" },
] as const;
export const actions = [
  ["Manage Users", 1], ["Review Organizations", 2], ["View AI Usage", 3], ["Chatbot Instructions", 4],
] as const;
