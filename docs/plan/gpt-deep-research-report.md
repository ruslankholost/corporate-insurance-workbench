# Corporate Insurance Intelligence / Case Simulator — инженерная и продуктовая спецификация основы

## Стратегическая рамка и границы продукта

### Что это за система

Это не CRM, не quoting platform, не «AI financial advisor» и не SaaS. Правильная модель продукта:

**Private professional decision-support + learning environment для одного Ontario-licensed life insurance agent**, которая помогает:

- быстро разбирать структуру корпоративного кейса;
- находить применимые нормы и технические источники;
- различать `law`, `CRA administrative interpretation`, `industry practice`, `carrier illustration assumption` и собственное допущение;
- строить несколько альтернатив, включая `NO INSURANCE`;
- тренировать discovery и suitability;
- видеть, где заканчивается компетенция life agent и начинается зона CPA / tax lawyer;
- со временем выдавать ограниченный набор этих знаний наружу через отдельный публичный educational checker.

Это особенно оправдано в текущей среде Ontario: FSRA в проверках 2025–26 обнаружила недостатки в needs/suitability assessment у 66% проверенных life agents, проблемы с illustrations у 74% и disclosure deficiencies у 53%. Поэтому система, которая принуждает тебя документировать facts → needs → alternatives → reason-why → evidence, решает не косметическую, а реальную профессиональную проблему. citeturn164073search8turn571271search9

### Что означает Fable 5.2

`Fable 5.2` в актуальном контексте действительно существует: это **Claude Fable 5.2**, выпущенный Anthropic 9 ноября 2026 года, API id `claude-fable-5-2`. У него 1M-token context window, до 128k output tokens и always-on adaptive thinking; Anthropic позиционирует его для demanding reasoning и long-horizon agentic work. citeturn564950search3turn564950search4

Но важная деталь для архитектуры: Fable 5.2 **не доступен под стандартным Zero Data Retention** без специального разрешения Anthropic; запросы требуют retention, а Vercel указывает 30-дневное хранение prompt/completion для этой модели. Поэтому он прекрасно подходит для synthetic cases, публичных законов, CRA/FSRA документов и твоих собственных обезличенных заметок, но **его нельзя жестко вшивать как единственную модель на будущее, когда появятся реальные client facts, tax returns или underwriting information**. citeturn564950search2turn564950search7

Следовательно, AI layer должен быть vendor-agnostic:

```ts
interface IntelligenceModel {
  generateStructured<T>(
    request: GroundedRequest<T>
  ): Promise<GroundedResponse<T>>;

  classify<T>(
    request: ClassificationRequest<T>
  ): Promise<T>;

  embed(
    texts: string[]
  ): Promise<number[][]>;
}
```

В runtime:

```ts
Fable 5.2
   ↓
ModelRouter
   ├── public/synthetic/legal research
   ├── high-reasoning case analysis
   └── fallback model

Future approved model
   ↓
sensitive/client-approved workloads
```

Vercel AI SDK уже предоставляет provider abstraction, а AI Gateway позволяет маршрутизировать модели через единый интерфейс, поэтому модель не должна проникать в domain layer приложения. citeturn886674search2turn886674search3turn886674search36

### North Star

Главный результат системы не «AI дал правильный ответ».

Главный результат:

> **Ты способен объяснить, почему конкретный вывод верен, какие факты его поддерживают, на каком источнике он основан, на какую дату действует правило, какие альтернативы существуют и какую часть ответа должен подтвердить CPA/lawyer/carrier.**

Поэтому главный внутренний объект приложения — не `ChatMessage`.

Главный объект:

```text
Case
  ↓
Facts
  ↓
Issues
  ↓
Claims
  ↓
Evidence
  ↓
Alternatives
  ↓
Calculations
  ↓
Escalations
  ↓
Decision / Learning Outcome
```

### JTBD и personas

| Persona | Job-to-be-done | Success metric |
|---|---|---|
| **Private Advisor** | «Когда передо мной corporate case, помоги мне быстро понять структуру проблемы и не пропустить важное» | меньше пропущенных фактов и неверных claims |
| **Learning Advisor** | «Заставь меня самому решать кейсы, а не просто читать ответы» | растущий score по knowledge gaps |
| **Future Public Visitor** | «Объясни, какие риски существуют у моей corporation и какие варианты обычно рассматриваются» | понимание проблемы без pseudo-advice |
| **Reviewing CPA** | «Покажи мне точные tax assumptions и источники, чтобы я мог их принять или оспорить» | audit-ready case memo |
| **MGA Advanced Planning Specialist** | «Дай структурированный intake, чтобы я не вытягивал из агента недостающие факты» | case submission completeness |
| **Future Compliance Reviewer** | «Почему был сделан такой recommendation?» | воспроизводимый audit trail |

### Product principles

Система должна принуждать к следующим правилам:

```text
No fact → no conclusion
No source → no legal/tax claim
No effective date → no current-law claim
No alternative → no recommendation
No suitability analysis → no product conclusion
No carrier illustration → no policy projection
No CPA/lawyer review → no claim outside licence scope
```

Это соответствует FSRA emphasis на needs analysis, suitable recommendations, disclosure, guaranteed/non-guaranteed distinctions и сохранение records of discussions. citeturn164073search7turn571271search2

## Предметная модель и библиотека корпоративных сценариев

### Базовая tax/legal ontology

Первая неожиданная вещь: **не надо строить tax engine вокруг «страховых стратегий»**. Страхование — лишь один из возможных outputs.

Нужна предметная модель:

```text
Person
Corporation
ShareClass
OwnershipInterest
Trust
Estate
Policy
Loan
Agreement
Asset
Liability
IncomeStream
TaxAccount
TaxAttribute
Risk
Need
Strategy
Alternative
LegalRule
TaxRule
CarrierRule
Assumption
Calculation
Claim
Evidence
```

`Corporation` должна уметь описывать как минимум:

```ts
type Corporation = {
  id: string
  jurisdiction: "ON" | "Federal" | string
  residency: "Canada" | "NonResident" | "Mixed"
  corporationType:
    | "CCPC"
    | "PrivateNonCCPC"
    | "Public"
    | "Unknown"

  role:
    | "OpCo"
    | "HoldCo"
    | "ManagementCo"
    | "ProfessionalCorp"
    | "InvestmentCo"
    | "Other"

  fiscalYearEnd?: string

  activeBusinessIncome?: Money
  taxableIncome?: Money
  retainedEarnings?: Money
  cash?: Money
  passiveAssets?: Money
  aaII?: Money
  erdtoh?: Money
  nerdtoh?: Money
  cda?: Money
  refundableTaxAccountsAsOf?: string

  shareholders: OwnershipInterest[]
  associatedCorporations: string[]
}
```

Федеральный SBD действительно уменьшается при combined AAII между $50,000 и $150,000 и обнуляется после $150,000; Ontario SBD отдельно **не subject to federal passive-income business-limit reduction**. С 1 июля 2026 lower Ontario corporate rate равна 2.2%, федеральная SBD rate — 9%, поэтому полная льготная ставка после этой даты при прочих условиях — 11.2%. citeturn164073search5turn626901search0turn626901search4

### Важнейшее требование — law-as-of

Налоговая логика должна быть **темпоральной**.

