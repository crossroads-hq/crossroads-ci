const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
// Missing implementation remains an assertion failure during the first red run.
const modulePath = path.join(__dirname, "report-repository-metadata.js");
const api = fs.existsSync(modulePath) ? require(modulePath) : {};
const capture = (...args) => {
  assert.equal(typeof api.captureRepositoryMetadata, "function");
  return api.captureRepositoryMetadata(...args);
};
const replay = (...args) => api.replayRepositoryMetadata(...args);
const VERSION = "crossroads-ci.repository-metadata-capture/1";
const config = () => ({ provenance: "synthetic", repository: { owner: "fixture-owner", name: "example.repo", id: "12345" } });
const object = () => ({ id: 12345, name: "example.repo", full_name: "fixture-owner/example.repo", owner: { login: "fixture-owner" }, default_branch: "main" });
const body = (overrides = {}) => Buffer.from(JSON.stringify({ ...object(), ...overrides }));
const response = (bytes = body()) => ({ url: "https://api.github.com/repos/fixture-owner/example.repo", status: 200, headers: { link: null, request_id: "TEST:01_A-b" }, body_bytes: bytes });
const good = (c = config(), bytes = body()) => capture(c, () => response(bytes));
const failure = (result, code) => assert.deepEqual(result, { version: VERSION, state: "incomplete", failure: code, config: null, exchange: null, projection: null, raw_body_bytes: null, binding_sha256: null });
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
function rebind(e) {
  e.exchange.body_sha256 = hash(e.raw_body_bytes);
  e.exchange.byte_length = e.raw_body_bytes.length;
  e.binding_sha256 = hash(Buffer.from(JSON.stringify({ version: e.version, config: e.config, exchange: e.exchange, projection: e.projection })));
  return e;
}

test("captures one frozen fixed GET, preserves original bytes and deterministically replays", async () => {
  const bytes = Buffer.from(' \n{"default_branch":"\\u05d0\\/main", "unused":{"id":9007199254740993,"n":-0,"id":2},"owner":{"login":"fixture-owner"},"full_name":"fixture-owner/example.repo","name":"example.repo","id":12345}\t');
  let calls = 0;
  const saved = await capture(config(), (request) => {
    calls++;
    assert.deepEqual(request, { method: "GET", url: response().url });
    assert.ok(Object.isFrozen(request));
    return response(bytes);
  });
  assert.equal(calls, 1);
  assert.equal(saved.state, "capture_complete_unaccepted");
  assert.deepEqual(saved.raw_body_bytes, bytes);
  assert.deepEqual(saved.projection, { repository_id: "12345", owner: "fixture-owner", name: "example.repo", full_name: "fixture-owner/example.repo", default_branch: "א/main" });
  assert.equal(saved.exchange.representation, "raw-json-object/1");
  assert.deepEqual(replay(saved), saved);
  assert.deepEqual(replay(saved), replay(saved));
});

test("max safe ID is accepted without rounding and null request ID is valid", async () => {
  const c = config(); c.repository.id = "9007199254740991";
  const result = await capture(c, () => ({ ...response(body({ id: Number.MAX_SAFE_INTEGER })), headers: { link: null, request_id: null } }));
  assert.equal(result.projection.repository_id, c.repository.id);
  assert.equal(replay(result).state, "capture_complete_unaccepted");
});

test("native Promise transport and config copies before trusted execution/await", async () => {
  const c = config(); c.bounds = { object_bytes: 1000 };
  let finish;
  const pending = capture(c, () => {
    c.repository.id = "7"; c.repository.owner = "changed"; c.bounds.object_bytes = 1;
    return new Promise((resolve) => { finish = resolve; });
  });
  finish(response());
  const saved = await pending;
  assert.equal(saved.config.repository.id, "12345");
  assert.equal(saved.config.repository.owner, "fixture-owner");
  assert.equal(saved.config.bounds.object_bytes, 1000);
  assert.equal(saved.state, "capture_complete_unaccepted");
});

