-- Concepts: the things the advisor studies one at a time (the capital dividend account, the adjusted cost basis
-- of a policy), each with a page that gathers the claims filed under it. A claim can be filed under several
-- concepts and a concept holds many claims. The list is kept here, not in the app: a concept is added by a
-- migration, together with the concepts it stands next to.

create table public.concepts (
  -- Lowercase words joined by hyphens; the address of the concept's page.
  id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null unique check (btrim(name) <> ''),
  -- The letters the concept goes by (CDA), when it has them.
  abbreviation text check (abbreviation ~ '^[A-Z]{2,}$'),
  -- The topics of study it belongs to.
  topics text[] not null check (cardinality(topics) > 0 and topics <@ array
    ['buy-sell', 'key-person', 'corporate-surplus', 'estate-liquidity', 'general-tax', 'insurance-law', 'licensing-conduct', 'privacy-marketing']),
  -- What is filed under it, in words: what a claim has to be about to belong here. It names things and states
  -- no rule; the rules are in the claims.
  takes_in text not null check (btrim(takes_in) <> '')
);

-- Two concepts that are studied together. One row for a pair, whichever of the two is asked about.
create table public.concept_relations (
  concept_id text not null references public.concepts (id),
  related_id text not null references public.concepts (id),
  primary key (concept_id, related_id),
  check (concept_id < related_id)
);

-- A claim filed under a concept.
create table public.claim_concepts (
  claim_id bigint not null references public.claims (id) on delete cascade,
  concept_id text not null references public.concepts (id),
  -- The model that filed it. Null when the advisor did, by hand.
  filed_by text,
  filed_at timestamptz not null default now(),
  primary key (claim_id, concept_id)
);
-- A concept's page asks for its claims.
create index claim_concepts_concept on public.claim_concepts (concept_id);

-- The version of the instructions under which a model went through the claim to file it (src/lib/concepts.ts).
-- Null while no model has: the claim then waits to be filed, whatever the advisor has filed it under by hand.
alter table public.claims add column filed_under text;

alter table public.concepts enable row level security;
alter table public.concept_relations enable row level security;
alter table public.claim_concepts enable row level security;
create policy app_server_all on public.concepts for all to app_server using (true) with check (true);
create policy app_server_all on public.concept_relations for all to app_server using (true) with check (true);
create policy app_server_all on public.claim_concepts for all to app_server using (true) with check (true);

-- The app reads the list and files claims under it. It cannot change the list.
grant select on public.concepts to app_server;
grant select on public.concept_relations to app_server;
grant select, insert, delete on public.claim_concepts to app_server;
grant update (filed_under) on public.claims to app_server;

