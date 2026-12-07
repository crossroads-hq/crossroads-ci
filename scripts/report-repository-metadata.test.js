// Offline synthetic fixtures only. Each rejection catches a weakened boundary.
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const { createRequire } = require("node:module");
const { createHash } = require("node:crypto");
const { captureRepositoryMetadata: capture, replayRepositoryMetadata: replay } = require("./report-repository-metadata");

const url = "https://api.github.com/repos/fixture-owner/example.repo";
const config = (extra = {}) => ({ provenance: "synthetic", repository: { owner: "fixture-owner", name: "example.repo", id: "12345" }, ...extra });
const body = '{"id":12345,"name":"example.repo","full_name":"fixture-owner/example.repo","owner":{"login":"fixture-owner"},"default_branch":"main"}';
const response = (bytes = body, extra = {}) => ({ url, status: 200, headers: { link: null, request_id: "FIXTURE:123" }, body_bytes: Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes), ...extra });
const clone = (x) => Buffer.isBuffer(x) ? Buffer.from(x) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, clone(v)])) : x;
const hash = (x) => createHash("sha256").update(x).digest("hex");
function failed(result, code) {
  assert.equal(result.state, "incomplete");
  if (code) assert.equal(result.failure, code);
  assert.deepEqual(Object.keys(result).sort(), ["version", "state", "failure", "config", "exchange", "projection", "raw_body_bytes", "binding_sha256"].sort());
  for (const k of ["config", "exchange", "projection", "raw_body_bytes", "binding_sha256"]) assert.equal(result[k], null);
  assert.match(result.failure, /^[a-z_]+$/);
}
const saved = () => capture(config(), () => response());

test("one frozen named GET, original object bytes and independent replay", async () => {
  const raw = ' \n{"extra":{"id":0,"s":"id \\\"owner\\\""},"default_branch":"feat/\\u05d0", "owner":{"login":"fixture-owner","extra":[1,true,null]},"full_name":"fixture-owner/example.repo","name":"example.repo","id":12345}\t';
  let calls = 0;
  const result = await capture(config(), (request) => {
    calls++;
    assert.deepEqual(request, { method: "GET", url });
    assert.equal(Object.isFrozen(request), true);
    return response(raw);
  });
  assert.equal(calls, 1);
  assert.equal(result.version, "crossroads-ci.repository-metadata-capture/1");
  assert.equal(result.state, "capture_complete_unaccepted");
  assert.equal(result.failure, null);
  assert.equal(result.raw_body_bytes.toString(), raw);
  assert.equal(result.exchange.representation, "raw-json-object/1");
  assert.equal(result.exchange.byte_length, Buffer.byteLength(raw));
  assert.equal(result.exchange.body_sha256, hash(raw));
  assert.deepEqual(result.projection, { repository_id: "12345", owner: "fixture-owner", name: "example.repo", full_name: "fixture-owner/example.repo", default_branch: "feat/א" });
  const copy = replay(result);
  assert.deepEqual(copy, result);
  assert.notEqual(copy.raw_body_bytes, result.raw_body_bytes);
  result.raw_body_bytes.fill(120);
  result.config.repository.id = "1";
  result.projection.default_branch = "changed";
  assert.equal(copy.raw_body_bytes.toString(), raw);
  assert.equal(copy.config.repository.id, "12345");
  assert.equal(copy.projection.default_branch, "feat/א");
});

test("native Promise fixtures, null request ID and maximum safe declared ID", async () => {
  const c = config(); c.repository.id = "9007199254740991";
  const r = await capture(c, async () => response(body.replace("12345", c.repository.id), { headers: { link: null, request_id: null } }));
  assert.equal(r.state, "capture_complete_unaccepted");
  assert.equal(r.projection.repository_id, "9007199254740991");
  assert.deepEqual(replay(r), r);
});

test("config and raw buffer are copied before exposure across trusted call and await", async () => {
  const c = config({ bounds: { object_bytes: 1024 } });
  const bytes = Buffer.from(body);
  let release;
  const pending = capture(c, () => {
    c.repository.name = "mutated";
    c.bounds.object_bytes = 1;
    return new Promise((resolve) => { release = resolve; });
  });
  release(response(bytes));
  const result = await pending;
  bytes.fill(120);
  assert.equal(result.config.repository.name, "example.repo");
  assert.equal(result.config.bounds.object_bytes, 1024);
  assert.equal(result.raw_body_bytes.toString(), body);
  const direct = response();
  const p = capture(config(), () => direct);
  direct.body_bytes.fill(120);
  direct.headers.request_id = "CHANGED";
  assert.equal((await p).raw_body_bytes.toString(), body);
  assert.equal((await p).exchange.response.headers.request_id, "FIXTURE:123");
});

