This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Shared chat

New chats show the dove illustration and the assistant’s configured welcome message. Suggested questions below the message field send immediately when selected.

Press Enter to send or Shift+Enter for a new line. The message field clears while the assistant responds. If delivery fails, the draft returns so you can edit or retry it.

Chat history appears on the left during desktop conversations. Use the top-left button to open or collapse it. Search filters titles on the current page. Use Older and Newer to change pages.

Select Resources to open the right panel with suggested questions and sources from loaded messages. The book icon beside Retry filters sources to one answer. Select a source to jump to that reply. Select Resources again, press Escape, or use the × button to close the panel.

## Accounts and organization approval

Start the [FastAPI service](../backend/README.md) before signing in. The frontend uses http://localhost:8000 by default. Only the public API origin belongs in NEXT_PUBLIC_API_URL. Keep all credentials in the backend.

Open [registration](http://localhost:3000/organization/sign-up) in one browser profile and sign in as the configured owner in another. Cookies are shared across tabs in a profile. Sign-in, logout and account changes notify other tabs using a timestamp only. The session is checked on navigation, when returning to a tab and at the server-reported expiration time. Get started opens account selection for signed-in non-admin users. The individual preview links back to the chooser. An individual can open registration without changing account type until they confirm and submit. Previewing the individual workspace preserves an existing organization. Signed-in users can resume from the homepage and sign out from the account menu. Admin navigation uses URL fragments so refresh and browser Back retain the selected view. The [Super Admin dashboard](http://localhost:3000/super-admin) refreshes users and requests every 15 seconds. Select Organizations to view, approve or reject a request. Pending applicants check automatically every 10 seconds and can return later. Rejected applicants can edit and resubmit.

Use Ctrl+K or ⌘K to search the Super Admin dashboard. The sidebar opens as a drawer below 1200 pixels. The moon and sun buttons switch between dark and light mode.

The overview refreshes platform analytics every 30 seconds. User Growth shows cumulative registrations over 14 UTC days. Account Distribution compares individuals with approved organizations only. The center shows the larger group's share. AI Assistant Activity counts new conversations over seven UTC days, excluding playground tests. Monthly figures show additions since the start of the UTC month.

In [Chatbot Instructions](http://localhost:3000/super-admin#Chatbot%20Instructions), enter a name and a restriction such as “Do not answer medical questions.” Select Block and save. Leave both scope IDs empty to apply the rule to every chatbot. Exact phrases are optional. Enabled rules are checked against each new question and its contextual meaning before knowledge retrieval. Disabling a rule affects subsequent turns.

Approved applicants can open the [organization dashboard](http://localhost:3000/organization/dashboard). The green overview shows conversation growth, question counts, workspace usage, chatbot distribution and weekly activity. The Action Center opens pending access requests and unanswered questions. In Unanswered Questions, check suggested wording before publishing. Save draft stores the text only and accepts a question without an answer. The question list scrolls independently. Owners can add a standalone FAQ, edit a published answer from Resolved, or delete a review and its linked knowledge while keeping past conversations. Reopened drafts default to private delivery after a reload. Choose Add to knowledge to share an answer and wait for indexing to finish. The orange Super Admin overview retains platform-wide data.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
