# Performance verification

Functionality and privacy checks take priority over throughput. External sending
remains disabled during every benchmark. Database and worker measurements use
synthetic records in isolated test schemas. The database and worker harness
removes its schema after each run. The catalogue comparison keeps one disposable
fixture across both versions so identifiers, publications and timestamps match.

## Calendar boundaries

The response-target and report code finds the first instant of a local calendar
day, including DST and missing or repeated midnight offsets. The original binary
search constructed an ICU date formatter for every comparison. The implementation
now constructs one formatter per boundary calculation and reuses it for those
comparisons. It introduces no global cache, retained personal values or approximate
24-hour arithmetic.

Run `npm run benchmark:calendar -- baseline` and then
`npm run benchmark:calendar -- optimized`. The script writes non-personal JSON
to `.tmp/benchmarks/`. It performs three rounds at each size across UTC, Berlin,
New York, Apia and Kolkata, alternating March and October dates. The baseline
reference retains the original formatter allocation pattern; the workload uses
valid dates and the reference omits the final existence check. That small
difference favors the baseline. Functional tests separately exercise skipped
dates, repeated midnight, 23/25-hour days and the lower supported year boundary.

Measurements below are medians across the three rounds on Node 24.21.0 with ICU
78.3 in the shared development container. They measure calendar operations,
not whole requests or production response latency. CPU contention and native
allocator behavior can affect the results; peak RSS is descriptive, not a
memory limit or a leak test.

| Operations | Before total | After total | Before p50 / p95 | After p50 / p95 |
| ---------: | -----------: | ----------: | ---------------: | --------------: |
|        100 |     554.9 ms |     83.3 ms |   4.77 / 8.37 ms |  0.81 / 1.01 ms |
|      1,000 |   6,311.5 ms |    594.4 ms |   4.90 / 9.29 ms |  0.49 / 0.87 ms |
|     10,000 |  70,676.0 ms |  5,494.5 ms |  5.56 / 11.02 ms |  0.45 / 0.85 ms |

At 10,000 operations, the recorded peak RSS was 341.1 MB before and 96.0 MB
after. [Raw baseline](verification/performance/calendar-baseline.json) and
[raw optimized measurements](verification/performance/calendar-optimized.json)
include each round, heap deltas, runtime versions and the implementation hash.

## Database pages and complete generation

[`tests/performance/database.ts`](../tests/performance/database.ts) creates
100, 1,000 and 10,000 owned requests, the same number of foreign requests, one
encrypted snapshot per owned request, and matching audit rows. One long-lived
request has the full event count to stress its history. Other export categories
are exercised by integration tests; these scale fixtures emphasize requests,
snapshots, events and audit rather than every possible correspondence workload.

Each list/index case has 20 warm samples in three rounds; history has five,
and full report/export generation has three. Measurements include repository
calls and JSON serialization. They are not HTTP latency or a production SLO.
The legacy reference reproduces broad list and unbounded history reads on the
current schema; it is not an entire old application build. Baseline and optimized
runs used Node 24.21.0 and PostgreSQL 16 in the shared development container.

| Owned requests | Deep page before p50 / p95 | Deep page after p50 / p95 | Full masked export before p50 / p95 | Full masked export after p50 / p95 | Export queries before → after |
| -------------: | -------------------------: | ------------------------: | ----------------------------------: | ---------------------------------: | ----------------------------: |
|            100 |            6.56 / 11.32 ms |            5.96 / 7.74 ms |                  206.79 / 235.59 ms |                 167.20 / 182.00 ms |                     156 → 136 |
|          1,000 |             7.16 / 9.68 ms |           6.22 / 13.49 ms |                  831.11 / 977.83 ms |                 641.81 / 758.13 ms |                     354 → 222 |
|         10,000 |           20.45 / 44.33 ms |          12.23 / 17.81 ms |            10,067.22 / 10,477.46 ms |             5,135.66 / 5,399.65 ms |                 2,335 → 1,014 |