for (const [label, change] of [
  ["provenance", c => { c.provenance = "live"; }], ["unknown", c => { c.url = "https://other"; }],
  ["owner", c => { c.repository.owner = "../x"; }], ["name", c => { c.repository.name = ".."; }],
  ...["0", "-1", "01", "1.1", "1e1", "9007199254740992", "9007199254740993", 12345].map(id => [`ID ${id}`, c => { c.repository.id = id; }]),
  ["raised bound", c => { c.bounds = { object_bytes: 8388609 }; }],
  ["unknown bound", c => { c.bounds = { timeout: 1 }; }], ["zero bound", c => { c.bounds = { object_bytes: 0 }; }],
  ["fractional bound", c => { c.bounds = { json_nesting: 1.5 }; }],
]) test(`invalid config: ${label}; no fixture call`, async () => {
  const c = config(); change(c); let calls = 0;
  failure(await capture(c, () => { calls++; return response(); }), "invalid_config");
  assert.equal(calls, 0);
});
for (const c of [undefined, null, [], new Date()]) test(`missing/malformed config ${String(c)}`, async () => failure(await capture(c, () => response()), "invalid_config"));

for (const [label, fixture, code] of [
  ["missing", undefined, "invalid_config"], ["undefined", () => undefined, "invalid_response"],
  ["throw", () => { throw new Error("private body"); }, "fixture_transport_failed"],
  ["reject", () => Promise.reject(new Error("private body")), "fixture_transport_failed"],
]) test(`fixture ${label} returns closed static failure`, async () => failure(await capture(config(), fixture), code));

test("direct thenables and active metadata are rejected without invoking getters or then", async () => {
  let hits = 0;
  const active = () => { hits++; throw Error("must not execute"); };
  for (const mutate of [
    r => Object.defineProperty(r, "then", { enumerable: true, get: active }),
    r => { r.then = active; }, r => Object.defineProperty(r, "status", { enumerable: true, get: active }),
    r => Object.defineProperty(r.headers, "request_id", { enumerable: true, get: active }),
    r => Object.defineProperty(r, "body_bytes", { enumerable: true, get: active }),
  ]) { const r = response(); mutate(r); failure(await capture(config(), () => r), "invalid_response"); }
  const c = config(); Object.defineProperty(c.repository, "id", { enumerable: true, get: active });
  failure(await capture(c, () => response()), "invalid_config");
  assert.equal(hits, 0);
});

for (const [label, mutate] of [
  ...[301, 206, 304, 401, 403, 500, "200"].map(s => [`status ${s}`, r => { r.status = s; }]),
  ...["https://api.github.com/repositories/12345", "https://api.github.com/repos/fixture-owner/example.repo?q=1", "https://foreign/repos/fixture-owner/example.repo"].map(u => [u, r => { r.url = u; }]),
  ["Link", r => { r.headers.link = '<https://api.github.com/next>; rel="next"'; }],
  ["empty Link", r => { r.headers.link = ""; }], ["invalid request ID", r => { r.headers.request_id = "private\nheader"; }],
  ["unknown response", r => { r.extra = 1; }], ["unknown header", r => { r.headers.authorization = "synthetic"; }],
  ["hidden field", r => Object.defineProperty(r, "extra", { value: 1 })],
  ["hidden status", r => Object.defineProperty(r, "status", { value: 200, enumerable: false })],
  ["prototype", r => Object.setPrototypeOf(r, { extra: 1 })], ["array", r => { r.headers = []; }],
  ["symbol", r => { r[Symbol("extra")] = 1; }], ["non-Buffer", r => { r.body_bytes = new Uint8Array(body()); }],
]) test(`response rejects ${label}; never follows another route`, async () => {
  const r = response(); mutate(r); let calls = 0;
  failure(await capture(config(), () => { calls++; return r; }), "invalid_response");
  assert.equal(calls, 1);
});

