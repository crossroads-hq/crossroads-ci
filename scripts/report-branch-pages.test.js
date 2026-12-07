// Synthetic, in-memory fixtures only. No real transport or operational consumer.
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { createRequire } = require("node:module");
const vm = require("node:vm");
const { captureBranchPages, replayBranchPages } = require("./report-branch-pages");

const config = (extra = {}) => ({
  provenance: "synthetic", repository: { owner: "fixture-owner", name: "example.repo", id: "12345" },
  query_kind: "branches", ...extra,
});
const initial = "https://api.github.com/repos/fixture-owner/example.repo/branches?per_page=100&page=1";
const pageURL = (page) => initial.replace("&page=1", `&page=${page}`);
const link = (url, rel = "next") => `<${url}>; rel="${rel}"`;
const response = (url, header = null, bytes = "[]", extra = {}) => ({
  url, status: 200, headers: { link: header, request_id: "FIXTURE:123" },
  body_bytes: Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes), ...extra,
});
function fixture(responses, urls = responses.map((r) => r.url)) {
  let calls = 0;
  let unexpected = 0;
  return {
    transport: async (request) => {
      const i = calls++;
      if (i >= responses.length || !Object.isFrozen(request) ||
          JSON.stringify(request) !== JSON.stringify({ method: "GET", url: urls[i] })) {
        unexpected++;
        throw new Error("UNEXPECTED_FIXTURE_REQUEST");
      }
      return responses[i];
    },
    check: (expected) => { assert.equal(unexpected, 0); assert.equal(calls, expected); },
    count: () => calls,
  };
}
function incomplete(value, failure) {
  assert.equal(value.state, "incomplete");
  assert.equal(value.receipt, null);
  assert.deepEqual(value.exchanges, []);
  if (failure) assert.equal(value.failure, failure);
}
const clone = (value) => {
  if (Buffer.isBuffer(value)) return Buffer.from(value);
  if (Array.isArray(value)) return value.map(clone);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clone(v)]));
  return value;
};

// These assertions fail if the empty-page/byte preservation/complete-chain guards weaken.
test("empty array is complete but unaccepted; replay is pure and copy isolated", async () => {
  const f = fixture([response(initial)]);
  const saved = await captureBranchPages(config(), f.transport);
  f.check(1);
  assert.equal(saved.state, "capture_complete_unaccepted");
  assert.equal(saved.failure, null);
  assert.equal(saved.receipt.manifest.run_reference.operation, "branch");
  assert.deepEqual(saved.receipt.manifest.queries, [{ query_id: "branches", kind: "branch" }]);
  assert.equal(saved.receipt.aggregate_bytes[0].toString(), "[[]]");
  const replay = replayBranchPages(saved);
  assert.deepEqual(replay, saved);
  saved.receipt.raw_pages[0].fill(120);
  saved.config.repository.name = "changed";
  assert.equal(replay.receipt.raw_pages[0].toString(), "[]");
  assert.equal(replay.config.repository.name, "example.repo");
});

test("all fixed query descriptors encode head as data and keep filters fixed", async () => {
  for (const [query_kind, head_branch, expected] of [
    ["branches", undefined, initial],
    ["open_pull_requests", undefined, initial.replace("branches?", "pulls?state=open&")],
    ["branch_pull_requests", "feature/א, &+#?%", initial.replace("branches?", "pulls?state=all&head=fixture-owner%3Afeature%2F%D7%90%2C+%26%2B%23%3F%25&")],
  ]) {
    const c = config({ query_kind, ...(head_branch === undefined ? {} : { head_branch }) });
    const f = fixture([response(expected)]);
    const saved = await captureBranchPages(c, f.transport);
    f.check(1);
    assert.equal(saved.state, "capture_complete_unaccepted");
    assert.deepEqual(replayBranchPages(saved), saved);
    assert.equal(saved.receipt.manifest.queries[0].kind, query_kind === "branches" ? "branch" : "pull_request");
  }
});

