// Passive synthetic singleton-object library. Importing it starts no work.
const { createHash } = require("node:crypto");
const { isPromise } = require("node:util").types;

const VERSION = "crossroads-ci.repository-metadata-capture/1";
const BOUNDS = Object.freeze({ object_bytes: 8388608, url_bytes: 16384, default_branch_bytes: 4096, json_depth: 64 });
const FIELDS = ["version", "state", "failure", "config", "exchange", "projection", "raw_body_bytes", "binding_sha256"];
const CODES = new Set(["invalid_config", "fixture_transport_failed", "invalid_response", "invalid_object_body", "identity_mismatch", "bounds_exceeded"]);
const reject = (code) => { throw code; };
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const utf8 = (s) => typeof s === "string" && Buffer.from(s, "utf8").toString("utf8") === s;

// Check own descriptors before reading data slots. Proxies/tampered globals are
// outside this passive-data contract; no getter, iterator or toJSON is used.
function record(value, allowed, required = allowed) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  const slots = Object.getOwnPropertyDescriptors(value);
  return Reflect.ownKeys(slots).every((key) => allowed.includes(key) &&
    slots[key].enumerable && Object.hasOwn(slots[key], "value")) &&
    required.every((key) => Object.hasOwn(slots, key));
}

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
  if (!record(input, ["provenance", "repository", "bounds"], ["provenance", "repository"]) ||
      input.provenance !== "synthetic" || !record(input.repository, ["owner", "name", "id"])) reject("invalid_config");
  const { owner, name, id } = input.repository;
  // Same owner/name profile as E1b, with a deliberately narrower safe ID.
  if (typeof owner !== "string" || !/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(owner) ||
      typeof name !== "string" || !/^[A-Za-z0-9_.-]{1,100}$/.test(name) || /^\.+$/.test(name) ||
      typeof id !== "string" || !/^[1-9][0-9]{0,15}$/.test(id) || !Number.isSafeInteger(Number(id))) reject("invalid_config");
  const bounds = { ...BOUNDS };
  if (Object.hasOwn(input, "bounds")) {
    if (!record(input.bounds, Object.keys(BOUNDS), [])) reject("invalid_config");
    for (const [key, n] of Object.entries(input.bounds)) {
      if (!Number.isSafeInteger(n) || n <= 0 || n > BOUNDS[key]) reject("invalid_config");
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
  if (!record(input, ["url", "status", "headers", "body_bytes"]) ||
      input.url !== request.url || input.status !== 200 || !record(input.headers, ["link", "request_id"])) reject("invalid_response");
  const { link, request_id } = input.headers;
  if (link !== null || (request_id !== null && (typeof request_id !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9:_-]{0,127}$/.test(request_id)))) reject("invalid_response");
  return {
    metadata: { url: input.url, status: 200, headers: { link: null, request_id } },
    bytes: copyBytes(input.body_bytes, c.bounds.object_bytes),
  };
}

// A bounded structural token walk, not a generic lossless JSON parser. Decode
// individual string tokens to compare escaped key spellings, track only the
// consumed paths, and retain the original top-level id token. JSON.parse below
// supplies the projection after this walk has checked syntax/depth/ambiguity.
function identityToken(text, maximumDepth) {
  let position = 0;
  let idToken;
  const number = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
  const consumed = new Set(["id", "name", "full_name", "owner", "default_branch"]);
  const bad = () => reject("invalid_object_body");
  const whitespace = () => { while (position < text.length && /[ \t\r\n]/.test(text[position])) position++; };
  function string() {
    if (text[position] !== '"') bad();
    const start = position++;
    while (position < text.length) {
      const character = text[position++];
      if (character === '"') return JSON.parse(text.slice(start, position));
      if (character === "\\") position++; // JSON.parse checks the complete token's escapes.
    }
    bad();
  }
  function value(depth, scope) {
    whitespace();
    const character = text[position];
    if (character === "{" || character === "[") {
      if (++depth > maximumDepth) reject("bounds_exceeded");
      const object = character === "{";
      const close = object ? "}" : "]";
      const seen = new Set();
      position++;
      whitespace();
      if (text[position] === close) { position++; return; }
      while (position < text.length) {
        let key;
        if (object) {
          key = string();
          if ((scope === "root" && consumed.has(key)) || (scope === "owner" && key === "login")) {
            if (seen.has(key)) bad();
            seen.add(key);
          }
          whitespace();
          if (text[position++] !== ":") bad();
          whitespace();
        }
        const start = position;
        value(depth, object && scope === "root" && key === "owner" ? "owner" : "unused");
        if (object && scope === "root" && key === "id") idToken = text.slice(start, position);
        whitespace();
        if (text[position] === close) { position++; return; }
        if (text[position++] !== ",") bad();
        whitespace();
      }
      bad();
    } else if (character === '"') string();
    else {
      number.lastIndex = position;
      const token = number.exec(text);
      if (token) position = number.lastIndex;
      else {
        const literal = ["true", "false", "null"].find((s) => text.startsWith(s, position));
        if (!literal) bad();
        position += literal.length;
      }
    }
  }
  whitespace();
  if (text[position] !== "{") bad();
  value(0, "root");
  whitespace();
  if (position !== text.length) bad();
  return idToken;
}

