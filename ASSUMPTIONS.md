# Assumptions

This file records explicit, one-line assumptions made where the project specification leaves a choice open.

- **Test runner non-interactive mode**: `npm test` runs `vitest run` so automated verification exits cleanly; `npm run test:watch` is provided for interactive development.
- **Typechecking command**: `npm run typecheck` runs `tsc --noEmit` with TypeScript `"strict": true`.
