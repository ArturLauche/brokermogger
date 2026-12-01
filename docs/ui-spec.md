# Brokermogger interface conventions

The product is a privacy request desk styled around the **Brokermogger Privacy
Workspace** visual direction: a calm, monochromatic neutral interface with
precise typography, compact desktop geometry, hairline separators and
restrained semantic status indicators. Make the next useful action clear; avoid
wrapping every piece of content inside redundant nested cards or decorative
chrome.

## Visual direction, palette and themes

- Ordinary application chrome (backgrounds, surfaces, navigation, primary
  actions, tabs, inputs, tables and borders) uses strictly achromatic neutral
  OKLCH tokens in `app/globals.css`, with inverted black-and-white primary
  actions (`#171717` on `#FAFAFA`/`#FFFFFF` in light mode; `#EDEDED` on
  `#000000`/`#0A0A0A` in dark mode).
- Semantic colors (restrained green, amber, red and informational blue) are
  reserved exclusively for genuine operational status, legal uncertainty,
  verification requirements, failures, sending restrictions and destructive
  actions. Status is never communicated by color alone: `StatusBadge` always
  pairs text labels with distinct icon shapes.
- Light, dark and system themes are supported via a non-sensitive `bm_theme`
  cookie rendered on the server in `app/layout.tsx`, paired with a CSS
  `prefers-color-scheme: dark` fallback for no-JavaScript rendering and a small
  per-request CSP-nonced initializer script to prevent theme flashes without
  wrapping the application in a global client provider.
- Typography uses locally bundled SIL OFL 1.1 Geist Sans and Geist Mono
  variable fonts (`app/fonts/`) loaded via `next/font/local` with system font
  fallbacks. Zero external build-time or runtime font requests are made,
  preserving offline and air-gapped self-hosting. Tabular numerals
  (`tabular-nums`) are used for counts, dates, tables and operational metrics;
  monospace is reserved for identifiers, hashes, references and technical
  metadata.

## Layout, geometry and motion

- Use the shared `AppShell`, `PublicHeader`, `PageHeader`, `BrandMark`,
  `ThemeToggle` and shadcn primitives. Each rendered screen, including empty
  and error states, has one meaningful H1.
- Space on a 4px scale. Radii follow hierarchy: 4px for small internal
  indicators, 6px for controls and badges, 8px for structured surfaces, and
  10–12px for dialogs and sheets. Prefer thin 1px hairline borders and
  `gap-px bg-border` structural grids over heavy drop shadows.
- Desktop shell geometry: 52px application header (`h-13`), 56px public header
  (`h-14`), 216px sidebar (`w-54`) with sentence-case section headings
  (`Workspace`, `Settings`, `Administration`), and a 1200px maximum workspace
  width. Ordinary forms use an approximately 680px–768px column. Letters and
  correspondence preserve a comfortable `max-w-prose` reading measure.
- Desktop controls are 36px high (`md:h-9`, with `md:h-8` for compact utility
  actions) while preserving at least 44px (`h-11` / `2.75rem`) on small screens
  and coarse pointers. Native checkboxes and radios use monochrome
  `accent-color: var(--primary)`. Checkbox labels provide the touch target
  without enlarging the checkbox itself.
- Transitions animate explicit visual properties over ~150ms (never
  `transition: all`) and respect `prefers-reduced-motion`.
- Mobile navigation is a sheet. Profile selection occupies its own header row.
  Main content and grid children permit shrinking; wide tables and tabs scroll
  inside named, keyboard-focusable regions.

## States, accessibility and privacy

Use inline pending, field-error, success and retry feedback. `FormFeedback`
provides mutation feedback and `FieldError` links messages with
`aria-describedby`. Forms retain entered values after validation failures. File
uploads retain the selected file when signature or metadata validation fails.
There is no global toast or tooltip provider unless a feature needs one.

`EmptyState` and `ErrorState` normally use H2 under the page title. Full-page
errors explicitly use H1. Loading routes expose a status announcement. Error
copy must not assert that nothing was sent when an external outcome is unknown.

Menus and dialogs support the keyboard and restore focus to their invoking
control. Destructive dialogs start on Cancel, require the displayed confirmation
phrase, and describe the actual deletion policy. Session revocation and blocked
access happen immediately; file cleanup is resumable, and minimal consent/audit
proof and operator-controlled backups have separate retention rules.

Status labels use text and icons as well as colour. Use visible focus, readable
contrast and labelled controls. Tables have column headings, an accessible name
and a focusable scroll region. Do not hide records or columns merely to fit a
small screen. Use URL filters and pagination for collection screens.

Personal values are masked by default. Identifier reveals are explicit and
audited. `LetterPreview` uses a closed native disclosure for the exact message.
Correspondence is rendered as escaped text, without remote tracking images or
executing broker HTML. Download links use native anchors and private endpoints.

## Core screens

The dashboard starts with the actionable queue. Four primary summaries show
prepared requests, items needing attention, items awaiting the broker and
completed requests. A native disclosure retains the detailed breakdown. Counts
come from database aggregates; preview lists are bounded independently. Upcoming
deadlines exclude terminal requests. Dates honor the account timezone.

Onboarding can be saved and resumed. Profile editing, matching identifiers,
residency confirmation and adult household consent use shared labelled fields
with an explanation of why each value is needed. No birth dates, children's
profiles, biometrics or financial fields are collected.

Request entry shows applicable initial request types and preserves broker and
identifier selections after validation. Duplicate requests link to existing
owned records. Review presents a compact delivery summary, an exact letter
reveal and an explicit approval area. An edited or regenerated draft requires
fresh approval. Completed or otherwise ineligible requests do not display draft
editing or approval controls.

Manual submission shows the approved text, portal/postal instructions and a
user-recorded submission date. Replies require user-confirmed classification
before changing the request. Follow-ups, final reminders, verification actions,
retries and escalation preparation are contextual actions on an existing
request. Reconciliation explains uncertain provider outcomes; cancellation does
not imply an accepted email can be recalled.

Notifications have read, unread, dismiss and restore actions. Notification email
is optional. Evidence uploads have an optional request association and show
stored unassigned files even when a profile filter is active. Identity documents
require a recorded verification request and separate explicit consent.

Reports and account exports show queued progress, failure/retry states and
private downloads. Sensitive exports require separate confirmation and expire
after 24 hours. Account settings distinguish the encrypted sign-in address from
profile contact information and validate timezones.

Operator screens share the catalogue editor and table conventions. Published
versions remain immutable. Broker edits disable sending until the changed
configuration is verified; publication and settings changes reject stale
revisions. Break-glass reads are minimized and audited, and never authorize
another account's approval, deletion or sensitive download.

## Public and production behavior

Keep all landing-page sections and anchors, with deliberate headings and plain
section layouts. FAQ answers use native disclosures and work without JavaScript.
The favicon, language attribute, canonical URL, Open Graph images, JSON-LD,
sitemap, robots rules and `llms.txt` remain available. Private screens are noindex.
Do not invent sitemap modification dates.

HTML, including missing-route responses, is rendered dynamically with the
runtime deployment URL and per-document CSP nonce. Client instrumentation binds
Radix's injected scroll-lock styles to that document nonce. Production builds
retain strict script protection even when instance settings call the environment
"development". CI checks CSP, hydration and console errors on browser journeys.

See [interface verification](interface-verification.md) for visual comparisons,
viewport checks and measured JavaScript transfer. Remaining feature and
production work is tracked in [implementation progress](implementation-progress.md).