for (const [label, bytes] of [
  ...["", " ", "{", "{} {}", "null", "[]", "1", '"text"', "{}", '{"id":01}', '{"x":"\\x00"}', '\ufeff{}'].map(s => [JSON.stringify(s), Buffer.from(s)]),
  ["bad UTF8", Buffer.from([0xff])], ["truncated UTF8", Buffer.from([0xe2, 0x82])],
  ...Object.keys(object()).map(key => { const o = object(); delete o[key]; return [`missing ${key}`, Buffer.from(JSON.stringify(o))]; }),
  ["owner login missing", body({ owner: {} })], ["owner array", body({ owner: [] })],
  ...[null, false, 1, "", "\ud800", "bad\nbranch", "bad\u007fbranch"].map(v => [`default branch ${JSON.stringify(v)}`, body({ default_branch: v })]),
]) test(`invalid object body: ${label}`, async () => failure(await good(config(), bytes), "invalid_object_body"));

for (const value of ['"12345"', "true", "null", "0", "-1", "1.5", "1e3", "12345.00000000000000001", "9007199254740991.1", "9007199254740992", "9007199254740993"])
  test(`original numeric ID lexeme rejects ${value}`, async () => {
    const bytes = Buffer.from(body().toString().replace('"id":12345', `"id":${value}`));
    failure(await good(config(), bytes), "invalid_object_body");
  });

for (const overrides of [{ id: 12346 }, { name: "other" }, { name: "Example.repo" }, { owner: { login: "Fixture-owner" } }, { owner: { login: "other" } }, { full_name: "other/example.repo" }])
  test(`identity mismatch ${JSON.stringify(overrides)}`, async () => failure(await good(config(), body(overrides)), "identity_mismatch"));

for (const [key, encoded, value] of [
  ["id", "\\u0069d", "12345"], ["name", "na\\u006de", '"example.repo"'],
  ["full_name", "full_\\u006eame", '"fixture-owner/example.repo"'],
  ["owner", "ow\\u006eer", '{"login":"fixture-owner"}'],
  ["default_branch", "default_\\u0062ranch", '"main"'],
]) for (const duplicate of [key, encoded]) test(`duplicate consumed key ${duplicate}`, async () => {
  failure(await good(config(), Buffer.from(body().toString().replace(/}$/, `,"${duplicate}":${value}}`))), "invalid_object_body");
});
for (const key of ["login", "lo\\u0067in"]) test(`duplicate owner.${key}`, async () => {
  const text = body().toString().replace('"login":"fixture-owner"', `"login":"fixture-owner","${key}":"fixture-owner"`);
  failure(await good(config(), Buffer.from(text)), "invalid_object_body");
});

test("nested decoys and escaped strings are not root/owner identity keys", async () => {
  const bytes = body({ unused: { id: 1, owner: { login: "other" }, nested: [{ id: 2 }] }, text: '\\"id\\":0,{}[]' });
  assert.equal((await good(config(), bytes)).state, "capture_complete_unaccepted");
});

for (const [key, n] of [["object_bytes", 10], ["url_bytes", 10], ["default_branch_bytes", 3], ["json_nesting", 1]])
  test(`lower-only ${key} budget fails closed`, async () => { const c = config(); c.bounds = { [key]: n }; failure(await good(c), "bounds_exceeded"); });
test("depth limit covers nested unused arrays and objects", async () => {
  const prefix = body().toString().slice(0, -1);
  failure(await good(config(), Buffer.from(`${prefix},"extra":${"[".repeat(64)}0${"]".repeat(64)}}`)), "bounds_exceeded");
  assert.equal((await good(config(), Buffer.from(`${prefix},"extra":${"[".repeat(63)}0${"]".repeat(63)}}`))).state, "capture_complete_unaccepted");
});

test("Buffer intrinsic metadata and independent input/replay/output copies", async () => {
  const bytes = body(); const original = Buffer.from(bytes); let hits = 0;
  for (const key of ["length", "byteLength", "byteOffset", "buffer", "copy", Symbol.iterator]) Object.defineProperty(bytes, key, { get() { hits++; throw Error("decoration"); } });
  const saved = await good(config(), bytes);
  assert.equal(saved.state, "capture_complete_unaccepted"); assert.equal(hits, 0);
  const replayed = replay(saved);
  assert.notEqual(replayed.raw_body_bytes, saved.raw_body_bytes);
  assert.notEqual(replayed.config.repository, saved.config.repository);
  bytes[0] = 32;
  assert.deepEqual(saved.raw_body_bytes, original);
  saved.raw_body_bytes[0] = 32; saved.projection.default_branch = "changed";
  saved.config.repository.id = "1"; saved.exchange.response.headers.request_id = null;
  assert.deepEqual(replayed.raw_body_bytes, original);
  assert.equal(replayed.projection.default_branch, "main");
  assert.equal(replayed.config.repository.id, "12345");
  assert.equal(replayed.exchange.response.headers.request_id, "TEST:01_A-b");
});

