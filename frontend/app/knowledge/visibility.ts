export const visibility = {
  PUBLIC: {
    label: "Public",
    description:
      "Anyone with the link can chat without signing in. Rate limits apply.",
  },
  ORGANIZATION: {
    label: "Organization",
    description:
      "Only signed-in users whose email is approved for this chatbot can chat.",
  },
  AUTHENTICATED: {
    label: "Signed in",
    description:
      "Anyone with a verified account can chat. No approval is needed.",
  },
  PRIVATE: {
    label: "Private",
    description:
      "Only the chatbot owner and assigned manager can open this chatbot.",
  },
} as const;
export type Visibility = keyof typeof visibility;
