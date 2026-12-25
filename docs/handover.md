# Handover

## Current state
_Rewrite this section each time. Last updated: 2026-12-25 · claude-opus-5-6_
- **Working on:** phase 0, docs and setup.
- **Done:** planning docs, living docs, git repository, `.gitignore`, `.env.example`. No app code yet.
- **Next step:** you approve [implementation-plan.md](implementation-plan.md). Then phase 1a.
- **Open questions:**
  - Do you have a Claude Max, Ultra or Team plan? Its monthly API credits could cover the model cost.
  - Is "Slug" the final name?
  - Are the proposed entries in [constraints.md](constraints.md) right?
- **Gotchas:**
  - E2B kills sandboxes after 5 minutes by default, and new E2B projects make previews private.
  - `tsc --noEmit` checks nothing in Vite's starter. Use `tsc -b`.
  - Haiku costs 5x more once a prompt passes 100,000 tokens, cached tokens included.
  - Editing stored messages can make Claude reject the conversation.
  - `Slug.md` is the original idea. Where it differs, `docs/` wins.

## Accounts you need to create
Put keys in `.env`, never in chat or git. Skip the payment method wherever it's optional, so the service stops instead of billing.

- [ ] **Claude Console (before 1a):** buy the $5 minimum or claim plan credits. Create a workspace for Slug, set its spend limit to $5, and turn auto-reload off.
- [ ] **E2B Hobby (before 2a):** some accounts are asked for a one-time $5 card check, which is added as credit.
- [ ] **Supabase free (before 2b):** one project; free accounts can have two active.
- [ ] **Google and GitHub sign-in apps (before 3a):** connect them in Supabase.
- [ ] **Cloudflare free (before 3d):** choose your `workers.dev` name carefully, because it appears in every published link.
- [ ] **Render free (before 3d):** keep other free services off this workspace, because they share 750 hours a month.

## Session log
_Newest first. One short entry per session._

### 2026-12-25 · claude-opus-5-6
- What changed: reviewed `Slug.md`, checked vendor limits, wrote all docs, started the repository.
- Why: to settle risks and cost before writing code.
- Left unfinished: plan approval and account setup.