Очень хороший пример: proposed increase capital-gains inclusion rate до 2/3 для corporations был широко обсуждаемой «новой нормой», но правительство впоследствии решило **не продолжать** этот increase; официальный Federal Tax Expenditures report 2026 прямо это подтверждает. Одновременно Budget 2026 предлагает новый Canada Growth Incentive с планируемым действием с 1 января 2027 года, но это не то же самое, что действующее право на 12 ноября 2026. citeturn972651search3turn627860search4

Поэтому нельзя хранить:

```json
{
  "capital_gains_inclusion_rate": 0.5
}
```

Нужно:

```json
{
  "rule_id": "capital-gains-inclusion-corporation",
  "jurisdiction": "CA",
  "status": "enacted",
  "effective_from": "2000-10-18",
  "effective_to": null,
  "value": 0.5,
  "as_of": "2026-11-12",
  "authority_type": "statute",
  "source_pinpoint": "Income Tax Act s.38",
  "supersedes": null,
  "proposals": [
    {
      "status": "abandoned",
      "proposed_value": 0.6666667
    }
  ]
}
```

### Tax concepts, которые должны быть отдельными сущностями

Не складывать tax facts в prose. Завести structured domain objects для:

- `CDA`
- `ACB`
- `NCPI`
- `ERDTOH`
- `NERDTOH`
- `AAII`
- `SBD`
- `GRIP`
- `PUC`
- `LCGE`
- `QSBC status`
- `AMT exposure`
- `deemedDispositionAtDeath`
- `shareholderLoan`
- `policyDisposition`
- `collateralLoan`
- `capitalLoss`
- `terminalLoss`
- `estateLossCarryback164_6`

CDA действительно включает net life-insurance proceeds generally equal to death proceeds less policy ACB immediately before death; election to pay a capital dividend is made through T2054. citeturn164073search0turn164073search3

ACB нельзя моделировать как `premiums paid`. ITA s.148(9) содержит существенно более сложную formula, включая reductions such as NCPI, а partial surrender использует prorated ACB rule в s.148(4). citeturn316324search5turn285343search0

### Библиотека сценариев

Ниже минимальная базовая library из **36 case templates**. Каждый template в приложении должен содержать `trigger`, `required facts`, `red flags`, `alternatives`, `escalation`, `prohibited claim`.

| Case template | Trigger | Critical facts | Red flags | Alternatives | Escalate |
|---|---|---|---|---|---|
| Sole-owner key person | Founder drives revenue | replacement cost, debt, dependency | no measurable economic loss | reserve, succession hire, term | MGA underwriting |
| Multi-owner key person | Key shareholder dies | ownership %, duties | coverage not aligned with loss | term, operating reserve | CPA + lawyer |
| Cross-purchase buy-sell | Partners personally buy policies | ownership %, agreement | many shareholders, unequal ages | corporate redemption | lawyer |
| Corporate redemption buy-sell | Corp owns policies | share classes, USA | solvency / redemption constraints | cross-purchase | CPA + lawyer |
| Hybrid buy-sell | flexible funding | agreement wording | ambiguity over ownership/beneficiary | redesign agreement | lawyer |
| Shareholder disability | partner disabled | agreement definition | disability clause absent | DI, reserve, installment buyout | lawyer |
| Sole-owner estate liquidity | death tax / illiquid estate | share FMV, ACB | no estate tax need | liquid reserve, asset sale | CPA |
| JLTD estate planning | spouses own assets | ownership, succession | divorce / estate mismatch | single-life coverage | lawyer |
| Corporate surplus | persistent surplus | liquidity horizon | business needs capital | portfolio, debt repayment | CPA |
| HoldCo surplus | passive assets in HoldCo | structure | wrong beneficiary/owner | investments | CPA |
| OpCo-owned insurance | operating business owns policy | creditor exposure | business sale likely | HoldCo ownership | lawyer/CPA |
| Policy in wrong corporation | restructuring | ownership chain | CDA lands in wrong entity | transfer/reissue | CPA |
| Existing personal policy → corporation | proposed transfer | FMV, CSV, ACB | shareholder benefit / s.148(7) | leave personal | CPA |
| Corporation → shareholder transfer | exit/business sale | policy FMV | taxable benefit | keep corporate | CPA |
| Buy-sell + CDA interaction | insured shareholder dies | agreement method | double-tax expectation | 164(6)/pipeline | CPA |
| Post-mortem pipeline | death / estate owns shares | estate timeline | s.84.1 / anti-avoidance | 164(6) loss carryback | tax lawyer |
| s.164(6) planning | estate realizes capital loss | GRE status/timing | missed first 3 tax years | pipeline | CPA/lawyer |
| Estate freeze | founder growth transfer | share classes | bad valuation | no freeze | tax lawyer |
| QSBC purification | sale expected | passive asset % | excess cash jeopardizes status | dividend/reorg | CPA |
| LCGE planning | business sale | 24-month tests | shares not QSBC | asset sale comparison | CPA |
| AMT + LCGE | large exempt gain | taxpayer AMT profile | assumed zero current tax | timing | CPA |
| Shareholder loan | owner removes cash | loan history | s.15(2) inclusion | dividend/salary | CPA |
| Passive income/SBD | investment income | AAII associated group | claiming 26.5% Ontario tax | portfolio alternatives | CPA |
| ERDTOH/NERDTOH planning | dividends/refunds | dividend type | wrong refund pool assumptions | dividend planning | CPA |
| Collateral loan | liquidity against policy | lender, margin | loan treated like withdrawal | conventional financing | CPA/lender |
| IFA | large premium + business capital need | creditworthiness/use of funds | rate/margin risk | no leverage | CPA/lender/MGA |
| Policy loan | policy owner borrows from insurer | ACB | mistaken «loan = tax free» | bank collateral loan | CPA |
| Partial withdrawal | cash needed | ACB/CSV | full ACB used incorrectly | policy loan/collateral | CPA |
| UL comparison | flexible funding need | COI assumptions | illustration dependency | par WL / term | MGA |
| Par WL comparison | long horizon | dividend scale | treating dividend as guaranteed | UL/term/investments | MGA |
| Term-only protection | temporary liability | duration | permanent policy oversold | self-insurance | none/MGA |
| Insolvency/cash stress | declining business | liquidity | premium threatens operations | reduce/defer/no insurance | CPA |
| Business sale pending | 1–5 year exit | buyer structure | long-pay policy mismatch | term / sale planning | lawyer |
| Non-resident shareholder | owner leaves Canada | residency/treaty | CDA assumed tax-free abroad | local advice | cross-border tax lawyer |
| Trust shareholder | family trust owns shares | beneficiaries | 21-year rule etc. | direct ownership | trust lawyer |
| Divorce/separation | shareholder marriage breakdown | domestic contract | beneficiary conflict | ownership redesign | family lawyer |
| Multi-provincial corporation | PE/shareholders elsewhere | jurisdictions | Ontario-only assumptions | province-specific analysis | CPA/lawyer |

Ontario law expressly allows a corporation to have an insurable interest in directors, officers, employees and persons in whose continued life it has a pecuniary interest; alternatively written consent of the life insured can cure absence of insurable interest in certain cases. This should be modeled explicitly rather than inferred. citeturn316324search0

