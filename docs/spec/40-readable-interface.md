# Spec: Readable interface (case path, home, presenting mode, two languages)

New screens for the app of spec #1: a case becomes a path of four steps with pictures, the home screen shows cases and nothing else, the back office moves behind one door, and one switch turns the screen into something I can show a client. Decisions come from the grilling of 2026-11-15 (STATUS.md, "Понятный интерфейс: что решено") and from the three clickable samples; I picked look 1.

## Problem Statement

Stage 2 works and I cannot use it. Every case screen is a long page of prose with every rule and every list open at once. I could not pass my own stage check on those screens, because I could not take in what they say.

Three more things are wrong with the screens as they are:

- I mean to go through a case together with the client, an owner of a small business who watches my screen at a table or in a video call. The first spec assumed nobody else ever sees the screen. What I show must be clear to a person with no background in finance or law.
- The back office stands in front of me: sources, claims, queues, a reading queue of about 2,400 claims. I do not want to open it. I want a tool that speeds up routine, makes me more competent and cuts the cost of a preliminary review, above all for cases that never become a sale.
- Later a cut-down version of the case interview and the drawing is to bring leads from my site. If the screens are clear only to me, there is nothing to cut down.

## Solution

The same app, the same data and the same rules, with new screens in front.

- **Three things in front:** Cases, Ask, Calculations. Everything else sits behind one door named Library and is not redrawn.
- **A case is a path of four steps:** Situation, What is not right, Options, What next. One main thing per screen, a picture or a count before the words, plain words first, the law one tap deeper and only as a rule with its source.
- **A case is entered by an interview:** four topic tiles, then one question per screen with button answers, and "Not sure" is always one of them. A drawing of who owns what grows beside the questions.
- **Five pictures made from the case data:** the ownership drawing, the counters, the money bar, the path of the money in each option, and who does what next. No drawn characters.
- **One set of screens for work and for showing.** A Present switch hides my tools: editing, deleting, cost, history and the way into the back office.
- **Two languages for the plain layer,** English and Russian, with a switch. Law stays in English.
- **The client leaves with a page.** One plain summary for the client and one dry page for the client's accountant, both printed from the browser.
- **Home shows my cases:** a New case button, recent cases as cards, an outcome I set in one tap, and a line for the month.

A meeting ends with a next step (the client brings missing figures, an accountant or a lawyer is asked). There is no "buy" button anywhere.

