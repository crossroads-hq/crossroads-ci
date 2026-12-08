"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { evaluateTrustedGate } = require("./trusted-gate-policy");

const MATCH = { state: "consistent_unaccepted", reason: "POLICY_MATCH_NOT_AUTHENTICATED" };
const GROUPS = ["changes", "workflow-lint", "scripts", "supply-chain"];
const sha = digit => digit.repeat(40);
const copy = value => structuredClone(value);

// All identities and revisions below are invented. No provider or host is used.
function fixture(event = "pull_request") {
  const candidate = event === "pull_request" ? {
    kind: event, pull_request_number: "17", head_sha: sha("a"),
    base_sha: sha("b"), base_ref: "refs/heads/main", event_sha: sha("c"),
    checkout_sha: sha("c"), ref: "refs/pull/17/merge",
  } : {
    kind: event, group_sha: sha("d"), base_sha: sha("b"),
    base_ref: "refs/heads/main", checkout_sha: sha("d"),
    ref: "refs/heads/gh-readonly-queue/main/pr-17-example",
  };
  const expected = {
    schema_version: 1, target_repository_id: "1343918015",
    source: { repository_id: "1343918015", path: ".github/workflows/trusted-pr-validation.yml", sha: sha("e") },
    event, run: { id: "123", attempt: "2" }, candidate,
  };
  return { expected, observed: { ...copy(expected), jobs: GROUPS.map(id => ({ id, result: "success" })) } };
}

function reject(pair, reason) {
  assert.deepEqual(evaluateTrustedGate(pair.expected, pair.observed), { state: "rejected", reason });
}

for (const event of ["pull_request", "merge_group"]) {
  test(`${event}: matching synthetic data remains unaccepted`, () => {
    const { expected, observed } = fixture(event);
    assert.deepEqual(evaluateTrustedGate(expected, observed), MATCH);
    observed.jobs.reverse();
    assert.deepEqual(evaluateTrustedGate(expected, observed), MATCH);
  });

  for (const side of ["expected", "observed"]) {
    for (const section of [null, "source", "run", "candidate"]) {
      const sample = fixture(event)[side];
      const keys = Object.keys(section ? sample[section] : sample);
      for (const key of keys) test(`${event}: missing ${side}.${section || "root"}.${key}`, () => {
        const p = fixture(event); delete (section ? p[side][section] : p[side])[key];
        reject(p, "INVALID_MODEL");
      });
      test(`${event}: unknown ${side}.${section || "root"} field`, () => {
        const p = fixture(event); (section ? p[side][section] : p[side]).trusted = true;
        reject(p, "INVALID_MODEL");
      });
    }
    for (const value of [undefined, null, [], true, "record", 1, new Date(0)]) {
      test(`${event}: rejects non-record ${side} ${String(value)}`, () => {
        const p = fixture(event); p[side] = value; reject(p, "INVALID_MODEL");
      });
    }
    for (const value of ["1", 0, 2, null]) test(`${event}: schema ${side} ${String(value)}`, () => {
      const p = fixture(event); p[side].schema_version = value; reject(p, "INVALID_MODEL");
    });
    const ids = [[null, "target_repository_id"], ["source", "repository_id"], ["run", "id"], ["run", "attempt"]];
    if (event === "pull_request") ids.push(["candidate", "pull_request_number"]);
    for (const [section, key] of ids) {
      for (const value of [0, 1, 9007199254740992, "", "0", "01", "-1", "1.0", "1e2", " 1", "1\n", "1\r", "1\u2028", "1\u2029", null]) {
        test(`${event}: malformed ID ${side}.${section || "root"}.${key} ${JSON.stringify(value)}`, () => {
          const p = fixture(event); (section ? p[side][section] : p[side])[key] = value;
          reject(p, "INVALID_MODEL");
        });
      }
    }
    const revisions = [["source", "sha"], ...Object.keys(sampleCandidate(event)).filter(k => k.endsWith("_sha")).map(k => ["candidate", k])];
    for (const [section, key] of revisions) {
      for (const value of ["", "a".repeat(39), "a".repeat(41), sha("A"), sha("g"), sha("a") + "\n", sha("a") + "\r", sha("a") + "\u2028", sha("a") + "\u2029", 123, null]) {
        test(`${event}: malformed SHA ${side}.${section}.${key} ${JSON.stringify(value)}`, () => {
          const p = fixture(event); p[side][section][key] = value; reject(p, "INVALID_MODEL");
        });
      }
    }
  }

  for (const [section, key, value, reason] of [
    [null, "target_repository_id", "999", "WRONG_REPOSITORY"],
    ["source", "repository_id", "999", "WRONG_SOURCE"],
    ["source", "path", ".github/workflows/other.yml", "WRONG_SOURCE"],
    ["source", "sha", sha("f"), "WRONG_SOURCE"],
    [null, "event", event === "pull_request" ? "merge_group" : "pull_request", "WRONG_EVENT"],
    ["run", "id", "124", "WRONG_RUN"], ["run", "attempt", "3", "WRONG_RUN"],
  ]) test(`${event}: mismatched ${section || "root"}.${key}`, () => {
    const p = fixture(event); (section ? p.observed[section] : p.observed)[key] = value; reject(p, reason);
  });

  for (const key of Object.keys(sampleCandidate(event))) test(`${event}: candidate field ${key} stays bound`, () => {
    const p = fixture(event);
    const value = p.observed.candidate[key];
    p.observed.candidate[key] = key.endsWith("_sha") ? sha("f") : key === "kind" ? (event === "pull_request" ? "merge_group" : "pull_request") : key === "pull_request_number" ? "18" : value + "-other";
    reject(p, key === "kind" ? "INVALID_MODEL" : "WRONG_CANDIDATE");
  });

  test(`${event}: a different internally valid candidate still rejects`, () => {
    const p = fixture(event);
    if (event === "pull_request") {
      p.observed.candidate.pull_request_number = "18"; p.observed.candidate.ref = "refs/pull/18/merge";
      p.observed.candidate.event_sha = sha("f"); p.observed.candidate.checkout_sha = sha("f");
    } else {
      p.observed.candidate.group_sha = sha("f"); p.observed.candidate.checkout_sha = sha("f");
      p.observed.candidate.ref += "-other";
    }
    reject(p, "WRONG_CANDIDATE");
  });
  for (const side of ["expected", "observed"]) {
    for (const key of ["base_ref", "checkout_sha", "ref"]) test(`${event}: inconsistent ${side} ${key}`, () => {
      const p = fixture(event);
      p[side].candidate[key] = key === "checkout_sha" ? sha("f") : key === "base_ref" ? "refs/heads/other" : "refs/heads/other";
      reject(p, side === "expected" ? "INVALID_POLICY" : "WRONG_CANDIDATE");
    });
    for (const value of ["push", "", "PULL_REQUEST"]) test(`${event}: unsupported ${side} event ${value}`, () => {
      const p = fixture(event); p[side].event = value; reject(p, side === "expected" ? "INVALID_POLICY" : "WRONG_EVENT");
    });
    test(`${event}: event and variant disagree in ${side}`, () => {
      const p = fixture(event); p[side].candidate = fixture(event === "pull_request" ? "merge_group" : "pull_request").expected.candidate;
      reject(p, side === "expected" ? "INVALID_POLICY" : "WRONG_CANDIDATE");
    });
  }
}
function sampleCandidate(event) { return fixture(event).expected.candidate; }

