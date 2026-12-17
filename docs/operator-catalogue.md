# Catalogue and instance administration

Maintainers and instance administrators can create and edit brokers at
`/admin/brokers`. Instance settings at `/admin/settings` require the instance
administrator role. Repository boundaries enforce these permissions; a hidden
button is never the authorization mechanism. Privileged writes also recheck the
current role and account status while holding the account lock, so a demotion or
deletion cannot leave a previously authenticated operator authorized to write.

## Broker workflow

1. Create the entry with a public source and clear notes. New entries start with
   sending disabled. Keep fictional entries marked as demo data.
2. Add a public contact method. Verification requires a real review date, source
   URL and an evidence note. Reconfirm verification when editing a method. Retire
   a method by marking it inactive; historical snapshots keep their destination.
3. Record jurisdiction coverage, its statutory/voluntary/unknown basis, confidence,
   supported initial request types and applicability notes. Suppression and
   deletion are separate types. Empty legacy or unknown coverage permits a draft
   for review, but cannot authorize real email dispatch.
4. Review the finished configuration and explicitly enable the broker's sending
   switch. Demo, inactive, unsafe or insufficiently verified entries cannot enable
   it. Editing broker details, contacts or coverage disables the switch again.

The global deployment flag, instance sending switch, current owner consent and a
complete approved message remain independent requirements. Enabling a broker
never contacts it or supplies user consent. Development and browser tests use the
mock provider with external sending disabled.

Broker-specific notes and methods are visible at `/brokers/[id]`, linked from the
directory and request screens. Verification requirements only inform review:
identity documents remain optional and require a recorded broker verification
request plus the user's explicit consent. Login, portal, postal, API and DROP
instructions remain manual steps; no scraping or bypass is introduced.

Edits lock the broker and use its last update as a revision token. Competing edits
receive a conflict instead of overwriting each other. Contact and coverage changes
commit with the parent change in one transaction. Request generation checks
compatibility again before reserving quota; approval and dispatch recheck current
configuration. Dispatch cannot use a retired destination.

The default broker directory and request wizard recommend active, source-reviewed
entries for the confirmed active profile and selected initial request type. The
broker's preferred draft destination must have verification evidence, matching
coverage, an applicable published rule and a template for the channel. A manual
route can appear with sending disabled. An email route requires broker, instance
and deployment sending to be enabled with a provider that reaches the broker.
These recommendations are for preparation. Review and approval still apply.

The 90-day source review reminder is advisory. Recommendations with an older
broker or selected method review show “Source review due”. Missing or future
review dates cannot substantiate a recommendation. The directory has a separate
review view for all entries, and the wizard offers an explicitly selected
fictional practice mode.

A link to one broker without a request type keeps the default when it is
compatible. If only one other type is eligible, the wizard selects it and shows
the change. If several other types are eligible, the wizard offers those types
for the linked broker. Explicit types and multi-broker links keep their normal
selection rules.

The broker lists keep search and filters in the URL and use stable creation-order
cursors with up to 25 results by default. The route check scans at most three
batches of 100 candidates per page. If more candidates remain, a continuation
link is shown even when the page found no eligible routes. Lists omit contact
payloads. Detail pages show the recorded contacts and coverage.

## Apply a reviewed catalogue update

Run the command from the matching source checkout with installed dependencies
and the target instance's normal environment, including `DATABASE_URL`. It
uses deployment database credentials. Check the database and schema and take
a verified backup before applying to an existing installation.

```bash
npm run db:upgrade-catalogue
npm run db:upgrade-catalogue -- --apply liveramp --preview <preview-from-dry-run>
```

1. Start with the read-only dry run. An `eligible` result includes before and
   after values for the broker, portal contact, California coverage and source
   provenance. It lists the 20 unverified coverage rows the update removes.
   Review the plan and copy its `preview` value. The `target` label helps you
   recognize which database and schema produced it.
2. Apply explicitly to `liveramp` using the same database target. The command
   checks the preview against the connected target and locked record, then
   commits the catalogue change and one
   `admin.broker_catalogue_upgraded` audit event together. The event identifies
   the broker and transition as a deployment maintenance action.
3. Run another dry run to confirm `already-current`. Repeating an apply after
   success returns the same result without another audit event.