The order of the build: the look and the shell with the home screen; the business partners topic through all four steps (my stage 2 check moves onto these screens and closes #39); the other three topics; Ask and Calculations; the attention mark. The simulator of spec #1 comes after this and is built in the same look.

## User Stories

### Getting around

1. As the advisor, I want only Cases, Ask and Calculations in the header, so that I am never one click from a screen I do not understand.
2. As the advisor, I want everything else (sources, claims, concepts, search, scenarios, rule versions, the queues, settings and spend) behind one door named Library, so that the back office exists and stays out of my way.
3. As the advisor, I want every old screen to keep working at its old address, so that nothing I already use is lost.
4. As the advisor, I want one look on every screen, the one I picked from the samples, so that the app looks like my site and not like a developer's tool.
5. As the advisor, I want the name of my firm kept in one setting, so that I can change it the day the name is final and it changes on every screen and every printed page.
6. As the advisor, I want every button and link to have an icon with a word beside it and to be big enough for a finger, so that the app works on a tablet at a client's table.
7. As the advisor, I want the screens to fit a laptop and a tablet first and a phone second, so that the place where I meet clients is the place it looks best.

### Showing the screen to a client

8. As the advisor, I want one Present switch in the header, so that I can turn my work screen into a client screen in one tap.
9. As the advisor, I want Present to hide editing and deleting, the cost of the review, the history of the case, the way into the Library and the case details, the outcome marks and the "I have read this" buttons, so that the client sees only what concerns the client.
10. As the advisor, I want no model names, internal numbers or prices of model calls on a presented screen, so that nothing has to be explained away.
11. As the advisor, I want the app to remember that I am presenting while I move between steps and cases, so that a tool never flashes back in the middle of a meeting.
12. As the client, I want the screen I am shown to read "You", "Your partner" and "Your company", so that I see my own situation and not a diagram of strangers.
13. As the client, I want a line under every step that says the review is preliminary and is not advice, so that I know what I am looking at.

### Two languages

14. As the advisor, I want a language switch between English and Russian in the header, so that I can go through a case with a client in the language the client thinks in.
15. As the advisor, I want every plain sentence, label, question and answer to exist in both languages, so that switching never leaves half the screen in the other language.
16. As the advisor, I want rules, quotes and the names of sources to stay in English in both languages, so that the law is shown as it was written.
17. As the advisor, I want money and dates written the way each language writes them, so that a Russian-speaking client reads "2 000 000 $" and an English-speaking one "$2,000,000".
18. As the advisor, I want the app to remember the language I chose, so that I do not switch it at every step.
19. As the advisor, I want Russian text to fit its place though it runs longer than English, so that no label is cut on a Russian screen.

### Home

20. As the advisor, I want a New case button as the main thing on the home screen, so that starting a case is one tap.
21. As the advisor, I want my recent cases as cards with the topic, the date, the number of problems and open questions, and the outcome, so that I find a case by what it is about.
22. As the advisor, I want to mark the outcome of a case in one tap (in work, went on, closed without a sale), so that I can see how many reviews lead somewhere.
23. As the advisor, I want one line for the month (cases opened, went on, closed without a sale, and what the reviews cost), so that I see what a preliminary review costs me, above all for cases that did not become a sale.
24. As the advisor, I want reference cases and examples under a filter that is off by default, so that the home screen shows my own cases.
25. As the advisor, I want a card to open the case at the step I had reached, so that I continue where I stopped.
26. As the advisor, I want the home screen to show a "Needs your decision" mark only when there is something for me to decide, so that I do not learn to ignore it.

### Starting a case

27. As the advisor, I want to start a case by picking one of four tiles (business partners, a key person, money left in the company, what happens after an owner's death), so that the questions follow from the situation.
28. As the advisor, I want the case to get its title from the topic and the date, so that I type nothing and no real name can end up in a title.
29. As the advisor, I want to rename a case in work mode, with the same check for identifying data as today, so that I can tell two cases of one day apart.
30. As the advisor, I want pasting my notes in one piece left out for now, so that the interview is finished first.

### The interview

31. As the advisor, I want one question on a screen with the answers as buttons, so that I can ask it aloud and tap what the client says.
32. As the client, I want "Not sure" among the answers to every question, so that I am never pushed to guess.
33. As the advisor, I want a "Not sure" answer kept as an open question for later, so that what the client did not know becomes the list of what to bring.
34. As the advisor, I want a Back link and a count of the questions left, so that the client sees the interview is short.
35. As the advisor, I want to pick an answer with a letter key and to move with the arrow keys, so that I can drive the interview without looking for the pointer.
36. As the advisor, I want a question to appear only when an earlier answer makes it matter (the amount of insurance only when there is insurance), so that nobody answers a question that does not apply.
37. As the advisor, I want amounts picked from a few round figures or typed as digits, so that the interview has no free text at all.
38. As the advisor, I want to change an answer later and see the drawing and everything after it follow, so that a correction costs one tap.
39. As the advisor, I want the interview to write the same case structure and facts the old forms wrote, so that analysis, calculations and the accountant's page work on an interview case without a second kind of case.
40. As the advisor, I want the interview and the drawing to need no login and no model in their own code, so that the same pieces can later go on my site.

### The drawing of the situation

41. As the client, I want to watch a drawing of my company grow as I answer (the owners, the company, who holds what share, the agreement, the policies), so that I see my answers were understood.
42. As the client, I want a thing that is missing drawn in dashes with a question mark, so that a gap is something I can see.
43. As the client, I want a thing that is out of date marked in its own colour with a word beside it, so that I can tell "missing" from "old".
44. As the client, I want a short legend under the drawing, so that I do not have to ask what a dashed box means.
45. As the advisor, I want the step to end on a screen that says "This is your situation" with the whole drawing, so that the client confirms the picture before we talk about problems.
46. As the advisor, I want the drawing made from the stored structure of the case, so that a case entered the old way gets the same drawing.
47. As the advisor, I want the part added by the last answer to appear with a short movement and then stay still, so that the eye goes to what changed.

### What is not right

48. As the advisor, I want the review to start by itself when the last question is answered, so that I never press "analyse".
49. As the client, I want to see what the app is doing while the review runs (about half a minute), so that the wait reads as work.
50. As the client, I want three counters on top (problems, open questions, specialists to ask), so that I see the size of the matter before the details.
51. As the client, I want each problem as a card with a number, a title in plain words and two or three sentences, so that I can retell it at home.
52. As the client, I want at most three problem cards at once with the rest one tap away, so that I am not handed a list of eleven.
53. As the client, I want a picture in a problem card where a picture says it faster (the insurance against the price of the shares, the questions nobody has answered), so that I see the gap.
54. As the client, I want every problem to say who can answer it (my accountant, my lawyer, a valuator, the insurer), so that a problem comes with a person.
55. As the advisor, I want a problem shown only when the review of the case raised it, so that no card is there for decoration.
56. As the advisor, I want an issue whose plain wording is not written yet shown under its own English title with a way into the details, so that nothing the review found is dropped.
57. As the advisor, I want a plain message and a Try again button when the review fails, so that a failed model call does not look like a clean case.

### The rule behind a problem

58. As the advisor, I want a "The rule behind this" button on a problem that rests on law, so that the law is one tap away and not on the first screen.
59. As the advisor, I want the rule opened as a panel with the claim, the name of the source, the exact place, the quote, the date it is in force and its marks, so that I can show a client where a statement comes from.
60. As the advisor, I want to mark a rule "I have read this" inside that panel, so that I read rules in the course of a case and never from a queue.
61. As the advisor, I want the three marks shown apart in the panel (backed by the source, read by me, confirmed by a specialist), so that the client and I see how far a rule has been checked.
62. As the advisor, I want no statement of law or tax anywhere in the plain layer except as such a rule, so that plain words never smuggle in an unsourced claim.

### A calculation inside a problem

63. As the client, I want a figure from a calculator shown inside the problem it belongs to, as a bar with the amount, so that the number has a meaning.
64. As the advisor, I want that figure to come only from the existing calculators with their rule versions, so that no model does arithmetic.
65. As the advisor, I want the card to say what is lacking when a calculator cannot run, so that the missing input becomes an open question.
66. As the client, I want the words "estimate, not tax advice" beside every calculated figure, so that I do not take it for a tax opinion.

### Options

67. As the client, I want the options side by side on the same rows, so that I can compare them line by line.
68. As the client, I want "No insurance" as the first option with every row filled, so that doing nothing is a real choice I can weigh.
69. As the client, I want a short path of the money for each option (who pays whom and how much), played once and then standing still, so that I understand an option without reading its description.
70. As the client, I want a Replay button on the path, so that I can watch it again when I want.
71. As the client, I want the option that matches what I have today marked "Your plan today", so that I see where I stand among the options.
72. As the advisor, I want no recommendation shown until the needed answers are in and the needed reviews are recorded, with a line that says how many answers and reviews are missing, so that the app never recommends ahead of the facts.
73. As the advisor, I want to write my own recommendation once nothing is missing, so that the choice is mine and the app never picks one.
74. As the advisor, I want no policy values shown or projected in any option, so that the only source for them stays the carrier's illustration.

### What next

75. As the client, I want the last step to say who does what next in three columns (what I bring, whom we ask, what my advisor does), so that the meeting ends with a next step.
76. As the client, I want the things I am to bring worded as plain questions, so that I can answer them without calling back.
77. As the advisor, I want to record that a specialist has looked at the case right from this step, so that the recommendation opens without a trip to another screen.
78. As the advisor, I want no "buy" or "apply" button on any step, so that a preliminary review is never presented as a sale.

### The pages the client takes away

79. As the client, I want a summary of my situation on one page in my language (the drawing, what is not right, the options in short, what happens next), so that I can show it at home.
80. As the client's accountant, I want a second, dry page in English with the facts, the open questions, the rules with their sections and the calculations with their rule versions, so that I can check the review without the advisor in the room.
81. As the advisor, I want both pages printed or saved as PDF from the browser, so that no file with a case is stored anywhere.
82. As the advisor, I want both pages to carry the date, the name of my firm from the setting and the words "preliminary review, not advice", so that a page that leaves the room says what it is.

### The other three topics

83. As the advisor, I want the key person, money left in the company and after-death topics to get their own questions, plain wording and money paths, so that all four tiles lead through the same four steps.
84. As the advisor, I want a tile that is not built yet shown as coming and not clickable, so that I never start a case that ends in the old screens.

### Ask

85. As the advisor, I want to type a question and get the answer with plain words on top in the chosen language and the rules it rests on as cards under it, so that an answer reads like the case steps.
86. As the advisor, I want the app to say plainly when the base does not answer a question and what is missing, so that an honest "I do not know" looks as finished as an answer.
87. As the advisor, I want my recent questions as cards, so that I come back to an answer without typing it again.

### Calculations

88. As the advisor, I want each calculator as a short form with large fields and the result as a picture with the figure, so that I can run one in front of a client.
89. As the advisor, I want the rule versions and the inputs one tap deeper, so that the proof is there and the first screen stays clear.

### Library and attention

90. As the advisor, I want the reading queue out of sight, so that 2,400 unread claims stop looking like my homework.
91. As the advisor, I want the "Needs your decision" mark to light in two cases only: the law changed under a rule one of my cases rests on, or the system could not back such a rule with a quote, so that the mark means something.
92. As the advisor, I want that mark to open a short list that names the case and the rule, so that I decide in one place.

### Cost

93. As the advisor, I want the cost of the model calls made for a case shown on the case in work mode, so that I know what one preliminary review costs.
94. As the advisor, I want that cost counted from the day this is built and old calls left without a case, so that no figure is guessed backwards.

### Checking that it is clear

95. As the advisor, I want to pass my stage 2 check on the business partners topic in the new screens, so that #39 closes on screens I can read.
96. As the advisor, I want to show the partners path to one or two people outside finance and ask each what a screen is about and what they would do next, so that "clear" is tested on somebody who is not me.

## Implementation Decisions

**Scope and order**

- New screens over the modules of spec #1. The analysis of a case, the comparison of alternatives, the calculators, the memo, the claims and their marks are not rewritten. The prompt and the code of the case analysis do not change in this spec.
- Build order: screen preview and check; the look and the shell; home; the partners topic through the four steps and the two pages; the other three topics; Ask; Calculations; the attention mark.
- The old case screen stays as it is under the name Details and is reachable from a case in work mode. The old case list address opens the new home.

**The look**

- Look 1 of the samples (`docs/ui-samples/`, published at https://claude.ai/artifact/T4kmZApza8mYmnUSaWLvu8). The sample is the reference for spacing, shapes and motion; where this text and the sample disagree, this text wins.
- Tokens, taken from the sample:

  ```
  ground #F4F5F2 · surface #FFFFFF · ink #0B0F0D · second ink #4D5651 · line #DCE0DB
  accent #0B7A55 on white text · selected #DDEFE6
  missing: #F2C14E line, #8A5D00 text
  the dark band for drawings: #0A0F0D ground, #EEF2EF ink, #4CC497 for money and for "you"
  type: Geist, Geist Mono for step labels and figures; corner radius 12px
  ```

- Fonts are bundled with the app at build time. Geist has to carry Cyrillic or have a named Cyrillic fallback (Onest in the sample); the fallback is checked on a Russian screen.
- One light look. The dark variant of the old tokens is dropped, so that what a client sees does not depend on the theme of my laptop.
- On the case path body text is 18px or larger and every target is 44px or larger. Icons always carry a word.
- The name of the firm is one stored setting with a neutral default ("Advisor Workbench"). It is shown in the header and on printed pages. It appears in no address, no identifier in code and no stored case.

**Shell, modes and language**

- Header: the mark and the firm name, Cases, Ask, Calculations, the attention mark, the language switch, the Present switch, and in work mode the Library door.
- Library is one index page that lists the old screens with a line on what each is for. Those screens get the new header and tokens and are otherwise untouched.
- Presenting is a choice kept in the browser (a cookie the server reads), off by default. In presenting mode the server does not render the tools at all; they are not merely hidden by style. The functions that prepare a screen take the mode and return no cost, history or internal numbers when presenting.
- Language is a choice kept the same way, English by default. All plain-layer strings live in one dictionary with the same keys in both languages; a key missing in one language fails the type check or a test. The page language attribute follows the choice, and every piece of law carries the English language attribute.
- Money and dates are formatted per language by one helper.

**Case data**

- A case gains a topic (one of the four), an outcome (in work, went on, closed without a sale; in work by default) and an example flag. Every case that exists on the day of this change becomes an example. A copy of an example is not an example.
- Interview answers are stored per case and question, as given, with "not sure" as a value of its own.
- A logged model call gains an optional case reference. The gateway sets it for calls made for a case (analysis, its law check, the check of free text, explanations of a run in a case). The cost of a case is the sum of its calls. Calls logged before this change stay without a case.
- A change of outcome is written to the history of the case.

**Interview**

- The questions of a topic are data: an id, the answers with an icon each, and the condition under which the question is asked. Starting set for business partners, from the sample:

  ```
  owners      2 · 3 · more · not sure
  split       equal · unequal · not sure
  agreement   signed or updated in the last two years · older · none · not sure
  insurance   the company owns the policies · the owners own them · none · not sure
  amount      $500,000 · $1,000,000 · $2,000,000 · another amount · not sure   (only when there is insurance)
  value       shares valued in the last two years · earlier · never · not sure
  ```

- Each answer owns a named slice of the case (parties and holdings, the agreement, the policies, one fact). Saving an answer replaces that slice and nothing else, through the same operations the old structure forms use. Facts written by the interview are fixed English sentences with the origin "client said"; "not sure" writes the state unknown.
- The interview has no free text, so it makes no model call. The check for identifying data stays on every free-text field elsewhere.
- The module that holds the questions, turns answers into case parts and turns a structure into a drawing imports no database, login or model code. No public route is added now.
- The case is created when the topic is picked. Its title is made from the topic and the date.

**Drawing**

- A pure function turns the structure of a case into a drawing model (nodes, lines, labels, a state for each node: in place, missing, out of date, not asked yet); a component renders the model as inline SVG.
- Grammar, from the sample: a person is round, a company is a rectangle, a share is a percent on the line, an agreement and a policy are tags, a missing thing is dashed with a question mark. Labels are "You", "Your partner" (or "Partner 1", "Partner 2") and "Your company".
- Parties the grammar does not draw yet (a holding company, a trust, a lender) are listed as labelled chips under the drawing, so that a case entered the old way loses nothing.
- Movement: the node added by the last answer appears in under half a second. With reduced motion nothing moves.

**Review of the case and the step "What is not right"**

- The existing analysis runs when I go from Situation to What is not right and the case has changed since its last analysis. It is not run on every answer. From the logged calls a review takes one reading of about 19 seconds and two or three law checks of about 6 seconds each, and costs about $0.20.
- Scenario templates gain a plain layer, written by hand in both languages and loaded with the template. A template with an incomplete plain layer or a missing language is refused by the parser. The plain layer holds:
  - problems: an id; when it shows (any of the named red flags was matched, or any of the named required facts is not known); a title and a text; the picture (bar, list of open questions, split, or none); the required facts it asks for; the escalations that say who can answer; a calculator, if one belongs to it; an order;
  - a plain question for every required fact;
  - a plain name of the specialist and of what to ask for every escalation;
  - for every alternative: a plain name, one sentence, the rows of the comparison, the path of the money, and the rule that says when this alternative is "your plan today".
- The plain layer never states law or tax. A problem that rests on law points to the claims the analysis already lists for the issue.
- Problems are ordered by the template's order and shown three at a time. An issue from a template without a plain layer is one card with the template's English title and a way into Details.
- The counters are the number of problems, of open questions (required facts not known) and of specialists the issues send the case to.
- The rule panel shows a claim through the existing claim reading: text, source, place, quote, in-force date, the three marks. "I have read this" uses the existing mark operation and is a work-mode tool.
- A calculation inside a problem uses the existing calculation in a case. The run is made when its inputs are in the case; otherwise the card lists what is lacking. The existing estimate label is always shown with the figure.

**Options**

- The alternatives and the withheld recommendation come from the existing comparison. "No insurance" is first and cannot be taken out.
- The path of the money is data in the template: ordered steps, each from one station to another (the insurer, the company, the owner who stays, the family of the owner who died, a lender), with what moves (premiums, the insurance money, the price of the shares, the shares) and which figure of the case it takes its amount from. A figure the case does not have is shown as a question mark. The path of "No insurance" shows where the money would have to come from.
- The path plays once in three to five seconds and stops on a frame that reads without movement; Replay plays it again. With reduced motion the last frame is shown at once.
- "Your plan today" is decided by the template rule from the structure of the case (who owns the policies), never by a model.
- The recommendation line shows what is missing in numbers until nothing is missing. After that it takes my own recommendation and reasons through the existing operation. The app never picks.

**What next and the pages**

- Three columns: what the client brings (open questions in plain wording), whom we ask (the escalations by specialist), what the advisor does (a fixed list driven by the state of the case: prepare the accountant's page, ask the carrier for an illustration when an option needs one, record a review).
- Recording a review uses the existing operation and its check for identifying data.
- The summary for the client is made from the same step content in the chosen language. The page for the accountant is the existing memo content in English in the new look. Both have a print layout for Letter paper. Printing is the browser's own; the app stores no file.

**Home and attention**

- Home shows own cases, newest first, as cards; the example filter is off by default. The month line counts by calendar month in Toronto time.
- "Needs your decision" lights when a claim used by the latest analysis of one of my own cases (not an example) needs re-verification after its source changed, or has no confirming quote. It opens a list of case and rule. Unread claims never light it.

**Ask and Calculations**

- Ask keeps the existing answering. The screen shows the plain explanation in the chosen language first (the existing explanation, made on request and cached), then the claims the answer cites as rule cards with the same rule panel, then the answer's own English text. An abstention is a full screen state that names what the base lacks.
- Each calculator keeps its inputs, rule versions and estimate label. The result is shown as a bar with the figure; inputs, assumptions and rule versions are one tap deeper.

**Rules that do not move**

- A statement of law or tax stands only as a claim with its source. The three marks are never merged. "No insurance" is in every comparison. No model computes tax. No policy values are projected. No real client data: no names, no upload, and the interview adds no free text. Every model call goes through the gateway. No public route.
- The rule "the interface and cases are in English" is replaced: the plain layer is in English and Russian; law, quotes, source names, stored case facts and the accountant's page are in English. CLAUDE.md is changed with this spec.

## Testing Decisions

A good test here calls a module the way a screen calls it and checks what comes back or what is stored. Expected values come from the stage case and its known figures ($2,000,000 of insurance money, $9,500 of cost basis, $1,990,500 added to the account), never from the formula under test. Tests do not assert on markup, class names or prompts.

Seams, widest first:

1. **The content of a case path.** One operation returns, for a case, a language and a mode, everything the four steps and the two pages show: the drawing model, the problems with their pictures and rules, the counters, the options with their money paths and the recommendation line, the three columns of the last step. It runs on the in-process database built from the real migrations, with scripted models, the way the memo and the comparison are tested today. This seam carries most of the tests:
   - the stage case gives the three problems of the sample, three counters and "no insurance" first;
   - a problem shows only when its red flag was matched or its fact is unknown;
   - no recommendation while an answer or a review is missing, and the line counts both;
   - presenting mode returns no cost, history or internal numbers;
   - both languages return the same structure with no empty string;
   - every sentence that states law in the result is a claim with a source.
2. **The interview, without a database.** The questions asked for a set of answers; the case parts a set of answers turns into; the drawing model of a structure (missing and out-of-date states included). Pure functions, table-driven tests.
3. **Saving an answer.** Answering and re-answering through the stored operation changes the slice the answer owns and nothing else, and the case can be analysed afterwards.
4. **Templates.** The parser refuses a plain layer that is incomplete, lacks a language, names an id the template does not have, or carries a money path with an unknown station. All fourteen templates load.
5. **Home and attention.** Cards, outcome, the month line, the example filter; the mark lights only for the two named reasons and only for own cases.
6. **The dictionary.** The two languages have the same keys.

The screens themselves are thin: they render what seam 1 returns. They are checked by a screen check that opens the app locally without login on a throwaway database with the stage case, in a real browser, and fails on a horizontal scroll, a cut label or a tool visible in presenting mode, at 1366, 1024 and 390 pixels wide, in both languages. It needs a browser, so it is run before a ticket closes and is not part of the unit test command. Playwright, named in spec #1, is installed for it. The local preview must refuse to start in production.

The reference cases of stage 2 keep giving the same result, since the analysis does not change. One more check with real models is added when the partners topic is done: the stage case entered through the interview raises the same issues as the stage case entered the old way (one review, about $0.20).

Prior art: the tests of the memo, of the comparison of alternatives, of calculations in a case and of the template parser; the reference cases under `evals/`.

## Out of Scope

- The simulator (stage 3 of spec #1). It is built after this, in this look.
- A public version or a lead magnet. Nothing here is reachable without login.
- Pasting notes in one piece to start a case.
- Redrawing the back-office screens.
- A dark theme.
- Drawn characters and stock illustrations.
- Real names of clients or companies, and any upload.
- Files of cases stored by the app, e-mail or sharing links for the pages, e-signature.
- New calculators, new templates, topics beyond the four.
- A final name or logo for the firm.
- Changes to the analysis, to answering, to claims or to the marks.

## Further Notes

- The sample's logic is simplified: its problems come from the answers by simple conditions with no model. The real path uses the stored analysis; the sample is a reference for the look and the order of things, not for the logic.
- From the research before the samples: one question per screen with a "not sure" answer (GOV.UK forms), a drawing that grows beside the question, dashes for what is missing, options as columns with the same rows and "do nothing" first (decision aids for patients), a money path that plays once and stops on a readable frame.
- Clarity is tested twice on one or two people outside finance: on the sample, and on the partners topic in production. The second test and my own stage 2 check close #39.
- The name on my site concept, "The Right Way", is a working name and is not final. It is not written into this app.

