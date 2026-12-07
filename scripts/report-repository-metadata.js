// Passive synthetic singleton-object library; import starts no work.
const { createHash } = require("node:crypto");
const { isPromise, isUint8Array } = require("node:util").types;

const VERSION = "crossroads-ci.repository-metadata-capture/1";
const BOUNDS = Object.freeze({ object_bytes: 8388608, url_bytes: 16384, default_branch_bytes: 4096, json_nesting: 64 });
const EVIDENCE_FIELDS = ["version", "state", "failure", "config", "exchange", "projection", "raw_body_bytes", "binding_sha256"];
const EXCHANGE_FIELDS = ["request", "response", "body_sha256", "byte_length", "representation"];
const PROJECTION_FIELDS = ["repository_id", "owner", "name", "full_name", "default_branch"];
const CONSUMED = new Set(["id", "name", "full_name", "owner", "default_branch"]);
const CODES = new Set(["invalid_config", "fixture_transport_failed", "invalid_response", "invalid_object_body", "identity_mismatch", "bounds_exceeded"]);
const reject = (code) => { throw code; };
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const utf8 = (s) => typeof s === "string" && Buffer.from(s, "utf8").toString("utf8") === s;
const safeID = (s) => typeof s === "string" && /^[1-9][0-9]{0,15}$/.test(s) && (s.length < 16 || s <= "9007199254740991");

// Check descriptors before reading any caller-supplied data slot. Proxies and
// tampered globals are outside the passive-data model, not an execution sandbox.
function record(value, allowed, required = allowed) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  const descriptors = Object.getOwnPropertyDescriptors(value);
  return Reflect.ownKeys(descriptors).every((key) => allowed.includes(key) &&
    descriptors[key].enumerable && Object.hasOwn(descriptors[key], "value")) &&
    required.every((key) => Object.hasOwn(descriptors, key));
}

// Intrinsic view metadata ignores caller decorations (including length/copy).
const viewPrototype = Object.getPrototypeOf(Uint8Array.prototype);
const viewGet = (key) => Object.getOwnPropertyDescriptor(viewPrototype, key).get;
const viewLength = viewGet("byteLength");
const viewOffset = viewGet("byteOffset");
const viewBuffer = viewGet("buffer");
function copyBytes(value, maximum) {
  if (!Buffer.isBuffer(value) || !isUint8Array(value)) reject("invalid_response");
  const size = viewLength.call(value);
  if (size > maximum) reject("bounds_exceeded");
  // Small Buffer.from(view) copies share Node's allocation pool. Exposed raw
  // evidence must own exactly its bytes, including through the public .buffer.
  const bytes = Buffer.alloc(size);
  bytes.set(new Uint8Array(viewBuffer.call(value), viewOffset.call(value), size));
  return bytes;
}

function normalizeConfig(input) {
  if (!record(input, ["provenance", "repository", "bounds"], ["provenance", "repository"]) ||
      input.provenance !== "synthetic" || !record(input.repository, ["owner", "name", "id"])) reject("invalid_config");
  const { owner, name, id } = input.repository;
  if (typeof owner !== "string" || !/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(owner) ||
      typeof name !== "string" || !/^[A-Za-z0-9_.-]{1,100}$/.test(name) || /^\.+$/.test(name) || !safeID(id)) reject("invalid_config");
  const bounds = { ...BOUNDS };
  if (Object.hasOwn(input, "bounds")) {
    if (!record(input.bounds, Object.keys(BOUNDS), [])) reject("invalid_config");
    for (const [key, n] of Object.entries(input.bounds)) {
      if (!Number.isSafeInteger(n) || n < 1 || n > BOUNDS[key]) reject("invalid_config");
      bounds[key] = n;
    }
  }
  return { provenance: "synthetic", repository: { owner, name, id }, bounds };
}

function requestFor(c) {
  const url = `https://api.github.com/repos/${c.repository.owner}/${c.repository.name}`;
  if (Buffer.byteLength(url) > c.bounds.url_bytes) reject("bounds_exceeded");
  return Object.freeze({ method: "GET", url });
}
function copyResponse(input, request, c) {
  if (!record(input, ["url", "status", "headers", "body_bytes"]) || input.url !== request.url || input.status !== 200 ||
      !record(input.headers, ["link", "request_id"])) reject("invalid_response");
  const { link, request_id } = input.headers;
  if (link !== null || (request_id !== null &&
      (typeof request_id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9:_-]{0,127}$/.test(request_id)))) reject("invalid_response");
  return { metadata: { url: input.url, status: 200, headers: { link, request_id } }, bytes: copyBytes(input.body_bytes, c.bounds.object_bytes) };
}

