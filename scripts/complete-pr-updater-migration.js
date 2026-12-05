#!/usr/bin/env node
// Completion is conditional on explicit owner attestations: GitHub's supported
// API does not expose the App's key inventory. Only run evidence is API-verified.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const APP = "crossroads-ci-pr-updater";
const WORKFLOW = ".github/workflows/update-stale-prs.yml";
const REQUIRED_STEPS = ["Mint a token for the update", "Update PRs that are behind"];
function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}
function timestamp(value) {
  if (typeof value !== "string") return NaN;
  const t = Date.parse(value);
  if (!Number.isFinite(t)) return NaN;
  const canonical = new Date(t).toISOString();
  return value === canonical || value === canonical.replace(".000Z", "Z") ? t : NaN;
}
function fingerprint(value) {
  if (typeof value !== "string" || !/^SHA256:[A-Za-z0-9+/]{43}=$/.test(value)) return false;
  const bytes = Buffer.from(value.slice(7), "base64");
  return bytes.length === 32 && bytes.toString("base64") === value.slice(7);
}
function repository(value) {
  return typeof value === "string" &&
    /^crossroads-hq\/[A-Za-z0-9_.-]{1,100}$/.test(value) &&
    ![".", ".."].includes(value.split("/")[1]);
}
function unique(values, label) {
  requireThat(new Set(values).size === values.length, "Duplicate " + label);
}
function githubApi(endpoint, paginate = false) {
  // Every request is GET. Never add fields, request bodies, or mutation flags.
  const args = ["api", endpoint, ...(paginate ? ["--paginate", "--slurp"] : [])];
  try {
    return JSON.parse(execFileSync("gh", args, {
      encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 8 * 1024 * 1024, timeout: 30000,
    }));
  } catch {
    // Do not echo responses, credentials, or potentially sensitive diagnostics.
    throw new Error("GitHub read failed for " + endpoint);
  }
}

