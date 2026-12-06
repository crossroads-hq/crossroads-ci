// Synthetic in-memory list-page library. Importing this module starts no work.
const { createHash } = require("node:crypto");
const { isPromise } = require("node:util").types;
const { createReceipt, replayReceipt } = require("./report-receipt");

const VERSION = "crossroads-ci.branch-page-capture/1";
const BOUNDS = Object.freeze({
  page_bytes: 8388608, total_capture_bytes: 268435456, pages_per_query: 100,
  url_bytes: 16384, link_bytes: 65536, head_branch_bytes: 4096,
});
const CONFIG_FIELDS = ["provenance", "repository", "query_kind", "head_branch", "bounds"];
const RESPONSE_FIELDS = ["url", "status", "headers", "body_bytes"];
const EXCHANGE_FIELDS = [
  "request", "response", "page_ref", "page_ordinal", "terminal", "next_url", "last_page", "body_sha256", "byte_length",
];
const CODES = new Set([
  "invalid_config", "bounds_exceeded", "invalid_response", "invalid_link", "invalid_page_body",
  "fixture_transport_failed", "invalid_capture",
]);
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const reject = (code) => { throw code; };
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const utf8 = (s) => typeof s === "string" && Buffer.from(s, "utf8").toString("utf8") === s;

function record(value, allowed, required = allowed) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  const descriptors = Object.getOwnPropertyDescriptors(value);
  return Reflect.ownKeys(descriptors).every((key) => allowed.includes(key) &&
    descriptors[key].enumerable && Object.hasOwn(descriptors[key], "value")) &&
    required.every((key) => Object.hasOwn(descriptors, key));
}

function dense(value, maximum) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype ||
      value.length > maximum || Reflect.ownKeys(value).length !== value.length + 1) return false;
  for (let i = 0; i < value.length; i++) {
    const slot = Object.getOwnPropertyDescriptor(value, String(i));
    if (!slot || !slot.enumerable || !Object.hasOwn(slot, "value")) return false;
  }
  return true;
}

// Read intrinsic view metadata, never caller properties such as length/copy/iterator.
const viewPrototype = Object.getPrototypeOf(Uint8Array.prototype);
const viewGet = (key) => Object.getOwnPropertyDescriptor(viewPrototype, key).get;
const viewLength = viewGet("byteLength");
const viewOffset = viewGet("byteOffset");
const viewBuffer = viewGet("buffer");
function copyBytes(value, maximum) {
  if (!Buffer.isBuffer(value)) reject("invalid_response");
  const size = viewLength.call(value);
  if (size > maximum) reject("bounds_exceeded");
  return Buffer.from(new Uint8Array(viewBuffer.call(value), viewOffset.call(value), size));
}

function normalizeConfig(input) {
  if (!record(input, CONFIG_FIELDS, ["provenance", "repository", "query_kind"]) ||
      input.provenance !== "synthetic" || !record(input.repository, ["owner", "name", "id"])) reject("invalid_config");
  const { owner, name, id } = input.repository;
  if (typeof owner !== "string" || !/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(owner) ||
      typeof name !== "string" || !/^[A-Za-z0-9_.-]{1,100}$/.test(name) || /^\.+$/.test(name) ||
      typeof id !== "string" || !/^[1-9][0-9]{0,19}$/.test(id) ||
      !["branches", "open_pull_requests", "branch_pull_requests"].includes(input.query_kind)) reject("invalid_config");
  const bounds = { ...BOUNDS };
  if (Object.hasOwn(input, "bounds")) {
    if (!record(input.bounds, Object.keys(BOUNDS), [])) reject("invalid_config");
    for (const [key, n] of Object.entries(input.bounds)) {
      if (!positive(n) || n > BOUNDS[key]) reject("invalid_config");
      bounds[key] = n;
    }
  }
  const result = { provenance: "synthetic", repository: { owner, name, id }, query_kind: input.query_kind, bounds };
  if (input.query_kind === "branch_pull_requests") {
    if (!Object.hasOwn(input, "head_branch") || !utf8(input.head_branch) || input.head_branch.length === 0 ||
        /[\x00-\x1f\x7f]/.test(input.head_branch) || Buffer.byteLength(input.head_branch) > bounds.head_branch_bytes) reject("invalid_config");
    result.head_branch = input.head_branch;
  } else if (Object.hasOwn(input, "head_branch")) reject("invalid_config");
  return result;
}