for (const [label, change] of [
  ["missing", () => undefined], ["active provenance", (c) => ({ ...c, provenance: "live" })],
  ["caller URL", (c) => ({ ...c, url })], ["numeric ID", (c) => ({ ...c, repository: { ...c.repository, id: 12345 } })],
  ...["0", "-1", "01", "1.0", "1e3", "9007199254740992", "99999999999999999999"].map((id) => [`ID ${id}`, (c) => ({ ...c, repository: { ...c.repository, id } })]),
  ["path owner", (c) => ({ ...c, repository: { ...c.repository, owner: "a/b" } })],
  ["dot repository", (c) => ({ ...c, repository: { ...c.repository, name: ".." } })],
  ["unknown identity", (c) => ({ ...c, repository: { ...c.repository, node_id: "x" } })],
  ["larger bound", (c) => ({ ...c, bounds: { object_bytes: 8388609 } })],
  ["fractional bound", (c) => ({ ...c, bounds: { json_depth: 1.5 } })],
  ["zero bound", (c) => ({ ...c, bounds: { url_bytes: 0 } })],
  ["unknown bound", (c) => ({ ...c, bounds: { timeout: 1 } })],
]) test(`invalid config before any fixture call: ${label}`, async () => {
  let calls = 0;
  failed(await capture(change(config()), () => { calls++; return response(); }), "invalid_config");
  assert.equal(calls, 0);
});

test("passive descriptors reject getters/nonenumerable/symbol/custom record slots without execution", async () => {
  let reads = 0;
  for (const target of ["config", "repository", "bounds", "response", "headers"]) {
    for (const decoration of ["getter", "hidden", "symbol", "prototype"]) {
      const c = config({ bounds: {} }); const r = response();
      const obj = { config: c, repository: c.repository, bounds: c.bounds, response: r, headers: r.headers }[target];
      if (decoration === "getter") Object.defineProperty(obj, "extra", { enumerable: true, get() { reads++; throw Error("PRIVATE"); } });
      if (decoration === "hidden") Object.defineProperty(obj, "extra", { value: "PRIVATE" });
      if (decoration === "symbol") obj[Symbol("PRIVATE")] = 1;
      if (decoration === "prototype") Object.setPrototypeOf(obj, { extra: 1 });
      failed(await capture(c, () => r), ["config", "repository", "bounds"].includes(target) ? "invalid_config" : "invalid_response");
    }
  }
  assert.equal(reads, 0);
});

test("direct thenable and then accessor are never read or called", async () => {
  let reads = 0;
  for (const then of [{ value() { reads++; } }, { get() { reads++; throw Error("PRIVATE"); } }]) {
    const r = response(); Object.defineProperty(r, "then", { enumerable: true, ...then });
    failed(await capture(config(), () => r), "invalid_response");
  }
  assert.equal(reads, 0);
});

for (const transport of [undefined, () => undefined, () => { throw Error("PRIVATE"); }, () => Promise.reject(Error("PRIVATE"))]) {
  test("missing/thrown/rejected fixture exposes only static failure", async () => failed(await capture(config(), transport)));
}
for (const [label, patch] of [
  ...[301, 302, 206, 304, 401, 403, 404, 500, "200"].map((status) => [`status ${status}`, { status }]),
  ...[`${url}?page=1`, "https://api.github.com/repositories/12345", "https://elsewhere.invalid/repos/fixture-owner/example.repo", `${url}/`, url.toUpperCase()].map((u) => ["route drift", { url: u }]),
  ["Link", { headers: { link: `<${url}>; rel="next"`, request_id: null } }],
  ["malformed Link", { headers: { link: false, request_id: null } }],
  ["request ID", { headers: { link: null, request_id: "PRIVATE\n" } }],
  ["long request ID", { headers: { link: null, request_id: "x".repeat(129) } }],
  ["missing headers", { headers: undefined }], ["unknown response slot", { token: "PRIVATE" }],
  ["not Buffer", { body_bytes: new Uint8Array(Buffer.from(body)) }],
]) test(`response rejected without retry: ${label}`, async () => {
  let calls = 0;
  failed(await capture(config(), () => { calls++; return response(body, patch); }), "invalid_response");
  assert.equal(calls, 1);
});

