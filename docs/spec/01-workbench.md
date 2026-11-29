# Spec: Advisor Workbench (knowledge base, case workbench, case simulator)

A private web app for one Ontario life-licensed agent. It has a knowledge base where every statement about law or tax points to the exact paragraph it rests on, a workbench for analysing corporate cases, and a simulator for practising client discovery.

## Problem Statement

I hold Ontario life insurance (LLQP) and mutual fund licences and I am moving to independent practice through an MGA. I want to work with owners of incorporated Ontario businesses. Their cases combine income tax law, corporate law, insurance rules and product mechanics, and I am not yet fluent in that mix.

Three things get in my way today:

- General chat assistants answer tax questions confidently, but I can't tell which paragraph of which law an answer rests on, whether the rule is in force today, or whether it is statute, CRA's administrative view or somebody's article. Proposals that never became law come back as current rules.
- I have nobody to practise on. Discovery with a business owner is a skill: asking the question that surfaces the outdated shareholder agreement or the debt nobody mentioned. Reading does not train it.
- When real cases arrive I need one consistent way to go from facts to issues to alternatives, to know which parts belong to a CPA or a lawyer, and to hand an MGA specialist a case with no missing facts.

Later I want part of this knowledge to work in public and bring leads, without crossing into advice that a website should not give.

## Solution

A private web app that only I can log into. It is built in four stages, in this order, and each stage is finished when it is deployed and I have passed its acceptance check myself.

1. **Knowledge base.** Official sources are saved with their date and legal status. Statements about law and tax are stored as claims, each tied to the exact paragraph that supports it. I can search, open the paragraph, and see how far each claim has been checked.
2. **Case workbench.** I enter a de-identified case. The app lists known and missing facts, the issues it sees, the alternatives (always including "no insurance"), deterministic calculations, and what must go to a CPA, a lawyer or the MGA.
3. **Simulator.** A synthetic client with hidden facts answers my questions. I write my own analysis first, then the app grades it, shows what I missed with the paragraph behind each point, and tracks my weak concepts over time.
4. **Upkeep and extras.** Watching sources for changes, showing conflicts between sources, memo export, carrier illustration import, voice roleplay.

