This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Organization approval demo

With the dev server running, open [Super Admin](http://localhost:3000/super-admin) and [registration](http://localhost:3000/organization) in separate tabs of the same browser profile. Submit sample details, select **Organizations** in the dashboard sidebar, then **View** and **Approve request** for the submitted organization. Return to the registration tab and select **Go to dashboard**.

The Version 1 dashboard starts with eight fictional requests. Local registration requests appear first and increase the pending count. Sample approvals, theme and notification changes reset on reload. Sidebar and quick actions navigate within the overview or show a demo notice. Search covers navigation, organizations and recent reports.

Keep the applicant tab open. Its session storage identifies the applicant. Requests persist in local storage across reloads. **Reset demo** removes that applicant's pending request. To remove all demo requests, delete the local storage entries beginning with `shadow-byte:registration:` for this origin.

This frontend preview has no admin authentication, server authorization or email delivery. Anyone using that browser profile can view and approve requests. Use fictional data only.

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