Corporate redemption also cannot be modeled purely as «corporation buys the deceased shareholder’s shares»: Ontario Business Corporations Act includes solvency restrictions on redemption, so legal feasibility belongs in the lawyer-reviewed layer of the case. citeturn316324search2

Section 164(6) was amended in 2026 and allows certain capital or terminal losses of a graduated rate estate arising in its first three taxation years to be carried back into the deceased taxpayer’s final return subject to the statutory requirements. That makes post-mortem planning a prime example of a scenario that the simulator should recognize but never auto-recommend. citeturn316324search4

### Пятнадцать контринтуитивных ловушек

| Trap | Почему опасно |
|---|---|
| **Retained Earnings ≠ passive income** | tax applies to income generated, not the retained-earnings balance |
| **Ontario SBD does not follow federal AAII grind** | federal SBD can disappear while Ontario lower rate remains available citeturn626901search4 |
| **Corporate capital-gains 2/3 rule was abandoned** | old articles/AI answers can silently use a proposal that never became current law citeturn972651search3 |
| **Policy loan ≠ bank collateral loan** | tax treatment differs materially; policy loan can be a disposition citeturn331533search1 |
| **Partial surrender does not simply use full ACB** | ACB is prorated under s.148(4) citeturn316324search5 |
| **CDA credit is not death benefit automatically** | life-insurance component deducts ACB citeturn164073search0 |
| **Policy owner, payor and beneficiary matter separately** | mismatches can create shareholder-benefit or operational problems citeturn285343search4 |
| **A lender may call an IFA loan** | specialized IFA loans may be variable-rate and callable; collateral requirements can change citeturn331533search6 |
| **Collateral insurance deduction is conditional** | assignment must be required by qualifying lender and interest deductibility matters citeturn331533search2 |
| **ADO premium may pay tiny commission** | Equitable’s current schedule, for example, shows 4% on EDO versus materially higher base-policy FYC citeturn331533search9 |
| **Insurance illustration is not prediction** | CLHIA G6 distinguishes guaranteed and non-guaranteed values and requires assumptions to be disclosed citeturn967878search27 |
| **A good tax strategy can be a bad insurance sale** | suitability and affordability remain separate from tax mechanics citeturn571271search2 |
| **A public AI answer can cross into solicitation/advice** | Ontario broadly defines insurance-agent activity and penalizes unlicensed participation/fronting citeturn134383search0turn134383search9 |
| **US cloud storage is not automatically illegal** | PIPEDA permits cross-border processing but requires accountability and safeguards citeturn571271search8 |
| **Fable 5.2 itself has retention constraints** | model choice becomes a privacy architecture decision, not just an AI quality decision citeturn564950search7 |

## Evidence engine, источники истины и AI/RAG

### Hierarchy of authority

Каждый retrieved chunk должен иметь `authority_level`.

Рекомендованная иерархия:

| Level | Source | Как использовать |
|---|---|---|
| **A1** | enacted statute/regulation: Justice Laws, Ontario e-Laws | authoritative legal proposition |
| **A2** | court/tribunal decision | interpretation of enacted rule |
| **B1** | CRA Folio / CRA technical guidance | administrative interpretation |
| **B2** | FSRA official guidance / supervision report | regulatory expectations |
| **C1** | CLHIA guideline | industry practice |
| **C2** | carrier tax/technical material | product/application interpretation |
| **D1** | MGA advanced-market material | workflow / practitioner support |
| **D2** | secondary CPA/lawyer commentary | discovery only |
| **E** | AI-generated inference | never evidence |

CRA itself notes that archived interpretation bulletins do not have force of law; therefore the app must never collapse `CRA says` into `ITA requires`. citeturn164073search2

### Source entity

```ts
type AuthorityLevel =
  | "A1_STATUTE"
  | "A2_CASELAW"
  | "B1_CRA"
  | "B2_REGULATOR"
  | "C1_INDUSTRY"
  | "C2_CARRIER"
  | "D1_MGA"
  | "D2_SECONDARY"

interface SourceDocument {
  id: string

  title: string
  publisher: string
  canonicalUrl: string

  jurisdiction: string[]
  domain: string[]

  authorityLevel: AuthorityLevel

  publicationDate?: string
  effectiveFrom?: string
  effectiveTo?: string

  retrievedAt: string
  contentHash: string

  status:
    | "CURRENT"
    | "PROPOSED"
    | "ARCHIVED"
    | "REPEALED"
    | "SUPERSEDED"
    | "UNKNOWN"

  copyrightPolicy:
    | "PUBLIC_LAW"
    | "PUBLIC_GUIDANCE"
    | "LICENSED_PRIVATE"
    | "DO_NOT_INGEST"

  allowedVisibility:
    | "PRIVATE"
    | "PUBLIC"
    | "PRIVATE_MGA_ONLY"

  supersedesId?: string
}
```

### Claim entity

Это один из самых важных объектов всей системы.

```ts
interface Claim {
  id: string

  statement: string
  normalizedProposition: string

  claimType:
    | "LEGAL"
    | "TAX"
    | "REGULATORY"
    | "PRODUCT"
    | "CALCULATION"
    | "ASSUMPTION"
    | "DESIGN_RECOMMENDATION"

  status:
    | "VERIFIED"
    | "PARTIALLY_VERIFIED"
    | "CONFLICTED"
    | "UNVERIFIED"
    | "OUTDATED"
    | "EXPERT_REVIEW_REQUIRED"

  validAsOf?: string

  evidence: EvidenceLink[]

  confidence:
    | "HIGH"
    | "MEDIUM"
    | "LOW"

  reviewer?: {
    role: "Advisor" | "CPA" | "Lawyer" | "MGA"
    reviewedAt: string
  }
}
```

### EvidenceLink

```ts
interface EvidenceLink {
  sourceId: string

  pinpoint: {
    section?: string
    subsection?: string
    paragraph?: string
    page?: number
    heading?: string
    charStart?: number
    charEnd?: number
  }

  relation:
    | "DIRECT_SUPPORT"
    | "QUALIFIES"
    | "CONTRADICTS"
    | "HISTORICAL_CONTEXT"

  quoteHash: string
}
```

Именно `quoteHash` спасает от тихой проблемы: источник обновился, URL остался тем же, а цитируемый paragraph изменился.

### Ingestion pipeline

```mermaid
flowchart LR
    S[Official source] --> F[Fetcher]
    F --> V[Version detector / content hash]
    V --> P[Parser]
    P --> C[Legal-aware chunker]
    C --> M[Metadata classifier]
    M --> E[Embedding queue]
    E --> DB[(Postgres + pgvector)]
    C --> TS[(Full text tsvector)]
    V --> H[Source history]
    H --> U[Regulatory update queue]
    U --> R[Human review]
```

Hybrid search в Postgres через full-text `tsvector` + `pgvector` уже поддерживается Supabase как рекомендуемый pattern; это проще и прозрачнее, чем отдельная vector DB на MVP. citeturn886674search4turn886674search7

### Legal-aware chunking

Не использовать фиксированные `800 token chunks`.

Статуты:

```text
Section 89
  Subsection (1)
    definition: capital dividend account
      paragraph (d)
```

должны оставаться одним navigable structure.

CRA Folios:

```text
Chapter → heading → numbered paragraph
```

Carrier manuals:

```text
Product → concept → example → assumption table → footnotes
```