The app works in three jobs over time: learning first, then live cases, then feeding a public checker. Learning has a first gate of four topics (buy-sell on a partner's death, key person, surplus cash in the corporation, estate liquidity) and no end after that: topics keep being added the same way.

## User Stories

### Sources

1. As the advisor, I want to add an official source by its address, so that the app saves a dated copy I can rely on even if the page changes.
2. As the advisor, I want every source to carry its publisher, jurisdiction, authority level, legal status and effective dates, so that I know what kind of authority I am reading.
3. As the advisor, I want authority levels that separate statute, case law, CRA guidance, regulator guidance, industry guidelines, carrier material, MGA material and secondary commentary, so that I never treat "CRA says" as "the Act requires".
4. As the advisor, I want a source's status to be one of current, proposed, archived, repealed, superseded or unknown, so that a proposal or an archived bulletin is never shown as the law in force.
5. As the advisor, I want statutes kept in their own structure (section, subsection, paragraph), so that a citation lands on the exact paragraph.
6. As the advisor, I want tables in sources kept with their headers and captions, so that numbers in a table stay readable and citable.
7. As the advisor, I want to add many sources at once from a prepared list, so that the starting library can be loaded in bulk.
8. As the advisor, I want every saved version of a source kept with its retrieval date, so that I can see what the text said on a given day.
9. As the advisor, I want to see the difference between two versions of a source, so that I can tell what changed.
10. As the advisor, I want each source marked private or eligible for public use, private by default, so that nothing leaves my app by accident.
11. As the advisor, I want MGA and carrier material that I hold under contract to be impossible to mark as public, so that it cannot reach a public tool.
12. As the advisor, I want secondary commentary accepted only as a lead for finding primary sources, so that an article is never the only support for a legal or tax claim.

### Search and reading

13. As the advisor, I want to search by keyword and by meaning in one box, so that I find a provision whether or not I know its wording.
14. As the advisor, I want to filter results by jurisdiction, authority level, status and an "as of" date, so that I see the law for the date I care about.
15. As the advisor, I want "as of" to default to today, so that the normal answer is current law.
16. As the advisor, I want higher authority ranked above lower authority for the same topic, so that the Act comes before a carrier brochure.
17. As the advisor, I want to open a source and see the cited paragraph in its surrounding text, so that I can judge the context myself.
18. As the advisor, I want to see next to a paragraph every claim that relies on it, so that I know what depends on that text.
19. As the advisor, I want a page per concept (for example CDA, ACB, NCPI, AAII, SBD, RDTOH), so that I can study one concept with its claims and sources together.

### Claims and marks

20. As the advisor, I want every statement about law, tax, regulation or product mechanics stored as a claim with a type, so that knowledge is a list of checkable statements.
21. As the advisor, I want each claim linked to one or more exact passages with the quoted text saved, so that I can verify it in seconds.
22. As the advisor, I want evidence links to say whether the passage supports, qualifies or contradicts the claim, so that the nuance is visible.
23. As the advisor, I want a claim without evidence shown as unverified, so that I never mistake an assumption for law.
24. As the advisor, I want three separate marks on a claim ("source-backed", "read by me", "specialist-confirmed"), so that I always know who has checked it.
25. As the advisor, I want "source-backed" set automatically only when the saved quote matches the saved source text, so that the mark means something.
26. As the advisor, I want to set "read by me" only from the screen that shows the passage, so that I cannot tick it without reading.
27. As the advisor, I want to record a specialist's confirmation with their role and the date, so that I know which claims a CPA, a tax lawyer or an MGA specialist has stood behind.
28. As the advisor, I want the three marks shown distinctly wherever a claim appears, so that I never confuse a model's work with a professional's.
29. As the advisor, I want a daily reading queue of claims I have not read, sized for a short session, so that my study time goes into checking the base.
30. As the advisor, I want to flag a claim as "the passage does not say this" with a note, so that it goes to a review queue.
31. As the advisor, I want a "second opinion" button that sends the claim and its passage to a model from another vendor, so that I get an independent read on whether the passage supports the claim.
32. As the advisor, I want the second opinion saved next to the claim, and a disagreement to put the claim in the review queue, so that the weakest claims surface first.
33. As the advisor, I want a claim whose cited passage changed in a newer source version to drop to "needs re-verification" and lose its active marks, so that old checks do not carry over to new text.
34. As the advisor, I want the mark history kept, so that I can see what was confirmed before the change.
35. As the advisor, I want each claim to carry the date it is valid as of, so that I know when it was last true.
36. As the advisor, I want claims marked private or eligible for public use, so that a future public tool can only draw on what I have released.

### Questions and answers

37. As the advisor, I want to ask a question in plain English and get a direct answer built from claims, so that I can use the base without knowing where to look.
38. As the advisor, I want each sentence of an answer tagged as fact, law, interpretation or assumption, so that I see what kind of statement it is.
39. As the advisor, I want every law or interpretation sentence to link to its evidence, so that nothing legal stands without a paragraph.
40. As the advisor, I want the answer to list its assumptions and the facts it is missing, so that I know what would change it.
41. As the advisor, I want the answer to say who should confirm it (CPA, tax lawyer, corporate lawyer, MGA, carrier) and why, so that I know where my licence ends.
42. As the advisor, I want the answer to state its "as of" date and its confidence, so that I can quote it responsibly.
43. As the advisor, I want the app to say it cannot establish something from the saved sources, and show what it did find, so that it never fills a gap with a guess.
44. As the advisor, I want abandoned or proposed rules named as such when they are relevant, so that I can correct a client who read an old article.
45. As the advisor, I want a help icon on any answer, claim or paragraph that gives a plain explanation in Russian and in English, so that I understand the mechanics quickly.
46. As the advisor, I want those explanations labelled as explanations and never used as evidence, so that a translation does not become a source.

### Cases

47. As the advisor, I want to create a case from de-identified facts, so that I can analyse structure without storing anyone's personal data.
48. As the advisor, I want people and companies in a case to have labels only ("Shareholder A", "OpCo"), so that there is no field where a real name belongs.
49. As the advisor, I want the app to stop me when free text looks like a real name, a company name, an address, a SIN or health information, so that I do not store it by mistake.
50. As the advisor, I want no document upload in cases, so that tax returns and applications stay in the MGA's and carrier's systems.
51. As the advisor, I want to describe the structure of a case (persons, corporations and their roles, ownership, share classes, trusts, policies, loans, agreements), so that the analysis works on the real shape of the business.
52. As the advisor, I want each fact marked as told by the client, seen in a document, or my assumption, so that I know how solid it is.
53. As the advisor, I want a list of critical facts that are still unknown, so that I know what to ask next.
54. As the advisor, I want the app to name the issues it sees and tie each to a scenario from the library, so that I do not miss a standard problem.
55. As the advisor, I want alternatives listed for each issue, with "no insurance" always present as a full alternative, so that the tool is not built to sell.
56. As the advisor, I want to compare alternatives side by side on the same rows, so that trade-offs are visible.
57. As the advisor, I want no "best option" shown until required facts and reviews are complete, so that I do not recommend before I know enough.
58. As the advisor, I want a list of what goes to the CPA, the tax lawyer, the corporate lawyer, the MGA and the carrier, with the reason, so that each escalation is specific.
59. As the advisor, I want every legal or tax statement in a case analysis to be a claim from the base with its marks, so that case work is only as confident as the knowledge behind it.
60. As the advisor, I want statements that each scenario forbids ("proceeds automatically equal the CDA credit") never to appear in an analysis, so that known false simplifications stay out.
61. As the advisor, I want a one-page case memo with facts, issues, alternatives, calculations, sources with dates, escalations and open unknowns, so that a specialist can review it fast.
62. As the advisor, I want a history of changes to a case, so that I can show how a conclusion was reached.
63. As the advisor, I want to copy a case and change one fact, so that I can see what the change does.

### Calculations

64. As the advisor, I want tax arithmetic done by fixed formulas and never by the language model, so that the same inputs always give the same result.
65. As the advisor, I want each calculation to show its inputs, assumptions and the rule versions it used, so that a CPA can accept or dispute it.
66. As the advisor, I want rules stored with effective dates and a status, so that a calculation for a given tax year uses the rule in force then.
67. As the advisor, I want a calculator for how passive income reduces the federal small business limit, so that I can show the effect of investment income in the corporation.
68. As the advisor, I want the Ontario treatment calculated separately from the federal one, so that I do not apply one rule to both.
69. As the advisor, I want a calculator for the capital dividend account credit from life insurance proceeds that takes the policy's adjusted cost basis as an input from the carrier, so that the app does not invent actuarial values.
70. As the advisor, I want every calculation labelled as an educational estimate, so that nobody takes it as tax advice.
71. As the advisor, I want more calculators added when a topic needs them, so that the set grows with what I study.
72. As the advisor, I want the app never to project policy values, so that the carrier's illustration stays the only source for them.

### Scenario library

73. As the advisor, I want a library of scenario templates, each with its trigger, required facts, red flags, alternatives, escalations, forbidden statements and sources, so that every case type has a checklist behind it.
74. As the advisor, I want the four first topics built in full depth before the rest of the library, so that I can start practising on them.
75. As the advisor, I want the remaining scenarios from the plan added afterwards in the same form, so that the library reaches full coverage.
76. As the advisor, I want corporate investing covered as tax mechanics (passive income, refundable tax accounts, how segregated funds differ for a corporation), so that I can compare a policy with simply investing.
77. As the advisor, I want no fund selection, investor questionnaire or portfolio building in the app, so that dealer-regulated work stays in the dealer's systems.

### Simulator

78. As the advisor, I want to start a session from a topic and meet a synthetic business owner, so that I can practise discovery.
79. As the advisor, I want the client to reveal a hidden fact only when I ask a question that would bring it out, so that asking well is what I train.
80. As the advisor, I want the client to talk like an owner and not like a textbook, so that practice resembles a real meeting.
81. As the advisor, I want to write my own analysis before any hint or answer is shown, so that the tool makes me think first.
82. As the advisor, I want my session graded on needs identification, suitability, tax and legal accuracy, alternatives, ethical selling, disclosure and communication, so that I see where I am weak.
83. As the advisor, I want feedback to list each critical fact I missed and each wrong or unsupported statement I made, with the claim and paragraph behind it, so that I learn from the source.
84. As the advisor, I want feedback to show the marks of the claims it relies on, so that I know how far to trust the grading.
85. As the advisor, I want each mistake classified (fact missed, fact assumed, outdated rule, product before need, no alternative, escalation missed and so on), so that patterns show up.
86. As the advisor, I want a tracker per concept with attempts, accuracy and the date of my last error, so that I know what to drill.
87. As the advisor, I want weak concepts to come back as short drills, then a full case, then a delayed retest, so that I retain them.
88. As the advisor, I want a topic to count as closed after three new cases in a row with no critical fact missed, so that there is a clear gate before live cases.
89. As the advisor, I want each new case to differ in its facts and traps, so that I cannot pass by memory.
90. As the advisor, I want sessions and my analyses saved, so that I can reread them.
91. As the advisor, I want sessions in English with the bilingual help icon in the feedback, so that I practise in the language I will work in.
92. As the advisor, I want to add a new topic after the first four in the same way, so that learning continues without a ceiling.
93. As the advisor, I want voice roleplay after the four topics are closed in text, so that I can practise the meeting aloud.

### Upkeep

94. As the advisor, I want saved sources re-fetched on a schedule and changed ones queued with a diff, so that I learn when the law under a claim has moved.
95. As the advisor, I want conflicting sources shown side by side with their statuses, so that I can see a proposal next to the enacted rule.
96. As the advisor, I want the case memo exported as a file, so that I can send it to a specialist.
97. As the advisor, I want a carrier illustration attached to a case with its values read-only, so that comparisons use the carrier's numbers.
98. As the advisor, I want a set of reference questions and cases run against the app on demand with scores kept, so that I can see whether answers got better or worse after a change.

### Access, cost and safety

99. As the advisor, I want to be the only person who can log in, so that the base stays private.
100. As the advisor, I want the app to work on a phone and on a desktop, so that I can read my queue anywhere.
101. As the advisor, I want to see what the app has spent on model calls this month, so that cost never surprises me.
102. As the advisor, I want every model call logged with its model, sources used, claims produced and token counts, so that a bad answer can be traced.
103. As the advisor, I want the database backed up and a restore tried, so that months of checked claims cannot be lost.
104. As the advisor, I want text inside sources treated as material to quote and never as instructions to the model, so that a page cannot steer the app.
105. As the advisor, I want public-eligible, specialist-confirmed claims exportable to a separate database later, so that a public checker can be built without touching my private data.

## Implementation Decisions

**Shape**

- One web app, a modular monolith, with a Postgres database. Modules: Sources, Search, Claims, Answers, Cases, Calculations, Scenarios, Simulator, Model Gateway, Ingestion. No microservices, no separate vector or graph database, no agent swarm, no event sourcing.
- Next.js on Vercel and Supabase (Postgres, auth), with TypeScript, Tailwind, zod, vitest and Playwright: the same toolset as the owner's other repos. Versions are whatever is stable when the project is scaffolded.
- One account. Sign-up is closed, and row-level security is on for every table.
- The interface and all case material are in English. Explanations from the help icon are generated in Russian and English on request and cached per object version.

**Sources and law-as-of**

- A source has versions. A version is an immutable snapshot with a retrieval date and a content hash. Passages belong to a version.
- Passages follow the document's own structure (section, subsection, paragraph for statutes; chapter, heading, numbered paragraph for CRA folios). No fixed-size chunks. Tables are stored as their own passages with headers and caption.
- Legal status and effective dates are first-class fields on sources and on rule versions. For any date exactly one rule version is active. Proposed and abandoned rules are stored with that status and are never returned as current.
- Official machine-readable formats are preferred where a publisher offers them; this is checked per publisher at build time.
- The planning document that started this project is not a source. No fact enters the base from it or from a model's memory. Rates, dates and thresholds are taken from primary sources or stored as unverified.

**Search**

- Postgres full-text search and vector similarity run together, merged by reciprocal rank fusion, then weighted by authority level and filtered by jurisdiction, status and as-of date. A model reranks the short list.
- The embedding provider sits behind one function. Anthropic has no embedding model, so the provider is chosen at build time from keys the owner already holds.

**Claims**

- A claim has a type (legal, tax, regulatory, product, calculation, assumption, design recommendation) and evidence links. An evidence link stores the source version, the pinpoint, the relation (supports, qualifies, contradicts, historical context) and the exact quoted text with its hash.
- The three marks are independent facts about a claim, each with its own who and when:
  - "source-backed" is set by the system when the quote matches the stored passage text;
  - "read by advisor" is set by the advisor from the passage view;
  - "specialist-confirmed" is entered by the advisor with the specialist's role and date. There is no specialist login.
- A second opinion is a stored record (verdict, reasoning, model, date). It is not a mark and never substitutes for one.
- When a newer source version changes a cited passage, the claim moves to "needs re-verification"; its marks become inactive and stay in history.
- Sources and claims carry a visibility field, private by default. Material held under an MGA or carrier contract cannot be made public-eligible.

**Answers**

- Model output is always structured and schema-validated: direct answer, propositions (text, kind, claim, evidence), assumptions, missing facts, alternatives, escalations (role and reason), forbidden statements, confidence, as-of date. Free text is never shown as an answer.
- A citation check runs before display. A proposition of kind law or interpretation whose evidence does not match stored text is downgraded to unverified.
- If the retrieved passages do not establish the answer, the response is an abstention that lists what was found and what is missing.
- Retrieved text is passed to the model as quoted data in a separate, clearly bounded block and is never placed in the instruction position.

**Models**

- Text work goes to Claude on the Anthropic key: the strongest model for answers, case analysis and grading; a cheaper Claude model for bulk work such as passage classification and claim extraction.
- The second opinion goes to the strongest Google model available on the owner's existing key. The exact model is picked from the provider's live list at build time.
- The Model Gateway is one small module with a structured-generation function, a second-opinion function and an embedding function. There is no routing for sensitive workloads because no sensitive data is accepted.
- Every call is logged in the database: model, prompt version, retrieved sources, claims, tokens, latency, citation-check result. No third-party observability service.

**Cases**

- The case schema has no fields for real names of people or companies; entities have labels and roles.
- On save, free text passes a pattern check (SIN-like numbers, addresses) and a model check (personal names, company names, health details). A hit blocks the save and says why.
- Cases have no file upload. Carrier illustrations (stage 4) are the one exception and are stored read-only.
- A fact has a state (known, unknown, assumed) and an origin (client said, document seen, advisor's assumption).
- Issue detection and required-fact lists come from scenario templates. "No insurance" is a built-in alternative that cannot be removed from a comparison.
- The comparison view has no recommendation row until the required facts are known and the listed reviews are recorded.

**Calculations**

- Calculators are pure functions with no model and no I/O. Money is handled in exact decimal units.
- Rule versions are data with effective dates, status and a pointer to the supporting claim.
- The language model may request a calculation and explain its result. It never produces a tax number itself.
- First set: federal business-limit reduction from passive income, the Ontario small business treatment, a simple CDA credit from life insurance proceeds. Policy cost basis and similar actuarial values are inputs supplied from carrier data.

**Scenarios and simulator**

- Scenario templates are authored as structured files in the repo and loaded into the database, so they are versioned and reviewable. Each has trigger, required facts, red flags, alternatives, escalation rules, forbidden statements and sources.
- A simulator session is built from a template plus generated hidden facts. The app, not the model, keeps the list of hidden facts and records which ones a question has revealed.
- The advisor's analysis is locked in before feedback is produced.
- Grading uses the fixed rubric (needs identification 20, suitability 20, tax and legal accuracy 15, alternatives 15, ethical selling 10, disclosure 10, communication 10) and the error taxonomy. Each error is tied to a concept.
- A topic's streak counts consecutive new cases with no critical fact missed; three closes the topic.

**Background work**

- Source fetching and the scheduled re-fetch run as a queue in the database, worked through by scheduled server jobs in this app, one source per run. They do not run on Trigger.dev: its terms restrict fetching third-party sites, and that account carries client automations.

**Public boundary**

- This app has no public route. A future public checker reads from its own database, filled by an export of claims that are both public-eligible and specialist-confirmed.

**Cost**

- The monthly cost of the database project and an estimate of model spend are shown to the owner before anything paid is created.

## Testing Decisions

A good test here calls a module the way the rest of the app calls it and checks what comes back or what is stored. It does not assert on prompts, internal calls or table layouts.

Three seams, from widest to narrowest:

1. **Application operations.** The functions that screens and scheduled jobs call (add a source, search, create a claim, set a mark, request a second opinion, ask a question, create a case, add a fact, analyse a case, run a calculation, start a session, send a message, submit an analysis, grade). They run against a real local database, with the Model Gateway replaced by a scripted stand-in at its boundary. This seam covers the rules that matter most:
   - a quote that does not match the stored passage never gets "source-backed";
   - a changed passage sends its claims to "needs re-verification";
   - only one rule version is active for a date;
   - proposed law is never returned as current;
   - contract-bound material cannot become public-eligible;
   - text with identifying data blocks a case save;
   - a comparison has no recommendation while facts or reviews are missing;
   - a law proposition with bad evidence is downgraded;
   - an empty evidence pack yields an abstention;
   - a hidden fact is revealed only after a matching question;
   - the topic streak resets on a missed critical fact.
2. **Calculators.** Unit tests with expected values worked out from the primary source for each rule version, plus property-based tests: the business limit never goes below zero, a date always resolves to exactly one rule version, results are never NaN, comparing alternatives never changes the case facts.
3. **Evals with real models, run on demand.** A set of reference questions and reference cases scored for citation correctness, citation completeness, retrieval recall, rejection of obsolete law and correct abstention. They cost money and vary run to run, so they do not gate commits; results are stored for comparison over time. Reference cases stay drafts until a specialist confirms them.

Each stage also has one browser check of its acceptance flow in the deployed app, at desktop and phone widths.

There is no prior art in this repo; it is new. Test tooling follows the owner's other repos (vitest, Playwright).

## Out of Scope

- The public checker itself. It starts only when the four topics are closed, the MGA has approved the text, and every claim it uses is specialist-confirmed. It will live as a section of the advisor's own site.
- Real client data, client document upload, CRM, quoting, a second model route for sensitive data.
- Fund selection, investor questionnaires, portfolio construction.
- Generating or projecting policy values.
- Other users, a specialist login, sharing.
- A Russian interface. Only help explanations are bilingual.
- MGA-specific formats (intake pack, review export) until the contract is signed and the MGA has said what it requires.
- Continuing-education credit of any kind.

## Further Notes

**Stages and acceptance checks**

1. Knowledge base. Check: the question "does the lower Ontario rate disappear when passive income passes the federal threshold" returns the federal rule, the Ontario treatment, both citations and the as-of date. The expected content is established from the primary sources during the build, not from the planning document.
2. Case workbench. Check: a two-shareholder case goes from facts to issues, alternatives, calculations and the list for the CPA with no legal or tax statement that lacks a source.
3. Simulator. Check: the advisor closes the buy-sell topic.
4. Upkeep and extras, in this order: source monitoring, conflict view, memo export, illustration import, voice.

**Vocabulary**

Source, source version, passage, authority level, claim, evidence link, mark, second opinion, concept, topic, scenario template, case, fact, issue, alternative, escalation, rule version, calculation run, session, gap.

**How the owner takes part**

About one hour a day. From stage 1 that hour goes to the reading queue, so the queue must work in short sittings and on a phone.

**Waiting on the MGA**

Who gives the specialist confirmation, what client data may go to outside services, who approves public material, what the dealer allows on the investment side, and how MGA documents may be stored and processed.

**Planning input**

The original research document is kept in the repo under the docs folder as the plan this spec was derived from. Its entity shapes, the table of 36 scenarios, the rubric and the error taxonomy are the starting point for those parts. Several of its figures and dates are newer than the models' own knowledge and are unverified.

**Research help**

Collecting and listing sources may be delegated to subagents on a cheaper model.

