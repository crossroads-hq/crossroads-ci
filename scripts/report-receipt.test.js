// Synthetic buffers only. Run: node --test scripts/report-receipt.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { createReceipt, replayReceipt } = require("./report-receipt");

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const options = (queries = [{ query_id: "branches", kind: "branch" }], bounds) => ({
  provenance: "synthetic", run_reference: { operation: "branch" }, queries,
  ...(bounds ? { bounds } : {}),
});
function page(raw = "[]", overrides = {}) {
  const bytes = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
  return {
    query_id: "branches", capture_sequence: 1, page_ordinal: 1,
    raw_body_bytes: bytes, body_sha256: digest(bytes), byte_length: bytes.length,
    terminal: true, next_page_ordinal: null, ...overrides,
  };
}
function captured(pages = [page()], config = options()) {
  const receipt = createReceipt(config);
  for (const entry of pages) receipt.capturePage(entry);
  return receipt;
}
function incomplete(value) {
  assert.equal(value.manifest.state, "incomplete");
  assert.deepEqual(value.manifest.aggregates, []);
  assert.deepEqual(value.aggregate_bytes, []);
}

test("golden raw bytes and every digest survive capture and replay", () => {
  const first = Buffer.from(" []\n");
  const second = Buffer.from('[{"id":9007199254740993,"n":-0,"s":"\\u05d0","path":"a\\/b"}]');
  const receipt = captured([
    page(first, { terminal: false, next_page_ordinal: 2 }),
    page(second, { capture_sequence: 2, page_ordinal: 2 }),
  ]);
  const snapshot = receipt.snapshot();
  assert.equal(snapshot.manifest.state, "capture_complete_unaccepted");
  assert.deepEqual(snapshot.raw_pages, [first, second]);
  assert.deepEqual(snapshot.manifest.pages.map((p) => p.body_sha256), [
    "2f94202d54c40d31672f37d8ae33d957d6babb457cefa14565ee2713284b4280",
    "d03b2890820dc3aa0b5bc06bb1e6f388184165be4763b12a9c6afde884f47e1f",
  ]);
  assert.equal(snapshot.aggregate_bytes[0].toString(), '[ []\n,[{"id":9007199254740993,"n":-0,"s":"\\u05d0","path":"a\\/b"}]]');
  assert.equal(snapshot.manifest.aggregates[0].byte_length, 66);
  assert.equal(snapshot.manifest.aggregates[0].aggregate_sha256, "eb9aa31716f27cd8b326bb4ddd42aeb5b667e2337dfcf5e036d2aed3173deff9");
  assert.deepEqual(snapshot.manifest.aggregates[0].ordered_page_refs, [1, 2]);
  assert.deepEqual(replayReceipt(snapshot), snapshot);
});

test("preserves duplicate keys, exponent notation, escape variants and whitespace", () => {
  const raw = ' \r\n[{"x":1,"x":2,"n":1e+30,"z":-0,"a":"\\u0061","b":"a","u":"א","v":"\\u05d0","p":"a\\/b"}]\t ';
  const value = captured([page(raw)]).snapshot();
  assert.equal(value.aggregate_bytes[0].toString(), `[${raw}]`);
  assert.equal(value.aggregate_bytes[0].at(-1), 0x5d);
  assert.equal(value.manifest.aggregates[0].aggregate_sha256, digest(Buffer.from(`[${raw}]`)));
});

for (const [kind, raws] of [
  ["branch", ["[]", '[{"name":"fixture"}]']],
  ["pull_request", ["[]", '[{"number":7}]']],
  ["runner", ['{"total_count":0,"runners":[]}', '{"total_count":1,"runners":[{"id":7}]}']],
]) {
  test(`${kind} empty, populated and multi-page envelopes are real evidence`, () => {
    for (const raw of raws) {
      const value = captured([page(raw)], options([{ query_id: "branches", kind }])).snapshot();
      assert.equal(value.manifest.state, "capture_complete_unaccepted");
      assert.equal(value.aggregate_bytes[0].toString(), `[${raw}]`);
    }
    const value = captured(raws.map((raw, i) => page(raw, {
      capture_sequence: i + 1, page_ordinal: i + 1,
      terminal: i === 1, next_page_ordinal: i === 1 ? null : 2,
    })), options([{ query_id: "branches", kind }])).snapshot();
    assert.equal(value.aggregate_bytes[0].toString(), `[${raws.join(",")}]`);
  });
}

