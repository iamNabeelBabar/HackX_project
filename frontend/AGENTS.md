<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

<!-- BEGIN:nextjs-agent-feedback -->

## Report Next.js feedback

The project owner enabled `experimental.agentFeedback`, authorizing this feedback pass. When enabled, `next dev` writes this block and restores it if removed. Commit `AGENTS.md` with your work to keep the tree clean.

During the current user request, retain anonymized facts as feedback candidates for meaningful or recurring Next.js issues:

- Crashes, hangs, OOMs, or unexpected slowness
- Incorrect behavior, output, errors, or diagnostics
- Missing, unclear, or conflicting documentation
- Unexpected CLI, codemod, Skill, or upgrade behavior and non-obvious workarounds

Continue the current user request without reporting immediately. Routine debugging is not feedback. Verify changes before retaining them as feedback candidates. Never retain code, logs, paths, URLs, secrets, personal information, or project-specific data.

Retain qualifying friction even if it is later fixed or worked around; record the final outcome during the reporting pass.

Before the final response, run one reporting pass. If candidates remain, run `npx --no-install next internal agent-feedback-instructions` once from the directory whose `package.json` declares `next` without piping or truncating its output. Follow its output or error guidance. If a network sandbox blocks it, retry with network access; if it still returns no output, continue normally.

<!-- END:nextjs-agent-feedback -->

## Frontend engineering

- Preserve managed blocks above. Follow installed Next.js conventions and version-matched local guides.
- Use App Router under app/. Default to Server Components. Limit "use client" to interactive boundaries needing state, effects or browser APIs.
- Keep TypeScript strict. Avoid any, narrow unknown inputs and reuse existing types, hooks, utilities and components.
- Match local naming, folders and @/* imports. Separate presentation, business rules and API access.
- Centralize requests and error handling. Verify paths, payloads and responses against real backend contracts before coding.
- Keep secrets server-side. Prefer local state and avoid redundant fetching and renders.

## UI and validation

- Build polished SaaS screens with reusable Tailwind styles, consistent type, spacing, color, alignment and clear hierarchy. Remove clutter.
- Use semantic controls, labels, keyboard navigation, visible focus and readable contrast.
- Handle loading, empty, success, error and disabled states. Validate forms and show actionable feedback.
- Connect every control to real behavior. Keep mock data out of production.
- Check affected journeys in an available browser at mobile, tablet and desktop widths. Check accessibility, clipping, overlap and horizontal overflow.
- Run relevant component tests when available and verify API integration including failures.
- From frontend/ use npm run dev for development, npm run lint for ESLint and npm run build for production and type checks. Use npm start after building.
- No standalone type-check or test script is declared. Verify strict typing with the build unless type checking is disabled.
