# Interface verification — 2026-12-01 (Monochrome Privacy Workspace redesign)

This delivery supersedes the blue/slate visual identity with a cohesive
monochromatic neutral design system (**Brokermogger Privacy Workspace**),
locally bundled offline SIL OFL 1.1 Geist Sans and Geist Mono variable fonts,
CSP-safe Light/Dark/System theme switching, redesigned public landing and
authentication flows, compact desktop shell geometry (preserving 44px mobile
and coarse-pointer targets), unified hairline metric strips, framed
high-trust request review and correspondence views, and a redesigned operator
console.

## Redesign verification results

- **Enforced Light & Dark production captures (48 routes × 5 widths: 320, 375, 768, 1024, 1440px):**
  `tests/helpers/interface-capture.ts` now enforces non-zero exit on any
  overflow, heading defect, unlabeled control, CSP violation, browser error, or
  axe WCAG 2/2.1/2.2 AA violation, and scans both `375px` and `1440px` per
  route in each theme:
  - Light mode (`review-fix`): **240 screenshots**, **96 enforced axe scans** —
    **0** overflows, **0** H1/label/CSP/browser errors, **0** axe violations.
  - Dark mode (`review-fix-dark --dark`): **240 screenshots**, **96 enforced
    axe scans** — **0** overflows, **0** H1/label/CSP/browser errors, **0** axe
    violations.
- **Keyboard and zoom approximation:** **101 / 101 checks passed** via
  `node --import tsx tests/helpers/interface-keyboard.ts review-fix` (navigation
  sheet, account and profile menus, tab keyboard movement, destructive dialog
  Cancel focus and restoration, keyboard-scrollable tables, 720px equivalence
  and 200% CSS magnification across all 48 routes). These remain automated
  Chromium checks rather than a manual screen-reader or cross-engine audit.
- **Production browser E2E (`npm run test:e2e`):** **21 / 21 Chromium journeys
  passed**, including `e2e/redesign-quality.spec.ts` verifying explicit theme
  overrides across reloads and OS changes, `<meta name="theme-color">` sync,
  cross-tab theme synchronization, JS-disabled omission of the inert theme
  button with CSS system-dark fallback, opaque `2px` offset `:focus-visible`
  outlines in both themes, and actual touch-emulated (`hasTouch: true`,
  `isMobile: true`) bounding boxes (`>= 44×44px`) at `320px` and `375px` with
  zero horizontal overflow.
- **Iterative visual refinement (3 passes):**
  - Pass 1 surfaced a 14px horizontal overflow at 320px/200% zoom in
    `PublicHeader`, missing middle vertical dividers on 4-column metric strips
    where `odd:border-r` conflicted with `xl:divide-x`, a truncated divider on
    the Request Review legal-basis disclosure, and unframed workspace forms.
  - Pass 2 resolved the 320px header overflow, unified all multi-column divided
    grids to `gap-px bg-border` hairlines, fixed the full-width disclosure
    divider, framed remaining workspace forms and harmonized `md:h-9` native
    selects, and verified 0 overflows / 101 keyboard passes / 0 dark-mode axe
    violations.
  - Pass 3 added global monochrome `accent-color: var(--primary)` for native
    checkboxes and radios, stacked narrow 320px Hero preview rows cleanly,
    framed Request Detail and Correspondence Detail dossiers, added semantic
    audit outcome badges, and framed the Admin Audit break-glass panel.
- **Landing JavaScript transfer (3 cold Chromium contexts):** **9 JS files**,
  **169,872 encoded bytes** (no global client provider added; includes the
  lightweight zero-Radix `ThemeToggle` control).

---

## Historical baseline — 2026-10-01

This batch retains the existing blue/slate identity and system typography. It
repairs the shared mobile shell, simplifies repeated surfaces, establishes a
small spacing/radius vocabulary, makes request review readable, and completes
upload feedback and keyboard paths. It does not replace the product's navigation
or remove public sections, metrics or workflows. Earlier paragraphs record each
iteration; the final production pass below describes the delivery revision.