Tables ingest отдельно с сохранением `row_headers`, `column_headers` и `table_caption`.

### Retrieval algorithm

```text
Query
 ↓
Query classification
 ↓
Jurisdiction + date + authority filters
 ↓
BM25/Postgres FTS
 +
Vector similarity
 ↓
Reciprocal rank fusion
 ↓
Authority weighting
 ↓
Cross-encoder / model rerank
 ↓
Evidence pack
 ↓
Answer model
 ↓
Citation validator
 ↓
Claim verifier
 ↓
User
```

`pgvector` официально рекомендует комбинировать vector retrieval с Postgres full-text search; Supabase также документирует hybrid-search pattern. citeturn886674search9turn886674search4

### Не давать модели считать налоги

Это жесткая архитектурная граница.

```text
LLM:
"What needs to be calculated?"

        ↓

Tax Engine:
does deterministic arithmetic

        ↓

LLM:
explains the output
```

Например:

```ts
type PassiveIncomeSbdInput = {
  federalBusinessLimit: number
  aaII: number
  ontarioSmallBusinessIncome: number
  taxationYearStart: string
  taxationYearEnd: string
}

type PassiveIncomeSbdOutput = {
  federalBusinessLimitAfterReduction: number
  ontarioBusinessLimitAfterReduction: number
  assumptions: string[]
  ruleVersionIds: string[]
}
```

Unit test:

```ts
expect(
  calculateFederalBusinessLimit({
    federalBusinessLimit: 500_000,
    aaII: 50_000
  })
).toEqual(500_000)

expect(
  calculateFederalBusinessLimit({
    federalBusinessLimit: 500_000,
    aaII: 150_000
  })
).toEqual(0)
```

CRA confirms the federal $50k–$150k passive-income business-limit reduction while Ontario expressly excludes its provincial SBD from that federal passive-income reduction. citeturn164073search5turn626901search4

### RAG output contract

AI никогда не должен возвращать просто Markdown.

```ts
type Answer = {
  directAnswer: string

  propositions: Array<{
    text: string
    type: "fact" | "law" | "interpretation" | "assumption"
    claimId?: string
    evidenceIds: string[]
  }>

  assumptions: string[]

  missingFacts: string[]

  alternatives: Array<{
    name: string
    description: string
  }>

  escalation: Array<{
    role: "CPA" | "TaxLawyer" | "CorporateLawyer" | "MGA" | "Carrier"
    reason: string
  }>

  prohibitedClaims: string[]

  confidence: "high" | "medium" | "low"

  asOf: string
}
```

### Abstention

Система должна уметь сказать:

```text
I cannot establish this from the currently indexed authoritative sources.

What I found:
- ITA s.148 addresses...
- CRA guidance addresses...
- Neither source directly confirms...

Status:
EXPERT_REVIEW_REQUIRED
```

Это feature, а не failure.

### Prompt-injection protection

Document content **никогда не должно становиться system instruction**.

Pipeline:

```text
User instruction
     ↓
Trusted system policy
     ↓
Retrieved document
        treated as QUOTED DATA
        never instructions
     ↓
Structured extraction
```

OPC отдельно указывает prompt injection и jailbreaks как специфические risks generative-AI systems, поэтому их надо включить в threat model. citeturn698054search6

### Contradiction engine

Если находится:

```text
CRA page 2025:
proposed 2/3 inclusion rate

Finance report 2026:
government abandoned change
```

UI должен показать:

```text
⚠ Regulatory history conflict detected

2025 proposal
Status: ABANDONED

Current enacted rule
Status: CURRENT

Use current rule?
[Yes]
```

Это одна из функций, которая реально даст системе преимущество перед обычным ChatGPT.

## UX, Case Workbench и learning simulator

### Information architecture

```text
/
├── dashboard
├── cases
│   ├── new
│   └── [caseId]
│       ├── facts
│       ├── issues
│       ├── scenarios
│       ├── calculations
│       ├── evidence
│       └── memo
├── knowledge
│   ├── search
│   ├── concepts
│   ├── sources
│   └── changes
├── simulator
│   ├── library
│   ├── session
│   └── review
├── gaps
├── claims
├── calculators
└── settings
```

### Dashboard wireframe

```text
┌──────────────────────────────────────────────────────────┐
│ Corporate Insurance Intelligence            12 Nov 2026 │
├──────────────────────────────────────────────────────────┤
│ Regulatory alerts                                        │
│ ⚠ 3 sources changed since last verification              │
│ ⚠ Capital Gains rule history updated                     │
│                                                          │
│ Knowledge health                                         │
│ Verified claims            814                           │
│ Needs review                27                            │
│ Conflicted                  4                             │
│                                                          │
│ Training                                               │
│ Weakest topics:                                          │
│  164(6) █████░ 52%                                       │
│  IFA     ██████ 61%                                      │
│  RDTOH   ████████ 82%                                    │
│                                                          │
│ Recent cases                                             │
│ [2-shareholder buy-sell]                                 │
│ [OpCo/HoldCo estate liquidity]                           │
└──────────────────────────────────────────────────────────┘
```

### Knowledge Explorer

```text
Search:
[ capital dividend account life insurance death ]

Filters:
Jurisdiction [Canada]
As of         [2026-11-12]
Authority     [Statute] [CRA] [FSRA]
Status        [Current]

Results:

Income Tax Act s.89(1)
A1 STATUTE
CURRENT

CRA Folio S3-F2-C1
B1 ADMIN INTERPRETATION
CURRENT

CRA IT-430R3
B1
ARCHIVED ⚠
```

При открытии source:

```text
LEFT
source document

CENTER
actual paragraph

RIGHT
Claims using this source

✓ CDA life insurance component
✓ T2054 filing
⚠ claim needs re-verification
```

### Case Workbench

```text
CASE: BuilderCo Inc.

Entities
─────────────────
John — 60% voting shareholder
Mark — 40%
BuilderCo — Ontario CCPC
HoldCo — none

Known facts
─────────────────
Annual FCF: $450k
Cash: $780k
Debt: $1.2m
USA: Yes
Insurance: none

Unknown critical facts
─────────────────
[!] Share valuation
[!] Redemption terms
[!] Spousal ownership
[!] Corporate tax attributes
[!] Existing shareholder disability clause

Issues detected
─────────────────
1. Buy-sell funding
2. Key-person exposure
3. Estate liquidity
4. QSBC / excess cash review

Possible paths
─────────────────
A Corporate redemption
B Cross-purchase
C Term-funded temporary solution
D No insurance / cash reserve

[Compare]
```

### Multi-scenario compare

```text
                    A                B               C
                    Corp redemption  Cross purchase  No insurance

Need addressed       ✓                ✓               Partial
Liquidity at death   High             High            Depends
Tax review            Required         Required        Required
Cash requirement      Premium          Premium         Reserve
Complexity             Medium           High            Low
Key unknowns           CDA/ACB          personal cash   liquidity
Carrier illustration  Needed           Needed          No
CPA review             Required         Required        Suggested
```

Никакой колонки:

```text
Best option: A
```

пока facts/review не завершены.

### Simulator

Синтетический client profile:

```yaml
client:
  name: "Daniel Mercer"
  age: 49
  business:
    type: CCPC
    industry: HVAC
    revenue: 4800000
    shareholders:
      - Daniel: 50
      - Michael: 50

hidden_facts:
  shareholder_agreement:
    exists: true
    last_updated: 2013
    death_clause: "fixed valuation $1,000,000"

  debt:
    operating_line: 1400000

  health:
    Daniel:
      smoker: false
      medical_issue: "undiagnosed elevated liver enzymes"

  estate:
    Daniel_spouse:
      involved_in_business: false
```

AI раскрывает facts только когда ты задаешь правильный вопрос.

### Scoring rubric

```text
Needs identification           /20
Suitability                    /20
Tax/legal accuracy             /15
Alternative consideration      /15
Ethical selling                /10
Disclosure                     /10
Communication                  /10
──────────────────────────────────
TOTAL                         /100
```

FSRA supervisory material делает особенно полезным scoring по needs analysis, advisor disclosure и illustrations — это именно зоны, где регулятор обнаружил массовые deficiencies. citeturn164073search8

### Error taxonomy

```text
FACT_MISSED
FACT_ASSUMED
TAX_RULE_OUTDATED
LAW_ADMIN_CONFUSION
WRONG_JURISDICTION
PRODUCT_BEFORE_NEED
NO_ALTERNATIVE
UNSUPPORTED_TAX_CLAIM
GUARANTEED_NON_GUARANTEED_CONFUSION
ILLUSTRATION_AS_PREDICTION
CPA_ESCALATION_MISSED
LAWYER_ESCALATION_MISSED
UNDERWRITING_RISK_MISSED
LIQUIDITY_RISK_MISSED
CLIENT_COMPREHENSION_FAILURE
```

### Knowledge-gap tracker

Не просто:

```text
Score: 74%
```

а:

```text
Concept                 Attempts   Accuracy   Last error
CDA                       19         95%       21d
Policy loan               8          62%       1d
164(6)                     4          25%       today
Corporate redemption       6          50%       3d
```

Дальше spaced repetition:

```text
Weak claim
↓
Mini drill
↓
Full synthetic case
↓
Delayed retest
```

## Software architecture, data model и engineering spec

### Архитектурное решение

Для твоего use case **Next.js + Supabase/Postgres + pgvector — правильнее, чем отдельная local vector DB + graph DB + agent orchestration platform**.

Причины:

- один developer;
- private use;
- relational domain очень важен;
- SQL auditability важнее «AI-native» красоты;
- vector и full-text search уже помещаются в Postgres;
- позже можно безопасно отделить public surface через RLS и отдельную database/project.

Supabase поддерживает Postgres Row Level Security и pgvector; RAG permissions можно строить непосредственно поверх RLS. citeturn886674search6turn886674search15

Next.js App Router подходит для modular-monolith deployment: Server Components для read-heavy UI, Route Handlers/API для ingestion/model endpoints, Server Actions для controlled mutations. citeturn886674search0turn886674search1turn886674search5

### Что не надо делать

На MVP не нужны:

```text
❌ microservices
❌ Kafka
❌ Neo4j
❌ Pinecone
❌ 10 AI agents
❌ agent swarm
❌ Kubernetes
❌ event sourcing
❌ autonomous legal agent
❌ real client CRM
```

### Modular monolith

```mermaid
flowchart TB
    UI[Next.js App Router]

    UI --> CASE[Case Module]
    UI --> KB[Knowledge Module]
    UI --> SIM[Simulator Module]
    UI --> TAX[Calculation Module]

    CASE --> DOMAIN[Domain Services]
    KB --> RAG[RAG / Evidence Engine]
    SIM --> AI[AI Model Router]

    RAG --> DB[(Postgres)]
    RAG --> VEC[(pgvector)]
    TAX --> RULES[Versioned Rule Engine]

    AI --> FABLE[Claude Fable 5.2]
    AI --> ALT[Future model]

    INGEST[Source Ingestion Worker] --> DB
    MON[Regulatory Monitor] --> INGEST
```

### Private/public trust boundary

Это **должны быть два deployment boundaries**, даже если codebase общий.

```mermaid
flowchart LR
    CODE[Shared Codebase]

    CODE --> PRIVATE[Private App]
    CODE --> PUBLIC[Public Checker]

    PRIVATE --> PDB[(Private DB)]
    PUBLIC --> PUBDB[(Public Knowledge DB)]

    PDB --> MGA[Licensed MGA docs]
    PDB --> NOTES[Private notes]
    PDB --> CASES[Synthetic/private cases]

    PUBDB --> LAW[Public statutes]
    PUBDB --> CRA[Public CRA]
    PUBDB --> EDUCATION[Approved content]

    PDB -. NO DIRECT QUERY .-> PUBLIC
```

**Никогда не делать public route + RLS поверх той же corpus table с private MGA documents**, если можно физически разделить deployment/database.

Это потенциально спасет тебя от будущего случайного disclosure proprietary MGA material.

### ERD

```mermaid
erDiagram
    SOURCE_DOCUMENT ||--o{ SOURCE_VERSION : has
    SOURCE_VERSION ||--o{ SOURCE_CHUNK : contains

    SOURCE_CHUNK ||--o{ EVIDENCE_LINK : supports
    CLAIM ||--o{ EVIDENCE_LINK : uses

    CASE ||--o{ CASE_FACT : contains
    CASE ||--o{ CASE_ENTITY : contains
    CASE ||--o{ CASE_ISSUE : detects
    CASE ||--o{ CASE_SCENARIO : compares

    CASE_SCENARIO ||--o{ CLAIM : uses
    CASE_SCENARIO ||--o{ CALCULATION_RUN : computes

    RULE_VERSION ||--o{ CALCULATION_RUN : governs

    SIMULATION_TEMPLATE ||--o{ SIMULATION_SESSION : creates
    SIMULATION_SESSION ||--o{ SIMULATION_EVENT : records
    SIMULATION_SESSION ||--o{ LEARNING_ERROR : produces

    CONCEPT ||--o{ KNOWLEDGE_GAP : tracks
```

### Key tables

```text
sources
source_versions
source_chunks
embeddings

claims
claim_evidence
claim_reviews

concepts
concept_relations

cases
case_entities
case_facts
case_issues
case_assumptions
case_scenarios

calculation_rules
calculation_rule_versions
calculation_runs

scenario_templates
scenario_branches
simulation_sessions
simulation_events
simulation_scores

knowledge_gaps
learning_events

audit_log
regulatory_changes
review_queue
```

### API surface

```text
POST /api/search
POST /api/answer

POST /api/cases
GET  /api/cases/:id
POST /api/cases/:id/facts
POST /api/cases/:id/analyze

POST /api/scenarios/:id/compare

POST /api/calculations/:calculatorId

POST /api/simulator/session
POST /api/simulator/:id/message
POST /api/simulator/:id/grade

POST /api/sources/ingest
POST /api/sources/:id/revalidate

GET  /api/claims/:id
POST /api/claims/:id/review

GET /api/regulatory-changes
```

### Scenario YAML