The token includes a fingerprint of the configured PostgreSQL endpoint and the
database and schema reported by the transaction connection, including their
catalogue IDs and the server address and port where available. The output shows
only a short target label. Credentials and unrelated connection options are
excluded from the fingerprint.
A copied catalogue in a different database or schema needs its own preview.
The command stops if it cannot identify the endpoint or confirm the connected
schema. Use an explicit host in `DATABASE_URL`. A new preview is required after
switching endpoints or changing the backend identity. A proxy or separate
network can present the same endpoint and server and catalogue metadata for
different installations. Use distinct direct endpoints for those installations.

`liveramp-ca-opt-out-v1` matches the inactive draft
shipped in `ecdedaa6436bf3b55640356b718eaa6f363953c8` through the parent of
[`451a843`](https://github.com/ArturLauche/brokermogger/commit/451a84386b0f8e1d0c0f5064a0a0e7451816613a).
The [reviewed route](broker-seed-data.md#liveramp-california-opt-out) prepares
California opt-outs for manual submission, using the existing official portal.
The broker's production sending flag stays off. The change touches the
catalogue and audit log. Existing requests, snapshot inputs and instance
settings are preserved.

For `missing`, use the normal seed workflow if this is a fresh installation.
For `conflict`, use the reported field or record group to review the current
entry in the editor. Keep intentional local choices and use the normal source
review workflow for any manual correction. Partial matches, edited or archived
rows and ambiguous seed history require manual review. There is no force
option. For `stale`, run a fresh dry run and review its plan before retrying.
An explicit apply exits with status 2 for these skipped outcomes.

An operational error exits with status 1. Catalogue writes and audit evidence
commit together. After a failure or a lost connection, check the database and
run another dry run to see which state reached the server before retrying. For
an unwanted successful update, review a corrective catalogue edit with the
operator or follow the verified backup and restore procedure. The command
has no reverse transition.

### Check Germany postal routes

Open **Administration → Brokers → Germany postal routes** as a maintainer or
instance administrator. This read-only inventory compares five reviewed public
definitions with local source records and the effective legal rules and letters
for a person with confirmed German residence. An absent, archived, inactive or
blocked route does not count towards availability. An occupied key with different
provenance needs investigation before import. Nothing here changes the directory
or enables email.

Expand each row to compare the matching fields, reply instructions, source
and review dates. Compare any local address change with the public instructions.
Follow the version links to inspect the effective text with synthetic values and
the legal review flag. An available route still needs the user's own identifiers,
explicit review and personal posting. Record posting and confirmed receipt
separately. This view cannot verify delivery, an identity match or a response.

The [shared GDPR timing guidance](legal-sources.md#germany-pilot-review) and
the German authority check serve different purposes. Verify the controller,
the competent authority and the specifics of the case before relying on either.
The [next coverage candidates](broker-seed-data.md#germany-postal-suppression-pilot)
are Austria for German-language reuse and France for a localized workflow.
Each needs independent controller sources and local review before any offer.

### Import the Germany postal pilot

The [source-backed pilot](broker-seed-data.md#germany-postal-suppression-pilot)
uses the existing Germany jurisdiction and shared GDPR rule. Use a configured
instance with those reference entries available.

```bash
npm run db:upgrade-catalogue -- --pack germany
npm run db:upgrade-catalogue -- --apply germany --preview <preview-from-dry-run>
```

The dry run lists the inactive entries it would create and the slugs it would
preserve. It also shows the proposed postal suppression letter for Germany or
the template it would preserve. A published operator template that can serve
this letter takes precedence at import. The command also preserves an existing
pilot template key, including a retired template. If your operator template
serves this route, review it for an explicit objection to postal direct
marketing before offering the route.

Apply uses a preview for the same database and schema. An existing broker
slug is preserved in full, including a custom, edited or archived entry. The
command creates the missing entries, applicable template and audit records
in one transaction. On an installation with the first two brokers and the
template, a fresh preview and apply adds only the missing inactive Deutsche
Post Direkt entry. The template serves newly generated drafts. Older drafts
can be regenerated for review. Existing approved
snapshots retain the original text. Once there is nothing to create, the
command returns `no-changes`. If catalogue state invalidates a preview, run a
new dry run and review it before applying.

Review the broker's sources, postal address and Germany Suppression coverage
in **Admin → Brokers**. Set **Active in the directory** to **Yes** and save the
broker details to offer the route for preparation. Leave **Allow sending to
this broker** at **No**. Each route uses a postal address and requires personal
submission by the user after approval. To withdraw a route, set **Active in the
directory** back to **No** and save. Historical requests and approvals remain
available. An approved letter can already have been downloaded or posted.

### Import Germany postal access and erasure

Use the matching source checkout and an instance with the active `DE`
jurisdiction. Before offering a route, confirm there is a currently applicable
published GDPR rule that allows `POSTAL` for its request type. Follow the
[database and backup checks above](#apply-a-reviewed-catalogue-update).

```bash
npm run db:upgrade-catalogue -- --pack germany-postal-rights
npm run db:upgrade-catalogue -- --apply germany-postal-rights --preview <preview-from-dry-run>
```

The [two reviewed routes](broker-seed-data.md#germany-postal-access-and-erasure)
have their own preview so an operator can install them independently of the
three suppression routes. Review the inactive brokers, proposed letters and
preserved rows, then apply with the token from this pack and database target.
The command preserves occupied broker slugs, compatible published operator
letters and existing template keys, including retired ones. The shipped
letters apply only to the reviewed postal requests. Existing approved
snapshots retain their text. Reapplying after installation returns
`no-changes`.

In **Admin → Brokers**, review each route’s source, destination, supported
request type and matching instructions. A dry run identifies the effective
published letter by key, version and checksum or reports why the letter is
blocked. Operator overrides take precedence once published. Use **Admin →
Templates** to check the reported version for the reviewed processing scope
and reply instructions. If a key is occupied and no compatible letter is
published, publish a suitable letter before offering that route. Set
**Active in the directory** to **Yes** for each route you want to offer and
leave **Allow sending to this broker** at **No**. Each user reviews and approves
their exact letter, posts it themselves and can record submission, receipt
and redacted evidence through **Submit manually**.

## Request templates

Maintainers and administrators can create, search and filter templates at
`/admin/templates`. New templates start inactive with an editable draft. The stable
key, request type, channel and jurisdiction stay fixed; create another template to
change its scope. Version lists use the same 25-row cursors and 100-row maximum as
broker lists and omit full letter content until a version is opened.

Save a draft to preview its actual saved text with synthetic self and household
examples. No personal records are read and no message is sent. Unknown or malformed
placeholders, invisible characters, HTML and email-header lines are rejected with
field errors. New draft sources normalize browser/Windows line endings before
checksumming; published history is never rewritten. Publication requires the core identification, approved identifiers,
legal basis, reply address, reference, date and optional household-consent blocks;
review notes; and an explicit confirmation of the saved preview. Maximum declared
values must fit the complete 200-character subject and 100,000-character body.

Publishing is atomic: the new version becomes published, previous versions of that
parent become superseded, and other active parents with the same request type,
channel and jurisdiction become inactive. Published text is immutable. Existing
snapshots, approvals and historical destinations keep their original content and
references. Deactivating a template prevents its selection for new letters. Start a
new draft to reactivate or correct it; malformed legacy text can also be copied into
a repair draft without changing the original.

Edits and publication check the parent revision. Competing changes cannot silently
overwrite another operator's review. Publication also checks the saved source
checksum. Selection is deterministic: the profile's jurisdiction takes precedence,
then the requested channel, then the shared plain-letter EMAIL fallback for manual
channels, then equivalent generic choices. A portal-only template cannot serve an
email request. A bulk generation reuses each channel lookup. Generation, regeneration
and follow-up publication reject a destination change that occurs after rendering,
before writing a new snapshot or reserving draft quota.

Editing a label or saving a draft leaves the choice of published letter intact.
For example, the reviewed Germany suppression letter takes precedence over the
stock generic letter until an operator publishes a replacement. A new review is
required if the letter an approval would use changes. Existing sealed letters
keep their original text.

Deploy the additive `20261213010000_template_publication_origin` migration
before updating the app and worker. The nullable publication marker preserves
existing operator choices, including legacy selections recorded by the parent
editor field. Do not clear the marker on rollback. An older binary still uses
that editor field for selection. Pause template edits during a mixed-version
rollout and check **Germany postal routes** before resuming reviews.

Seeding preserves operator choices, including a published custom template created
before the default catalogue was installed. A seeded competitor arrives inactive
with a draft for review. Publication and seeds serialize their scope changes.

## Legal rules

Maintainers and administrators can create, search, filter and paginate rules at
`/admin/legal-rules`. A new rule starts inactive with a draft. The stable key and
jurisdiction remain fixed. The editor records supported types, a safe legal-basis
line, applicable submission channels, applicability and exceptions, confidence, review flags, verification,
escalation, primary sources, actual review date and effective UTC instants.

DROP is a separate government-platform workflow. Select it explicitly only when
the sources support that platform action. Ordinary letter rules without a channel
restriction cover email, broker web forms, postal and manual API instructions;
they do not imply DROP submission. Invalid explicit restrictions authorize no
channel. Request review and persistence use the selected delivery channel.

Timing uses explicit calendar days, calendar months, business days or no fixed
period. A primary timing source is required; an unverified period requires legal
review. Public-holiday calendars have explicit source and coverage. Extensions
and pauses are described as conditions and never applied automatically. Consult
`response-targets.md` for operational estimates and recorded receipt behavior.
Government-document flags describe potential verification requirements; they do
not collect documents or override the optional consent-based evidence workflow.

Save before reviewing the preview. It uses the generic letter with synthetic
identifiers and the saved legal basis, plus a month-end receipt example. Actual
jurisdiction-specific templates must be reviewed separately. Clause selections
describe expected content and do not insert text automatically. Publication
requires notes and explicit confirmation bound to the saved configuration hash.
Stale edits and mismatched parent/version IDs are rejected.

Publication and supersession commit together. A future-effective publication
leaves the currently applicable version published and cannot be selected early.
If the rule was inactive, publication retires its earlier published versions
instead of reactivating withdrawn law; the reviewed successor becomes eligible
only at its effective time.
The catalogue selects the most recent effective version; an expired replacement
does not revive earlier law. Deactivation stops all versions of that rule from
serving new requests. Existing request snapshots and legal references stay
unchanged. Published versions cannot be edited; copy one into a fresh draft to
make a correction. Legacy timing without a typed policy must be sourced and
repaired before publication, rather than inferred from an old day count.

## Settings

The editor uses the validated catalogue in `lib/config/systemSettings.ts`; unknown
or sensitive settings cannot be written through it. Values are typed, range
checked and revision checked. Invalid legacy values are visibly identified and
use the compiled default until corrected. “Use default” writes the compiled
default as an explicit setting and records the change.

The app invalidates its cache after saving. Other processes reload settings within
15 seconds. Dispatch reads the instance sending switch directly. The operator
note is shown on the dashboard; the display name configures the public footer.
Public links accept HTTP/HTTPS without embedded credentials. Secret provider and
keyring configuration remains in deployment environment variables.

Fair-use settings change instance defaults; existing per-account quota overrides
still take precedence. Limits are operational controls, never paid upgrades.
Lowering a retention value can make older records eligible for the next sweep;
backups remain the operator's responsibility.

## Upgrade behavior and validation

No schema migration is required for these editors. Demo seeding now preserves
operator-managed, real and archived brokers, serializes concurrent seed runs and
commits each broker with its children. Removed demo contacts are archived.
Published legal/template history remains protected separately by migration 13.

Integration coverage includes role boundaries, stale edits, public URL validation,
child-ID scoping, failure rollback, verification gates, seed preservation, request
compatibility and pagination. A production browser journey exercises creation,
validation with retained input, contact verification, coverage, settings and the
full template and legal-rule draft/repair/preview/publication/supersession
workflows, including future-effective scheduling. Failure injection checks that
legal publication cannot partially replace the current version. Demotion tests
check current authority at privileged writes.

## Readiness and source review queues

The broker editor shows the same activation requirements used by its sending
command. A missing date, verified contact evidence, usable coverage, activity or
verification stage is explained before the operator tries to enable the entry.
Verification stages distinguish source discovery, contact review, method review
and observed response behavior; none proves removal.

The broker list can show inactive real drafts or real entries with missing/future
review dates or reviews at least 90 days old, including verified contact methods.
Review age is an operational reminder, not a new sending gate. Rechecking a
source does not silently activate a broker. Contact evidence notes remain in the
operator editor; user catalogue responses expose method sources/dates and fixed
readiness explanations. Put publishable instructions in broker instructions,
rather than private evidence notes.

Users open sources and instructions for inactive drafts. Preparation links appear
only for active entries, and inactive preselected entries are not checked in a new
workflow. Verified manual methods still require the user to submit and record
submission/receipt separately. An eligible email contact still needs per-request
coverage, an approved message, current consent and every instance sending gate.

The legal list's **Has source or legal review work** filter shows the oldest draft
or published version needing review for each matching rule. It includes legal
review flags, source/reviewer omissions and review dates at least 180 days old or
in the future. It excludes archived/superseded versions and does not publish,
replace, expire or activate a rule. The ordinary list's review age belongs to its
latest version, which may be a draft or a future publication. Follow the existing
preview and explicit publication workflow for any legal correction.