test("short and empty pages follow next; golden original bytes survive aggregation", async () => {
  const a = " []\n";
  const b = '[{"id":9007199254740993,"n":-0,"s":"\\u05d0","path":"a\\/b"}]';
  const f = fixture([response(initial, link(pageURL(2)), a), response(pageURL(2), null, b)]);
  const saved = await captureBranchPages(config(), f.transport);
  f.check(2);
  assert.equal(saved.state, "capture_complete_unaccepted");
  assert.deepEqual(saved.receipt.raw_pages.map((b) => b.toString()), [a, b]);
  assert.equal(saved.receipt.aggregate_bytes[0].toString(), `[${a},${b}]`);
  assert.equal(saved.receipt.manifest.aggregates[0].aggregate_sha256, "eb9aa31716f27cd8b326bb4ddd42aeb5b667e2337dfcf5e036d2aed3173deff9");
  assert.deepEqual(replayBranchPages(saved), saved);
});

test("numeric aliases, reordered parameters, default port and relative references are scoped", async () => {
  const second = "https://api.github.com/repositories/12345/branches?page=2&per_page=100";
  const third = "https://api.github.com/repositories/12345/branches?per_page=100&page=3";
  const header = `${link(second)}, ${link(pageURL(3), "last")}, ${link(initial, "first")}`;
  const f = fixture([
    response(initial, header),
    response(second, `${link("?per_page=100&page=3")}, ${link("/repos/fixture-owner/example.repo/branches?per_page=100&page=1", "prev")}`),
    response(third, `${link("https://api.github.com:443/repos/fixture-owner/example.repo/branches?per_page=100&page=3", "last")}, ${link(second, "prev")}`),
  ]);
  const saved = await captureBranchPages(config(), f.transport);
  f.check(3);
  assert.equal(saved.state, "capture_complete_unaccepted");
  assert.deepEqual(replayBranchPages(saved), saved);
});

test("comma inside a target is query data, never a Link delimiter", async () => {
  const c = config({ query_kind: "branch_pull_requests", head_branch: "a,b" });
  const first = initial.replace("branches?", "pulls?state=all&head=fixture-owner%3Aa%2Cb&");
  const next = first.replace("&page=1", "&page=2").replace("%2C", ",");
  const f = fixture([response(first, link(next)), response(next)]);
  assert.equal((await captureBranchPages(c, f.transport)).state, "capture_complete_unaccepted");
  f.check(2);
});

const invalidTargets = [
  "http://api.github.com/repos/fixture-owner/example.repo/branches?per_page=100&page=2",
  pageURL(2).replace("api.github.com", "foreign.invalid"),
  pageURL(2).replace("api.github.com", "api.github.com.foreign.invalid"),
  pageURL(2).replace("https://", "https://user@"),
  pageURL(2).replace("api.github.com", "api.github.com:444"),
  `${pageURL(2)}#`, `${pageURL(2)}#fragment`,
  pageURL(2).replace("example.repo", "other"),
  pageURL(2).replace("fixture-owner", "other"),
  pageURL(2).replace("/repos/fixture-owner/example.repo", "/repositories/999"),
  pageURL(2).replace("/repos/fixture-owner/example.repo", "/repositories/012345"),
  pageURL(2).replace("/branches?", "/pulls?"),
  pageURL(2).replace("per_page=100", "per_page=99"),
  `${pageURL(2)}&state=open`, `${pageURL(2)}&page=2`, `${pageURL(2)}&%70age=2`,
  pageURL(2).replace("page=2", "page=02"), pageURL(2).replace("page=2", "page=0"),
  pageURL(2).replace("page=2", "page=9007199254740993"),
  pageURL(2).replace("page=2", "page=3"), pageURL(2).replace("page=2", "page=1"),
  pageURL(2).replace("/branches", "/./branches"),
  pageURL(2).replace("/branches", "/x/../branches"),
  pageURL(2).replace("example.repo", "example%2erepo"),
  pageURL(2).replace("/branches", "%2fbranches"),
  pageURL(2).replace("/branches", "/%2e/branches"),
  pageURL(2).replace("/branches", "\\branches"),
  pageURL(2).replace("https://", "https:////"),
  ` ${pageURL(2)}`, `${pageURL(2)}\n`, `${pageURL(2)}&x=%ZZ`,
];
for (const target of invalidTargets) {
  test(`reject scoped URL violation ${JSON.stringify(target)} before another fixture request`, async () => {
    const f = fixture([response(initial, link(target))]);
    incomplete(await captureBranchPages(config(), f.transport));
    f.check(1);
  });
}