test("copies caller metadata, input bytes and all returned evidence", () => {
  const config = options();
  const input = page();
  const receipt = createReceipt(config);
  receipt.capturePage(input);
  config.queries[0].query_id = "changed";
  config.run_reference.operation = "runner";
  input.raw_body_bytes.fill(120);
  input.query_id = "changed";
  const output = receipt.snapshot();
  output.raw_pages[0].fill(120);
  output.aggregate_bytes[0].fill(120);
  output.manifest.pages[0].body_sha256 = "0".repeat(64);
  output.manifest.queries[0].kind = "runner";
  output.manifest.aggregates[0].ordered_page_refs.reverse().push(9);
  output.manifest.run_reference.operation = "runner";
  const fresh = receipt.snapshot();
  assert.equal(fresh.raw_pages[0].toString(), "[]");
  assert.equal(fresh.aggregate_bytes[0].toString(), "[[]]");
  assert.equal(fresh.manifest.queries[0].query_id, "branches");
  assert.equal(fresh.manifest.run_reference.operation, "branch");
  assert.deepEqual(fresh.manifest.aggregates[0].ordered_page_refs, [1]);
  const replayed = replayReceipt(fresh);
  fresh.raw_pages[0].fill(120);
  assert.equal(replayed.raw_pages[0].toString(), "[]");
});

test("zero pages, missing query coverage and missing terminal evidence stay incomplete", () => {
  incomplete(captured([]).snapshot());
  incomplete(captured([page("[]", { terminal: false, next_page_ordinal: 2 })]).snapshot());
  incomplete(captured([page()], options([
    { query_id: "branches", kind: "branch" }, { query_id: "prs", kind: "pull_request" },
  ])).snapshot());
});

test("global sequence supports interleaved queries with stable page references", () => {
  const value = captured([
    page("[]", { terminal: false, next_page_ordinal: 2 }),
    page("[]", { query_id: "prs", capture_sequence: 2 }),
    page("[]", { capture_sequence: 3, page_ordinal: 2 }),
  ], options([{ query_id: "branches", kind: "branch" }, { query_id: "prs", kind: "pull_request" }])).snapshot();
  assert.equal(value.manifest.state, "capture_complete_unaccepted");
  assert.deepEqual(value.manifest.aggregates.map((a) => a.ordered_page_refs), [[1, 3], [2]]);
});

for (const [name, override] of [
  ["sequence gap", { capture_sequence: 2 }], ["ordinal gap", { page_ordinal: 2 }],
  ["unknown query", { query_id: "other" }], ["wrong digest", { body_sha256: "0".repeat(64) }],
  ["wrong length", { byte_length: 3 }], ["absent terminal", { terminal: undefined }],
  ["terminal next page", { next_page_ordinal: 2 }],
  ["nonterminal without next", { terminal: false }],
  ["noncontiguous next", { terminal: false, next_page_ordinal: 3 }],
  ["unexpected metadata", { Authorization: "synthetic-forbidden" }],
]) {
  test(`rejects ${name} and cannot recover by dropping failed evidence`, () => {
    const receipt = captured([page("[]", override)]);
    incomplete(receipt.snapshot());
    receipt.capturePage(page());
    incomplete(receipt.snapshot());
    incomplete(replayReceipt(receipt.snapshot()));
  });
}

test("rejects duplicate pages and any page following a terminal page", () => {
  incomplete(captured([page(), page()]).snapshot());
  incomplete(captured([page(), page("[]", { capture_sequence: 2, page_ordinal: 2 })]).snapshot());
  incomplete(captured([
    page("[]", { terminal: false, next_page_ordinal: 2 }),
    page("[]", { capture_sequence: 2 }),
  ]).snapshot());
});

for (const raw of ["", " ", "null", "false", "1", '"[]"', "{}", "[", "[]{}", "[]x", "\uFEFF[]", Buffer.from([0x5b, 0xc3, 0x28, 0x5d])]) {
  test(`invalid array page ${JSON.stringify(raw)} is never empty evidence`, () => {
    incomplete(captured([page(raw)]).snapshot());
  });
}
for (const raw of ["{}", "[]", '{"runners":[]}', '{"total_count":0}', '{"total_count":0,"runners":null}', '{"total_count":-1,"runners":[]}', '{"total_count":0,"runners":[{}]}']) {
  test(`invalid runner envelope ${raw} is incomplete`, () => {
    incomplete(captured([page(raw)], options([{ query_id: "branches", kind: "runner" }])).snapshot());
  });
}