for (const [section, key, value] of [[null, "target_repository_id", "999"], ["source", "repository_id", "999"], ["source", "path", ".github/workflows/other.yml"]]) {
  test(`matching arguments cannot change fixed policy ${key}`, () => {
    const p = fixture();
    for (const side of ["expected", "observed"]) (section ? p[side][section] : p[side])[key] = value;
    reject(p, "INVALID_POLICY");
  });
}

for (const event of ["pull_request", "merge_group"]) {
  for (const group of GROUPS) {
    test(`${event}: missing ${group}`, () => { const p = fixture(event); p.observed.jobs = p.observed.jobs.filter(j => j.id !== group); reject(p, "INCOMPLETE_JOB_SET"); });
    for (const result of ["failure", "skipped", "cancelled", "neutral", "timed_out", "action_required", "stale", "unknown", "pending", "SUCCESS", "success\n", ""]) {
      test(`${event}: ${group} ${JSON.stringify(result)} rejects`, () => {
        const p = fixture(event); p.observed.jobs.find(j => j.id === group).result = result; reject(p, "NON_SUCCESS_RESULT");
      });
    }
  }
  test(`${event}: extra group`, () => { const p = fixture(event); p.observed.jobs.push({ id: "extra", result: "success" }); reject(p, "INCOMPLETE_JOB_SET"); });
  test(`${event}: duplicate group`, () => { const p = fixture(event); p.observed.jobs[3].id = "changes"; reject(p, "DUPLICATE_JOB"); });
  test(`${event}: unexpected group`, () => { const p = fixture(event); p.observed.jobs[3].id = "other"; reject(p, "UNEXPECTED_JOB"); });
  for (const jobs of [null, {}, "success", [], Array(4)]) test(`${event}: malformed or empty jobs ${String(jobs)}`, () => {
    const p = fixture(event); p.observed.jobs = jobs; reject(p, Array.isArray(jobs) && jobs.length === 0 ? "INCOMPLETE_JOB_SET" : "INVALID_MODEL");
  });
  for (const job of [null, {}, { id: "changes" }, { result: "success" }, { id: 1, result: "success" }, { id: "changes", result: null }, { id: "changes", result: "success", trusted: true }]) {
    test(`${event}: malformed job ${JSON.stringify(job)}`, () => { const p = fixture(event); p.observed.jobs[0] = job; reject(p, "INVALID_MODEL"); });
  }
}