const tamper = [
  ["body", e => { e.raw_body_bytes[0] = 32; }], ["projection", e => { e.projection.default_branch = "other"; }],
  ["hash", e => { e.exchange.body_sha256 = "0".repeat(64); }], ["length", e => { e.exchange.byte_length++; }],
  ["representation", e => { e.exchange.representation = "array"; }], ["request", e => { e.exchange.request.method = "POST"; }],
  ["request URL", e => { e.exchange.request.url += "?x"; }], ["response URL", e => { e.exchange.response.url += "?x"; }],
  ["status", e => { e.exchange.response.status = 304; }], ["Link", e => { e.exchange.response.headers.link = ""; }],
  ["request ID binding", e => { e.exchange.response.headers.request_id = "OTHER"; }],
  ["config", e => { e.config.repository.id = "1"; }], ["bound", e => { e.config.bounds.object_bytes--; }],
  ["version", e => { e.version += "2"; }], ["state", e => { e.state = "incomplete"; }], ["failure", e => { e.failure = "invalid_object_body"; }],
  ["binding", e => { e.binding_sha256 = "0".repeat(64); }], ["unknown", e => { e.accepted = true; }],
  ["missing body", e => { e.raw_body_bytes = null; }], ["empty body", e => { e.raw_body_bytes = Buffer.alloc(0); }],
  ["array exchange", e => { e.exchange = [e.exchange]; }], ["missing projection", e => { delete e.projection; }],
];
for (const [label, mutate] of tamper) test(`pure replay rejects ${label}`, async () => {
  const saved = await good(); mutate(saved); failure(replay(saved), "invalid_evidence");
});

test("replay rejects active nested slots without execution", async () => {
  let hits = 0;
  for (const locate of [e => [e, "config"], e => [e.config.repository, "id"], e => [e.exchange, "response"], e => [e.exchange.response.headers, "request_id"], e => [e.projection, "name"]]) {
    const saved = await good(); const [o, k] = locate(saved);
    Object.defineProperty(o, k, { enumerable: true, get() { hits++; throw Error("active"); } });
    failure(replay(saved), "invalid_evidence");
  }
  assert.equal(hits, 0);
});

test("forged completeness and recomputed digest do not bypass replay reconstruction", async () => {
  const e = await good(); e.projection.default_branch = "lie"; rebind(e);
  failure(replay(e), "invalid_evidence");
  const e2 = await good(); e2.raw_body_bytes = body({ id: 12346 }); rebind(e2);
  failure(replay(e2), "invalid_evidence");
});

test("fully rewritten internally consistent synthetic evidence passes; hashes prove no authenticity", async () => {
  const e = await good(); e.raw_body_bytes = body({ default_branch: "invented" }); e.projection.default_branch = "invented"; rebind(e);
  const replayed = replay(e);
  assert.equal(replayed.state, "capture_complete_unaccepted");
  assert.equal(replayed.projection.default_branch, "invented");
  assert.equal(replayed.config.provenance, "synthetic");
});

test("import is passive and only built-in facilities are requested", () => {
  assert.ok(fs.existsSync(modulePath), "passive module must exist");
  const source = fs.readFileSync(modulePath, "utf8"); const requested = [];
  const context = { module: { exports: {} }, Buffer, require(name) {
    requested.push(name); assert.ok(["node:crypto", "node:util"].includes(name)); return require(name);
  } };
  vm.runInNewContext(source, context);
  assert.deepEqual(Object.keys(context.module.exports).sort(), ["captureRepositoryMetadata", "replayRepositoryMetadata"]);
  assert.deepEqual(requested.sort(), ["node:crypto", "node:util"]);
});