for (const bytes of ["", " \n", "{", "{}{}", "{} null", "[]", "null", "true", "12345", '"str"', "{}", "\ufeff" + body, body.slice(0, -1), body.replace('"main"', '"\\q"'), body.replace('"main"', '"a\nb"'), Buffer.from([0xff, 0xfe]), Buffer.concat([Buffer.from(body), Buffer.from([0xc0, 0xaf])])]) {
  test("malformed/missing/nonobject bytes fail closed", async () => failed(await capture(config(), () => response(bytes)), "invalid_object_body"));
}
for (const token of ["9007199254740992", "9007199254740993", "9007199254740991.1", "12345.00000000000000001", "12345e0", '"12345"', "0", "-12345", "12345.5", "true", "null", "012345"]) {
  test(`original numeric ID token rejected: ${token}`, async () => failed(await capture(config(), () => response(body.replace("12345", token)))));
}
for (const [field, value] of [["id", 12346], ["name", "Example.repo"], ["full_name", "fixture-owner/other"], ["owner", { login: "Fixture-owner" }]]) {
  test(`declared identity mismatch: ${field}`, async () => {
    const obj = JSON.parse(body); obj[field] = value;
    failed(await capture(config(), () => response(JSON.stringify(obj))), "identity_mismatch");
  });
}
for (const [field, value] of [["name", null], ["full_name", []], ["owner", null], ["owner", {}], ["default_branch", null], ["default_branch", ""], ["default_branch", "x\u007f"], ["default_branch", "\ud800"]]) {
  test(`invalid consumed field: ${field}`, async () => {
    const obj = JSON.parse(body); obj[field] = value;
    failed(await capture(config(), () => response(JSON.stringify(obj))), "invalid_object_body");
  });
}
for (const key of ["id", "name", "full_name", "owner", "default_branch"]) {
  for (const escaped of [false, true]) test(`duplicate consumed key rejected: ${key} escaped=${escaped}`, async () => {
    const obj = JSON.parse(body);
    const spelling = escaped ? `\\u${key.charCodeAt(0).toString(16).padStart(4, "0")}${key.slice(1)}` : key;
    failed(await capture(config(), () => response(body.slice(0, -1) + `,"${spelling}":${JSON.stringify(obj[key])}}`)), "invalid_object_body");
  });
}
for (const login of ["login", "\\u006cogin"]) test("duplicate owner.login rejected", async () => {
  failed(await capture(config(), () => response(body.replace('"login":"fixture-owner"', `"login":"fixture-owner","${login}":"fixture-owner"`))), "invalid_object_body");
});
test("nested/string deceptive keys and unused duplicate keys do not change consumed identity", async () => {
  const raw = body.slice(0, -1) + ',"extra":{"id":1,"id":2,"owner":{"login":"other"}},"text":"\\\"id\\\":0, \\\"default_branch\\\":null"}';
  assert.equal((await capture(config(), () => response(raw))).state, "capture_complete_unaccepted");
});
for (const [bounds, raw] of [[{ object_bytes: Buffer.byteLength(body) - 1 }, body], [{ url_bytes: Buffer.byteLength(url) - 1 }, body], [{ default_branch_bytes: 3 }, body], [{ json_depth: 2 }, body.slice(0, -1) + ',"x":[[]]}']]) {
  test("lower-only byte/depth bounds enforced", async () => failed(await capture(config({ bounds }), () => response(raw)), "bounds_exceeded"));
}
test("exact byte/depth bounds succeed and depth64 has a strict edge", async () => {
  const c = config({ bounds: { object_bytes: Buffer.byteLength(body), url_bytes: Buffer.byteLength(url), default_branch_bytes: 4, json_depth: 2 } });
  assert.equal((await capture(c, () => response())).state, "capture_complete_unaccepted");
  for (const depth of [64, 65]) {
    const raw = body.slice(0, -1) + ',"x":' + "[".repeat(depth - 1) + "0" + "]".repeat(depth - 1) + "}";
    const r = await capture(config(), () => response(raw));
    if (depth === 64) assert.equal(r.state, "capture_complete_unaccepted"); else failed(r, "bounds_exceeded");
  }
});
test("intrinsic Buffer view bytes ignore hostile decorations and slice outside bytes", async () => {
  const backing = Buffer.from("PREFIX" + body + "SUFFIX");
  const bytes = backing.subarray(6, backing.length - 6);
  let reads = 0;
  for (const key of ["length", "byteLength", "buffer", "byteOffset", "copy", Symbol.iterator]) Object.defineProperty(bytes, key, { get() { reads++; throw Error("PRIVATE"); } });
  const r = await capture(config(), () => response(bytes));
  assert.equal(r.raw_body_bytes.toString(), body);
  assert.equal(reads, 0);
});