function verifyReceipt(receipt, api = githubApi, now = Date.now()) {
  requireThat(receipt?.schema_version === 1 && receipt.app === APP, "Unsupported receipt schema or App");
  const owner = receipt.owner;
  requireThat(typeof owner?.login === "string" && /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(owner.login),
    "An owner confirmation must identify the operator");
  for (const flag of ["all_legacy_keys_revoked", "consumer_inventory_complete", "retained_key_never_branch_readable"]) {
    requireThat(owner[flag] === true, "Missing owner confirmation: " + flag);
  }
  requireThat(fingerprint(receipt.retained_key_fingerprint), "Invalid retained-key fingerprint");
  const revoked = receipt.revoked_key_fingerprints;
  requireThat(Array.isArray(revoked) && revoked.length > 0 && revoked.every(fingerprint),
    "A migration requires the revoked-key fingerprint inventory");
  unique(revoked, "revoked-key fingerprint");
  requireThat(!revoked.includes(receipt.retained_key_fingerprint), "A retained fingerprint cannot also be revoked");
  const revokedAt = timestamp(receipt.revoked_at);
  requireThat(Number.isFinite(revokedAt) && revokedAt <= now, "Invalid or future revocation time");

  const consumers = receipt.consumer_repositories;
  requireThat(Array.isArray(consumers) && consumers.length > 0 && consumers.every(repository),
    "A complete consumer repository inventory is required");
  unique(consumers, "consumer repository");
  const runs = receipt.verification_runs;
  requireThat(Array.isArray(runs) && runs.length === consumers.length,
    "Provide exactly one verification for every consumer");
  unique(runs.map(r => r?.repository), "verification repository");
  requireThat(runs.every(r => repository(r?.repository) && consumers.includes(r.repository)),
    "Provide exactly one verification for every consumer");
  requireThat(runs.every(r => Number.isSafeInteger(r.run_id) && r.run_id > 0), "Invalid verification run ID");

  const results = [];
  const snapshots = [];
  for (const { repository: repo, run_id: id } of runs) {
    const prefix = "repos/" + repo;
    const main = api(prefix + "/commits/main");
    requireThat(typeof main?.sha === "string" && /^[a-f0-9]{40}$/.test(main.sha), "Cannot establish current main for " + repo);
    const endpoint = prefix + "/actions/runs/" + id;
    const run = api(endpoint);
    requireThat(run?.status === "completed" && run.conclusion === "success",
      "A completed successful updater run is required for " + repo);
    requireThat(run.id === id && Number.isSafeInteger(run.run_attempt) && run.run_attempt > 0 &&
      run.path === WORKFLOW && run.repository?.full_name === repo && run.head_repository?.full_name === repo &&
      run.head_branch === "main" && ["push", "schedule", "workflow_dispatch"].includes(run.event),
    "Wrong updater context for " + repo);
    requireThat(run.head_sha === main.sha, "Verification must use current main for " + repo);
    const created = timestamp(run.created_at);
    requireThat(Number.isFinite(created) && created > revokedAt && created <= now,
      "The updater run must be created after revocation for " + repo);

    const pages = api(endpoint + "/attempts/" + run.run_attempt + "/jobs?per_page=100", true);
    requireThat(Array.isArray(pages) && pages.length > 0 &&
      pages.every(p => Number.isSafeInteger(p?.total_count) && p.total_count >= 0 && Array.isArray(p.jobs)),
    "Malformed jobs pages for " + repo);
    const total = pages[0].total_count;
    const jobs = pages.flatMap(p => p.jobs);
    requireThat(pages.every(p => p.total_count === total) && jobs.length === total &&
      jobs.every(j => Number.isSafeInteger(j?.id) && j.id > 0 && j.run_id === id && j.head_sha === main.sha) &&
      new Set(jobs.map(j => j.id)).size === jobs.length,
    "Incomplete or inconsistent jobs evidence for " + repo);
    const authenticated = jobs.filter(job => {
      if (job.status !== "completed" || job.conclusion !== "success" || !Array.isArray(job.steps)) return false;
      const start = timestamp(job.started_at), end = timestamp(job.completed_at);
      requireThat(Number.isFinite(start) && Number.isFinite(end) && start >= created && end >= start && end <= now,
        "Invalid jobs timing after revocation for " + repo);
      return REQUIRED_STEPS.every(name => {
        const matching = job.steps.filter(s => s?.name === name);
        if (matching.length !== 1) return false;
        const s = matching[0], began = timestamp(s.started_at), ended = timestamp(s.completed_at);
        return s.status === "completed" && s.conclusion === "success" &&
          Number.isFinite(began) && Number.isFinite(ended) &&
          began >= start && ended >= began && ended <= end;
      });
    });
    requireThat(authenticated.length === 1, "Successful authentication and updater steps are required for " + repo);

    snapshots.push({ repo, id, run, main });
    results.push({ repository: repo, url: "https://github.com/" + repo + "/actions/runs/" + id });
  }
  // Revalidate the whole cohort after collecting every consumer's jobs. An
  // earlier consumer may advance while a later consumer is being inspected.
  for (const { repo, id, run, main } of snapshots) {
    const prefix = "repos/" + repo;
    const after = api(prefix + "/actions/runs/" + id);
    const mainAfter = api(prefix + "/commits/main");
    requireThat(after?.status === "completed" && after.conclusion === "success" &&
      ["id", "path", "event", "head_branch", "head_sha", "created_at", "run_attempt"].every(k => after[k] === run[k]) &&
      after.repository?.full_name === repo && after.head_repository?.full_name === repo && mainAfter?.sha === main.sha,
    "Run or main changed during verification for " + repo);
  }
  return { owner: owner.login, revokedKeys: revoked.length, results };
}

function main(args) {
  requireThat(args.length === 1, "Usage: node scripts/complete-pr-updater-migration.js /private/path/receipt.json");
  let file;
  try { file = fs.realpathSync(args[0]); }
  catch { throw new Error("Cannot read the private receipt"); }
  const checkout = fs.realpathSync(path.join(__dirname, ".."));
  requireThat(file !== checkout && !file.startsWith(checkout + path.sep), "Keep the private receipt outside this publishing checkout");
  let receipt;
  try { receipt = JSON.parse(fs.readFileSync(file, "utf8")); }
  catch { throw new Error("Cannot read a valid JSON receipt"); }
  const verified = verifyReceipt(receipt);
  console.log("Migration complete for " + verified.results.length + " listed consumer(s).");
  console.log("Owner-attested: legacy-key revocation, retained-key provenance, and complete inventory (" + verified.owner + ").");
  console.log("GitHub-verified: successful post-revocation authentication and updater runs on current main.");
  for (const result of verified.results) console.log("- " + result.repository + ": " + result.url);
}
if (require.main === module) {
  try { main(process.argv.slice(2)); }
  catch (error) {
    console.error("Migration incomplete: " + error.message);
    process.exitCode = 1;
  }
}
module.exports = { verifyReceipt };
