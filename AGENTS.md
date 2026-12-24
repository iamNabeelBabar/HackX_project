# Shared engineering rules

Read the applicable frontend/AGENTS.md or backend/AGENTS.md before editing that scope.

## Work efficiently
- Reuse conversation context. Search by filename or symbol, then read only relevant sections.
- Skip unchanged files, broad scans, generated output, dependencies, virtual environments and large logs unless needed.
- Minimize tool calls and output. Make focused edits and preserve working code.
- Keep reports brief and actionable. Avoid repetition and full file dumps unless requested.
- Never trade correctness or validation for token savings.

## Plan and implement
1. Establish the user journey, business value and smallest working MVP. Flag scope creep.
2. Inspect affected code, dependencies, contracts and relevant architectural decisions.
3. Separate requirements from assumptions. Check gaps, conflicts, edge cases, usability, security, performance and scale.
4. Challenge weak assumptions with evidence. Decide routine details independently. Ask only about material blockers.
5. Reuse existing logic and implement the smallest complete change. Never silently change requirements.

- Follow existing architecture and preserve required compatibility. Keep concerns separate.
- Apply SOLID, DRY, KISS and YAGNI pragmatically. Prefer readable code over speculative optimization, abstractions or dependencies.
- Avoid unrelated edits, duplicate business rules, stubs and simulated success. Never hardcode secrets or sensitive settings.
- Update relevant durable docs after meaningful changes. Avoid redundant files. Keep AGENTS.md for lasting rules only, never chat history.

## Definition of done
- Verify each requirement, business rule, edge case and affected end-to-end journey.
- Check frontend/backend compatibility, security and authorization implications.
- Run relevant tests and static checks. Review the final diff for regressions and preserve unrelated behavior.
- Fix introduced defects and remove unnecessary or duplicate code.
- Report results and verification gaps explicitly. Claim functionality or product-market fit only with supporting evidence.
