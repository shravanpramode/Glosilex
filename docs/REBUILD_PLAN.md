# Glosilex rebuild plan

Updated 31 December 2026. Numbers are marked **measured**, **published** (from a provider's own page) or **estimated**.

## Where it stands

| Stage | What | State |
|---|---|---|
| G1 | AI calls on the server, basic protection, tests | All four tools and the report summary work with the real AI service and database on a local copy. **Live since 31 December 2026** (commit `714afe8`; the version before it was `625f34f`) |
| G2 | Measure the answers and choose a model | Not started |
| G3 | New home page | Not started |
| G4 | New look for the four tools and the report | Not started |
| G5 | Rule-watching agent running again, wording | Not started |

## G1: AI calls on the server

**Why.** The browser called the AI directly, so the key was in the page code for anyone to copy. The live site also could not answer: the account had no credit, and the page tried six times before saying so.

**What changed**
- Five server functions (`api/`), one per tool plus the report summary.
- The key is read only on the server. The build stops if a key is in a page file.
- Limits on text length, request size, and requests per visitor and overall.
- An empty balance stops at once with a clear message.
- Opening `/ask` (or any tool) by its address works; before, it went to the home page.
- The answer model is a setting. If the rule search fails or finds nothing, no answer is written.

**Done when**
- [x] No AI key in the page files. Measured: 0 matches for 8 patterns in 4 files. The same search finds 3 of them in the August build.
- [x] All four tools and the report run in a browser. Measured: 20 of 20 click tests, with stand-in services.
- [x] Server tests pass. Measured: 59 of 59, and all 27 faults put back on purpose were noticed.
- [x] A real question gets an answer that cites stored rules (Ask only). Measured on 31 December 2026: 14 of 14 answers after the two fixes below cited only documents the search returned. Before them, 1 of 15 did not. This does not show the answers are right; that is G2.
- [x] Classify, ICP and Contracts finish with real services. Measured on 31 December 2026: 8 of 8 runs, about 27 to 34 seconds each.
- [x] The report summary with real services: 3 of 3 module types, 3 to 4 seconds each.
- [x] The same on a Vercel preview. Measured on 31 December 2026: 4 of 4 tools finished in 7 to 28 seconds (one run each), every cited document came from the search, and no AI key was in the page.
- [x] The live site. Measured on 31 December 2026: Ask, Classify, Contracts, ICP and the report summary all finished, no AI key in the page.

### Decisions

| Decision | Why | Turned down |
|---|---|---|
| Vercel functions beside the present Vite app | Smallest change that hides the key. G3 and G4 replace every page anyway. The functions use the web's standard request and response, so they should move to another framework with little change | **Next.js now:** rebuilds pages that are about to be replaced, and mixes two risks before answers work. **A separate server:** one more thing to host and pay for |
| One function per tool | The server holds the instructions, so a stranger can only run Glosilex's own tools | **One "forward this prompt" function:** less code, but free AI for anyone who finds it |
| Send progress while working | A tool runs for many steps. The visitor sees each one, and a stopped run can resume | **One reply at the end:** simpler, but a long blank wait |
| Default model `gemini-3.5-flash-lite` | The old model, `gemini-2.5-flash`, closed on 1 December 2026 and Google sends its requests to this one (published). So this keeps today's behavior, by name. Published price: US$0.30 in, US$2.50 out per million tokens | **Picking the "best" model now:** nothing has been measured; that is G2 |
| Keep `gemini-embedding-001` at 768 numbers | All 15,948 stored rule pieces were made with it. Google lists it until May 2028 (published) | **A newer one:** every piece would have to be made again, with no evidence of a gain |
| Try again only when the service is busy | Waiting cannot refill a balance or fix a key | **Retry everything:** that caused the long silent wait |
| If an Ask answer cites a document the search did not return, say so above the answer | The model's instructions list every document in the library, so it once cited the SCOMET list without being shown it. It is rare, so only a check in code is reliable. The model is now also told which documents it has | **Only a better instruction:** no guarantee. **Deleting the citation:** hides that a claim has no support. **Hiding the answer:** loses the good parts |
| Match whole words when picking rule sets | "military" contains "itar" and "nuclear" contains "ear", so ordinary questions lost the Indian rules without a word | **Asking the model to pick:** one more paid call for a simple job |
| ICP grades the original document | It used to grade a summary the model wrote first. In 1 of 14 runs that summary dropped half of a complete program: score 57% instead of 100%. After the change: 14 of 14 runs scored 100%, and the quotes match the document word for word (measured on one mock document). It also saves one paid call | **A better summary instruction:** the summary can still lose something, and nobody would see it |
| Count requests in memory for now | Free and nothing to set up | **A shared counter (database or Redis):** exact, but a new service for a site with no users. The Vercel Firewall rule was the better next step, and is now on (next row) |
| Limit each internet address to 20 requests per 10 minutes for `/api/`, with one Vercel Firewall rule (31 December 2026) | It runs before our code and is shared by all server copies in a region. The free plan includes one such rule (published). Measured: requests 1 to 20 passed, 21 to 27 were refused, pages still loaded | **Log only first:** safer when there is real traffic to study, but there are no users yet and the credit was exposed. **A lower number:** could block several people in one office, who share an address. **Vercel's default of 100 per minute:** too generous for paid AI calls |

### Open risks
- **The request limit is not a hard cap.** Vercel counts per region, and someone using many internet addresses gets a fresh count for each. The hard cap on spending is the small prepaid balance with auto-reload off.
- **Vercel's pages do not say what happens above the 1,000,000 checked requests included on the free plan.**
- **The citation check covers Ask only,** and only document names. It does not check section numbers or whether the text supports the claim. Classify, ICP and Contracts come in G2.
- **Contracts still works from extracted clauses,** the same design that failed in ICP. No loss seen in 4 runs, but that is few. Test it in G2, then change it if needed.
- **Contracts could cite a document the search did not return:** 2 of 6 real runs before the fix, 0 of 8 after it (31 December 2026). It is now told which documents it has, and the page and report name any clause that still does it. Classify and ICP have no such warning; none of their real runs so far needed one.
- **Contract scores move between runs:** the same contract (S22) scored 60 and 90 in two runs. Measure this in G2 before quoting any score.
- **On a narrow screen the Contracts input panel covers the results.** Seen when a finished review was shrunk to phone width. Fix in G4.
- **Telling the model which documents it has does not fully stop this in Ask.** The first live answer still cited `SCOMET_List_2025` without being shown it, and the warning appeared as designed. Likely reason: a question with "ECCN" searches only the US rules, even when India is ticked, while the answer format still asks for an India section. Decide in G2: always search every ticked rule set.
- **Real runs against the expected contract scores:** S21 20 (about 20 expected), S22 80 (70 to 80), S23 60 (50 to 60), S24 60 (about 30). One run each; the expected scores have not been reviewed.
- **Test rows in the live database:** one click-test run on 31 December 2026 (about 15:38 to 15:41 India time) used the real address from the new `.env`, so invented test results were probably saved. The test build now always uses the stand-in, and a test that contacts an outside service fails. Removing the rows needs a yes.
- **Vercel also holds database admin settings** (`SUPABASE_SERVICE_ROLE_KEY` and others, added on 27 August by the Supabase connection). Glosilex does not use them and they are not in the page. Removing them is safer.
- **Ask's second copy of each answer (`compliance_sessions`) is not being saved:** 0 rows after 6 answers. The main copy is. Nothing reads the second one; remove it in G4.

## G2: measure the answers

**Why.** Nobody knows how often Glosilex is right. That number decides which model to use and what the site may claim.

**What.** One test set across the four tools. Every model gets the same questions and the same retrieved rules. Compare Claude Haiku 5.5, Claude Sonnet 5.6, Gemini 3.5 Flash-Lite and Gemini 3.8 Flash on accuracy, citations, cost and speed. Code checks citations. One judge from each model family grades the writing, so no family grades only itself.

**Start from what exists.** About 20 written Ask questions from easy to expert, four compliance programs (S17 to S20) and four contracts (S21 to S24) with expected results, all from March 2026.

**Done when:** the expected answers are reviewed by a person, every model has run on the full set, and a short table supports the choice.

**Open risks**
- The old expected results were drafted with AI help and may be wrong. For example, the notes disagree on which SCOMET category covers military FPGAs. Check each against the rule text before using it.
- Search is a known weak spot: one contract question once found no SCOMET rules at all. Score search separately from writing, so a model is not blamed for missing rules.
- The Ask instructions contain two blanks (`{{query}}`, `{{context}}`) that were never filled in. Fix before measuring.
- Cost: give an estimate before each run, and ask first above US$5.

## G3: new home page

**Why.** It is the first thing a visitor sees, and it should show the working product honestly.
**What.** Several mockups, all saved and linked from one page; the owner picks.
**Done when:** the chosen page is built, works on a phone, and every link and button has a click test.
**Open risks:** copy that promises more than G2 measured. Decide here, once, whether to move to Next.js.

## G4: the four tools and the report

**Why.** Four large pages with their own styles are hard to read and hard to change.
**What.** One look, using the design system of the owner's other product, with a color and opening section of its own.
**Done when:** all five pages share the same parts and every control has a click test.
**Open risks:** losing something useful while simplifying. List each page's sections before removing any.

## G5: the rule-watching agent, and the wording

**Why.** A compliance tool with old rules is misleading. The agent's daily run is off: GitHub disables it after 60 quiet days, and the last run, on 20 November, failed.
**What.** Read why it failed, fix it, turn it on again, and warn when it stops. Then update the README and portfolio.
**Done when:** the agent has run on schedule for a week and every public claim matches a measurement.
**Open risks:** it writes to the live database, so each change needs a yes. Portfolio text says 4 rule systems; the library holds 3 (SCOMET, EAR, ITAR).

## Next steps

| Priority | What | Why | When |
|---|---|---|---|
| 1 | ~~Remove the test rows from the live database~~ | They were invented | Done 31 December 2026: 10 rows and 16 anonymous visitors deleted; the 378 other rows were counted before and after and are unchanged |
| 2 | ~~Deploy a preview, then the live site~~ | The live site could not answer | Done 31 December 2026 |
| 3 | Delete the old Gemini key in Google Cloud | It was readable in the old live page; the new page has no key and the Vercel setting is gone | Now, by the owner; first confirm the agent uses a different key |
| 4 | ~~Add one Vercel Firewall rate-limit rule for `/api/`~~ | The built-in limit is soft | Done 31 December 2026 |
| 5 | Review the expected answers for G2 | Everything in G2 depends on them | Start of G2 |
| 6 | Limit who can read `compliance_reports` | Any visitor can read every row | Before inviting anyone; changes the live database |
| 7 | Check that `privacy@glosilex.com` exists | It is shown on the site | Before G3 ends |
| 8 | Remove unused parts: `CredentialsModal.tsx`, `src/services/reports.ts`, five packages, header menu items marked "future update" | Less to explain and maintain | G4, after a yes to delete |
