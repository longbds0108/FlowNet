/**
 * Copy and link configuration for the landing page. Every statement about
 * FlowNet here must stay consistent with FlowNet_2.0_MVP.md and with what is
 * actually deployed. Update `deployment` when the Testnet contract goes live.
 */

import testnet from '../../../../config/testnet.json'
import { withBase } from '../lib/base'

const githubUrl = import.meta.env.VITE_GITHUB_URL?.trim() || 'https://github.com/longbds0108/FlowNet'
const cid = testnet.flownet_contract_id

export const deployment = {
  /** Values come from config/testnet.json, the same file the app and scripts read. */
  contractDeployed: Boolean(cid),
  stage: cid ? 'Live on Testnet' : 'In development',
  network: 'Stellar Testnet',
  contractShort: cid ? `${cid.slice(0, 6)}…${cid.slice(-4)}` : '',
  statusLabel: cid
    ? `Contract ${cid.slice(0, 6)}…${cid.slice(-4)} on Testnet. Every run publishes an evidence bundle checked by the independent verifier. ${testnet.asset.code} is a simulated test asset with no value`
    : 'Testnet deployment pending',
} as const

export const links = {
  /** The Testnet app lives on the same site under /overview. */
  app: withBase('/overview'),
  simulatorApp: withBase('/simulator'),
  appIsLive: true,
  verify: withBase('/verify'),
  github: githubUrl || null,
  simulator: '#simulator',
  howItWorks: '#how-it-works',
  benchmark: '#benchmark',
  benchmarkCsv: withBase('/data/comparison.csv'),
  sampleDataset: withBase('/data/demo.json'),
  stellar: 'https://stellar.org',
  stellarDocs: 'https://developers.stellar.org/docs',
  stellarNetworks: 'https://developers.stellar.org/docs/networks',
  testnetExplorer: 'https://stellar.expert/explorer/testnet',
  evidence: withBase('/evidence') as string | null,
} as const

export const navLinks = [
  { label: 'Product', href: '#product' },
  { label: 'How it works', href: '#how-it-works' },
  { label: 'Simulator', href: '#simulator' },
  { label: 'Benchmark', href: '#benchmark' },
  { label: 'Developers', href: '#developers' },
  { label: 'For judges', href: withBase('/judge') },
] as const

export const problems = [
  {
    n: '01',
    short: 'Capital',
    title: 'Locked working capital',
    body: 'Cash sits idle against receivables, even when the same businesses owe one another similar amounts.',
  },
  {
    n: '02',
    short: 'Delays',
    title: 'Delayed payments',
    body: 'Each business waits to be paid before it pays. In a loop, everyone waits on everyone and nothing moves.',
  },
  {
    n: '03',
    short: 'Ledgers',
    title: 'Manual reconciliation',
    body: 'Partial offsets get agreed over email, then matched by hand across separate ledgers that rarely agree.',
  },
] as const

export const steps = [
  {
    n: '01',
    title: 'Register invoices',
    body: 'Businesses submit and confirm their obligations.',
    detail: 'The creditor creates each invoice; only the debtor can confirm it. Both see the same document hash.',
  },
  {
    n: '02',
    title: 'Fund the vault',
    body: 'Participants deposit the liquidity they are willing to use.',
    detail: 'Deposits stay in the depositor’s name. Available and locked balances are shown separately.',
  },
  {
    n: '03',
    title: 'Calculate a settlement',
    body: 'FlowNet calculates a feasible settlement plan based on confirmed invoices and available funds.',
    detail: 'The solver maximises value cleared, then minimises money moved. Leftovers are listed with reasons.',
  },
  {
    n: '04',
    title: 'Review and approve',
    body: 'Every participant reviews and approves the exact settlement plan.',
    detail: 'Approval binds one plan hash. A change to any line or deadline creates a new hash.',
  },
  {
    n: '05',
    title: 'Settle on Stellar',
    body: 'The smart contract executes the approved settlement for the group.',
    detail: 'One call updates every invoice and makes every payout, or reverts all of it.',
  },
  {
    n: '06',
    title: 'Verify the result',
    body: 'Participants can inspect the settlement receipt and remaining obligations.',
    detail: 'An independent verifier recomputes totals from raw inputs instead of trusting the solver.',
  },
] as const

export const stellarPoints = [
  {
    title: 'Atomic settlement',
    body: 'Invoice updates and token transfers succeed together or revert together, per group.',
  },
  {
    title: 'Explicit authorization',
    body: 'Each wallet signs for its own plan hash and its own debit. No standing allowance for the solver.',
  },
  {
    title: 'On-chain settlement records',
    body: 'Plans, approvals and receipts are stored by the contract and emitted as events.',
  },
  {
    title: 'Independent verification',
    body: 'Anyone can recompute a settlement from public inputs and compare it to RPC data.',
  },
] as const

