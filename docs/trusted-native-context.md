# Bounded native PR-context capture

`scripts/trusted-native-context.cjs` is an unused, self-contained Node-builtins
acquisition CLI. It reads runner environment fields and one event file. A valid
PR produces `captured_unaccepted`; this does not authenticate the environment,
select a trusted workflow, execute a checkout, or pass a merge gate. Fabricated
local inputs can produce that same explicitly unaccepted result.

There is no workflow/action/configuration integration. The existing comparator,
inert graph and all CI routing and gate behavior are unchanged. This is partial
PR acquisition, not a completed two-event native-context leaf.

## Invocation and fixed profile

Run with zero arguments:

```sh
node scripts/trusted-native-context.cjs
```

The identical source bytes also run through `node -` with source on stdin.
Stdin supplies program bytes only, never event JSON. No flags, policy file,
package, token, HTTP route, retry, production child process, or workflow-output
write exists. Other environment names cannot configure the program. Trust in
the Node executable and its startup configuration is a later toolchain gate.

The source-owned profile fixes repository ID `1343918015`, full name
`crossroads-hq/crossroads-ci`, workflow path
`.github/workflows/trusted-pr-validation.yml`, base `refs/heads/main`, job ID
`context`, and graph version `dyr01-s2-v1`. There is no expected future source
SHA: `GITHUB_WORKFLOW_SHA` is an observation awaiting external selection checks.

## Native inputs and identity mapping

The program reads each of these environment properties once; it never enumerates
environment or reads tokens, workspace, caches, artifacts, `GITHUB_ENV`, or
`GITHUB_OUTPUT`.

| Environment field | Treatment |
| --- | --- |
| `GITHUB_REPOSITORY_ID`, `GITHUB_REPOSITORY` | Canonical positive decimal string ID and exact full name; both match the fixed target. |
| `GITHUB_EVENT_NAME` | Only `pull_request` can capture. `merge_group` holds before event-file I/O or PR-only base-field validation. Other events hold. |
| `GITHUB_EVENT_PATH` | Absolute path to the single bounded event file. |
| `GITHUB_SHA` | Full lowercase 40-hex PR event merge-candidate SHA; preserved separately from payload head/base and observed workflow source. |
| `GITHUB_REF` | Exact `refs/pull/<number>/merge`. |
| `GITHUB_BASE_REF` | PR-only required text, exactly `main`; no requirement for a held merge group. |
| `GITHUB_RUN_ID`, `GITHUB_RUN_ATTEMPT` | Canonical positive decimal strings, preserved without numeric conversion. |
| `GITHUB_WORKFLOW_REF` | Literal `<fixed full name>/<fixed workflow path>@` prefix plus nonempty suffix. The suffix is locator metadata, not selected revision or candidate-ref equality. |
| `GITHUB_WORKFLOW_SHA` | Observed full lowercase 40-hex source SHA, with no missing-value or self-hash fallback. |
| `GITHUB_JOB` | Must equal `context`. |

For a PR, require `pull_request.number`, `pull_request.head.sha`,
`pull_request.base.sha`, `pull_request.base.ref`, and both
`pull_request.{head,base}.repo.{id,full_name}`. The two repository tuples must
match the fixed same-repository profile. Null, deleted, missing, forked or
malformed identities hold. If top-level `number` exists it must equal the PR
number. Only exact payload base ref `main` normalizes to `refs/heads/main`.

Before numeric conversion, each PR number and repository ID raw JSON token must
match `[1-9][0-9]*`, contain at most 16 digits and be at most
`9007199254740991` by exact digit comparison. Decimal/exponent spellings and
rounded fractional values cannot authorize identities. Decoded-key array paths
keep escaped/dotted keys distinct. Native environment IDs remain strings and
may exceed JavaScript's numeric range, within the text bound.

The PR event SHA supplies both `event_sha` and the **declared instruction**
`checkout_sha`. Neither head SHA, payload `merge_commit_sha`, REST `head_sha`, nor
a later mutable ref can replace it. No checkout or tested-byte observation is
made. Unrelated payload fields are ignored and never emitted. These are policy
presence/type checks; no claim that every provider payload necessarily satisfies
them is made.

## Bounded file acquisition and JSON

Every required native text field is nonempty and at most 1,024 UTF-8 bytes.
The event file is at most 256 KiB. Before opening, `lstat` must identify a regular
non-symlink file. One read-only open uses `O_RDONLY | O_NOFOLLOW | O_NONBLOCK`;
missing safe-open constants hold. Descriptor and path checks compare regular
type, device/inode, mode, size, modification and change timestamps before/after
the bounded read sequence. Detected replacement, growth, truncation or change
holds. A raced FIFO is rejected without waiting for a writer. The read buffer
contains at most the limit plus one detection byte; no retry or other file is
read. This bounds acquisition, without proving arbitrary host-filesystem
authenticity or eliminating every hostile concurrent filesystem behavior.

UTF-8 decoding is fatal. JSON must be one object, with no trailing data,
duplicate decoded object keys anywhere, malformed strings/tokens or containers
nested deeper than 64 (root object is depth one). A complete structural scan
checks raw identity tokens before full JSON parsing. A last-key-wins parse or a
safe-integer check after rounding is insufficient. Extra unrelated JSON data is
allowed inside these resource and grammar bounds.

## Closed result and exit contract