-- The list for the four first topics: buy-sell, key person, corporate surplus, estate liquidity.
insert into public.concepts (id, abbreviation, name, topics, takes_in) values
  ('cda', 'CDA', 'Capital dividend account', '{buy-sell,key-person,corporate-surplus,estate-liquidity}',
   'the capital dividend account of a private corporation: what is added to it and taken from it, life insurance proceeds in it, a capital dividend and the election to pay one, an election for more than the account holds'),
  ('policy-acb', 'ACB', 'Adjusted cost basis of a policy', '{buy-sell,key-person,corporate-surplus,estate-liquidity}',
   'the adjusted cost basis of an interest in a life insurance policy: what goes into it, what reduces it and where it is used. The cost base of shares and other property is a concept of its own'),
  ('ncpi', 'NCPI', 'Net cost of pure insurance', '{key-person,corporate-surplus}',
   'the net cost of pure insurance of a life insurance policy: how it is worked out and where it is used'),
  ('exempt-policy', null, 'Exempt policy', '{corporate-surplus}',
   'the exempt test for a life insurance policy, and what follows when a policy is not exempt or stops being exempt'),
  ('policy-disposition', null, 'Disposition of a policy', '{key-person,corporate-surplus,estate-liquidity}',
   'what counts as disposing of an interest in a life insurance policy, the proceeds of the disposition and the gain on it: a surrender, a withdrawal, a lapse, a maturity'),
  ('policy-transfer', null, 'Transfer of a policy', '{buy-sell,key-person,corporate-surplus,estate-liquidity}',
   'a change of the owner of a life insurance policy: between a corporation and its shareholder or employee, between corporations, to a spouse or a child, and how the transfer is taxed'),
  ('policy-loan', null, 'Policy loan', '{corporate-surplus}',
   'a loan the insurer makes to the owner under a life insurance policy: how it is taxed, its repayment and the interest on it'),
  ('policy-as-collateral', null, 'Borrowing against a policy', '{key-person,corporate-surplus}',
   'a loan from a lender with a life insurance policy assigned as collateral: leveraged life insurance, the immediate financing arrangement, the insured retirement plan, and what happens to the loan at death'),
  ('premium-deduction', null, 'Deduction of premiums', '{key-person,corporate-surplus}',
   'whether the premiums for life, disability or critical illness insurance can be deducted from income, including the deduction for a policy assigned as collateral for a loan'),
  ('interest-deduction', null, 'Deduction of interest', '{corporate-surplus}',
   'when interest on borrowed money can be deducted from income'),
  ('corporate-owned-insurance', null, 'Corporate-owned life insurance', '{buy-sell,key-person,corporate-surplus,estate-liquidity}',
   'a corporation as the owner, the payer or the beneficiary of a life insurance policy: which corporation should own it and who should be named beneficiary, a holding company and an operating company, how the policy and the proceeds show in the corporation''s accounts'),
  ('shared-ownership', null, 'Shared ownership of a policy', '{key-person,corporate-surplus}',
   'a life insurance policy whose rights and premiums are split between two parties, such as a corporation and a shareholder or an employee (split dollar)'),
  ('shareholder-benefit', null, 'Shareholder and employee benefits', '{key-person,corporate-surplus}',
   'a benefit a corporation confers on a shareholder or an employee, including by paying the premiums of a policy or holding a policy for them'),
  ('shareholder-loan', null, 'Shareholder loans', '{corporate-surplus}',
   'loans and debts between a corporation and its shareholders or people connected with them: when the amount is included in income, and the benefit of a low rate of interest'),
  ('aaii', 'AAII', 'Adjusted aggregate investment income', '{corporate-surplus}',
   'the passive investment income of a corporation and the corporations associated with it, as it is measured for the small business deduction: what counts and what does not'),
  ('sbd', 'SBD', 'Small business deduction', '{corporate-surplus}',
   'the small business deduction and the business limit: which income qualifies, how the limit is shared between associated corporations and how it is reduced, federally and in Ontario'),
  ('corporate-tax-rates', null, 'Corporate tax rates', '{corporate-surplus}',
   'the rates of federal and Ontario tax on the income of a corporation: the general rate, the rate on small business income, the rate on investment income'),
  ('rdtoh', 'RDTOH', 'Refundable dividend tax on hand', '{corporate-surplus}',
   'the refundable taxes a private corporation pays on investment income and on dividends it receives (Part IV tax), the eligible and non-eligible accounts they are kept in, and the dividend refund'),
  ('grip', 'GRIP', 'General rate income pool', '{corporate-surplus}',
   'the general rate income pool and the low rate income pool, the designation of a dividend as an eligible dividend, and a designation for more than the pool allows'),
  ('taxable-dividends', null, 'Taxable dividends', '{buy-sell,corporate-surplus}',
   'how a dividend from a Canadian corporation is taxed in the hands of an individual or a trust: eligible and other dividends, the gross-up and the dividend tax credit, stock dividends and dividends in kind'),
  ('intercorporate-dividends', null, 'Dividends between corporations', '{buy-sell,corporate-surplus}',
   'a dividend one corporation receives from another: the deduction for it, connected corporations, a holding company, and the anti-avoidance rule on such dividends and safe income'),
  ('puc', 'PUC', 'Paid-up capital', '{buy-sell,corporate-surplus,estate-liquidity}',
   'the paid-up capital and the stated capital of shares: how it is worked out, increased and reduced, and where it is used'),
  ('property-acb', 'ACB', 'Adjusted cost base of property', '{buy-sell,corporate-surplus,estate-liquidity}',
   'the adjusted cost base of shares and other capital property: what is added to it and deducted from it. The cost basis of a life insurance policy is a concept of its own'),
  ('capital-gains', null, 'Capital gains and losses', '{buy-sell,corporate-surplus,estate-liquidity}',
   'capital gains and capital losses: the part that is taxed, allowable capital losses and business investment losses, reserves, losses carried to other years, and proposals to change the part that is taxed'),
  ('lcge', 'LCGE', 'Lifetime capital gains exemption', '{buy-sell,estate-liquidity}',
   'the capital gains deduction on shares of a qualified small business corporation: the tests the shares have to meet, its limit, and keeping a corporation qualified'),
  ('amt', 'AMT', 'Alternative minimum tax', '{buy-sell,estate-liquidity}',
   'the alternative minimum tax on an individual or a trust'),
  ('share-redemption', null, 'Share redemption and deemed dividends', '{buy-sell,corporate-surplus,estate-liquidity}',
   'a corporation redeeming or buying back its own shares, reducing its capital or winding up: the dividend deemed to be paid, and what corporate law requires before the corporation may pay'),
  ('stop-loss', null, 'Stop-loss rules', '{buy-sell,estate-liquidity}',
   'the stop-loss rules for a loss on shares on which dividends were received, shares an estate holds included, and the older arrangements the rules leave alone (grandfathering)'),
  ('buy-sell-agreement', null, 'Buy-sell agreement', '{buy-sell}',
   'an agreement on what happens to an owner''s shares on death, disability, retirement or a falling-out: the ways the shares are bought (by the other owners, by the corporation, or a mix), who owns the insurance that pays for it, and what the agreement should say'),
  ('shareholder-agreement', null, 'Shareholder agreements and corporate law', '{buy-sell,estate-liquidity}',
   'what corporate law gives to and asks of shareholders and directors: a unanimous shareholder agreement, limits on transferring shares, when a corporation may pay a dividend, the rights of a shareholder who dissents or is treated unfairly'),
  ('share-valuation', null, 'Valuation of shares', '{buy-sell,estate-liquidity}',
   'the fair market value of the shares of a private corporation, at death and under an agreement, including how a life insurance policy the corporation holds counts toward it'),
  ('disability-buy-out', null, 'Disability buy-out', '{buy-sell}',
   'buying the shares of an owner who becomes disabled: how disability is defined, the waiting period, the insurance that pays for the purchase and how its benefit is paid and taxed'),
  ('key-person-insurance', null, 'Key person insurance', '{key-person}',
   'a corporation insuring the life or health of a person it depends on: what the cover is for, how much, who owns it and who receives the money'),
  ('living-benefits', null, 'Disability and critical illness insurance', '{buy-sell,key-person}',
   'disability and critical illness policies: how they define a claim, their features and riders, and how premiums and benefits are taxed'),
  ('deemed-disposition', null, 'Deemed disposition at death', '{buy-sell,estate-liquidity}',
   'the deemed disposition of capital property at death, and what follows for the deceased and for whoever receives the property'),
  ('spousal-rollover', null, 'Spousal rollover', '{buy-sell,estate-liquidity}',
   'the rollover of property to a spouse or common-law partner, or to a trust for them: the conditions, the choice not to use it, and what spoils a spousal trust'),
  ('trusts-and-estates', null, 'Taxation of trusts and estates', '{estate-liquidity}',
   'how a trust or an estate is taxed: the graduated rate estate, testamentary and other trusts, income paid or payable to a beneficiary, the 21-year rule, the trust''s return'),
  ('final-return', null, 'Final return of a deceased person', '{estate-liquidity}',
   'the tax returns filed for a person who has died: the final return and the optional returns, what goes on them, when they and the tax are due, paying the tax over time, the clearance certificate'),
  ('loss-carryback', null, 'Estate loss carryback', '{buy-sell,estate-liquidity}',
   'an estate''s capital loss carried back to the final return of the deceased, including with a redemption of shares after death'),
  ('pipeline', null, 'Post-mortem pipeline', '{estate-liquidity}',
   'post-mortem planning that takes the surplus of a corporation out as repayment of a debt or of capital (the pipeline), and the rules on surplus stripping that bear on it'),
  ('estate-freeze', null, 'Estate freeze', '{corporate-surplus,estate-liquidity}',
   'fixing the value of an owner''s shares and passing future growth to others: the exchange of shares, the transfer of property to a corporation, a family trust'),
  ('probate', null, 'Estate administration tax', '{estate-liquidity}',
   'Ontario''s estate administration tax (probate): what is counted in the value of the estate, the return, and what passes outside the estate'),
  ('beneficiary-designation', null, 'Beneficiary designation', '{buy-sell,key-person,estate-liquidity}',
   'naming, changing and revoking the beneficiary of a life insurance policy or of a plan: revocable and irrevocable beneficiaries, a trustee for the money, a designation in a will, a beneficiary who dies first, how the money is paid'),
  ('creditor-protection', null, 'Creditor protection', '{corporate-surplus,estate-liquidity}',
   'the protection of insurance money, of a policy and of a segregated fund contract from the creditors of the insured or of the owner, and where it ends'),
  ('insurable-interest', null, 'Insurable interest', '{buy-sell,key-person}',
   'who may insure whose life, and the consent of the person whose life is insured'),
  ('insurance-contract', null, 'The insurance contract', '{buy-sell,key-person,estate-liquidity}',
   'how a contract of life or of accident and sickness insurance is made, kept in force and ended: the application and disclosure, misrepresentation and the time after which a contract cannot be contested, premiums, grace, lapse and reinstatement, proof of claim and payment'),
  ('dependants-support', null, 'Dependants'' claims on an estate', '{estate-liquidity}',
   'a claim for support by the dependants of a person who has died, and what is counted as part of the estate for it, insurance and plans with a named beneficiary included'),
  ('wills-and-intestacy', null, 'Wills and intestacy', '{estate-liquidity}',
   'who inherits when there is no will, the share of a spouse, how a will is made and revoked, and how marriage and separation affect it'),
  ('family-property', null, 'Family property on death', '{estate-liquidity}',
   'the division of family property when a spouse dies or the spouses separate: equalization, the surviving spouse''s choice between the will and equalization, and what is left out of the property counted'),
  ('segregated-funds', null, 'Segregated funds', '{corporate-surplus,estate-liquidity}',
   'segregated fund contracts (individual variable insurance contracts): the guarantees, how their income is allocated and taxed, what has to be disclosed to a buyer, a corporation as owner'),
  ('annuities', null, 'Annuities', '{corporate-surplus,estate-liquidity}',
   'annuity contracts: prescribed and other annuities, how the payments are taxed, and the insured annuity, which pairs an annuity with a life insurance policy'),
  ('associated-corporations', null, 'Associated and related persons', '{buy-sell,corporate-surplus}',
   'when corporations are associated or connected, when persons are related, and when they deal at arm''s length'),
  ('registered-plans', null, 'Registered plans at death', '{estate-liquidity}',
   'an RRSP, a RRIF, a TFSA and other registered plans when the holder dies: what is included in income, a transfer to a spouse or a dependant, a named beneficiary or a successor holder'),
  ('estate-administration', null, 'Administration of an estate', '{estate-liquidity}',
   'the estate trustee (executor) and the legal representative of a person who has died: the appointment, the duties, paying the debts and handing out the property, and the representative''s own liability for the tax of the deceased'),
  ('charitable-gifts', null, 'Charitable gifts', '{corporate-surplus,estate-liquidity}',
   'a gift to a charity by a person, an estate or a corporation, a gift of a life insurance policy or of its proceeds included, and the credit or the deduction for it');

