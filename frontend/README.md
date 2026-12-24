This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Accounts and organization approval

Start the [FastAPI service](../backend/README.md) before signing in. The frontend uses http://localhost:8000 by default. Only the public API origin belongs in NEXT_PUBLIC_API_URL. Keep all credentials in the backend.

Open [registration](http://localhost:3000/organization/sign-up) in one browser profile and sign in as the configured owner in another. Cookies are shared across tabs in a profile. Sign-in, logout and account changes notify other tabs using a timestamp only. The session is checked on navigation, when returning to a tab and at the server-reported expiration time. Get started opens account selection for signed-in non-admin users. The individual preview links back to the chooser. An individual can open registration without changing account type until they confirm and submit. Previewing the individual workspace preserves an existing organization. Signed-in users can resume from the homepage and sign out from the account menu. Admin navigation uses URL fragments so refresh and browser Back retain the selected view. The [Super Admin dashboard](http://localhost:3000/super-admin) refreshes users and requests every 15 seconds. Select Organizations to view, approve or reject a request. Pending applicants check automatically every 10 seconds and can return later. Rejected applicants can edit and resubmit.

Users, sign-in history and organization approvals come from the API. Unrelated charts, health, reports and AI metrics remain samples. Old browser-only demo records are not migrated.

Approved applicants can open the [organization dashboard](http://localhost:3000/organization/dashboard). The onboarding editor saves one draft per registration in session storage for the current tab. Closing the tab clears the draft. Uploads, publishing and live chatbot activity are unavailable.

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