// JSON.parse validates syntax first, without a reviver. This bounded structural
// walk inspects original token spans, not parse/stringify output or substring
// counts. Decoding each key catches escape-equivalent consumed-key duplicates.
// Only root consumed fields and login in the root owner object are authority;
// duplicates in unrelated fields remain original bytes with last-key-wins parse
// semantics and never enter the normalized projection.
function identityTokens(text, maximumDepth) {
  let position = 0;
  let idLexeme;
  const whitespace = () => { while (/[\x20\t\r\n]/.test(text[position] ?? "!")) position++; };
  function stringToken() {
    const start = position++;
    while (text[position] !== '"') {
      if (text[position] === "\\") position++;
      position++;
    }
    position++;
    return text.slice(start, position);
  }
  function value(depth, scope) {
    whitespace();
    const start = position;
    const token = text[position];
    if (token === "{" || token === "[") {
      if (depth + 1 > maximumDepth) reject("bounds_exceeded");
      position++;
      const close = token === "{" ? "}" : "]";
      const seen = new Set();
      whitespace();
      if (text[position] !== close) {
        for (;;) {
          let key;
          if (token === "{") {
            key = JSON.parse(stringToken());
            if ((scope === "root" && CONSUMED.has(key)) || (scope === "owner" && key === "login")) {
              if (seen.has(key)) reject("invalid_object_body");
              seen.add(key);
            }
            whitespace(); position++; // Colon: already syntax-validated.
          }
          const span = value(depth + 1, scope === "root" && key === "owner" ? "owner" : "unused");
          if (scope === "root" && key === "id") idLexeme = span;
          whitespace();
          if (text[position] === close) break;
          position++; whitespace(); // Comma: already syntax-validated.
        }
      }
      position++;
    } else if (token === '"') stringToken();
    else while (position < text.length && !/[\x20\t\r\n,}\]]/.test(text[position])) position++;
    return text.slice(start, position);
  }
  value(0, "root");
  whitespace();
  if (position !== text.length) reject("invalid_object_body");
  return idLexeme;
}

function project(bytes, c) {
  const text = bytes.toString("utf8");
  if (text.charCodeAt(0) === 0xfeff || !Buffer.from(text, "utf8").equals(bytes)) reject("invalid_object_body");
  let payload;
  try { payload = JSON.parse(text); } catch { reject("invalid_object_body"); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
      ![...CONSUMED].every((key) => Object.hasOwn(payload, key))) reject("invalid_object_body");
  const lexeme = identityTokens(text, c.bounds.json_nesting);
  if (!safeID(lexeme) || typeof payload.name !== "string" || typeof payload.full_name !== "string" ||
      !payload.owner || typeof payload.owner !== "object" || Array.isArray(payload.owner) ||
      !Object.hasOwn(payload.owner, "login") || typeof payload.owner.login !== "string" ||
      !utf8(payload.default_branch) || payload.default_branch.length === 0 || /[\x00-\x1f\x7f]/.test(payload.default_branch)) reject("invalid_object_body");
  if (Buffer.byteLength(payload.default_branch) > c.bounds.default_branch_bytes) reject("bounds_exceeded");
  const { owner, name, id } = c.repository;
  if (lexeme !== id || payload.name !== name || payload.owner.login !== owner || payload.full_name !== `${owner}/${name}`) reject("identity_mismatch");
  return { repository_id: lexeme, owner, name, full_name: payload.full_name, default_branch: payload.default_branch };
}

const failed = (failure) => ({ version: VERSION, state: "incomplete", failure, config: null, exchange: null, projection: null, raw_body_bytes: null, binding_sha256: null });
function completed(config, request, response) {
  const projection = project(response.bytes, config);
  const exchange = { request: { ...request }, response: response.metadata, body_sha256: sha256(response.bytes),
    byte_length: response.bytes.length, representation: "raw-json-object/1" };
  // Serialize derived closed metadata only. Never reconstruct the original body.
  const binding_sha256 = sha256(Buffer.from(JSON.stringify({ version: VERSION, config, exchange, projection })));
  return { version: VERSION, state: "capture_complete_unaccepted", failure: null, config, exchange, projection,
    raw_body_bytes: response.bytes, binding_sha256 };
}

async function captureRepositoryMetadata(config, fixtureTransport) {
  try {
    const c = normalizeConfig(config); // Copy before any trusted code or await.
    if (typeof fixtureTransport !== "function") reject("invalid_config");
    const request = requestFor(c);
    let supplied;
    try {
      supplied = fixtureTransport(request);
      // Promise resolution is trusted fixture execution. Direct thenables remain
      // data and fail the closed response schema without reading/calling then.
      if (isPromise(supplied)) supplied = await supplied;
    } catch { reject("fixture_transport_failed"); }
    return completed(c, request, copyResponse(supplied, request, c));
  } catch (code) { return failed(CODES.has(code) ? code : "invalid_response"); }
}

function matches(value, expected) {
  if (Buffer.isBuffer(expected)) return Buffer.isBuffer(value) && copyBytes(value, expected.length).equals(expected);
  if (expected && typeof expected === "object") return record(value, Object.keys(expected)) &&
    Object.keys(expected).every((key) => matches(value[key], expected[key]));
  return Object.is(value, expected);
}
function replayRepositoryMetadata(savedEvidence) {
  try {
    if (!record(savedEvidence, EVIDENCE_FIELDS) || savedEvidence.version !== VERSION ||
        savedEvidence.state !== "capture_complete_unaccepted" || savedEvidence.failure !== null) reject("invalid_evidence");
    const c = normalizeConfig(savedEvidence.config);
    const saved = savedEvidence.exchange;
    if (!record(saved, EXCHANGE_FIELDS) || !record(saved.request, ["method", "url"]) ||
        !record(saved.response, ["url", "status", "headers"]) || !record(saved.response.headers, ["link", "request_id"]) ||
        !record(savedEvidence.projection, PROJECTION_FIELDS)) reject("invalid_evidence");
    const request = requestFor(c);
    const response = copyResponse({ url: saved.response.url, status: saved.response.status,
      headers: saved.response.headers, body_bytes: savedEvidence.raw_body_bytes }, request, c);
    const result = completed(c, request, response);
    if (!matches(savedEvidence, result)) reject("invalid_evidence");
    return result;
  } catch { return failed("invalid_evidence"); }
}

module.exports = { captureRepositoryMetadata, replayRepositoryMetadata };