-- What is studied together. A pair is written once, in either order.
insert into public.concept_relations (concept_id, related_id)
select least(a, b), greatest(a, b) from (values
  ('cda', 'policy-acb'), ('cda', 'corporate-owned-insurance'), ('cda', 'share-redemption'), ('cda', 'stop-loss'), ('cda', 'taxable-dividends'), ('cda', 'capital-gains'),
  ('policy-acb', 'ncpi'), ('policy-acb', 'policy-disposition'), ('policy-acb', 'policy-transfer'), ('policy-acb', 'policy-loan'), ('policy-acb', 'exempt-policy'),
  ('ncpi', 'premium-deduction'), ('ncpi', 'policy-as-collateral'),
  ('exempt-policy', 'policy-disposition'),
  ('policy-disposition', 'policy-transfer'), ('policy-disposition', 'policy-loan'),
  ('policy-transfer', 'corporate-owned-insurance'), ('policy-transfer', 'shareholder-benefit'),
  ('policy-loan', 'policy-as-collateral'),
  ('policy-as-collateral', 'premium-deduction'), ('policy-as-collateral', 'interest-deduction'), ('policy-as-collateral', 'shareholder-benefit'),
  ('premium-deduction', 'key-person-insurance'), ('premium-deduction', 'living-benefits'),
  ('corporate-owned-insurance', 'key-person-insurance'), ('corporate-owned-insurance', 'shared-ownership'), ('corporate-owned-insurance', 'beneficiary-designation'),
  ('corporate-owned-insurance', 'shareholder-benefit'), ('corporate-owned-insurance', 'buy-sell-agreement'), ('corporate-owned-insurance', 'share-valuation'),
  ('corporate-owned-insurance', 'creditor-protection'), ('corporate-owned-insurance', 'annuities'),
  ('shared-ownership', 'shareholder-benefit'),
  ('shareholder-benefit', 'shareholder-loan'),
  ('aaii', 'sbd'), ('aaii', 'rdtoh'), ('aaii', 'associated-corporations'),
  ('sbd', 'corporate-tax-rates'), ('sbd', 'associated-corporations'), ('sbd', 'grip'),
  ('rdtoh', 'grip'), ('rdtoh', 'taxable-dividends'), ('rdtoh', 'intercorporate-dividends'), ('rdtoh', 'corporate-tax-rates'),
  ('grip', 'taxable-dividends'),
  ('taxable-dividends', 'intercorporate-dividends'), ('taxable-dividends', 'share-redemption'),
  ('intercorporate-dividends', 'associated-corporations'), ('intercorporate-dividends', 'stop-loss'),
  ('puc', 'share-redemption'), ('puc', 'property-acb'), ('puc', 'pipeline'),
  ('property-acb', 'capital-gains'), ('property-acb', 'deemed-disposition'), ('property-acb', 'pipeline'),
  ('capital-gains', 'lcge'), ('capital-gains', 'deemed-disposition'), ('capital-gains', 'loss-carryback'), ('capital-gains', 'amt'),
  ('lcge', 'amt'), ('lcge', 'buy-sell-agreement'), ('lcge', 'estate-freeze'),
  ('share-redemption', 'stop-loss'), ('share-redemption', 'buy-sell-agreement'), ('share-redemption', 'loss-carryback'), ('share-redemption', 'shareholder-agreement'),
  ('stop-loss', 'loss-carryback'), ('stop-loss', 'buy-sell-agreement'),
  ('buy-sell-agreement', 'shareholder-agreement'), ('buy-sell-agreement', 'share-valuation'), ('buy-sell-agreement', 'disability-buy-out'), ('buy-sell-agreement', 'insurable-interest'),
  ('disability-buy-out', 'living-benefits'),
  ('key-person-insurance', 'living-benefits'), ('key-person-insurance', 'insurable-interest'),
  ('deemed-disposition', 'spousal-rollover'), ('deemed-disposition', 'final-return'), ('deemed-disposition', 'loss-carryback'), ('deemed-disposition', 'pipeline'),
  ('deemed-disposition', 'share-valuation'), ('deemed-disposition', 'estate-freeze'),
  ('spousal-rollover', 'trusts-and-estates'), ('spousal-rollover', 'family-property'),
  ('trusts-and-estates', 'final-return'), ('trusts-and-estates', 'loss-carryback'), ('trusts-and-estates', 'estate-freeze'),
  ('loss-carryback', 'pipeline'),
  ('probate', 'wills-and-intestacy'), ('probate', 'beneficiary-designation'),
  ('beneficiary-designation', 'creditor-protection'), ('beneficiary-designation', 'insurance-contract'), ('beneficiary-designation', 'dependants-support'),
  ('beneficiary-designation', 'segregated-funds'),
  ('creditor-protection', 'segregated-funds'),
  ('insurable-interest', 'insurance-contract'),
  ('dependants-support', 'wills-and-intestacy'), ('dependants-support', 'family-property'),
  ('wills-and-intestacy', 'family-property'),
  ('segregated-funds', 'annuities'),
  ('registered-plans', 'beneficiary-designation'), ('registered-plans', 'spousal-rollover'), ('registered-plans', 'final-return'), ('registered-plans', 'probate'),
  ('estate-administration', 'probate'), ('estate-administration', 'final-return'), ('estate-administration', 'wills-and-intestacy'),
  ('estate-administration', 'trusts-and-estates'), ('estate-administration', 'dependants-support'),
  ('charitable-gifts', 'final-return'), ('charitable-gifts', 'corporate-owned-insurance'), ('charitable-gifts', 'beneficiary-designation')
) as pair (a, b);
