# ElectraScan assistant — v1 spec

The assistant answers questions about the job an electrician is standing on. v1 is read-only. It does not draft variations, send quotes, or change the takeoff.

ElectraScan is a Vite single-page app with Vercel functions in `api/`. The chat route is `api/assistant.ts`. That is the same job as a Next.js `app/api/assistant/route.ts` handler: it authenticates the caller, streams a UI message response, and runs tools.

## Users and onsite use cases

Primary user: an electrician or apprentice on site, usually on a phone, with one job open. Secondary user: the person in the office checking a quote before it is sent.

They need a short answer they can trust, with the record it came from. They do not need a general chatbot.

| Question | What a good answer uses |
| --- | --- |
| How many GPOs on level 2? | The latest takeoff for this job. Count billable GPO symbols whose room or level is Level 2. Rejected symbols are not counted. |
| Is the NBN lead-in in scope? | The scope saved on the quote. The default template excludes NBN lead-in, but only a saved scope counts. |
| What's the approved contract total? | The frozen GST-inclusive total from `savedContract` / `quoteContract`. A later takeoff edit does not move an approved quote. |
| What's in variation X? | The diff between saved scan revisions on this job (`variationChain`). X is the variation number or name. |
| What's our rate for a double GPO? | This workspace's rate library. Not another contractor's rates, and not a guessed catalogue price. |

If the job's data does not contain the fact, the answer is: **I don't know from this job's data.**

## Data sources and tools

Every tool is created on the server for one workspace and one job. The model cannot pass a workspace id. The browser may pass a job reference from the URL. The server checks that the job belongs to the caller's workspace.

| Tool | Reads | Does not |
| --- | --- | --- |
| `getTakeoff` | Latest scan's `detected_items` for the job. Counts by symbol group and level/room. | Write, reject, or reprice symbols. |
| `getQuote` | The estimate row. Approved, sent, and materials-sent quotes use `savedContract` with `locked: true`. | Recompute an approved total from live lines. |
| `getScope` | `scope_of_works` on the quote, via `readScopeFromEstimate`. | Invent the default exclusion list when nothing is saved. |
| `getVariation` | Scan revisions for the job, via `variationChain` in `lib/variationDiff.ts`. | Create a variation or edit the variations screen. |
| `getRate` | `rate_library` rows in this workspace. | Search another workspace or the public catalogue. |

The data path reuses `api/_lib/veshAdmin.js` (`read` through `adminRequest`) and the same auth switch as the rest of the beta (`AUTH_DISABLED`). When sign-in is off, the caller is the Vesh Electrical workspace. When sign-in is on, the caller is the Supabase user, and the workspace is that user's `tenant_memberships` row. The request body is ignored for workspace.

Rows with a null `tenant_id` are the pre-column Vesh beta data. Only the Vesh workspace can see them. Any other workspace is filtered with `tenant_id=eq.<id>` and, if that column is missing, the read fails closed instead of returning every row.

## Guardrails

System instructions (`lib/assistant/prompt.ts`):

- Answer only from tool results.
- Cite the source, for example `From quote EST-2611-0003, Scope`.
- Say `I don't know from this job's data.` when the answer is not there.
- Never invent quantities or prices.
- No advice that replaces AS/NZS 3000 compliance judgement. Point to a licensed person for safety calls.

These are also enforced in code for the mock provider, and compliance questions are answered with a fixed sentence before a live model call:

> I can't judge whether this meets AS/NZS 3000. That decision belongs to a licensed electrician.

The live model must call a tool on the first step (`toolChoice: "required"`). The loop stops after 4 steps.

## Privacy and workspace scoping

- The assistant sees one workspace and, for job questions, one job.
- Rate-library questions are workspace-wide, because the rate card is not per job.
- No tool queries across workspaces. A second filter runs in the tool itself even if a row was loaded by mistake.
- Prompts and tool payloads are not written to application logs.
- The gateway key is server-only. It is never given a `VITE_` prefix.
- v1 does not send plan images or PDFs to the model.
- The fictional Northbridge / Harbour & Co job (`ASSISTANT_FIXTURE=1`) is for local screenshots. It is ignored when `VERCEL_ENV=production`.

## Cost controls

- The Ask panel is absent in production until `AI_GATEWAY_API_KEY` or `ASSISTANT_ENABLED` is set.
- Default model is `google/gemini-2.5-flash-lite` (tool use, low token price as of December 2026). Override with `AI_GATEWAY_MODEL`.
- At most 4 model steps and 500 output tokens per question.
- At most 8 messages and 1,000 characters per message.
- 20 questions per user per 10 minutes. With sign-in off, the user key is the client IP inside the Vesh beta.
- Tool results are counts, short scope lines, and rate rows, not the whole plan.
- Compliance refusals do not call the paid model.

Set a team or key budget in Vercel AI Gateway before turning this on for the beta. The app limit is a burst brake. The gateway budget is the spend cap.

## Evaluation plan

Automated, on every change:

- Workspace A cannot read workspace B's counts, rates, quotes, or variations. Null-tenant rows are Vesh-only.
- An approved quote returns the frozen total (`$31,809.25` in the regression fixture) and not the live recompute.
- The mock model answers a grounded question with a source line, and answers an unknown question with exactly `I don't know from this job's data.`
- A compliance question returns the licensed-electrician sentence.
- With the flag off, the Ask button is not in the page.
- The per-user limiter rejects the 21st question inside the window.

Before a wider beta, add a small golden set (the five questions above, plus "the level is missing" and "two rates match") and review them against a real Vesh job in a preview deployment. Do not paste customer transcripts into the repo. Record pass/fail and the cited source, not the full prompt.

## Phased roadmap

### v1 — read-only Q&A (this change)

Chat on the current job. Streaming answers, source chips, suggested questions, phone sheet and desktop side panel. Mock provider when there is no gateway key.

### v2 — drafting, with a person approving

The assistant may draft a variation description or a site note from the takeoff. Nothing is saved until someone in the workspace taps approve. The draft shows the tool facts it used. Still no compliance sign-off.

### v3 — voice or photo input

A voice question on site, and a photo of a label or a plan markup, still answered only from workspace data plus what is visible in that photo. Photos are not retained after the answer unless the user saves them onto the job. Same workspace boundary, same don't-know rule, same licensed-person rule for safety.

## Open decisions

- Confirm `google/gemini-2.5-flash-lite` against a few real Vesh questions before the beta, or set `AI_GATEWAY_MODEL` to another tool-capable gateway id.
- Decide the monthly gateway budget for Vesh before the panel is enabled in production.
- When sign-in is turned back on, confirm `tenant_memberships` is the only workspace source the route should trust.