function projectionFor(bytes, c) {
  const text = bytes.toString("utf8");
  if (text.charCodeAt(0) === 0xfeff || !Buffer.from(text, "utf8").equals(bytes)) reject("invalid_object_body");
  let payload, id;
  try {
    id = identityToken(text, c.bounds.json_depth);
    payload = JSON.parse(text);
  } catch (code) {
    reject(code === "bounds_exceeded" ? code : "invalid_object_body");
  }
  const required = ["id", "name", "full_name", "owner", "default_branch"];
  if (!required.every((key) => Object.hasOwn(payload, key)) ||
      !payload.owner || typeof payload.owner !== "object" || Array.isArray(payload.owner) || !Object.hasOwn(payload.owner, "login") ||
      typeof payload.name !== "string" || typeof payload.full_name !== "string" || typeof payload.owner.login !== "string" ||
      !utf8(payload.default_branch) || payload.default_branch.length === 0 || /[\x00-\x1f\x7f]/.test(payload.default_branch) ||
      typeof id !== "string" || !/^[1-9][0-9]{0,15}$/.test(id) || !Number.isSafeInteger(payload.id)) reject("invalid_object_body");
  if (Buffer.byteLength(payload.default_branch) > c.bounds.default_branch_bytes) reject("bounds_exceeded");
  if (id !== c.repository.id || payload.name !== c.repository.name || payload.owner.login !== c.repository.owner ||
      payload.full_name !== `${c.repository.owner}/${c.repository.name}`) reject("identity_mismatch");
  return { repository_id: id, owner: payload.owner.login, name: payload.name, full_name: payload.full_name, default_branch: payload.default_branch };
}

function completed(c, request, response) {
  const projection = projectionFor(response.bytes, c);
  const exchange = {
    request, response: response.metadata, representation: "raw-json-object/1",
    byte_length: response.bytes.length, body_sha256: sha256(response.bytes),
  };
  // Fixed insertion order; every metadata field and the raw-byte digest bind.
  const metadata = { version: VERSION, state: "capture_complete_unaccepted", failure: null, config: c, exchange, projection };
  return { ...metadata, raw_body_bytes: response.bytes, binding_sha256: sha256(JSON.stringify(metadata)) };
}
function failed(failure) {
  return { version: VERSION, state: "incomplete", failure, config: null, exchange: null, projection: null, raw_body_bytes: null, binding_sha256: null };
}

async function captureRepositoryMetadata(config, fixtureTransport) {
  try {
    const c = normalizeConfig(config);
    const request = requestFor(c);
    if (typeof fixtureTransport !== "function") reject("fixture_transport_failed");
    let supplied;
    try {
      supplied = fixtureTransport(request);
      // Native Promise resolution is trusted fixture execution. Never read or
      // assimilate a directly returned data record's unknown `then` property.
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

// Pure: rebuild from copied raw bytes and declared config, then compare every
// saved field against the newly derived closed schema. No caller code is run.
function replayRepositoryMetadata(savedEvidence) {
  try {
    if (!record(savedEvidence, FIELDS) || savedEvidence.version !== VERSION ||
        savedEvidence.state !== "capture_complete_unaccepted" || savedEvidence.failure !== null ||
        !record(savedEvidence.exchange, ["request", "response", "representation", "byte_length", "body_sha256"]) ||
        !record(savedEvidence.exchange.response, ["url", "status", "headers"])) reject("invalid_evidence");
    const c = normalizeConfig(savedEvidence.config);
    const request = requestFor(c);
    const response = copyResponse({ ...savedEvidence.exchange.response, body_bytes: savedEvidence.raw_body_bytes }, request, c);
    const result = completed(c, request, response);
    if (!matches(savedEvidence, result)) reject("invalid_evidence");
    return result;
  } catch { return failed("invalid_evidence"); }
}

module.exports = { captureRepositoryMetadata, replayRepositoryMetadata };