The export keeps identical output sizes at every fixture size, including
19,578,847 bytes at 10,000 requests. Assertions verify every request and snapshot,
masking and zero outbound email. Internal batches increase from 100 to 250;
user-facing pages remain 25 by default with a maximum of 100. Masked generation
no longer retrieves private message/identifier fields it does not use. Sensitive
exports retain their confirmed, encrypted, complete content; a 505-record
integration case verifies both modes across the new batch boundary.

Purpose-specific projections and pagination already delivered the larger payload
gain: a 100-row request list falls from 285,301 to 21,536 serialized bytes at
10,000 records, with three queries in either case. A 25-row default returns 5,486
bytes. Private detail plus 25 events returns 12,239 bytes, versus 4,975,644 for
unbounded history. Its median is 24.44 ms versus 452.26 ms, with 14 queries versus
five: explicit private authorization and separate bounded reads carry overhead
at small sizes and keep large histories predictable.

### Index selection and results that were not wins

The cursor retains its timestamp/id predicate and adds a redundant timestamp
upper bound. Together with `(userId, createdAt, id)`, PostgreSQL can avoid
filtering every newer row. A counterbalanced index-on/off experiment at 10,000
requests improved each round's median: 13.45→11.37, 14.60→10.56 and
16.24→15.74 ms. The pooled medians are 14.87→12.52 ms. The recorded deep-page
plan filters one row rather than 9,000. At 100 rows PostgreSQL still chooses a
sequential scan; the index is not a universal small-table speedup.

Full JSON reports always include all records. Mixed-workload medians before/after
were 132.38/110.94 ms, 242.21/270.39 ms and 1,397.55/1,753.42 ms at the three
sizes. Their query counts remain 93, 138 and 570 and their output sizes match.
To investigate the slower large result, a separate three-round, counterbalanced
full-generation experiment swapped no extra index, the page index and
`(userId, id)`. Medians were 1,338.28, 1,366.94 and 1,296.19 ms; individual rounds
did not consistently favor the second index. It is not retained. The page index
is retained for its repeatable list benefit; no overall report speedup is claimed.

Audit verification's stable snapshot and 250-row pages use more queries than the
old unbounded read: 88 versus one at 10,000 rows, and 561 versus 409 ms in this
run. The bounded read, retained-prefix proof and lease-fenced publication are
correctness decisions. They are not presented as a latency optimization.

At 10,000 records the full-export observed process RSS peaks were 534.5 MB before
and 530.8 MB after. RSS is sampled every 5 ms and after operations, and includes
the warmed fixture/process. Native allocations and GC affect it; this is neither
a precise per-operation peak nor evidence of a memory reduction or leak test.

### Bounded worker concurrency

The same harness runs 100 jobs per round with one, two and four independent claim
loops. Each uses the real claim, lease and completion paths with a synthetic
bounded database-read handler. Every job completes once; no running/failed/retry
work or outbound message remains. These medians are jobs per second:

| Owned requests | One loop | Two loops | Four loops |
| -------------: | -------: | --------: | ---------: |
|            100 |     79.6 |     152.4 |      245.6 |
|          1,000 |     49.9 |     108.8 |      143.1 |
|         10,000 |     49.6 |      98.5 |      108.9 |

This demonstrates scaling of the existing fenced worker design for bounded reads;
it does not predict provider, PDF, retention or large encrypted-export throughput.
The default remains one task per worker. Add processes only with shared storage,
database capacity and measured memory headroom; the four-loop large fixture has
little benefit over two. No speculative intra-worker concurrency is introduced.

### Reproduction and raw evidence

Run `npm run benchmark:database -- optimized` under a test environment with a
new `bm_benchmark_` schema in a database whose name ends in `_test`, mock email,
memory storage and sending disabled. Run `-- report-index` for the separate
index experiment. Environment validation must pass normally; no build bypass is
used. The label selects an artifact name and experiment, not an automatic code
rollback. Repeating the historical baseline requires its matching source state;
each artifact records a hash of the measured files.