```yaml
id: buy-sell-corporate-redemption-v1

title: Corporate Redemption Buy-Sell

jurisdiction:
  - CA
  - ON

trigger:
  - multiple_shareholders
  - death_buyout_obligation

required_facts:
  - shareholder_percentages
  - share_classes
  - fair_market_value
  - shareholder_agreement
  - corporation_solvency
  - existing_insurance
  - shareholder_tax_basis
  - corporate_cda
  - corporate_debt

issues:
  - buyout_liquidity
  - corporate_redemption_legality
  - tax_at_death
  - cda_effect
  - estate_tax

alternatives:
  - cross_purchase
  - corporate_redemption
  - hybrid
  - installment_buyout
  - no_insurance_reserve

escalation:
  lawyer:
    required_when:
      - agreement_missing
      - agreement_outdated
      - multiple_share_classes

  cpa:
    required_when:
      - tax_comparison_requested
      - cda_projection_requested
      - postmortem_strategy_requested

prohibited_claims:
  - "insurance proceeds automatically equal CDA credit"
  - "corporate redemption is always tax-free"
  - "whole life is always superior"

sources:
  - ita-89-1
  - obca-32
```

### Calculation engine modules

```text
tax/
├── federal-sbd.ts
├── ontario-sbd.ts
├── aaII.ts
├── cda.ts
├── policy-acb.ts
├── partial-surrender.ts
├── shareholder-loan.ts
├── capital-gains.ts
├── lcge.ts
└── estate-164-6.ts
```

Некоторые modules сначала должны быть `educational estimation only`, потому что реальные policy ACB/NCPI values могут зависеть от carrier-calculated data. Самостоятельно имитировать actuarial policy accounting там, где carrier предоставляет authoritative value, плохая идея. ITA и Regulations показывают, насколько сложна NCPI/ACB mechanics. citeturn316324search5turn285343search0

### Testing strategy

**Unit tests**

```text
pure tax arithmetic
date-effective rule selection
CDA formula components
federal/ON SBD divergence
```

**Property-based tests**

```text
federal business limit never < 0
effective date always picks exactly one active rule
money values never NaN
scenario comparison never mutates source facts
```

**Golden cases**

```text
30 hand-reviewed CPA/MGA scenarios
expected:
- identified issues
- required facts
- escalation
- tax outputs
```

**RAG evals**

```text
citation correctness
citation completeness
retrieval recall
source authority
obsolete-law rejection
abstention accuracy
```

### Observability

Каждый AI response логировать как:

```json
{
  "model": "claude-fable-5-2",
  "prompt_version": "case-analysis-v7",
  "retrieved_source_ids": [],
  "claim_ids": [],
  "latency_ms": 4132,
  "input_tokens": 18214,
  "output_tokens": 2841,
  "citation_validation": 0.97
}
```

Не логировать future medical/client PII в observability vendor.

### Backup

Для private MVP:

```text
Postgres PITR / provider backup
+
nightly encrypted logical dump
+
weekly restore test
```

**Restore test важнее backup checkbox.**

### Cost envelope

Для одного private user архитектура должна укладываться в:

```text
Hosting/db             low tens CAD/month
Embeddings             low
AI reasoning           dominant variable cost
Storage                negligible initially
Monitoring             free/low tier
```

Fable 5.2 стоит официально $8 USD / 1M input tokens и $40 / 1M output; поэтому постоянная передача огромных 1M-token contexts — бессмысленно дорогой анти-pattern. RAG должен приносить модели только evidence pack, нужный для ответа. citeturn564950search3

## Compliance, privacy и будущий public checker

### Licensing scope

Ontario требует life agent licence для деятельности, подпадающей под solicitation/negotiation of insurance; Insurance Act также запрещает платить compensation unlicensed person за placing/negotiating insurance. FSRA отдельно выявляет и преследует `fronting`, когда unlicensed person фактически проводит sale, а licensed agent лишь подписывает документы. citeturn134383search0turn134383search10

Поэтому future AI checker должен иметь четкую boundary:

```text
Educational:
✓ identify common risks
✓ explain concepts
✓ describe typical alternatives
✓ link to law
✓ show questions to ask CPA/advisor

Not public automated advice:
✗ "You should buy Whole Life"
✗ insurance amount recommendation
✗ specific carrier recommendation
✗ expected premium
✗ personalized tax conclusion
✗ underwriting conclusion
```

### Title protection

В Ontario `Financial Advisor`, `Financial Planner` и confusingly similar titles требуют approved credential. Transition для Financial Advisor закончился 28 марта 2024, для Financial Planner — 28 марта 2026. CLU входит в FSRA-approved credentials для Financial Planner title. citeturn571271search0turn571271search1

Для private system это означает добавить compliance field:

```ts
advisor.permittedTitles[]
```

и не позволять генератору публичного контента самовольно писать `Financial Advisor`.

### Disclosure

Ontario regulation требует life agent письменно раскрывать insurers represented и conflicts/potential conflicts associated with transaction or recommendation. FSRA также ожидает advisor disclosure с licensing jurisdiction, compensation structure и distribution channels. citeturn571271search3turn571271search9

Следовательно, future public checker должен знать:

```text
Who is providing the information?
What licence?
Which carriers represented?
How compensated?
Is result educational or recommendation?
```

### Insurance illustrations

Система **не должна сама генерировать projected policy values**.

CLHIA G6 требует ясного разделения guaranteed/non-guaranteed values и говорит, что illustrations generally are not intended as predictions; supplementary illustrations также должны сохранять underlying assumptions и не вводить клиента в заблуждение. citeturn967878search27turn967878search28

Правильная future integration:

```text
Carrier-approved illustration
        ↓
manual/API import
        ↓
parse structured values
        ↓
attach source artifact
        ↓
scenario comparison
```

Не:

```text
AI guesses WL dividend scale
```

### Privacy

На ноябрь 2026 действующим federal private-sector privacy law остается PIPEDA; Justice Laws показывает закон current through October 2026. Новый Bill C-36 / PPCDA предложен, но это отдельный pending legislative track, поэтому rule engine должен хранить его как `PROPOSED`, а не current law. citeturn698054search0turn698054search2

PIPEDA не запрещает cross-border processing; OPC требует accountability и comparable protection through contractual or other means. OPC в 2026 также выпустил guidance по assessment third-party providers, включая необходимость понимать jurisdictions и subprocessors. citeturn571271search7turn571271search8

Для MVP самый простой policy:

```text
REAL CLIENT PERSONAL DATA = NOT ALLOWED
MEDICAL DATA = NOT ALLOWED
T2/T1 uploads = NOT ALLOWED

Synthetic facts only
Public legal documents only
Your own educational notes only
```

Это практически обнуляет privacy risk на первом этапе.

### CASL

Для future public marketing CEM нужны consent, sender identification и unsubscribe mechanism. CASL признает как express, так и определенные виды implied consent; sender несет burden доказательства consent. citeturn571271search5turn571271search6

Public checker:

```text
[ ] Email me my educational report
[ ] I agree to receive follow-up educational/marketing emails
```

должен хранить каждое согласие отдельно.

### Public checker — первые use cases

Я бы выпускал только четыре:

```text
Business Partner Death Risk Check
Key Person Dependency Check
Corporate Surplus Readiness Check
Estate Liquidity Readiness Check
```

Результат:

```text
Your answers suggest these issues may deserve review:

1. Buy-sell funding
2. Share valuation
3. Key-person dependency

Possible approaches commonly considered:
- retained cash
- term life insurance
- permanent life insurance
- installment purchase

Questions to discuss with:
- corporate lawyer
- CPA
- licensed insurance agent

View sources →
```

Пользователь должен получить настоящую пользу **даже если никогда не позвонит тебе**.

