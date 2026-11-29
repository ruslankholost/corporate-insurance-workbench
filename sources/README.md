# Sources

Official documents for the knowledge base, saved exactly as published.

- `raw/<id>.<ext>` holds the downloaded bytes. Nobody edits these files, and no person or model types source text into them.
- `meta/<id>.json` is the card: publisher, the short name the library groups that publisher under (`publisher_group`), address, authority level, status, the document's own date wording (`currency_note`), topics, phrases checked at download, hash, retrieval time. A source held under an MGA or carrier contract carries `"contract_bound": true` and can never be marked for public use.
- `key_passages` and `covers` in a card are leads written by a collecting agent. They are not checked facts.
- `status` is `UNKNOWN` whenever the document itself does not state its standing. Nothing was decided from memory.

Save a source: `node scripts/fetch-source.mjs` (see the header of that script).
Check the whole collection: `node scripts/verify-sources.mjs [id-prefix]`.
Load the collection into the app's database: `node --env-file=.env.local scripts/load-sources.ts`. It adds what is new and leaves the rest alone, so it is safe to run again. The database keeps the exact bytes of every saved copy and refuses a file that does not match its hash.

The same command then cuts into passages every saved copy that has none yet and comes in a format there is a splitter for. There are four: the XML of federal Acts and regulations from Justice Laws, the JSON of Ontario Acts and regulations from e-Laws, saved web pages, and PDFs. A passage is one unit the document itself marks off (a section, a paragraph, a definition, a formula, a table). A splitter stops on anything it has no rule for, so no text is dropped quietly; the command names each document it could not cut and the reason, and the library shows that reason beside the saved copy. The one plain-text file (`cra-it432r2`) has no splitter yet.

An e-Laws file holds its text as HTML made from a Word file: a flat run of paragraphs, each marked with the name of its layout level. A style that begins with `Y` marks a provision that is enacted and not yet in force; its passages carry that flag. A regulation that has been revoked says so in a notice beside its text (`comments.notice`), and the notice becomes the first passage.