test("proposed bounds fail closed at the first excess without truncation", () => {
  assert.equal(captured([page()], options(undefined, { page_bytes: 2, total_capture_bytes: 2 })).snapshot().manifest.state, "capture_complete_unaccepted");
  incomplete(captured([page("[0]")], options(undefined, { page_bytes: 2 })).snapshot());
  incomplete(captured([
    page("[]", { terminal: false, next_page_ordinal: 2 }),
    page("[]", { capture_sequence: 2, page_ordinal: 2 }),
  ], options(undefined, { total_capture_bytes: 3 })).snapshot());
  incomplete(captured([
    page("[]", { terminal: false, next_page_ordinal: 2 }),
    page("[]", { capture_sequence: 2, page_ordinal: 2 }),
  ], options(undefined, { pages_per_query: 1 })).snapshot());
  incomplete(captured([], options([{ query_id: "a", kind: "branch" }, { query_id: "b", kind: "branch" }], { queries_per_receipt: 1 })).snapshot());
  for (const bounds of [{ page_bytes: 0 }, { page_bytes: 8388609 }, { total_capture_bytes: Infinity }, { unknown: 1 }]) {
    incomplete(captured([], options(undefined, bounds)).snapshot());
  }
});

test("synthetic provenance and allowlisted references reject fabricated runtime claims", () => {
  for (const config of [
    { ...options(), provenance: "observed" }, { ...options(), accepted: true },
    { ...options(), run_reference: { operation: "branch", token: "fixture" } },
    { ...options(), run_reference: { operation: "branch", workflow_sha: "short" } },
    options([]), options([{ query_id: "same", kind: "branch" }, { query_id: "same", kind: "runner" }]),
  ]) incomplete(captured([], config).snapshot());
});

for (const [name, mutate] of [
  ["byte replacement", (s) => { s.raw_pages[0] = Buffer.from("[0]"); }],
  ["terminal-page removal", (s) => { s.raw_pages.pop(); s.manifest.pages.pop(); }],
  ["reordered pages", (s) => { s.raw_pages.reverse(); s.manifest.pages.reverse(); }],
  ["aggregate replacement", (s) => { s.aggregate_bytes[0] = Buffer.from("[]"); }],
  ["forged completeness", (s) => { s.manifest.pages.at(-1).terminal = false; s.manifest.pages.at(-1).next_page_ordinal = 3; }],
  ["forged page refs", (s) => { s.manifest.aggregates[0].ordered_page_refs.reverse(); }],
  ["wrong construction", (s) => { s.manifest.aggregates[0].construction_version = "other/1"; }],
  ["wrong aggregate digest", (s) => { s.manifest.aggregates[0].aggregate_sha256 = "0".repeat(64); }],
  ["unknown manifest field", (s) => { s.manifest.accepted = true; }],
  ["sparse aggregate buffers", (s) => { s.aggregate_bytes = new Array(1); }],
  ["caller-overridden array every", (s) => { s.aggregate_bytes = [Buffer.from("[]")]; s.aggregate_bytes.every = () => true; }],
  ["caller-overridden buffer equality", (s) => { s.aggregate_bytes[0] = Buffer.from("[]"); s.aggregate_bytes[0].equals = () => true; }],
  ["accessor aggregate buffer", (s) => { Object.defineProperty(s.aggregate_bytes, 0, { get: () => { throw new Error("caller accessor executed"); } }); }],
  ["accessor aggregate metadata", (s) => { Object.defineProperty(s.manifest.aggregates[0], "query_id", { get: () => { throw new Error("caller accessor executed"); } }); }],
  ["accessor raw page slot", (s) => { Object.defineProperty(s.raw_pages, 0, { get: () => { throw new Error("caller accessor executed"); } }); }],
  ["accessor page metadata slot", (s) => { Object.defineProperty(s.manifest.pages, 0, { get: () => { throw new Error("caller accessor executed"); } }); }],
  ["accessor page reference", (s) => { Object.defineProperty(s.manifest.aggregates[0].ordered_page_refs, 0, { get: () => { throw new Error("caller accessor executed"); } }); }],
]) {
  test(`replay mutation canary: ${name}`, () => {
    const s = captured([
      page("[]", { terminal: false, next_page_ordinal: 2 }),
      page("[1]", { capture_sequence: 2, page_ordinal: 2 }),
    ]).snapshot();
    mutate(s);
    incomplete(replayReceipt(s));
  });
}

test("forged complete state with no pages is incomplete", () => {
  const s = captured([]).snapshot();
  s.manifest.state = "capture_complete_unaccepted";
  incomplete(replayReceipt(s));
  for (const value of [null, {}, [], { manifest: {} }]) incomplete(replayReceipt(value));
});

test("rejects accessor query slots and caller-defined array iteration without executing them", () => {
  const queries = [{ query_id: "branches", kind: "branch" }];
  Object.defineProperty(queries, 0, { get: () => { throw new Error("caller accessor executed"); } });
  incomplete(captured([], options(queries)).snapshot());
  const s = captured().snapshot();
  s.manifest.pages.entries = () => { throw new Error("caller method executed"); };
  incomplete(replayReceipt(s));
});