Это важно и этически, и коммерчески: ты выигрываешь не тем, что скрываешь ответ, а тем, что показываешь сложность исполнения.

## PRD, risk register и план реализации

### MVP приоритеты

#### MUST

| Feature | Acceptance criteria |
|---|---|
| Source registry | document has publisher/status/effective date/hash |
| Knowledge search | lexical + semantic + authority/date filters |
| Source viewer | pinpoint citations visible |
| Claim registry | every legal/tax claim has evidence/status |
| Case Workbench | facts/issues/unknowns/alternatives |
| Scenario library | минимум 30 templates |
| Deterministic calculators | минимум federal SBD + Ontario SBD + simple CDA |
| Simulator | progressive facts + grading |
| Knowledge-gap tracker | errors aggregated by concept |
| Regulatory change queue | source version diff visible |
| Fable abstraction | model can be replaced without domain rewrite |
| Privacy boundary | no real client PII accepted |

#### SHOULD

| Feature |
|---|
| multi-scenario compare |
| case memo export |
| spaced repetition |
| contradiction detection |
| source change diff |
| claim review queue |
| carrier illustration import |
| MGA content permission labels |

#### COULD

| Feature |
|---|
| voice roleplay |
| automatic CE study plans |
| graph visualization |
| CPA guest-review mode |
| HUB intake export |
| public checker |
| bilingual English/Russian explanations |

### Risk register

| Risk | Probability | Severity | Mitigation |
|---|---:|---:|---|
| Outdated tax law | High | Critical | effective dates + update monitor |
| AI invents legal proposition | High | Critical | claim/evidence contract + abstention |
| Wrong tax arithmetic | Medium | Critical | deterministic engine |
| CRA interpretation treated as statute | High | High | authority taxonomy |
| Carrier illustration altered | Medium | Critical | read-only import |
| Private MGA docs leak publicly | Low | Critical | separate DB/deployment |
| Future real PII reaches Fable | Medium | Critical | data classifier + model policy |
| Misleading public checker | Medium | Critical | rule-based outputs + compliance approval |
| Product recommendation before needs | Medium | High | workflow gating |
| Insurance solution crowds out alternatives | High | High | mandatory NO INSURANCE alternative |
| Wrong jurisdiction | Medium | High | jurisdiction required field |
| Proposal mistaken for enacted law | High | High | law-status field |
| Model cites correct source for wrong proposition | Medium | High | claim verifier |
| Citation URL changes | Medium | Medium | source snapshots/hash/pinpoints |
| Copyright breach ingesting carrier/MGA manuals | Medium | High | per-source permissions |
| Overengineering delays learning | High | High | modular monolith/MVP cap |
| AI makes you intellectually lazy | High | High | simulator forces answer-before-hint |
| Data vendor lock-in | Medium | Medium | Postgres + portable schemas |
| LLM vendor lock-in | Medium | Medium | model interface |
| Tax engine becomes pseudo-CPA | Medium | High | educational flag/escalation |
| Public lead magnet becomes solicitation | Medium | High | MGA/legal review before release |

### Две недели

Цель: **личный intelligent textbook + simulator skeleton**.

Deliverables:

```text
Next.js project
Supabase schema
source ingestion
hybrid search
source viewer
claim/evidence model
first 50 authoritative sources
10 case templates
basic simulator
```

Definition of Done:

```text
Ask:
"Does Ontario SBD disappear when AAII exceeds $150k?"

System:
- finds federal rule
- finds Ontario exception
- distinguishes both
- cites them
- gives correct as-of date
- refuses old 26.5% simplification
```

### Шесть недель

Цель: **Case Workbench становится реально полезнее обычного LLM chat**.

Add:

```text
30+ case templates
case issue detection
multi-scenario comparison
five deterministic calculators
knowledge gaps
spaced repetition
regulatory diff
golden-case eval suite
```

DoD:

```text
A 2-shareholder synthetic case
can move through:
facts → issues → alternatives → calculations
→ sources → escalation → memo
without hallucinated unsupported tax propositions.
```

### Двенадцать недель

Цель: **professional operating system**.

Add:

```text
100+ scenarios
carrier concept library
illustration import
underwriting education module
advanced post-mortem scenarios
MGA intake pack
CPA review export
full eval dashboard
public-knowledge export boundary
```

На этом этапе только после compliance review проектируется public checker.

### Вопросы для HUB / Financial Horizons / MGA

Когда получишь контракт, системе нужны ответы не только про commission:

```text
May I locally store advisor technical manuals?
Which documents are licensed/confidential?
May AI process those documents?
Can documents be sent to third-party LLM vendors?
Required data residency?
Approved CRM/cloud vendors?
Client record retention expectations?
Required needs-analysis form?
Required advisor disclosure?
Required reason-why documentation?
Approved illustration tools?
Can supplementary client illustrations be generated?
Who approves public advertising?
What is the workflow into Advanced Planning?
What client data may be sent before signed consent?
What documentation must remain in carrier/MGA systems?
```

У HUB официально существует ACES support для complex cases и Insurance Planning Specialists, включая case partnership on 80/20 commission split, где advisor retains 80%; Financial Horizons также публично описывает dedicated Advanced Markets specialists. Это означает, что будущая integration layer должна быть generic `AdvancedPlanningProvider`, а не hard-coded `HUBService`. citeturn111778search0turn111778search3

### Вопросы CPA / tax lawyer

```text
Which calculations are safe to automate as educational estimates?
Which require T2 data?
Which tax attributes are routinely unavailable to advisor?
How should we model ERDTOH/NERDTOH?
What cases require valuation?
What conditions make QSBC purification material?
How should we flag s.84.1?
How should we explain 164(6) vs pipeline without advising?
How should AMT be represented?
Which Budget proposals should never appear in "current law"?
```

### Вопросы FSRA / compliance

```text
Where does a public interactive educational checker cross into solicitation/advice?
Can educational outputs use "potential strategy" wording?
What records should be retained from an AI-assisted needs analysis?
What disclosures are expected if AI materially assists analysis?
Can synthetic simulator material count toward CE? (do not assume)
What controls would MGA expect around proprietary documents?
```

## Итоговая product direction и библиография

### Самый маленький MVP, который действительно стоит строить

Я бы **не начинал с Case Workbench**.

Сначала:

```text
SOURCE
  ↓
CLAIM
  ↓
EVIDENCE
  ↓
LAW-AS-OF
  ↓
SEARCH
```

Потому что если эта часть плохая, всё остальное — красивый UI поверх hallucinations.

После этого:

```text
CASE
  ↓
FACT
  ↓
ISSUE
  ↓
ALTERNATIVE
  ↓
CALCULATION
  ↓
ESCALATION
```

И только третьим слоем:

```text
SIMULATOR
```

### Самые важные скрытые выводы

Первый — **ценность проекта не в AI**. Самый ценный asset — curated, versioned, professionally reviewed knowledge graph из claims и evidence.

Второй — приложение со временем сможет показывать не просто «что верно», а **что изменилось**. Для tax/estate practice это зачастую ценнее самого ответа.

Третий — `law-as-of` должен быть first-class concept, а не metadata footnote. Capital-gains saga 2024–26 показывает, насколько легко хороший LLM уверенно цитирует уже отменённое proposal. citeturn972651search1turn972651search3