[Baseline](verification/performance/database-baseline.json),
[optimized](verification/performance/database-optimized.json) and
[report index experiment](verification/performance/database-report-index.json)
contain samples, query counts, result sizes, memory observations, plans, runtime
versions and source hashes. They contain no identifiers, SQL parameters,
credentials, message content or storage keys. Timing variation, small sample
counts for generation and shared-host measurements limit extrapolation.

## Catalogue eligibility and effective templates

The comparison starts at `9f93ba7f1bb7`, which already has the current review
checks and German publication rules. The read changes are at `579d1aa17806`.
Using the earlier main branch as a timing control for an uncached read would
compare different work.

Each arm ran in three fresh Node 26.14.0 processes against the same local
PostgreSQL 16.15 schema, with Prisma 7.10.1. The order was base, candidate,
candidate, base, base, candidate. Each process warmed all twelve operations
eight times, then interleaved them for 40 rounds. Times include the awaited
repository call and query instrumentation. Serialization and parity checks
follow the timer. The table pools 120 samples per arm and shows the median,
25th and 75th percentiles in brackets and the 95th percentile. These are local
measurements. The [run summary](verification/performance/catalogue.json)
also records each process median, result sizes and hashes.

| Read                     | Queries before → after | Before, median [IQR] · p95 (ms) | After, median [IQR] · p95 (ms) |
| ------------------------ | ---------------------: | ------------------------------: | -----------------------------: |
| All eligible             |                  5 → 5 |     18.63 [16.17–21.57] · 25.44 |    19.04 [17.18–21.18] · 25.51 |
| 1 in 2                   |                  5 → 5 |     18.90 [17.04–21.32] · 26.80 |    19.21 [17.80–21.50] · 25.09 |
| 1 in 3                   |                  5 → 5 |     18.86 [17.44–21.80] · 26.01 |    19.41 [17.10–21.62] · 24.66 |
| 1 in 4                   |                 10 → 5 |     37.14 [34.16–41.32] · 48.56 |    18.83 [16.62–21.46] · 25.70 |
| 1 in 16, first page only |                 15 → 5 |     53.12 [49.02–58.57] · 66.89 |    15.27 [13.79–17.44] · 20.16 |
| 1 in 16, complete result |                 20 → 5 |     64.77 [59.63–71.25] · 85.45 |    15.33 [13.64–17.33] · 20.54 |
| Cached DE context        |                  5 → 3 |         5.86 [5.19–6.48] · 9.26 |        4.08 [3.66–4.85] · 7.26 |
| Fresh DE context         |                  8 → 6 |       9.44 [8.24–10.76] · 14.13 |       8.10 [7.00–9.46] · 11.94 |
| Local email template     |                  2 → 2 |         2.94 [2.60–3.37] · 4.29 |        3.29 [2.76–3.93] · 5.15 |
| Postal template          |                  4 → 2 |         6.07 [5.20–6.87] · 8.73 |        3.86 [3.29–4.67] · 6.01 |
| Web form template        |                  4 → 2 |         5.35 [4.67–6.25] · 8.01 |        3.35 [2.73–3.95] · 4.98 |
| Suppression fallback     |                  8 → 2 |      11.35 [9.76–13.29] · 16.41 |        3.84 [3.18–4.60] · 6.26 |

Five groups of 320 brokers each mix eligible postal contacts with email-only
contacts on a deployment with broker email disabled. A complete walk checks
all IDs in order, rejects cursor loops and hashes every returned item. **All
five complete results matched.** The sparse first page changed from 18 items
with 2 on the next page to one page of 20. Compare the complete result for
this case. The first page alone does different work.

When only one broker in 16 qualified, fetching all 20 matches took five
queries instead of 20. The median fell from 64.77 to 15.33 ms. The same
prefilter eliminated a second batch at one in four. The three denser
groups still used five queries. Their medians rose by 0.31 to 0.55 ms
and the spreads overlapped. There is no demonstrated gain for these groups.