Usable stdout receives one JSON record plus newline, at most 16 KiB. There is
no raw-input diagnostic on stderr, filesystem output, or workflow output.
Consumers must require **exit zero plus one complete schema-valid record**.
Partial output, a complete-looking record with nonzero exit, or a fixed held
record never establishes acceptance.

A capture has exactly these keys and primitive shapes:

```text
{
  schema_version: 1,
  state: "captured_unaccepted",
  context: {
    schema_version: 1,
    target_repository_id: <native decimal string>,
    source: { repository_id: <same validated target ID>,
              path: ".github/workflows/trusted-pr-validation.yml",
              sha: <observed GITHUB_WORKFLOW_SHA> },
    event: "pull_request",
    run: { id: <native decimal string>, attempt: <native decimal string> },
    candidate: {
      kind: "pull_request", pull_request_number: <canonical decimal string>,
      head_sha: <payload head>, base_sha: <payload base>,
      base_ref: "refs/heads/main", event_sha: <GITHUB_SHA>,
      checkout_sha: <same declared GITHUB_SHA>, ref: <GITHUB_REF>
    }
  },
  provenance: {
    graph_version: "dyr01-s2-v1", workflow_ref: <observed locator>,
    source_repository_id_basis: "FIXED_SAME_REPOSITORY_PROFILE",
    external_source_selection: "UNVERIFIED",
    checkout_binding: "DECLARED_NOT_EXECUTED",
    native_execution_acceptance: "UNVERIFIED"
  }
}
```

The derived source repository ID is explicitly labeled; no qualified separate
native workflow-source numeric ID field is assumed. `context` uses the
comparator's vocabulary but is not authenticated expected policy. There are no
`jobs`, manufactured job results, or comparator invocation. Provenance and graph
metadata remain outside that comparator context.

A hold contains exactly
`{ "schema_version": 1, "state": "held", "reason": "<fixed code>" }`, with
no context/provenance. Holds exit 2. Capture exits 0 only after successful stream
completion. Write/flush/EPIPE failure exits 2 without appending a second fallback
record after any partial output; delivered JSON cannot be promised on broken
stdout. Unexpected capture exceptions use `CAPTURE_IO_FAILURE` without an error
message or stack.

Failure precedence is:

1. `INVALID_INVOCATION`: any program argument.
2. `INVALID_NATIVE_CONTEXT`: missing/oversized common text, malformed native
   decimal strings, or missing/oversized PR-only base text after event dispatch.
3. `UNSUPPORTED_EVENT`: including push, pull-request-target and dispatch events.
4. `UNQUALIFIED_MERGE_GROUP`: before target/source checks, event-file I/O or
   unqualified nested/base fields. Missing/empty PR-only base cannot preempt it.
5. `WRONG_TARGET`: fixed target tuple mismatch.
6. `WRONG_SOURCE`: wrong job, locator ownership/path/suffix or workflow SHA.
7. `INVALID_EVENT_FILE`: unsafe/relative/unreadable/oversized/changed file,
   malformed UTF-8, JSON grammar, duplicate keys or depth.
8. `WRONG_PR_IDENTITY`: missing/unsafe/conflicting PR or repository identities.
9. `WRONG_CANDIDATE`: head/base/event SHA, exact merge ref or base mismatch.
10. `CAPTURE_IO_FAILURE`: unexpected capture exception or output bound failure;
    unusable stdout fails nonzero without promising a delivered reason record.

## Integration boundary and remaining gates

Future use requires literal exact reviewed source inside the externally selected
immutable **root** workflow's first trusted context step, before any candidate
checkout, local action, install hook, cache, artifact or untrusted step. That
separate integration must reconcile literal executed bytes and external
repository/path/full-SHA selection. Candidate-file loading is forbidden. Merely
shipping this standalone file does not supply that boundary. Reusable callee
`github` context belongs to its caller; the CLI cannot detect/authenticate every
callee or prove its own origin.

Merge groups remain unqualified and always hold, with no guessed base fields,
PR substitute, N/A or skipped-work acceptance. Extending them requires the
separate primary payload/base-field receipt. Further gates include external
source selection/readback, inline byte identity, event snapshot/attempt and
currentness, complete evaluator/descendant coverage, actual checkout/tested
bytes, separate fresh hosted execution, fixed configuration/action/tool/host
closure, bypass and adversarial merge blocking, and owner/runtime/operational
acceptance. This source addition changes no graph/configuration status. Selected
ShellCheck build provenance and the deferred audit remain unresolved.

## Focused verification

```sh
node --check scripts/trusted-native-context.cjs
node --check scripts/trusted-native-context.test.js
node --test scripts/trusted-native-context.test.js scripts/trusted-gate-policy.test.js
```

Tests run the actual file and exact stdin source against controlled temporary
events/environments. They cover identity mutations/raw rounding, UTF-8,
duplicates/escaped keys, depth and byte boundaries, safe descriptor I/O,
writerless and raced FIFOs, replacement/growth/read faults, unused-environment
poison, closed output, and failed writes/flush/broken pipes. Test-only `mkfifo`
creates explicit POSIX fixtures; preloads/VM instrumentation inject faults and
observe allowed I/O without adding a production loader or dependency. Timeouts
fail tests rather than accepting cancellation as FIFO evidence. Local fixture
results prove bounded program behavior, never provider authentication or native
closure.