const endpoint = (c) => c.query_kind === "branches" ? "branches" : "pulls";
function fixedQuery(c) {
  const pairs = [];
  if (c.query_kind !== "branches") pairs.push(["state", c.query_kind === "open_pull_requests" ? "open" : "all"]);
  if (c.query_kind === "branch_pull_requests") pairs.push(["head", `${c.repository.owner}:${c.head_branch}`]);
  pairs.push(["per_page", "100"]);
  return pairs;
}
function initialURL(c) {
  const params = new URLSearchParams([...fixedQuery(c), ["page", "1"]]);
  return `https://api.github.com/repos/${c.repository.owner}/${c.repository.name}/${endpoint(c)}?${params}`;
}

function scopedURL(target, current, c) {
  if (typeof target !== "string" || !target || !utf8(target) || /[\x00-\x20\x7f\\#<>"']/u.test(target)) reject("invalid_link");
  if (Buffer.byteLength(target) > c.bounds.url_bytes) reject("bounds_exceeded");
  // Inspect the original path before WHATWG URL can remove dot segments or repair an authority.
  let path = target.split("?")[0];
  if (/^https:\/\/api\.github\.com(?::443)?\//.test(path)) path = path.replace(/^https:\/\/api\.github\.com(?::443)?/, "");
  else if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(path) || path.startsWith("//")) reject("invalid_link");
  if (path.includes("%") || path.split("/").some((s) => s === "." || s === "..")) reject("invalid_link");
  let url;
  try {
    // Strict decoding rejects malformed escapes/UTF-8 that URLSearchParams would repair.
    decodeURIComponent(target.split("?").slice(1).join("?").replace(/\+/g, " "));
    url = new URL(target, current);
  } catch { reject("invalid_link"); }
  if (url.protocol !== "https:" || url.hostname !== "api.github.com" || url.port || url.username || url.password || url.hash) reject("invalid_link");
  const named = `/repos/${c.repository.owner}/${c.repository.name}/${endpoint(c)}`;
  const numbered = `/repositories/${c.repository.id}/${endpoint(c)}`;
  if (url.pathname !== named && url.pathname !== numbered) reject("invalid_link");
  const params = [...url.searchParams];
  const expected = new Map(fixedQuery(c));
  expected.set("page", null);
  if (params.length !== expected.size || new Set(params.map(([key]) => key)).size !== params.length ||
      params.some(([key, value]) => !expected.has(key) || (key !== "page" && expected.get(key) !== value))) reject("invalid_link");
  const rawPage = url.searchParams.get("page");
  if (!/^[1-9][0-9]*$/.test(rawPage) || !positive(Number(rawPage))) reject("invalid_link");
  if (Buffer.byteLength(url.href) > c.bounds.url_bytes) reject("bounds_exceeded");
  return { url: url.href, page: Number(rawPage) };
}

function navigation(text, current, page, c) {
  if (text === null) return { terminal: true, next_url: null, last_page: null };
  if (!utf8(text) || text.length === 0 || /[\x00-\x1f\x7f]/.test(text)) reject("invalid_link");
  if (Buffer.byteLength(text) > c.bounds.link_bytes) reject("bounds_exceeded");
  // Delimiters are consumed only AFTER a complete <target>; quoted syntax has
  // one supported form: rel="first|prev|next|last". No generic RFC8288 claim.
  const item = / *<([^<>]+)> *; *rel="(first|prev|next|last)" */y;
  const relations = new Map();
  let position = 0;
  while (position < text.length) {
    item.lastIndex = position;
    const match = item.exec(text);
    if (!match || relations.has(match[2])) reject("invalid_link");
    relations.set(match[2], scopedURL(match[1], current, c));
    position = item.lastIndex;
    if (position === text.length) break;
    if (text[position] !== "," || ++position === text.length) reject("invalid_link");
  }
  if (relations.size === 0 ||
      (relations.has("first") && relations.get("first").page !== 1) ||
      (relations.has("prev") && (page === 1 || relations.get("prev").page !== page - 1))) reject("invalid_link");
  const next = relations.get("next");
  const last = relations.get("last");
  if (next && next.page !== page + 1) reject("invalid_link");
  if (last && (last.page < page || (next ? last.page < next.page : last.page !== page))) reject("invalid_link");
  return { terminal: !next, next_url: next ? next.url : null, last_page: last ? last.page : null };
}

function copyResponse(input, request, c) {
  if (!record(input, RESPONSE_FIELDS) || input.url !== request.url || input.status !== 200 ||
      !record(input.headers, ["link", "request_id"])) reject("invalid_response");
  const { link, request_id } = input.headers;
  if ((link !== null && typeof link !== "string") || (request_id !== null &&
      (typeof request_id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9:_-]{0,127}$/.test(request_id)))) reject("invalid_response");
  return {
    metadata: { url: input.url, status: 200, headers: { link, request_id } },
    bytes: copyBytes(input.body_bytes, c.bounds.page_bytes),
  };
}

function receiptFor(c) {
  return createReceipt({
    provenance: "synthetic", run_reference: { operation: "branch", repository_id: c.repository.id },
    queries: [{ query_id: c.query_kind, kind: c.query_kind === "branches" ? "branch" : "pull_request" }],
    bounds: { page_bytes: c.bounds.page_bytes, total_capture_bytes: c.bounds.total_capture_bytes,
      pages_per_query: c.bounds.pages_per_query, queries_per_receipt: 1 },
  });
}
function acceptPage(receipt, response, request, ordinal, c, claimedLast) {
  const decision = navigation(response.metadata.headers.link, request.url, ordinal, c);
  if (claimedLast !== null && decision.last_page !== null && claimedLast !== decision.last_page) reject("invalid_link");
  const last = decision.last_page ?? claimedLast;
  if (last !== null && (ordinal > last || (decision.terminal ? ordinal !== last : ordinal + 1 > last))) reject("invalid_link");
  const body_sha256 = sha256(response.bytes);
  const byte_length = response.bytes.length;
  const result = receipt.capturePage({
    query_id: c.query_kind, capture_sequence: ordinal, page_ordinal: ordinal,
    raw_body_bytes: response.bytes, body_sha256, byte_length, terminal: decision.terminal,
    next_page_ordinal: decision.terminal ? null : ordinal + 1,
  });
  if (result.failure) reject(result.failure === "bounds_exceeded" ? "bounds_exceeded" : "invalid_page_body");
  return { request: { ...request }, response: response.metadata, page_ref: ordinal, page_ordinal: ordinal,
    ...decision, body_sha256, byte_length };
}
function checkBudget(c, ordinal, total, url) {
  if (ordinal > c.bounds.pages_per_query || c.bounds.page_bytes < 2 ||
      c.bounds.total_capture_bytes - total < 2 || Buffer.byteLength(url) > c.bounds.url_bytes) reject("bounds_exceeded");
}
const failed = (failure) => ({ version: VERSION, state: "incomplete", failure, config: null, exchanges: [], receipt: null, binding_sha256: null });
function completed(config, exchanges, receipt) {
  // Serialize only internally derived metadata; raw JSON page values are never
  // parse/stringify sources. Their digests bind them through the E1a manifest.
  const binding_sha256 = sha256(Buffer.from(JSON.stringify({
    version: VERSION, config, exchanges, manifest: receipt.manifest,
  })));
  return { version: VERSION, state: "capture_complete_unaccepted", failure: null,
    config, exchanges, receipt, binding_sha256 };
}

async function captureBranchPages(config, fixtureTransport) {
  try {
    const c = normalizeConfig(config); // Copy all config before invoking trusted code or awaiting.
    if (typeof fixtureTransport !== "function") reject("invalid_config");
    const receipt = receiptFor(c);
    const exchanges = [];
    let url = initialURL(c);
    let total = 0;
    let claimedLast = null;
    for (let ordinal = 1; ; ordinal++) {
      checkBudget(c, ordinal, total, url);
      const request = Object.freeze({ method: "GET", url });
      let supplied;
      try {
        supplied = fixtureTransport(request);
        // Promise resolution is trusted fixture execution. Do not assimilate a
        // directly returned data record's unknown/accessor `then` property.
        if (isPromise(supplied)) supplied = await supplied;
      }
      catch { reject("fixture_transport_failed"); }
      const response = copyResponse(supplied, request, c);
      if (total + response.bytes.length > c.bounds.total_capture_bytes) reject("bounds_exceeded");
      const exchange = acceptPage(receipt, response, request, ordinal, c, claimedLast);
      claimedLast = exchange.last_page ?? claimedLast;
      exchanges.push(exchange);
      total += response.bytes.length;
      if (exchange.terminal) return completed(c, exchanges, receipt.snapshot());
      url = exchange.next_url;
    }
  } catch (code) { return failed(CODES.has(code) ? code : "invalid_capture"); }
}

// Compare against a freshly derived closed schema; inspect descriptors before
// reading any nested supplied property. This also rejects sparse/custom arrays.
function matches(value, expected) {
  if (Buffer.isBuffer(expected)) {
    return Buffer.isBuffer(value) && copyBytes(value, expected.length).equals(expected);
  }
  if (Array.isArray(expected)) return dense(value, expected.length) && value.length === expected.length &&
    expected.every((entry, i) => matches(value[i], entry));
  if (expected && typeof expected === "object") return record(value, Object.keys(expected)) &&
    Object.keys(expected).every((key) => matches(value[key], expected[key]));
  return Object.is(value, expected);
}

function replayBranchPages(savedEvidence) {
  try {
    if (!record(savedEvidence, ["version", "state", "failure", "config", "exchanges", "receipt", "binding_sha256"]) ||
        savedEvidence.version !== VERSION || savedEvidence.state !== "capture_complete_unaccepted" || savedEvidence.failure !== null) reject("invalid_capture");
    const c = normalizeConfig(savedEvidence.config);
    if (!dense(savedEvidence.exchanges, c.bounds.pages_per_query) || savedEvidence.exchanges.length === 0 ||
        !record(savedEvidence.receipt, ["manifest", "raw_pages", "aggregate_bytes"]) ||
        !dense(savedEvidence.receipt.raw_pages, c.bounds.pages_per_query) ||
        savedEvidence.receipt.raw_pages.length !== savedEvidence.exchanges.length) reject("invalid_capture");
    const receipt = receiptFor(c);
    const exchanges = [];
    let url = initialURL(c);
    let total = 0;
    let claimedLast = null;
    for (let i = 0; i < savedEvidence.exchanges.length; i++) {
      checkBudget(c, i + 1, total, url);
      const saved = savedEvidence.exchanges[i];
      if (!record(saved, EXCHANGE_FIELDS) || !record(saved.response, ["url", "status", "headers"])) reject("invalid_capture");
      const request = { method: "GET", url };
      const response = copyResponse({ ...saved.response, body_bytes: savedEvidence.receipt.raw_pages[i] }, request, c);
      if (total + response.bytes.length > c.bounds.total_capture_bytes) reject("bounds_exceeded");
      const exchange = acceptPage(receipt, response, request, i + 1, c, claimedLast);
      claimedLast = exchange.last_page ?? claimedLast;
      if (!matches(saved, exchange) || exchange.terminal !== (i === savedEvidence.exchanges.length - 1)) reject("invalid_capture");
      exchanges.push(exchange);
      total += response.bytes.length;
      url = exchange.next_url;
    }
    const result = completed(c, exchanges, receipt.snapshot());
    if (result.receipt.manifest.state !== "capture_complete_unaccepted" || !matches(savedEvidence, result)) reject("invalid_capture");
    // E1a receives only reconstructed, descriptor-checked data, never active caller metadata.
    result.receipt = replayReceipt(result.receipt);
    if (result.receipt.manifest.state !== "capture_complete_unaccepted") reject("invalid_capture");
    return result;
  } catch { return failed("invalid_evidence"); }
}

module.exports = { captureBranchPages, replayBranchPages };