The ordered template lookup reduced round trips for postal and web form
fallbacks. A direct local email match still used two queries. Its median rose
from 2.94 to 3.29 ms with overlapping spreads. This is a tradeoff of ordering
all eligible scopes in one query. Keeping one selection path avoids a second
precedence rule for direct matches. Recheck that cost on deployments dominated
by local email templates.

The recommendation query rules out disabled email-only entries before the
bounded scan. It still checks the preferred route for every remaining broker,
including those with both email and portal contacts. The directory keeps its
full inventory. Two German postal plans now read their publications together,
then evaluate each right separately. A single ordered search for scoped and
shared templates preserves the local and channel fallback order. The
PostgreSQL integration suite exercises every channel and the pilot exceptions.

### Reproduce the comparison

Use two checkouts at the commits in the run summary. In each, use the pinned
Node version, frozen install and Prisma generation from [CONTRIBUTING.md](../CONTRIBUTING.md).
Configure the normal test environment with `NODE_ENV=test`, `EMAIL_PROVIDER=mock`,
`ALLOW_EXTERNAL_SENDING=false` and `STORAGE_BACKEND=memory`. Point both database
URLs at the same **disposable** database ending in `_test`, using the initially
empty schema `bm_benchmark_catalogue`. Apply `npx prisma migrate deploy`.
Copy the candidate's `tests/performance/catalogue.ts` into
`.tmp/probe-catalogue.ts` in both checkouts. Run
`node --import tsx .tmp/probe-catalogue.ts` once per process in the stated
order and save each JSON result separately. Use the same probe and schema
throughout. Retire the disposable database after comparing the results.

## Public JavaScript

The completed public-interface pass reduced encoded JavaScript transfer from
190,430 to 156,299 bytes over three cold Chromium runs. All public content and
FAQ behavior remain available. The method and raw totals are documented in
[interface verification](interface-verification.md#measured-javascript-transfer).

## October 12 artifact measurements

`npm run benchmark:database -- artifacts` now measures full JSON **and PDF**
report generation, lease-fenced publication, encrypted memory storage and
ownership-checked download at 100, 1,000 and 10,000 requests. The PDF signature
and complete processed-request count are checked; PDF text is not parsed. Mock
providers and disabled external sending remain mandatory. Synthetic queue jobs
are explicitly due before measurement to avoid a race with small database/host
clock skew. No production lease or queue behavior changed.

In this environment, nine warm samples at 10,000 requests had median generation
and download times of **1,643 ms (JSON)** and **2,704 ms (PDF)**. Median sampled
process RSS was approximately **368 MiB** and **343 MiB**, respectively. These
include encrypted storage and download with the memory backend, not remote S3
latency, real-provider delivery or a measurement of rendering fidelity. See
[raw artifact samples](verification/quality/database-artifacts.json).

A complete 10,000-request masked export reproduced the existing workload:
**4,950 ms**, **1,014 queries**, and **19,562,492 bytes** for the first sample;
median sampled process peak RSS was approximately **506 MiB**. Queries already use
250-record pages and explicit projections. The output still accumulates a complete
plaintext buffer before authenticated encryption/storage, and reports accumulate
all projected request rows. The storage interface currently accepts whole
buffers; true bounded streaming needs a reviewed encryption/storage protocol,
recovery and authenticated-download design rather than a cache of plaintext.

An experimental page-buffer serializer measured 4,874 ms with higher observed
RSS (531 MiB). That difference is too small to support a speed improvement; index
configuration and shared-host workloads also differ. **The serializer was
reverted.** No export speed or memory gain is claimed. The
[original samples](verification/quality/database-before.json) and
[discarded allocation experiment](verification/quality/database-allocation-experiment.json)
record counts, runtime/source hashes and measurement limits. The complete export
and encryption requirements are preserved.
