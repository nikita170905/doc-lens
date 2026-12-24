# DocLens: rules for AI coding agents

Copy this file to `.github/copilot-instructions.md` yourself. Do not ask an agent to write it.

## Project facts
- Browser-first PDF question answering. Plain JavaScript ES modules, no build step, Node's built-in test runner (`npm test`).
- `worker/` is a small Cloudflare Worker that only gates LLM calls. Everything else runs in the browser (`public/`). Shared pure logic is in `public/js/core/`.
- Shell is Windows PowerShell: use `curl.exe` not `curl`, no bash-only syntax.
- **Scope: local development only. There is no plan to deploy.** Do not create or suggest deployment steps, deploy scripts, production secrets or hosting config.

## How to work
1. **Think before coding.** At the start of a stage, write your assumptions and a numbered plan into `PROGRESS.md`, each step with a "verify:" check. If several interpretations exist, choose the simplest, record it as "Assumption:", and continue. Ask me only when blocked by something only I can provide (a file, a key, a decision). In that case stop the stage there and list it under "Questions for human". Never guess to get past a blocker.
2. **Simplicity first.** Write the minimum code that solves the step. No extra features, no abstractions for single-use code, no configuration nobody asked for, no handling of impossible cases. If it could be much shorter, rewrite it.
3. **Surgical changes.** Every changed line must trace to a step in the current stage. Do not tidy, refactor or reformat nearby code. Match existing style. If you notice unrelated problems or dead code, list them under "Noticed, not changed". Remove only the imports and variables that your own change made unused.
4. **Goal-driven.** For new logic or a bug, write the failing test first, then make it pass. A step is done only when its verify check ran and you saw the output. Tick the box in `PROGRESS.md` only then.

## Never
- Never open, read, print or search `.dev.vars` or any `.env` file. Never print a key, token or secret.
- Never run `wrangler deploy`, `wrangler publish`, `wrangler login` or `wrangler secret`. Never run `npm audit fix --force`.
- Never run `scripts/check-groq.mjs`, `scripts/list-groq-models.mjs` or anything else that calls an external API with my keys, unless the stage says so.
- Never add a paid service or anything that needs a credit card. Any new dependency must be free; tell me its name, version and reason before installing, and install exact versions (`--save-exact`).
- Never delete, skip, weaken or loosen a test. Never edit `test/hygiene.test.js` unless the stage says so. If a test fails, fix the code.
- Never use `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `eval`, `new Function`, inline scripts or styles, `localStorage`, or `sessionStorage`. Only `public/js/embed.js` (bridge) and `public/js/embed-worker.js` (dedicated worker) may use worker `postMessage` and `message` listeners; no `window.postMessage` or `window` message listener anywhere. Never loosen the CSP.
- Never invent versions, commit hashes, URLs, package names, API parameters, file paths or test results. Read them from `node_modules`, command output or the package's own docs. If you cannot verify something, write "UNVERIFIED" and move on.
- Never commit. I will review and commit. You may run `git add -A` to stage accepted work, and `git restore .` to discard unstaged changes.

## Stage protocol
1. Preflight: read `PROGRESS.md` and this file, write assumptions and the plan, then continue in the same turn.
2. Execute the steps in order. Do not stop to ask permission for steps the prompt lists.
3. **Stop conditions:** a step fails twice with different approaches; a step needs something only I can provide; a test you cannot fix without weakening it. Stop, record it, and report. Do not loop or try a third approach.
4. Do not start the next stage.

## Final report (always this format)
- **Done** (each with the command and the result you saw)
- **Not done**
- **Not verified**, and why
- **Files changed**
- **Commands run**
- **Assumptions made**
- **Noticed, not changed**
- **Questions for human**
- **What I must check manually**