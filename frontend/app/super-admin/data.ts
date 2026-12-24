import {
  LayoutDashboard, Users, Building2, ShieldCheck, Bot, Library, ShieldAlert,
  Flag, ChartNoAxesCombined, ScrollText, Settings, UserRound, MessagesSquare, ClipboardClock,
} from "lucide-react";

export const navigation = [
  { label: "Overview", icon: LayoutDashboard, target: "overview" },
  { label: "User Management", icon: Users, target: "growth" },
  { label: "Organizations", icon: Building2, target: "approvals" },
  { label: "Admin Management", icon: ShieldCheck },
  { label: "AI Assistants", icon: Bot, target: "assistants" },
  { label: "Knowledge Management", icon: Library, target: "resources" },
  { label: "Content Moderation", icon: ShieldAlert, target: "reports" },
  { label: "Reports & Complaints", icon: Flag, target: "reports" },
  { label: "Analytics", icon: ChartNoAxesCombined, target: "analytics" },
  { label: "Audit Logs", icon: ScrollText, target: "activity" },
  { label: "Platform Settings", icon: Settings },
];

export const actions = [
  ["Manage Users", 1], ["Review Organizations", 2],
  ["Review Reports", 7], ["Manage AI Assistants", 4],
] as const;

export const metrics = [
  ["Total Users", "12,480", Users, "#ed611f", "+12.4%"],
  ["Individual Accounts", "12,232", UserRound, "#4277dc", "+11.8%"],
  ["Organizations", "248", Building2, "#8954da", "+8.3%"],
  ["AI Assistants", "1,856", Bot, "#099d88", "+16.2%"],
  ["Total Conversations", "84,520", MessagesSquare, "#4277dc", "+24.6%"],
  ["Knowledge Resources", "9,340", Library, "#8954da", "+9.5%"],
  ["Pending Organization Approvals", "8", ClipboardClock, "#db8505", "Review"],
  ["Pending Reports", "23", Flag, "#df4560", "Review"],
] as const;

export const organizations = [
  ["Northstar Labs", "Software", "Answer developer questions about product integrations."],
  ["Atlas Health", "Healthcare", "Help patients find clinics and book appointments."],
  ["Cedar Academy", "Education", "Guide students through enrollment and course selection."],
  ["Harbor Studio", "Design", "Collect design briefs from prospective clients."],
  ["Lumen Solar", "Energy", "Explain residential installation options."],
  ["Finch Market", "Retail", "Help customers track deliveries and returns."],
  ["Willow Trust", "Nonprofit", "Match volunteers with local opportunities."],
  ["Summit Freight", "Logistics", "Provide shipment updates for business customers."],
];

export const reports = [
  ["Incorrect support response", "High", "Open", "A support assistant quoted an outdated refund policy."],
  ["Duplicate messages", "Medium", "In review", "A conversation displayed the same reply three times."],
  ["Broken resource link", "Low", "Open", "The onboarding assistant linked to an archived guide."],
];

export const activity = [
  [UserRound, "Maya Chen created an individual account", "3 min ago"],
  [Building2, "Northstar Labs requested verification", "12 min ago"],
  [Bot, "Atlas Health created a booking assistant", "28 min ago"],
  [ShieldCheck, "Admin Alex Morgan reviewed a report", "45 min ago"],
] as const;

export const trends = [
  [2,5,4,8,6,10,9,15,13,17,16,21],
  [3,6,5,9,8,7,13,10,16,15,19,21],
  [4,4,8,6,10,9,13,15,12,16,15,19],
  [2,7,6,10,8,13,10,16,14,21,18,22],
];