for (const suffix of ["/", ".", ".lock", "//child", "/.hidden", "..other", "@{x}", " a", "\n", "\r", "\u2028", "\u2029", "?", "*", "[", "\\", ":", "~", "^"]) {
  test(`merge-group ref rejects malformed suffix ${JSON.stringify(suffix)}`, () => {
    const p = fixture("merge_group"); p.observed.candidate.ref += suffix; reject(p, "WRONG_CANDIDATE");
  });
}

test("large decimal strings are compared exactly without numeric rounding", () => {
  const p = fixture();
  p.expected.run.id = "9007199254740993"; p.observed.run.id = "9007199254740993";
  assert.deepEqual(evaluateTrustedGate(p.expected, p.observed), MATCH);
  p.observed.run.id = "9007199254740992"; reject(p, "WRONG_RUN");
});

test("null-prototype records are normalized data", () => {
  const p = fixture();
  for (const side of ["expected", "observed"]) {
    p[side] = Object.assign(Object.create(null), p[side]);
    for (const key of ["source", "run", "candidate"]) p[side][key] = Object.assign(Object.create(null), p[side][key]);
  }
  assert.deepEqual(evaluateTrustedGate(p.expected, p.observed), MATCH);
});

test("closed keys include symbol and non-enumerable extras", () => {
  for (const key of [Symbol("extra"), "extra"]) {
    const p = fixture(); Object.defineProperty(p.observed, key, { value: true }); reject(p, "INVALID_MODEL");
  }
  const p = fixture(); p.observed.jobs.extra = true; reject(p, "INVALID_MODEL");
});

test("evaluation leaves frozen inputs unchanged and returns independent bounded data", () => {
  const freeze = value => { if (value && typeof value === "object") { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
  for (const event of ["pull_request", "merge_group"]) {
    const p = fixture(event); const before = copy(p); freeze(p);
    const result = evaluateTrustedGate(p.expected, p.observed);
    assert.deepEqual(result, MATCH); result.state = "changed";
    assert.deepEqual(evaluateTrustedGate(p.expected, p.observed), MATCH); assert.deepEqual(p, before);
  }
});

test("rejections return only fixed data, without input text", () => {
  const p = fixture(); p.observed.source.path = "PRIVATE-UNTRUSTED-TEXT";
  const before = copy(p); reject(p, "WRONG_SOURCE"); assert.deepEqual(p, before);
});

test("internally consistent forgery remains consistent_unaccepted: no provenance is detected", () => {
  // The producer invents BOTH records, all candidate context and all group results.
  const p = fixture("merge_group");
  for (const side of ["expected", "observed"]) {
    p[side].source.sha = sha("1"); p[side].run = { id: "987654321", attempt: "7" };
    p[side].candidate.group_sha = sha("2"); p[side].candidate.checkout_sha = sha("2");
    p[side].candidate.base_sha = sha("3"); p[side].candidate.ref = "refs/heads/gh-readonly-queue/main/fabricated";
  }
  assert.deepEqual(evaluateTrustedGate(p.expected, p.observed), MATCH);
});

// Malformed primitives are distinct from well-shaped context mismatches.
for (const side of ["expected", "observed"]) {
  for (const [section, key] of [["source", "path"], [null, "event"], ["candidate", "base_ref"], ["candidate", "ref"], ["candidate", "kind"]]) {
    for (const value of [undefined, null, 1, [], {}]) test(`malformed primitive ${side}.${section || "root"}.${key} ${String(value)}`, () => {
      const p = fixture(); (section ? p[side][section] : p[side])[key] = value; reject(p, "INVALID_MODEL");
    });
  }
  for (const section of ["source", "run", "candidate"]) {
    for (const value of [undefined, null, 1, [], "record"]) test(`malformed section ${side}.${section} ${String(value)}`, () => {
      const p = fixture(); p[side][section] = value; reject(p, "INVALID_MODEL");
    });
  }
}

test("an observed array with non-enumerable indices is not normalized job data", () => {
  const p = fixture(); Object.defineProperty(p.observed.jobs, "0", { enumerable: false }); reject(p, "INVALID_MODEL");
});
