# Constraints

_Claude: never change anything listed here. If a task needs it, stop and ask. Only the user edits this file._

> **Proposed by claude-opus-5-6 on 2026-12-25.** Edit or delete anything, then remove this note to confirm the list.

## Never touch
- `.env` and any real secret
- `Slug.md` (your original plan)
- Migrations that have already been applied

## Never change without asking
- Spending limits in `TRD.md` and the code that enforces them
- Production database, storage or published apps
- Login and access checks
- Dependencies (adding or upgrading)
- Anything that adds a paid plan or a payment method

## Always
- Keep secrets out of the sandbox, the web build and generated apps
- Treat generated code, prompts and preview messages as untrusted
- Keep stored conversations append-only
- Keep Slug's name, look and copy original