for (const header of [
  "", " ", "garbage", `<${pageURL(2)}>`, `${link(pageURL(2))},`,
  `${link(pageURL(2))}, ${link(pageURL(2))}`,
  `<${pageURL(2)}>; rel="next prev"`, `<${pageURL(2)}>; rel="unknown"`,
  `<${pageURL(2)}>; title="a,b"; rel="next"`,
  `<${pageURL(2)}>; rel="next"; rel="last"`,
  `<${pageURL(2)}>; rel="next,prev"`,
  link(pageURL(3), "last"),
  `${link(pageURL(2))}, ${link(initial, "last")}`,
  link(initial, "prev"), link(pageURL(2), "first"),
]) {
  test(`malformed, unsupported or contradictory Link ${JSON.stringify(header)}`, async () => {
    const f = fixture([response(initial, header)]);
    incomplete(await captureBranchPages(config(), f.transport));
    f.check(1);
  });
}

for (const status of [301, 302, 304, 206, 401, 403, 404, 429, 500, "200"]) {
  test(`status ${status} is incomplete`, async () => {
    const f = fixture([response(initial, null, "[]", { status })]);
    incomplete(await captureBranchPages(config(), f.transport), "invalid_response");
    f.check(1);
  });
}
for (const body of [Buffer.alloc(0), Buffer.from(" "), Buffer.from("{}"), Buffer.from("null"), Buffer.from("["), Buffer.from([0xc0, 0xaf]), Buffer.from([0xef, 0xbb, 0xbf, 0x5b, 0x5d]), "[]", null]) {
  test(`invalid array body ${JSON.stringify(body)} stays incomplete`, async () => {
    const f = fixture([response(initial, null, "[]", { body_bytes: body })]);
    incomplete(await captureBranchPages(config(), f.transport));
    f.check(1);
  });
}

test("failed/missing fixture response and response URL drift have static private diagnostics", async () => {
  for (const transport of [
    () => { throw new Error("PRIVATE_SENTINEL"); },
    async () => { throw { message: "PRIVATE_SENTINEL", stack: "PRIVATE_SENTINEL" }; },
    async () => undefined,
    async () => response("PRIVATE_SENTINEL", null, "PRIVATE_SENTINEL"),
    async () => response(initial, "PRIVATE_SENTINEL", "PRIVATE_SENTINEL"),
  ]) {
    const saved = await captureBranchPages(config(), transport);
    incomplete(saved);
    assert.equal(JSON.stringify(saved).includes("PRIVATE_SENTINEL"), false);
  }
  const f = fixture([response(initial, link(pageURL(2))), undefined], [initial, pageURL(2)]);
  incomplete(await captureBranchPages(config(), f.transport));
  f.check(2);
});