export const faqs = [
  {
    q: 'What is FlowNet?',
    a: 'FlowNet is a multilateral settlement tool designed for Stellar Testnet. Businesses that owe one another register confirmed invoices, fund a shared vault with whatever liquidity they choose, and approve one settlement plan that reduces as many obligations as possible. It runs on Stellar Testnet today: one Soroban contract holds invoices, the vault, plans and receipts, and the web app lets each wallet create, approve and settle. Testnet runs use FUSD, a simulated test asset, because Circle’s Testnet USDC could not be obtained automatically. This is a testnet prototype and has not been audited.',
  },
  {
    q: 'How does multilateral settlement work?',
    a: 'When obligations form a loop — A owes B, B owes C, C owes A — part of each invoice can be cancelled against the others without money moving. FlowNet’s solver finds the largest total reduction the deposited funds allow, then the smallest amount that has to change hands. In the sample scenario, 1,000 FUSD from Company A clears 23,000 of 25,000 FUSD in invoices.',
  },
  {
    q: 'What happens if a participant has insufficient funds?',
    a: 'The plan shrinks to what can be funded instead of failing. With no deposits at all, the sample still clears 21,000 FUSD by offsetting the loop. Insufficient funds is different from missing consent: if a participant does not approve, the invoices involving them are removed and the plan is recalculated. Silence never counts as approval.',
  },
  {
    q: 'Can businesses withdraw unused funds?',
    a: 'Yes, but only funds that are not locked. Available funds can be withdrawn to the owner’s wallet without the coordinator. Funds locked for a pending plan become available again when any member cancels it, or when anyone calls expire after its deadline — no FlowNet server is required. Withdrawal still depends on the network, the token and the owner’s trustline.',
  },
  {
    q: 'Does FlowNet require every participant to approve?',
    a: 'Yes. Every member of the group approves the same plan hash, including members whose net position is zero. Any change to the plan’s lines or deadline produces a new hash that needs fresh approvals. Once every approval is recorded, anyone can submit the settlement before it expires.',
  },
  {
    q: 'Is invoice information publicly visible?',
    a: 'Partly. Stellar Testnet is a public network: wallet addresses, amounts, timestamps and who owes whom are visible on-chain. Invoice documents stay off-chain; only a salted SHA-256 commitment is stored, so both parties can prove they hold the same file. A commitment does not hide the financial relationship itself. Use synthetic data, or data you are permitted to publish.',
  },
  {
    q: 'Why use Stellar for settlement?',
    a: 'A Soroban contract can update every invoice and make every payout in one atomic call, enforce each participant’s explicit authorization, and leave records that any party can check against the network. Stellar is a technology choice: FlowNet is not affiliated with, sponsored or endorsed by the Stellar Development Foundation.',
  },
  {
    q: 'How can I verify a settlement?',
    a: 'Every Testnet run produces an evidence bundle — inputs, plan, approvals, balances before and after, transactions, events and checksums. The independent verifier recomputes hashes, totals and optimality from the raw files and checks them against Stellar RPC rather than trusting the solver. Open the Verify page to check a plan hash, a transaction or a bundle in your browser, or run npm run verify -- <bundle-dir> from the repository.',
  },
  {
    q: 'Is FlowNet available on Mainnet?',
    a: 'No. FlowNet targets Stellar Testnet only, and Testnet uses no real money. Mainnet, fiat currency, multiple tokens per group, lending and payment guarantees are out of scope for this version. Roadmap: a Mainnet version would use a real stablecoin such as USDC or EURC, and would need an independent audit and business verification (KYB) for each participant.',
  },
] as const

export const footerColumns = [
  {
    title: 'Product',
    links: [
      { label: 'Overview', href: '#product' },
      { label: 'How it works', href: '#how-it-works' },
      { label: 'Simulator', href: '#simulator' },
      { label: 'Benchmark', href: '#benchmark' },
      { label: 'FAQ', href: '#faq' },
    ],
  },
  {
    title: 'Developers',
    links: [
      { label: 'Architecture', href: '#developers' },
      { label: 'Benchmark data (CSV)', href: links.benchmarkCsv },
      { label: 'Sample dataset (JSON)', href: links.sampleDataset },
      ...(links.github ? [{ label: 'GitHub', href: links.github }] : []),
    ],
  },
  {
    title: 'Network',
    links: [
      { label: 'Stellar', href: links.stellar },
      { label: 'Testnet', href: links.stellarNetworks },
      { label: 'Explorer', href: links.testnetExplorer },
    ],
  },
] as const