for (const suffix of ["\n", "\r", "\u2028", "\u2029"]) {
  for (const key of ["owner", "name", "id"]) test(`config ${key} rejects final ${JSON.stringify(suffix)}`, async () => {
    const c = config(); c.repository[key] += suffix; let calls = 0;
    failure(await capture(c, () => { calls++; return response(); }), "invalid_config"); assert.equal(calls, 0);
  });
  test(`request ID rejects final ${JSON.stringify(suffix)}`, async () => {
    const r = response(); r.headers.request_id += suffix;
    failure(await capture(config(), () => r), "invalid_response");
  });
}

// Test-only source mutations: each invariant passes on the real API and must
// fail on a deliberately weakened implementation. No source file is rewritten.
function mutated(before, after) {
  const { Module } = require("node:module");
  const source = fs.readFileSync(modulePath, "utf8");
  assert.equal(source.split(before).length, 2, "mutation must target exactly one site");
  const isolated = new Module(modulePath, module);
  isolated.filename = modulePath;
  isolated.paths = module.paths;
  isolated._compile(source.replace(before, after), modulePath);
  return isolated.exports;
}
const canaries = [
  ["declared ID check", "lexeme !== id || ", "", async a => failure(await a.captureRepositoryMetadata(config(), () => response(body({ id: 12346 }))), "identity_mismatch")],
  ["declared path checks", 'payload.name !== name || payload.owner.login !== owner || payload.full_name !== `${owner}/${name}`', "false", async a => failure(await a.captureRepositoryMetadata(config(), () => response(body({ full_name: "other/example.repo" }))), "identity_mismatch")],
  ["duplicate detection", 'if (seen.has(key)) reject("invalid_object_body");', "", async a => failure(await a.captureRepositoryMetadata(config(), () => response(Buffer.from(body().toString().replace(/}$/, ',"id":12345}')))), "invalid_object_body")],
  ["safe original lexeme", "!safeID(lexeme)", 'typeof payload.id !== "number" || !Number.isSafeInteger(payload.id)', async a => {
    const c = config(); c.repository.id = "9007199254740991";
    const bytes = Buffer.from(body().toString().replace('"id":12345', '"id":9007199254740991.1'));
    failure(await a.captureRepositoryMetadata(c, () => response(bytes)), "invalid_object_body");
  }],
  ["raw byte copy", "const bytes = Buffer.alloc(size);\n  bytes.set(new Uint8Array(viewBuffer.call(value), viewOffset.call(value), size));\n  return bytes;", "return value;", async a => {
    const bytes = body(); const original = Buffer.from(bytes);
    const result = await a.captureRepositoryMetadata(config(), () => response(bytes));
    bytes[0] = 32; assert.deepEqual(result.raw_body_bytes, original);
  }],
  ["metadata binding", "JSON.stringify({ version: VERSION, config, exchange, projection })", "JSON.stringify({ version: VERSION, config, projection })", async a => {
    const result = await a.captureRepositoryMetadata(config(), () => response());
    result.exchange.response.headers.request_id = "OTHER";
    failure(a.replayRepositoryMetadata(result), "invalid_evidence");
  }],
  ["passive direct thenable", "if (isPromise(supplied)) supplied = await supplied;", "supplied = await supplied;", async a => {
    let hits = 0;
    const r = response(); Object.defineProperty(r, "then", { enumerable: true, get() { hits++; return undefined; } });
    failure(await a.captureRepositoryMetadata(config(), () => r), "invalid_response");
    assert.equal(hits, 0);
  }],
  ["dedicated backing storage", "const bytes = Buffer.alloc(size);", "const bytes = Buffer.allocUnsafe(size);", async a => {
    const first = await a.captureRepositoryMetadata(config(), () => response());
    const replayed = a.replayRepositoryMetadata(first);
    for (const e of [first, replayed]) {
      assert.equal(e.raw_body_bytes.byteOffset, 0);
      assert.equal(e.raw_body_bytes.buffer.byteLength, e.raw_body_bytes.byteLength);
    }
    assert.notEqual(first.raw_body_bytes.buffer, replayed.raw_body_bytes.buffer);
  }],
  ["intrinsic byte brand", "!Buffer.isBuffer(value) || !isUint8Array(value)", "!Buffer.isBuffer(value)", async a => {
    const bytes = body(); const padded = Buffer.concat([bytes, Buffer.alloc(bytes.length % 2, 32)]);
    const forged = new Uint16Array(padded.length / 2); new Uint8Array(forged.buffer).set(padded);
    Object.setPrototypeOf(forged, Buffer.prototype);
    failure(await a.captureRepositoryMetadata(config(), () => response(forged)), "invalid_response");
  }],
  ["replay reconstruction", 'if (!matches(savedEvidence, result)) reject("invalid_evidence");', "", async a => {
    const result = await a.captureRepositoryMetadata(config(), () => response()); result.projection.default_branch = "lie";
    failure(a.replayRepositoryMetadata(rebind(result)), "invalid_evidence");
  }],
];
for (const [name, before, after, invariant] of canaries) test(`mutation canary: ${name}`, async () => {
  await invariant(api);
  await assert.rejects(() => invariant(mutated(before, after)), assert.AssertionError);
});