test("lower-only bounds stop before requests when the remaining chain cannot fit", async () => {
  for (const bounds of [{ pages_per_query: 1 }, { total_capture_bytes: 2 }]) {
    const f = fixture([response(initial, link(pageURL(2)))]);
    incomplete(await captureBranchPages(config({ bounds }), f.transport), "bounds_exceeded");
    f.check(1);
  }
  for (const bounds of [{ page_bytes: 1 }, { total_capture_bytes: 1 }, { url_bytes: 10 }]) {
    const f = fixture([]);
    incomplete(await captureBranchPages(config({ bounds }), f.transport), "bounds_exceeded");
    f.check(0);
  }
  for (const [bounds, r] of [
    [{ page_bytes: 2 }, response(initial, null, "[0]")],
    [{ link_bytes: 1 }, response(initial, link(pageURL(2)))],
  ]) {
    const f = fixture([r]);
    incomplete(await captureBranchPages(config({ bounds }), f.transport), "bounds_exceeded");
    f.check(1);
  }
  for (const bounds of [{ pages_per_query: 101 }, { page_bytes: 8388609 }, { total_capture_bytes: 268435457 }, { url_bytes: 16385 }, { link_bytes: 65537 }, { head_branch_bytes: 4097 }, { page_bytes: 0 }, { extra: 1 }]) {
    const f = fixture([]);
    incomplete(await captureBranchPages(config({ bounds }), f.transport), "invalid_config");
    f.check(0);
  }
});

test("config is copied before await; response metadata and bytes before next fixture call", async () => {
  const c = config();
  const first = response(initial, link(pageURL(2)), " []\n");
  let calls = 0;
  const saved = await captureBranchPages(c, async (request) => {
    calls++;
    if (calls === 1) {
      c.repository.name = "changed";
      c.query_kind = "open_pull_requests";
      return first;
    }
    assert.equal(request.url, pageURL(2));
    first.body_bytes.fill(120);
    first.headers.link = "changed";
    first.headers.request_id = "changed";
    first.url = "changed";
    return response(pageURL(2));
  });
  assert.equal(calls, 2);
  assert.equal(saved.state, "capture_complete_unaccepted");
  assert.equal(saved.receipt.raw_pages[0].toString(), " []\n");
  assert.equal(saved.exchanges[0].response.headers.link, link(pageURL(2)));
  assert.equal(saved.exchanges[0].response.headers.request_id, "FIXTURE:123");
  assert.equal(saved.config.repository.name, "example.repo");
});

test("closed own-data config/response records reject accessors without invoking them", async () => {
  let reads = 0;
  const getter = { enumerable: true, get() { reads++; throw new Error("PRIVATE_SENTINEL"); } };
  const configs = [config({ extra: true }), config({ head_branch: "x" }), config({ query_kind: "other" }), config({ provenance: "live" })];
  for (const key of ["repository", "bounds", "query_kind"]) {
    const c = config(); Object.defineProperty(c, key, getter); configs.push(c);
  }
  for (const repository of [{ owner: "../x", name: "repo", id: "1" }, { owner: "fixture", name: "..", id: "1" }, { owner: "fixture", name: "repo", id: "0" }, { owner: "fixture", name: "repo", id: 12345 }]) configs.push(config({ repository }));
  const badRepo = config(); Object.defineProperty(badRepo.repository, "id", getter); configs.push(badRepo);
  for (const head_branch of ["", "\ud800", "x".repeat(4097)]) configs.push(config({ query_kind: "branch_pull_requests", head_branch }));
  for (const c of configs) {
    const f = fixture([]); incomplete(await captureBranchPages(c, f.transport), "invalid_config"); f.check(0);
  }
  const responses = [response(initial, null, "[]", { extra: "PRIVATE_SENTINEL" }), response(initial, undefined)];
  responses[1].headers = { request_id: null };
  for (const key of ["url", "headers", "body_bytes"]) {
    const r = response(initial); Object.defineProperty(r, key, getter); responses.push(r);
  }
  const h = response(initial); Object.defineProperty(h.headers, "link", getter); responses.push(h);
  responses.push(response(initial, null, "[]", { headers: { link: null, request_id: "bad\nID" } }));
  for (const r of responses) {
    const f = fixture([r], [initial]); incomplete(await captureBranchPages(config(), f.transport)); f.check(1);
  }
  assert.equal(reads, 0);
});

