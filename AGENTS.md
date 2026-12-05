# Working agreements for Brokermogger

Brokermogger is an open source privacy request desk: people prepare, approve,
send and track privacy requests against data brokers. It is free, self hostable
and must never behave like a black box.

Run `npm run verify` before finishing a change. Setup, CI and the pull request
process are in [`CONTRIBUTING.md`](CONTRIBUTING.md). ESLint and the tests in
`tests/unit/architecture` enforce the mechanical architecture boundaries, so
this file only records what code cannot decide.

## Product judgment

- **No billing.** No subscription, payment, pricing, checkout or paywall. Limits
  are operational fair use only and are always explained in the UI.
- **No guarantees.** Never promise removal, and never claim a legal right that a
  jurisdiction does not clearly provide. Uncertain legal logic is flagged for
  legal review and carries its source, confidence and review date.
- **Nothing leaves the instance without explicit approval.** Broker contact
  needs an approved snapshot, a valid consent record, a sendable broker and
  external sending enabled.
- **Collect the minimum.** No date of birth, government ID, biometrics,
  financial data or children's data by default. Every collected field explains
  in the UI why it is needed.
- **No scraping, CAPTCHA bypass, login bypass or terms violations.** When
  automation is unsafe, create a manual task instead.

## Agent disclosure

An agent-authored pull request must name the exact model slug (or `unknown`
with a reason), the agent or harness and its version when known, and the files
or areas changed. Undisclosed agent PRs are closed. The full rule is in
[`CONTRIBUTING.md`](CONTRIBUTING.md).