## Visual comparisons

| Screen                | Before                                                      | After                                                                          |
| --------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Dashboard, 1440px     | [Original](verification/interface/dashboard-before.png)     | [Action queue and summaries](verification/interface/dashboard-after.png)       |
| Request review, 375px | [Original](verification/interface/review-mobile-before.png) | [Readable review and approval](verification/interface/review-mobile-after.png) |

Images contain only synthetic local fixtures. Exact messages are masked until
explicitly revealed. The capture helper creates a synthetic account through the
actual domain workflows if its previous fixture is unavailable, and refuses to
run outside the dedicated local browser schema with mock delivery.

## Responsive and accessibility checks

The capture covers 41 workspace, operator and public routes at 320, 375, 768,
1024 and 1440px: 205 images and geometry/heading/label checks. The baseline had
74 cases of unintended page overflow; the finished batch has none. Each settled
screen has one H1 and every native input has a name. Axe WCAG 2/2.1/2.2 AA scans
at 375px report zero violations on all 41 screens.

Keyboard checks cover navigation, account and profile menu focus restoration,
tab arrow/end navigation, table scrolling, and destructive-dialog cancellation.
The new dialog regression first reproduced focus returning to the page body;
it now returns to the invoking control and starts on Cancel.

All 41 routes also passed geometry and heading checks at a 720px CSS viewport
(equivalent to the available layout width of a 1440px desktop at 200% zoom), and
with CSS magnification at 200%. These are automation approximations of browser
zoom, not a claim of native browser-UI zoom or a manual screen-reader audit.

The manual Impeccable detector reported zero findings for the modified interface
targets. Visual inspection covered the dashboard and request-review desktop and
mobile layouts; correction rounds addressed verified overflow and keyboard
failures, without repeated aesthetic redesign.

## Production behavior and workflow checks

A fresh standalone production build passes all nine Chromium journeys. Every
journey checks unexpected CSP, hydration, console errors and warnings. This
includes actual magic-link sign-in/sign-out, household acceptance/revocation,
profile/identifier edits, invalid upload recovery, Unicode evidence downloads,
request editing/approval/manual submission/replies/reminders/escalation, reports,
notifications, exports, broker/settings editing and template publication.

The missing-route test verifies HTTP 404, one H1, private noindex metadata, HTML
language, runtime-correct Open Graph image origin, script nonces, a new nonce on
each navigation, and working return navigation. The sitemap no longer fabricates
modification timestamps. Production script protection remains strict even if
`APP_ENV=development`; CI runs its browser build under the strict policy.

Radix positioning uses explicitly permitted style attributes. Its scroll-lock
style elements receive the document nonce via lightweight client instrumentation.
Shared consent copy no longer imports server-only Zod validation into the browser.
No script `unsafe-inline` or `unsafe-eval` exception is enabled in production.

Type checking, lint, formatting, 379 unit/component tests, nine dashboard/evidence
integration regressions and the fresh production build pass. Earlier targeted
workflow regressions for this batch also passed. Dependency auditing reports
zero vulnerabilities after updating only the affected development dependencies.
The eventual delivery run repeats the full integration suite and remaining
production checks after legal coverage and operational work is complete.

The legal-rule editor expands coverage to 48 routes, including new-rule entry,
metadata, draft repair, saved previews, published history and template-version
screens. A fresh production capture produced 240 images at the same five widths:
zero page overflow, heading defects, unnamed controls, CSP errors and axe AA
violations. All 101 keyboard and zoom-approximation checks passed. The ten
production browser journeys pass; the legal journey was repeated after the
withdrawn-rule scheduling correction. Synthetic operator comparisons are
[legal administration](verification/interface/legal-rules-desktop.png) and
[draft editing at 375px](verification/interface/legal-draft-mobile.png).