test("pure replay rejects forged completeness and every binding mutation", async () => {
  const f = fixture([response(initial, link(pageURL(2))), response(pageURL(2))]);
  const original = await captureBranchPages(config(), f.transport);
  assert.equal(original.state, "capture_complete_unaccepted");
  for (const mutate of [
    (v) => { v.state = "accepted"; },
    (v) => { v.failure = "ignored"; },
    (v) => { v.config.repository.id = "99"; },
    (v) => { v.config.repository.name = "other"; },
    (v) => { v.exchanges[0].request.url = pageURL(2); },
    (v) => { v.exchanges[0].response.headers.link = null; },
    (v) => { v.exchanges[0].response.headers.link += `, ${link(initial, "first")}`; },
    (v) => { v.exchanges[0].response.headers.request_id = "ALTERED"; },
    (v) => { v.exchanges[0].terminal = true; },
    (v) => { v.exchanges[0].next_url = null; },
    (v) => { v.exchanges[0].page_ref = 2; },
    (v) => { v.exchanges[0].body_sha256 = "0".repeat(64); },
    (v) => { v.exchanges[0].byte_length++; },
    (v) => { v.receipt.raw_pages[0][0] = 120; },
    (v) => { v.receipt.aggregate_bytes[0][0] = 120; },
    (v) => { v.receipt.manifest.queries[0].kind = "runner"; },
    (v) => { v.receipt.manifest.run_reference.operation = "runner"; },
    (v) => { v.receipt.manifest.aggregates[0].ordered_page_refs.reverse(); },
    (v) => { v.exchanges.reverse(); },
    (v) => { v.exchanges.pop(); v.receipt.raw_pages.pop(); },
    (v) => { delete v.exchanges[0]; },
    (v) => { v.exchanges.extra = true; },
    (v) => { v.receipt.raw_pages = new Array(2); },
    (v) => { v.receipt.manifest.pages[0].extra = true; },
  ]) { const changed = clone(original); mutate(changed); incomplete(replayBranchPages(changed)); }
  let reads = 0;
  for (const target of [
    (v) => v, (v) => v.config, (v) => v.config.repository,
    (v) => v.exchanges[0], (v) => v.exchanges[0].response.headers,
    (v) => v.receipt.manifest.pages[0], (v) => v.receipt.manifest.aggregates[0],
    (v) => v.receipt.aggregate_bytes,
  ]) {
    const changed = clone(original);
    Object.defineProperty(target(changed), "extra", { enumerable: true, get() { reads++; throw new Error("PRIVATE_SENTINEL"); } });
    incomplete(replayBranchPages(changed));
  }
  assert.equal(reads, 0);
  incomplete(replayBranchPages({ state: "capture_complete_unaccepted" }));
  f.check(2);
});

// Load trusted source mutation copies; allow only the passive dependencies.
function load(source) {
  const allowed = new Set(["node:crypto", "node:util", "./report-receipt"]);
  const localRequire = createRequire(__filename);
  const module = { exports: {} };
  const guardedRequire = (name) => {
    assert.ok(allowed.has(name), `unexpected import ${name}`); return localRequire(name);
  };
  // Trusted source mutation canaries use the current realm, as E1a's closed
  // records intentionally do not accept cross-realm prototypes. This is not a sandbox.
  const execute = vm.compileFunction(source,
    ["require", "module", "process", "fetch", "setTimeout", "setInterval", "console"]);
  execute(guardedRequire, module, undefined, undefined, undefined, undefined, undefined);
  return module.exports;
}

test("import is passive and exports only callable capture and pure replay", () => {
  const source = readFileSync(require.resolve("./report-branch-pages"), "utf8");
  const exports = load(source);
  assert.deepEqual(Object.keys(exports).sort(), ["captureBranchPages", "replayBranchPages"]);
  assert.equal(typeof exports.captureBranchPages, "function");
  assert.equal(typeof exports.replayBranchPages, "function");
});

