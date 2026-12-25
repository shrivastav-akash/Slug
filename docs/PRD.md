# PRD: Slug

_Last updated: 2026-12-25 · claude-opus-5-6_

## Problem
Turning an idea into a working web app takes setup, code and hosting. Slug lets someone describe an app in chat, watch it get built in a live preview, and publish it.

It is a portfolio project. Its second job is to show sound engineering: an agent loop, sandboxed code, durable streaming, versioning and cost control. The category is inspired by Lovable; the name, look, copy and prompts are Slug's own.

## Users
- **Invited builder:** a friend, recruiter or interviewer with credits, who builds and publishes a small app.
- **Portfolio visitor:** has no account and one or two minutes. Wants to see what Slug does, even if the backend is asleep.
- **Owner (you):** grants credits, watches spend, takes apps down.

## Goals
- An invited user goes from first prompt to published app without help.
- At least 8 of the 10 test prompts build with no type or build errors.
- No finished work is lost on a refresh, server restart or sandbox loss.
- Running cost stays at or below $5/month, enforced by hard limits.

## Non-goals (v1)
- Open public building. Anyone can sign in, but building needs credits you grant.
- A backend, database or login for generated apps.
- Visual edits, GitHub sync, custom domains, teams, payments, mobile apps.
- Private previews. Anyone with the preview's long random URL can open it.

## Core features (v1)
| Feature | Why it matters | Priority |
|---|---|---|
| Chat that builds and edits an app | The product | must |
| Live preview | Shows progress straight away | must |
| Automatic error repair | Generated code often breaks | must |
| Version history and restore | Makes experiments safe | must |
| Publish and unpublish | Gives a shareable result | must |
| Credits and spend caps | Keeps cost near zero | must |
| Static portfolio page with recorded demo | Works when the backend is asleep | must |
| Stop button and reconnect | Turns can take minutes | must |
| Rules learned from failures | Improves quality cheaply | should |

## User stories
- As a builder, I want to describe an app and see it run, so that I can judge the idea quickly.
- As a builder, I want to go back to an earlier version, so that a bad change costs nothing.
- As a builder, I want a public link, so that I can share what I made.
- As a visitor, I want to see a real build without signing up, so that I can assess the project.
- As the owner, I want hard spend limits, so that a bug or abuse can't create a bill.

## Success metrics
- Test prompt pass rate (target 8 of 10).
- Average cost per prompt (measured from phase 1).
- Share of turns that end with checks passing.

## Open questions
- **Do you have a Claude Max, Ultra or Team plan?** Those include monthly API credits, which could make model cost $0. _Default: assume no._
- **Is "Slug" the final name?** Availability hasn't been checked. _Default: keep it; no domain is needed._