The operational pass also produced 240 production captures across all 48 routes:
no page overflow, heading/label defects, unexpected console or CSP errors, or axe AA violations. All
101 keyboard and zoom-approximation checks pass. The new production journey
starts an actual worker, queues verification through the UI, reads the completed
check and checks process health at 320px. The [jobs](verification/interface/admin-jobs-1440.png)
and [audit](verification/interface/admin-audit-1440.png) captures now show those
completed controls. Capture manifests record the image path for each route and
width to keep comparison labels tied to their actual screens.

The pagination pass was checked with a fresh Next.js 16.3.8 production build:
12 browser journeys pass, including access to older requests, expired evidence
and broker selections preserved across search and pages. A new capture covers
all 48 routes at the five widths (240 images), with no unintended overflow,
heading/label defects, unexpected CSP or console errors, or axe AA violations.
Synthetic list screens are recorded for [requests](verification/interface/requests-1440.png),
[evidence at 375px](verification/interface/evidence-375.png),
[jobs](verification/interface/admin-jobs-1440.png) and
[audit](verification/interface/admin-audit-1440.png).

The history/recovery pass adds bounded event and submission pages, a searchable
attachment dialog and local recovery from invalid URL filters. Its production
journey reaches the oldest history page and an attachment beyond the first page,
preserves unfinished reply text and selection, and verifies Escape focus
restoration. The dialog is captured at all five widths and passes axe AA.

Missing and foreign workspace items now return HTTP 404 with one main region,
one H1 and a dashboard recovery link. Broad workspace/admin loading boundaries
had committed HTTP 200 before ownership checks finished; navigation progress now
appears inside links, while the existing report/export loading screens and form
pending states remain. Zod's browser interpreter avoids its eval probe, retaining
strict script CSP and unchanged validation.

The final capture again passes all 240 route/viewport checks and all 101
keyboard/zoom-approximation checks. The fixture now selects an optional phone
identifier so the actual identifier editor is checked, rather than its intended
primary-identifier redirect to profile editing. The newest production build
passes all 14 browser journeys. Attachment controls remain stationary while the
available-file list scrolls; selected files and unfinished text survive searching
and paging. Comparisons are [375px](verification/interface/attachment-dialog-375.png)
and [desktop](verification/interface/attachment-dialog-1440.png).

The delivery build passes all 15 production browser journeys, all 240 captures
across 48 routes and all 101 keyboard/zoom-approximation checks. The final journey
deletes an account through the actual interface, verifies an old session cannot
access private routes, and runs the leased purge to prove private fields and a
stored object are removed. Pending destructive actions cannot be submitted twice
or dismissed; a failed action preserves its confirmation and explains how to
retry. Opening a new confirmation starts with an empty phrase.

The final public-output checks also verify deployment-correct canonical and
Open Graph origins, private redirect noindex headers, real missing-route status,
favicon, sitemap, robots and llms.txt. Example security contact configuration
does not publish a misleading security.txt. No source maps are served publicly.

To reproduce on the dedicated mock browser schema, run
`node --import tsx tests/helpers/interface-capture.ts final`, then
`node --import tsx tests/helpers/interface-keyboard.ts final` with that test
environment loaded. Both commands guard the database and transport. Their
ignored local manifests contain the actual routes, image paths and results.

## Measured JavaScript transfer

Three fresh Chromium contexts per build measured compressed Next JavaScript
resources after the public page settled. Each run returned the same byte totals:

| Measure                                      |  Before |   After | Change |
| -------------------------------------------- | ------: | ------: | -----: |
| Encoded JavaScript bytes                     | 190,430 | 156,299 | −18.0% |
| JavaScript transfer bytes, including headers | 194,330 | 158,999 | −18.2% |
| JavaScript files                             |      13 |       9 |     −4 |

[Raw totals and method](verification/interface/landing-transfer.json) are kept
with the images. Removing unused global providers and using native FAQ
disclosures accounts for the reduction. This measures network transfer, not
user latency or LCP. Completed database/worker measurements and their limits are
in [performance verification](performance.md).