test("conditional PR links cannot drift head/state or drop fixed query data", async () => {
  const c = config({ query_kind: "branch_pull_requests", head_branch: "feature/א" });
  const first = initial.replace("branches?", "pulls?state=all&head=fixture-owner%3Afeature%2F%D7%90&");
  const next = first.replace("&page=1", "&page=2");
  for (const target of [next.replace("state=all", "state=open"), next.replace("fixture-owner%3A", "other%3A"), next.replace("%D7%90", "%EF%BF%BD"), next.replace("&head=fixture-owner%3Afeature%2F%D7%90", ""), next.replace("%D7%90", "%C0%AF")]) {
    const f = fixture([response(first, link(target))]);
    incomplete(await captureBranchPages(c, f.transport), "invalid_link"); f.check(1);
  }
});

test("a last-page claim cannot be contradicted by later navigation", async () => {
  const f = fixture([
    response(initial, `${link(pageURL(2))}, ${link(pageURL(2), "last")}`),
    response(pageURL(2), link(pageURL(3))),
  ]);
  incomplete(await captureBranchPages(config(), f.transport), "invalid_link");
  f.check(2);
});

test("lower head/url/total bounds and the exact page limit have no successful prefix", async () => {
  const f = fixture([]);
  incomplete(await captureBranchPages(config({ query_kind: "branch_pull_requests", head_branch: "אא", bounds: { head_branch_bytes: 3 } }), f.transport), "invalid_config");
  f.check(0);
  const g = fixture([response(initial, link(pageURL(2))) ]);
  incomplete(await captureBranchPages(config({ bounds: { url_bytes: initial.length - 1 } }), g.transport), "bounds_exceeded");
  g.check(0);
  const h = fixture([response(initial, link(pageURL(2))), response(pageURL(2), null, "[0]")]);
  incomplete(await captureBranchPages(config({ bounds: { total_capture_bytes: 4 } }), h.transport), "bounds_exceeded");
  h.check(2);
  const responses = Array.from({ length: 100 }, (_, i) => response(pageURL(i + 1), link(pageURL(i + 2))));
  const limit = fixture(responses);
  incomplete(await captureBranchPages(config(), limit.transport), "bounds_exceeded");
  limit.check(100);
  responses[99].headers.link = null;
  const exact = fixture(responses);
  const saved = await captureBranchPages(config(), exact.transport);
  assert.equal(saved.state, "capture_complete_unaccepted");
  assert.deepEqual(replayBranchPages(saved), saved);
  exact.check(100);
});

test("lexemes, slices, null headers and Buffer decorations never change original bytes", async () => {
  const raw = ' \r\n[{"x":1,"x":2,"n":1e+30,"z":-0,"a":"\\u0061","b":"a","u":"א"}]\t ';
  const storage = Buffer.from(`x${raw}y`);
  const body = storage.subarray(1, storage.length - 1);
  let reads = 0;
  Object.defineProperty(body, "length", { get() { reads++; throw new Error("PRIVATE_SENTINEL"); } });
  Object.defineProperty(body, "copy", { get() { reads++; throw new Error("PRIVATE_SENTINEL"); } });
  const f = fixture([response(initial, null, "[]", { body_bytes: body, headers: { link: null, request_id: null } })]);
  const saved = await captureBranchPages(config(), f.transport);
  assert.equal(saved.state, "capture_complete_unaccepted");
  assert.equal(saved.receipt.raw_pages[0].toString(), raw);
  assert.equal(saved.receipt.aggregate_bytes[0].toString(), `[${raw}]`);
  assert.equal(reads, 0);
  assert.deepEqual(replayBranchPages(saved), saved);
  f.check(1);
});

function replaceExactly(source, from, to) {
  assert.equal(source.split(from).length, 2, `mutation anchor must be unique: ${from}`);
  return source.replace(from, to);
}