Четвертый — **NO INSURANCE должен быть полноценным strategy object**, иначе даже идеальная AI-система будет структурно мотивирована продавать insurance.

Пятый — система должна учить тебя задавать вопросы, а не только отвечать на них.

Шестой — реальный moat позже будет не база законов: они публичные. Moat — твоя accumulated library `case → facts → reasoning → expert corrections → outcome`.

Седьмой — deterministic tax engine важнее еще одного «умного агента».

Восьмой — самая опасная privacy проблема может появиться не в Supabase, а **в выбранной модели**. У Fable 5.2 retention policy делает модель частью compliance architecture. citeturn564950search7

Девятый — публичный lead magnet может быть намного сильнее обычного insurance calculator именно потому, что не говорит человеку «купи X», а показывает ему structure of the problem.

Десятый — когда появятся HUB/Financial Horizons materials, **не надо смешивать их с public corpus** даже если технически RLS это позволяет.

Одиннадцатый — automated policy-value projections лучше вообще не строить: carrier illustration остается authoritative artifact, а твоя система должна анализировать его, а не заменять. CLHIA illustration guidelines делают это особенно важным. citeturn967878search27

Двенадцатый — тебе не нужно становиться tax lawyer, чтобы быть очень сильным corporate insurance agent. Тебе нужно стать человеком, который **очень быстро понимает, когда именно нужен tax lawyer и почему**.

### Официальные источники для initial corpus

Ниже я бы сделал seed bibliography системы. Все источники должны храниться с `retrieved_at=2026-11-12` и отдельно проверяться на будущие изменения.

| Source | Status / date |
|---|---|
| [Income Tax Act — Justice Laws](https://laws-lois.justice.gc.ca/eng/acts/I-3.3/) | enacted federal law; consolidated 2026 |
| [ITA s.89 — Capital Dividend Account](https://laws-lois.justice.gc.ca/eng/acts/I-3.3/section-89.html) | current law; life-insurance CDA component citeturn164073search0 |
| [ITA s.148 — Life Insurance Policies](https://laws-lois.justice.gc.ca/eng/acts/I-3.3/section-148.html) | current law; policy disposition/ACB/partial surrender citeturn316324search5 |
| [Income Tax Regulations s.308 — NCPI](https://laws-lois.justice.gc.ca/eng/regulations/C.R.C.%2C_c._945/section-308.html) | current regulations citeturn285343search0 |
| [ITA s.84.1](https://laws-lois.justice.gc.ca/eng/acts/I-3.3/section-84.1.html) | current law; non-arm's-length share sales citeturn627860search6 |
| [CRA Capital Dividends Folio S3-F2-C1](https://www.canada.ca/en/revenue-agency/services/tax/technical-information/income-tax/income-tax-folios-index/series-3-property-investments-savings-plans/series-3-property-investments-savings-plan-folio-2-dividends/income-tax-folio-s3-f2-c1-capital-dividends.html) | CRA administrative guidance citeturn164073search3 |
| [CRA Shareholder Loans Folio S3-F1-C1](https://www.canada.ca/en/revenue-agency/services/tax/technical-information/income-tax-folios-index/series-3-property-investments-savings-plans/folio-1-shares-shareholders-security-transactions/income-tax-folio-s3-f1-c1-shareholder-loans-debts.html) | CRA interpretation citeturn627860search5 |
| [CRA Federal SBD / AAII](https://www.canada.ca/en/revenue-agency/services/forms-publications/publications/t4012/t2-corporation-income-tax-guide-chapter-4-page-4-t2-return.html) | current federal tax administration citeturn164073search5 |
| [CRA Ontario Small Business Deduction](https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/corporations/provincial-territorial-corporation-tax/ontario-provincial-corporation-tax/ontario-small-business-deduction.html) | 2.2% effective July 1 2026; no federal AAII grind citeturn626901search4 |
| [Ontario Business Corporations Act](https://www.ontario.ca/laws/statute/90b16) | current Ontario corporate law citeturn316324search1 |
| [Ontario Insurance Act](https://www.ontario.ca/laws/statute/90i08) | current Ontario insurance law citeturn316324search0 |
| [Ontario Regulation 347/04 — Agents](https://www.ontario.ca/laws/regulation/r04347) | licensing/E&O/CE/disclosure/conflicts citeturn496127search3turn571271search3 |
| [FSRA Working with a Life & Health Agent](https://www.fsrao.ca/consumers/life-and-health-insurance/working-life-health-insurance-agent-or-company) | needs analysis/suitability expectations citeturn571271search2 |
| [FSRA 2025–26 MGA Observations](https://www.fsrao.ca/industry/life-and-health-insurance/publications/insurer-mga-distribution-and-business-practices-observations-report) | 2026 supervision findings citeturn164073search8 |
| [FSRA Title Protection](https://www.fsrao.ca/industry/financial-planners-and-financial-advisors/approved-credentialing-bodies-and-credentials) | current approved credentials citeturn571271search1 |
| [PIPEDA — Justice Laws](https://www.laws-lois.justice.gc.ca/eng/acts/p-8.6/) | current federal private-sector privacy law as of 2026-10 citeturn698054search0 |
| [OPC Cross-border Processing](https://www.priv.gc.ca/en/privacy-topics/airports-and-borders/gl_dab_090127) | official privacy guidance citeturn571271search8 |
| [OPC Generative AI Principles](https://www.priv.gc.ca/en/privacy-topics/technology/artificial-intelligence/gd_principles_ai/) | AI/privacy guidance citeturn698054search6 |
| [CRTC CASL Implied Consent Guidance](https://crtc.gc.ca/eng/com500/guide.htm) | current CASL guidance citeturn571271search5 |
| [CLHIA Guideline G6 — Illustrations](https://www.clhia.ca/web/CLHIA_LP4W_LND_Webstation.nsf/page/7B785D7C7342484C8525784F0058BD17/%24file/G6.pdf) | industry illustration guideline citeturn967878search27 |
| [HUB Advanced Case & Estate Support](https://www.hubfinancial.com/en-CA/products/insurance-product/insurance-and-estate-planning-support/) | current MGA support model / IPS 80–20 citeturn111778search0 |
| [Canada Life IFA technical material](https://www.acp.canadalife.com/content/dam/advisors/documents/strategies/tepg/en_ca/articles/ifa/immediate-financing-arrangement-cl-en.pdf) | carrier advanced-markets material citeturn331533search7 |
| [Manulife Leveraged Life Insurance](https://www.manulife.ca/advisors/insurance/tax-retirement-and-estate-planning/technical-planning-support/leveraged-life-insurance-personal-ownership.html) | updated April 2026; collateral-loan mechanics/risks citeturn331533search1 |
| [Equitable 2026 Commission Schedule](https://advisor.equitable.ca/advisor/getattachment/ebef8f74-b88b-4be9-be59-a16af357a45c/1912_Schedule-A-commission-schedule.pdf) | carrier-specific example showing base vs EDO commission structure citeturn331533search9 |

**Архитектурный вывод:** строй не «чат с документами», а **versioned evidence system, поверх которой AI временно выступает reasoning layer**. Тогда Fable 5.2 можно заменить через год, HUB можно заменить на Financial Horizons, Next.js можно обновить — а накопленный профессиональный интеллект системы останется твоим.