const mutations = [
  ["raw bytes", (r) => r.raw_body_bytes.fill(32)],
  ["projection", (r) => { r.projection.default_branch = "other"; }],
  ["request ID", (r) => { r.exchange.response.headers.request_id = "OTHER"; }],
  ["URL", (r) => { r.exchange.response.url += "?x=1"; }],
  ["status", (r) => { r.exchange.response.status = 206; }],
  ["Link", (r) => { r.exchange.response.headers.link = "next"; }],
  ["request", (r) => { r.exchange.request.method = "POST"; }],
  ["length", (r) => { r.exchange.byte_length++; }],
  ["digest", (r) => { r.exchange.body_sha256 = "0".repeat(64); }],
  ["representation", (r) => { r.exchange.representation = "array"; }],
  ["version", (r) => { r.version += "x"; }],
  ["bounds", (r) => { r.config.bounds.json_depth--; }],
  ["ID config", (r) => { r.config.repository.id = "12346"; }],
  ["binding", (r) => { r.binding_sha256 = "0".repeat(64); }],
  ["completeness", (r) => { r.state = "incomplete"; }],
  ["failure", (r) => { r.failure = "invalid_config"; }],
  ["extra metadata", (r) => { r.extra = "PRIVATE"; }],
  ["missing projection", (r) => { delete r.projection; }],
];
for (const [label, mutate] of mutations) test(`replay tamper canary: ${label}`, async () => {
  const r = clone(await saved()); mutate(r);
  failed(replay(r), "invalid_evidence");
});
test("replay validates nested descriptors before reading saved slots", async () => {
  let reads = 0;
  for (const path of [[], ["config"], ["config", "repository"], ["config", "bounds"], ["exchange"], ["exchange", "request"], ["exchange", "response"], ["exchange", "response", "headers"], ["projection"]]) {
    const r = clone(await saved()); const target = path.reduce((x, key) => x[key], r);
    const key = Object.keys(target)[0];
    Object.defineProperty(target, key, { enumerable: true, get() { reads++; throw Error("PRIVATE"); } });
    failed(replay(r), "invalid_evidence");
  }
  assert.equal(reads, 0);
});
test("a fully consistent alternative synthetic transcript can be forged: no authenticity claim", async () => {
  const r = await saved();
  const alternative = body.replace('"main"', '"forged"');
  r.raw_body_bytes = Buffer.from(alternative);
  r.projection.default_branch = "forged";
  r.exchange.byte_length = Buffer.byteLength(alternative);
  r.exchange.body_sha256 = hash(alternative);
  const { raw_body_bytes, binding_sha256, ...metadata } = r;
  r.binding_sha256 = hash(JSON.stringify(metadata));
  assert.deepEqual(replay(r), r);
});
test("passive import has no transport, filesystem, process or network effects", () => {
  const source = readFileSync(require.resolve("./report-repository-metadata"), "utf8");
  const allowed = createRequire(__filename); let calls = 0;
  const context = { module: { exports: {} }, Buffer, require(name) {
    calls++;
    assert.ok(["node:crypto", "node:util"].includes(name));
    return allowed(name);
  } };
  vm.runInNewContext(source, context);
  assert.equal(calls, 2);
  assert.deepEqual(Object.keys(context.module.exports).sort(), ["captureRepositoryMetadata", "replayRepositoryMetadata"]);
});

test("rounded fractional IDs never match their apparent safe integer declaration", async () => {
  for (const [declared, token] of [["9007199254740991", "9007199254740991.1"], ["12345", "12345.00000000000000001"], ["12345", "12345e0"]]) {
    const c = config(); c.repository.id = declared;
    failed(await capture(c, () => response(body.replace("12345", token))), "invalid_object_body");
  }
});
test("every required identity/default field must exist, independently", async () => {
  for (const key of ["id", "name", "full_name", "owner", "default_branch"]) {
    const obj = JSON.parse(body); delete obj[key];
    failed(await capture(config(), () => response(JSON.stringify(obj))), "invalid_object_body");
  }
});
test("null prototypes are passive records and copied into ordinary normalized records", async () => {
  const c = Object.assign(Object.create(null), config());
  c.repository = Object.assign(Object.create(null), c.repository);
  const r = Object.assign(Object.create(null), response());
  r.headers = Object.assign(Object.create(null), r.headers);
  assert.equal((await capture(c, () => r)).state, "capture_complete_unaccepted");
});
test("arrays, sparse arrays and forged Buffer shapes are rejected", async () => {
  for (const r of [[], Array(4), Object.assign([], response()), response(body, { body_bytes: Object.create(Buffer.prototype) })]) {
    failed(await capture(config(), () => r), "invalid_response");
  }
});
test("UTF-8 byte bounds count Unicode and preserve decoded default branch without trimming", async () => {
  const raw = body.replace('"main"', '" א "');
  const r = await capture(config({ bounds: { default_branch_bytes: 4 } }), () => response(raw));
  assert.equal(r.projection.default_branch, " א ");
  failed(await capture(config({ bounds: { default_branch_bytes: 3 } }), () => response(raw)), "bounds_exceeded");
});
test("malformed structural token syntax is never accepted", async () => {
  for (const suffix of [',"x":[1,]}', ',"x":{"a":1,}}', ',"x":tru}', ',"x":01}', ',"x":1e}', ',"x":"\\u00xz"}', ',"x":[true false]}']) {
    failed(await capture(config(), () => response(body.slice(0, -1) + suffix)), "invalid_object_body");
  }
});