A saved web page (a CRA folio or bulletin, a guide chapter, a regulator's guidance, a budget chapter, an insurer's article) is cut along its own headings, numbered paragraphs, lists and tables. Only the part the page marks as its main part is read. What a site puts around every page (menus, the page's list of its own headings, sharing and feedback controls, the date line in the footer, a login banner) is named in `src/lib/web-page.ts` and left out; a test reads every page a second way and fails if any other word is missing. A footnote mark is written in square brackets beside the words it qualifies ("2.2% [2]"). A page the owner's browser saved has no format on its card and is known as a page by how its file opens. Bill C-15 (`ca-parl-c15-royal-assent`) is a law in parl.ca's own layout: the page splitter refuses it, and it waits for a splitter of its own.

A PDF (an industry guideline, a regulator's rule or report, an insurer's article, a form) is cut page by page: a page of the PDF is a page of the reader, and the reader opens the saved file at that page. Where the file carries its own tags (57 of the 67 do) the cut follows them: headings, paragraphs, lists with their marks, tables with rows and cells. Where it has none, the cut follows how the lines lie on the page. A numbered rule ("1.1.1 Members") is found as a heading even when the file tags it as plain text. Running heads and feet are left out; a test reads every page a second way and fails if any other letter or figure of a page is missing from its passages. A footnote mark is written in square brackets ("$52,000 [viii]"). A table whose rows and cells the file does not give is kept line by line, with a note that says so. A PDF with almost no text in it (a scan) is refused with that reason. The text is read by the `pdfjs-dist` library (Mozilla's pdf.js).

Last, the same command makes the new passages searchable: for each passage it stores the words to search (the passage's own, and the headings and passages it sits under) and its place in the document, written from the labels above it ("89(1) “capital dividend account” (d)(ii)"). The splitter's own remarks on a PDF's layout are not searched. A copy becomes searchable whole or not at all.

Finding a passage by its meaning is a separate, paid step: `node --env-file=.env.local scripts/embed-passages.ts` says how many passages wait and what sending them to the embedding model will cost, and sends them only with `--run`. A passage is sent with the title of its document, the headings above it and the words of the passages it sits under. Passages with fewer than sixty characters of their own, and the lists of a section's amendments, are not sent. Every call is written to the model log, which the Settings screen totals by month.

## Collected on 2026-11-12

179 sources, all passing the check. Sixteen of them (FSRA, CRTC and the CIRO rulebook) were downloaded by the owner's own browser, because those sites refuse scripted requests; their cards say `"retrieved_via": "browser download"`.

| Prefix | What | Count |
|---|---|---|
| `ca-` | Federal Acts and regulations (whole-document XML), Finance and budget documents, Bill C-15 | 20 |
| `cra-` | CRA folios, archived bulletins, T2 guide chapters, forms, pages | 37 |
| `on-` | Ontario Acts and regulations (e-Laws API), two ontario.ca tax pages | 17 |
| `reg-` | CLHIA guidelines, CCIR/CISRO guidance, FSRA rules, guidance and reports, CIRO Mutual Fund Dealer Rules, OPC privacy guidance, CRTC anti-spam guidance | 44 |
| `car-` | Insurer and MGA technical material | 61 |

Ontario laws come from `https://www.ontario.ca/laws/api/v2/legislation/en/doc-search/{statute|regulation}/{id}`: JSON with the current text as HTML in `content`. The Word download on the same site is a stale 2014 copy and is not used.

The Income Tax Act XML is consolidated to 2026-06-21. Bill C-15 (assented 2026-03-26) is saved separately. Anything enacted after June 2026 is not in the XML.

## Not collected

- **Sun Life** advisor technical articles (all addresses returned 403).
- **FSRA** proposed licensing suitability guidance for life agents and MGAs (PC0047INT): not looked for after the first pass; no final version was found.
- **FSRA** licensing pages for agents and corporate agencies are link hubs with almost no text and were not saved. O. Reg. 347/04 and `reg-fsra-life-agent-reporting-guidance` carry the requirements.
- No public technical articles found at PPI or Desjardins.

To save a file the owner downloaded by hand, give the script the official address in `url` and the file's path in `local_file`.

Added on 2026-11-14, for the dates in the rule versions of the calculators: two Acts as enacted, from the Justice Laws annual statutes, whole (`ca-sc-2009-c2`, the Budget Implementation Act, 2009, and `ca-sc-2018-c12`, the Budget Implementation Act, 2018, No. 1). The consolidated Income Tax Act prints no application provisions ("see relevant amending Acts"), so the taxation years a figure applies to are quoted from the Act that enacted it. Both pages open with "This Web page has been archived on the Web", and their cards say `ARCHIVED`: a search for the law in force does not read them. The page splitter cuts them as it cuts any page; a provision has no label of its own there, so its address is its place in the list ("...income-tax-act-item-121").

Added from the app on 2026-11-13 (they are in the database only, not in this folder): T2 schedules 3, 7 and 53 and the T5 guide (`cra-t2sch3-form`, `cra-t2sch7-form`, `cra-t2sch53-form`, `cra-t4015-t5-guide`).

Also not fetched yet: T2 schedule 500; T2062B; the CRA bulletin-to-folio concordance table; the Bill C-59 (2024) text for the enactment of s. 84.1(2.31) and (2.32); the August 2024 AMT draft legislation; O. Reg. 208/22.

## Leads from collection

Seen in the saved text during checks on 2026-11-12:

- `cra-ontario-sbd`: "The Ontario small business limit is not subject to the federal passive income business limit reduction"; lower rate of 2.2% effective July 1, 2026. `on-page-corporate-income-tax-rates` also shows 2.2%.
- `ca-parl-c15-royal-assent`: assented to March 26, 2026; contains "first three taxation years of the graduated rate estate" and "August 12, 2024".
- `ca-pm-2025-03-cg-cancel`: release titled as cancelling the proposed capital gains tax increase.
- `cra-folio-s3-f2-c1`: says it "replaced and cancelled Interpretation Bulletin IT-66R6, Capital Dividends".
- `on-reg-7-00-unfair-deceptive-practices`: "revoked on April 1, 2022. (See: O. Reg 208/22, s. 1)".
- `reg-fsra-udap-rule-page`: the UDAP Rule "took effect on April 1, 2022 and was amended on June 1, 2023 and again on February 14, 2024".
- `reg-fsra-insurer-mga-observations-report`: "66% of agents did not use needs-based sales practices"; "74% of agents failed to provide illustrations showing policy value projections and underlying assumptions"; "53% of agents at 9 MGAs did not provide complete advisor disclosures". Based on 50 life agent examinations.
- `reg-fsra-mga-rule-page`: "FSRA is pausing work to finalize the proposed Rule and implement a licensing regime for Life and Health Managing General Agents (L&H MGAs), which had been targeted for June 1, 2026."
- `reg-fsra-title-protection-rule-page`: the rule came into effect when the Act was "proclaimed into force on March 28, 2022".
- `reg-fsra-title-protection-supervisory-framework` is the proposed draft: its effective date reads "(insert date here)".
- `reg-ciro-mutual-fund-dealer-rules`: cover reads "RULES April 1, 2026"; Rule 1.3 defines "outside activity" as activity by an Approved Person outside of the Member for which payment or other benefit is received. The file answers scripts and in-page requests with a human-verification page, so the owner downloads it by hand.

Reported by collecting agents and not yet checked against the saved text:

- Insurer documents disagree on the s. 164(6) carryback period: `car-canadalife-post-mortem-private-shares` (one year in force, three years draft), `car-manulife-post-mortem-buy-sell` (three years in force), `car-manulife-private-company-shares-at-death` (still a proposal).
- `car-manulife-2026-calu-roundtable-cda`: a policy transferred into a corporation before 2016 can reduce the CDA credit more than once.
- Stop-loss and the 50 and 100 percent solutions are described differently in `car-canadalife-post-mortem-50-100-solutions`, `car-equitable-tax-estate-planners-guide` (p. 12) and `car-manulife-stop-loss-estate-values-faq`.
- `car-canadalife-exempt-test-2017` and `car-equitable-2017-tax-changes`: certain changes after 2016 end a policy's grandfathered status.
- `car-canadalife-transfer-to-corporation` (p. 2): a transfer can leave the corporation with a higher ACB than the shareholder had.
- The Insurance Act, Business Corporations Act and Family Law Act records are flagged as containing provisions not yet in force.
- Lifetime capital gains exemption: $1,250,000 for 2025 with indexing appears in `ca-fin-2025-11-notes-c15`; the enacted wording in Bill C-15 needs reading.
- Budget 2026 (November 5, 2026) proposes a Canada Growth Incentive exemption and other measures touching private corporations: `ca-budget-2026-tax-measures`. Proposed, not law.
- CLHIA's compensation guideline is G13 (not G19); G18 covers insurer-MGA relationships.
- Whether the November 2025 CCIR/CISRO segregated funds guidance replaces CLHIA G2 is not established.

From search results only, with no saved text checked behind them: the dates when the transition periods for the Financial Advisor and Financial Planner titles ended.