test("mutation canaries isolate origin/repository/query/loop guards before another request", async () => {
  const source = readFileSync(require.resolve("./report-branch-pages"), "utf8");
  const mutations = [
    {
      name: "origin", target: pageURL(2).replace("api.github.com", "foreign.invalid"),
      weaken: (s) => replaceExactly(replaceExactly(s,
        'else if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(path) || path.startsWith("//")) reject("invalid_link");',
        'else if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(path)) path = new URL(target).pathname;'),
        'url.hostname !== "api.github.com" || ', ''),
    },
    { name: "repository", target: pageURL(2).replace("example.repo", "other"),
      weaken: (s) => replaceExactly(s, 'if (url.pathname !== named && url.pathname !== numbered) reject("invalid_link");', '') },
    { name: "query", target: pageURL(2).replace("per_page=100", "per_page=99"),
      weaken: (s) => replaceExactly(s, '(key !== "page" && expected.get(key) !== value)', 'false') },
    { name: "loop", target: initial,
      weaken: (s) => replaceExactly(s, 'if (next && next.page !== page + 1) reject("invalid_link");', '') },
  ];
  for (const mutation of mutations) {
    const baseline = fixture([response(initial, link(mutation.target))]);
    incomplete(await captureBranchPages(config({ bounds: { pages_per_query: 1 } }), baseline.transport), "invalid_link");
    baseline.check(1);
    const mutant = load(mutation.weaken(source));
    const f = fixture([response(initial, link(mutation.target))]);
    // The budget backstop prevents any unexpected fixture call even for the mutant.
    // A generic transport exception is NOT counted as detection of the weakened guard.
    const saved = await mutant.captureBranchPages(config({ bounds: { pages_per_query: 1 } }), f.transport);
    assert.equal(saved.failure, "bounds_exceeded", mutation.name);
    assert.notEqual(saved.failure, "invalid_link", mutation.name);
    f.check(1);
  }
});

test("mutation canaries detect premature terminal decisions, raw rewrites and trusted completeness", async () => {
  const source = readFileSync(require.resolve("./report-branch-pages"), "utf8");
  const premature = load(replaceExactly(source, 'const next = relations.get("next");', 'const next = undefined;'));
  const chain = fixture([response(initial, link(pageURL(2))), response(pageURL(2))]);
  const shortened = await premature.captureBranchPages(config(), chain.transport);
  assert.equal(shortened.state, "capture_complete_unaccepted");
  chain.check(1);
  assert.equal(shortened.exchanges.length, 1); // Golden chain fixture requires 2.
  const rewrite = load(replaceExactly(source, 'bytes: copyBytes(input.body_bytes, c.bounds.page_bytes),',
    'bytes: Buffer.from(JSON.stringify(JSON.parse(copyBytes(input.body_bytes, c.bounds.page_bytes).toString()))),'));
  const f = fixture([response(initial, null, " []\n")]);
  const rewritten = await rewrite.captureBranchPages(config(), f.transport);
  assert.equal(rewritten.state, "capture_complete_unaccepted");
  assert.notEqual(rewritten.receipt.aggregate_bytes[0].toString(), "[ []\n]");
  f.check(1);
  const trust = load(replaceExactly(source, 'function replayBranchPages(savedEvidence) {',
    'function replayBranchPages(savedEvidence) { if (savedEvidence.state === "capture_complete_unaccepted") return savedEvidence;'));
  const good = fixture([response(initial)]);
  const forged = await captureBranchPages(config(), good.transport);
  forged.exchanges[0].terminal = false;
  incomplete(replayBranchPages(forged));
  assert.equal(trust.replayBranchPages(forged).state, "capture_complete_unaccepted");
  good.check(1);
});

test("direct malformed response thenables are rejected without assimilation", async () => {
  let reads = 0;
  let calls = 0;
  const accessor = response(initial);
  Object.defineProperty(accessor, "then", { enumerable: true, get() { reads++; return undefined; } });
  const thenable = response(initial, null, "[]", { then(resolve) { calls++; resolve(response(initial)); } });
  for (const supplied of [accessor, thenable]) {
    incomplete(await captureBranchPages(config(), () => supplied), "invalid_response");
  }
  assert.equal(reads, 0);
  assert.equal(calls, 0);
  const direct = await captureBranchPages(config(), () => response(initial));
  const native = await captureBranchPages(config(), () => Promise.resolve(response(initial)));
  assert.deepEqual(direct, native);
  assert.equal(native.state, "capture_complete_unaccepted");
});