test("null-prototype passive records are accepted and copied", async () => {
  const c = Object.assign(Object.create(null), config()); c.repository = Object.assign(Object.create(null), c.repository);
  const r = Object.assign(Object.create(null), response()); r.headers = Object.assign(Object.create(null), r.headers);
  const saved = await capture(c, () => r);
  r.headers.request_id = null;
  assert.equal(saved.exchange.response.headers.request_id, "TEST:01_A-b");
  assert.equal(replay(saved).state, "capture_complete_unaccepted");
});

test("Buffer subviews preserve only view bytes; forged Buffer shapes fail closed", async () => {
  const bytes = body(); const backing = Buffer.concat([Buffer.from("X"), bytes, Buffer.from("Y")]);
  assert.deepEqual((await good(config(), backing.subarray(1, -1))).raw_body_bytes, bytes);
  failure(await good(config(), Object.create(Buffer.prototype)), "invalid_response");
});

test("short body capture/replay expose dedicated exact-sized independent backing buffers", async () => {
  const bytes = body();
  const backing = Buffer.concat([Buffer.from("prefix"), bytes, Buffer.from("suffix")]);
  const input = backing.subarray(6, 6 + bytes.length);
  const first = await good(config(), input);
  const second = await good();
  const replayed = replay(first);
  for (const e of [first, second, replayed]) {
    assert.equal(e.state, "capture_complete_unaccepted");
    assert.equal(e.raw_body_bytes.byteOffset, 0);
    assert.equal(e.raw_body_bytes.buffer.byteLength, e.raw_body_bytes.byteLength);
    assert.notEqual(e.raw_body_bytes.buffer, input.buffer);
  }
  assert.notEqual(first.raw_body_bytes.buffer, second.raw_body_bytes.buffer);
  assert.notEqual(first.raw_body_bytes.buffer, replayed.raw_body_bytes.buffer);
  new Uint8Array(first.raw_body_bytes.buffer).fill(32);
  assert.deepEqual(input, bytes);
  assert.deepEqual(replayed.raw_body_bytes, bytes);
  assert.deepEqual(second.raw_body_bytes, bytes);
});

for (const View of [Uint16Array, Uint8ClampedArray, Int8Array, Float32Array]) test(`rejects malformed ${View.name} Buffer shape in capture/replay`, async () => {
  const bytes = body();
  const padding = (View.BYTES_PER_ELEMENT - bytes.length % View.BYTES_PER_ELEMENT) % View.BYTES_PER_ELEMENT;
  const padded = Buffer.concat([bytes, Buffer.alloc(padding, 32)]);
  const forged = new View(padded.length / View.BYTES_PER_ELEMENT);
  new Uint8Array(forged.buffer).set(padded);
  Object.setPrototypeOf(forged, Buffer.prototype);
  assert.equal(Buffer.isBuffer(forged), true, "prototype-only Buffer check would admit this shape");
  failure(await good(config(), forged), "invalid_response");
  const saved = await good(config(), padded); saved.raw_body_bytes = forged;
  failure(replay(saved), "invalid_evidence");
});
