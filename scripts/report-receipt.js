// Passive synthetic receipt core. No source reader, consumer or delivery driver.
const { createHash } = require("node:crypto");
const { isDeepStrictEqual } = require("node:util");

const VERSION = "crossroads-ci.report-receipt/1";
const CONSTRUCTION = "json-array-of-raw-page-values/1";
const BOUNDS = Object.freeze({
  page_bytes: 8388608,
  total_capture_bytes: 268435456,
  pages_per_query: 100,
  queries_per_receipt: 10000,
});
const PAGE_FIELDS = [
  "query_id", "capture_sequence", "page_ordinal", "body_sha256",
  "byte_length", "terminal", "next_page_ordinal",
];
const AGGREGATE_FIELDS = [
  "query_id", "ordered_page_refs", "construction_version", "aggregate_sha256", "byte_length",
];
const RUN_FIELDS = [
  "repository_id", "workflow_path", "workflow_sha", "checkout_sha",
  "script_blob", "roster_blob", "run_id", "run_attempt", "job_id",
  "environment", "operation",
];
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const identifier = (s) => typeof s === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(s);

// Metadata is a closed set of data properties, not an arbitrary object dump.
function record(value, allowed, required = allowed) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  const descriptors = Object.getOwnPropertyDescriptors(value);
  return Reflect.ownKeys(descriptors).every((key) =>
    allowed.includes(key) && descriptors[key].enumerable && Object.hasOwn(descriptors[key], "value")) &&
    required.every((key) => Object.hasOwn(descriptors, key));
}

function denseArray(value, maximum) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype ||
      value.length > maximum || Reflect.ownKeys(value).length !== value.length + 1) return false;
  for (let i = 0; i < value.length; i++) {
    const slot = Object.getOwnPropertyDescriptor(value, String(i));
    if (!slot || !slot.enumerable || !Object.hasOwn(slot, "value")) return false;
  }
  return true;
}

function validRun(run) {
  if (!record(run, RUN_FIELDS, ["operation"]) || !["branch", "runner"].includes(run.operation)) return false;
  return Object.entries(run).every(([key, value]) => {
    if (["workflow_sha", "checkout_sha", "script_blob", "roster_blob"].includes(key)) {
      return typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
    }
    if (["repository_id", "run_id", "job_id"].includes(key)) {
      return typeof value === "string" && /^[1-9][0-9]{0,19}$/.test(value);
    }
    if (key === "run_attempt") return positive(value);
    if (key === "workflow_path") {
      return typeof value === "string" && /^\.github\/workflows\/[A-Za-z0-9_-]+\.ya?ml$/.test(value);
    }
    return identifier(value);
  });
}

function validPage(bytes, kind) {
  // TextDecoder is fatal on malformed UTF-8. Check the BOM before decoding,
  // since the decoder normally consumes it. JSON.parse validates only; its
  // converted values are NEVER a byte source for replay.
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return false;
  try {
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (kind !== "runner") return Array.isArray(value);
    return value !== null && !Array.isArray(value) && typeof value === "object" &&
      Object.hasOwn(value, "runners") && Array.isArray(value.runners) &&
      Object.hasOwn(value, "total_count") && Number.isSafeInteger(value.total_count) &&
      value.total_count >= value.runners.length;
  } catch {
    return false;
  }
}

function createReceipt(config) {
  let failure = null;
  let run = {};
  let bounds = { ...BOUNDS };
  let queries = [];
  const pages = [];
  const rawPages = [];
  const chains = new Map();
  let total = 0;
  const fail = (code) => {
    failure ||= code;
    return { state: "incomplete", failure };
  };

  if (!record(config, ["provenance", "run_reference", "queries", "bounds"], ["provenance", "run_reference", "queries"]) ||
      config.provenance !== "synthetic" || !validRun(config.run_reference)) {
    fail("invalid_receipt_metadata");
  } else if (config.bounds !== undefined &&
      (!record(config.bounds, Object.keys(BOUNDS), []) ||
       Object.entries(config.bounds).some(([key, n]) => !positive(n) || n > BOUNDS[key]))) {
    fail("invalid_bounds");
  } else {
    bounds = { ...bounds, ...config.bounds };
    if (!denseArray(config.queries, bounds.queries_per_receipt) || config.queries.length === 0) {
      fail("invalid_query_coverage");
    } else {
      for (const query of config.queries) {
        if (!record(query, ["query_id", "kind"]) || !identifier(query.query_id) ||
            !["branch", "pull_request", "runner"].includes(query.kind) || chains.has(query.query_id)) {
          fail("invalid_query_coverage");
          break;
        }
        const copy = { query_id: query.query_id, kind: query.kind };
        queries.push(copy);
        chains.set(copy.query_id, { ...copy, count: 0, terminal: false, refs: [] });
      }
      // Do not retain any partial configuration on a metadata failure.
      if (failure) {
        queries = [];
        chains.clear();
      } else run = { ...config.run_reference };
    }
  }

  function capturePage(input) {
    if (failure) return { state: "incomplete", failure };
    if (!record(input, [...PAGE_FIELDS, "raw_body_bytes"]) || !Buffer.isBuffer(input.raw_body_bytes)) {
      return fail("invalid_page_metadata");
    }
    const chain = chains.get(input.query_id);
    if (!chain || chain.terminal || input.capture_sequence !== pages.length + 1 ||
        input.page_ordinal !== chain.count + 1 || typeof input.terminal !== "boolean" ||
        (input.terminal ? input.next_page_ordinal !== null : input.next_page_ordinal !== input.page_ordinal + 1)) {
      return fail("invalid_page_chain");
    }
    const size = input.raw_body_bytes.length;
    if (size > bounds.page_bytes || total + size > bounds.total_capture_bytes || chain.count >= bounds.pages_per_query) {
      return fail("bounds_exceeded");
    }
    const bytes = Buffer.from(input.raw_body_bytes);
    if (input.byte_length !== size || typeof input.body_sha256 !== "string" ||
        input.body_sha256 !== sha256(bytes)) return fail("page_binding_mismatch");
    if (!validPage(bytes, chain.kind)) return fail("invalid_page_body");
    const metadata = Object.fromEntries(PAGE_FIELDS.map((key) => [key, input[key]]));
    pages.push(metadata);
    rawPages.push(bytes);
    chain.count++;
    chain.terminal = input.terminal;
    chain.refs.push(input.capture_sequence);
    total += size;
    return { state: state(), failure: null };
  }

  function state() {
    return !failure && chains.size > 0 && [...chains.values()].every((c) => c.terminal)
      ? "capture_complete_unaccepted" : "incomplete";
  }

  function snapshot() {
    const aggregates = [];
    const aggregateBytes = [];
    const currentState = state();
    if (currentState === "capture_complete_unaccepted") {
      for (const chain of chains.values()) {
        const parts = [Buffer.from("[")];
        for (const [i, ref] of chain.refs.entries()) {
          if (i > 0) parts.push(Buffer.from(","));
          parts.push(rawPages[ref - 1]);
        }
        parts.push(Buffer.from("]"));
        const bytes = Buffer.concat(parts);
        aggregateBytes.push(bytes);
        aggregates.push({
          query_id: chain.query_id, ordered_page_refs: [...chain.refs],
          construction_version: CONSTRUCTION, aggregate_sha256: sha256(bytes), byte_length: bytes.length,
        });
      }
    }
    return {
      manifest: {
        version: VERSION, provenance: "synthetic", run_reference: { ...run }, bounds: { ...bounds },
        queries: queries.map((q) => ({ ...q })), pages: pages.map((p) => ({ ...p })),
        state: currentState, failure, aggregates,
      },
      raw_pages: rawPages.map((bytes) => Buffer.from(bytes)), aggregate_bytes: aggregateBytes,
    };
  }

  return Object.freeze({ capturePage, snapshot });
}

function replayReceipt(evidence) {
  // Caller state/aggregates are claims to compare with a fresh reconstruction.
  // A rejected capture stays incomplete; replay never promotes its valid prefix.
  const rejected = () => createReceipt(null).snapshot();
  if (!record(evidence, ["manifest", "raw_pages", "aggregate_bytes"])) return rejected();
  const manifest = evidence.manifest;
  if (!record(manifest, ["version", "provenance", "run_reference", "bounds", "queries", "pages", "state", "failure", "aggregates"]) ||
      manifest.version !== VERSION || manifest.state !== "capture_complete_unaccepted" || manifest.failure !== null ||
      !denseArray(manifest.pages, BOUNDS.queries_per_receipt * BOUNDS.pages_per_query) ||
      !denseArray(evidence.raw_pages, BOUNDS.queries_per_receipt * BOUNDS.pages_per_query) ||
      evidence.raw_pages.length !== manifest.pages.length ||
      !denseArray(manifest.aggregates, BOUNDS.queries_per_receipt) ||
      !denseArray(evidence.aggregate_bytes, BOUNDS.queries_per_receipt)) return rejected();
  for (const aggregate of manifest.aggregates) {
    if (!record(aggregate, AGGREGATE_FIELDS) ||
        !denseArray(aggregate.ordered_page_refs, BOUNDS.pages_per_query)) return rejected();
  }
  const receipt = createReceipt({
    provenance: manifest.provenance, run_reference: manifest.run_reference,
    bounds: manifest.bounds, queries: manifest.queries,
  });
  for (const [i, metadata] of manifest.pages.entries()) {
    if (!record(metadata, PAGE_FIELDS)) return rejected();
    if (receipt.capturePage({ ...metadata, raw_body_bytes: evidence.raw_pages[i] }).failure) return rejected();
  }
  const result = receipt.snapshot();
  if (result.manifest.state !== "capture_complete_unaccepted" ||
      !isDeepStrictEqual(result.manifest, manifest) || evidence.aggregate_bytes.length !== result.aggregate_bytes.length) {
    return rejected();
  }
  for (let i = 0; i < result.aggregate_bytes.length; i++) {
    const slot = Object.getOwnPropertyDescriptor(evidence.aggregate_bytes, String(i));
    if (!slot || !Object.hasOwn(slot, "value") || !Buffer.isBuffer(slot.value) ||
        Buffer.compare(slot.value, result.aggregate_bytes[i]) !== 0) return rejected();
  }
  return result;
}

module.exports = { createReceipt, replayReceipt };
