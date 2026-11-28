// The reviewer's summary verdict is a PR review (so Linear lists Claude as a
// reviewer); an issue comment is the accepted fallback. These tests run the
// real "Confirm a review actually reached the pull request" script against a
// fake `gh` serving fixed API responses.
const test = require("node:test");
const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const workflowText = fs.readFileSync(
  path.join(__dirname, "..", "..", ".github", "workflows", "_ai-review.yml"),
  "utf8"
);

function stepScript(name) {
  const marker = `      - name: ${name}\n`;
  const start = workflowText.indexOf(marker);
  assert.notEqual(start, -1, `step not found: ${name}`);
  const runStart = workflowText.indexOf("        run: |\n", start) + "        run: |\n".length;
  const body = [];
  for (const line of workflowText.slice(runStart).split("\n")) {
    if (line !== "" && !line.startsWith("          ")) break;
    body.push(line.slice(10));
  }
  return body.join("\n");
}

const SINCE = "2026-11-28T16:00:00Z";
const AFTER = "2026-11-28T16:28:21Z";
const claude = { login: "claude[bot]", type: "Bot" };

const summaryReview = { user: claude, state: "COMMENTED", body: "**Review verdict: no actionable issues found.**", submitted_at: AFTER };
// What the inline tool leaves behind: pulls.createReviewComment wraps each
// inline comment in its own review with an empty body.
const inlineWrapper = { user: claude, state: "COMMENTED", body: "", submitted_at: AFTER };
const summaryComment = { user: claude, body: "**Review verdict: no actionable issues found.**", updated_at: AFTER };
const inlineComment = { user: claude, body: "Finding", updated_at: AFTER };

function confirm({ comments = [], reviews = [], inline = [] }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "review-verdict-"));
  const write = (name, value) => fs.writeFileSync(path.join(dir, name), JSON.stringify([value]));
  write("comments.json", comments);
  write("reviews.json", reviews);
  write("inline.json", inline);
  fs.writeFileSync(
    path.join(dir, "gh"),
    [
      "#!/bin/sh",
      'case "$2" in',
      `  */issues/*/comments) cat "${dir}/comments.json" ;;`,
      `  */pulls/*/reviews) cat "${dir}/reviews.json" ;;`,
      `  */pulls/*/comments) cat "${dir}/inline.json" ;;`,
      "  *) echo \"unexpected gh call: $*\" >&2; exit 99 ;;",
      "esac",
      "",
    ].join("\n"),
    { mode: 0o755 }
  );
  const summary = path.join(dir, "summary");
  const result = childProcess.spawnSync("bash", ["-c", stepScript("Confirm a review actually reached the pull request")], {
    encoding: "utf8",
    env: {
      PATH: `${dir}:${process.env.PATH}`,
      GITHUB_STEP_SUMMARY: summary,
      REPO: "org/repo",
      PR: "7",
      SINCE,
      EDITS_INVOKING_WORKFLOW: "false",
    },
  });
  const written = fs.existsSync(summary) ? fs.readFileSync(summary, "utf8") : "";
  fs.rmSync(dir, { recursive: true, force: true });
  return { status: result.status, stderr: result.stderr, summary: written };
}

test("a summary review is the verdict, with no fallback note", () => {
  const run = confirm({ reviews: [summaryReview] });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.summary, /1 review\(s\), 1 with a verdict body/);
  assert.doesNotMatch(run.summary, /Linear's reviewer list will not show Claude/);
});

test("a summary review alongside inline findings is the verdict", () => {
  const run = confirm({ reviews: [inlineWrapper, inlineWrapper, summaryReview], inline: [inlineComment, inlineComment] });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.summary, /3 review\(s\), 1 with a verdict body, 2 inline/);
});

test("a comment-only verdict is still accepted, with a step-summary note", () => {
  const run = confirm({ comments: [summaryComment] });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.summary, /verdict arrived as a pull request comment, not a PR/);
});

test("inline findings in empty-bodied reviews are not a verdict", () => {
  // Before the body check this passed: each inline comment's wrapper review
  // was counted as the summary, so a run cut off before its verdict was
  // recorded as reviewed.
  const run = confirm({ reviews: [inlineWrapper], inline: [inlineComment] });
  assert.notEqual(run.status, 0);
  assert.match(run.summary, /Claude review did not finish/);
  assert.match(run.stderr, /no summary verdict/);
});

test("nothing posted still fails", () => {
  const run = confirm({});
  assert.notEqual(run.status, 0);
  assert.match(run.summary, /Claude review posted nothing/);
});

test("a review from before the run, or from a human, is not evidence", () => {
  const stale = { ...summaryReview, submitted_at: "2026-11-28T15:00:00Z" };
  const human = { ...summaryReview, user: { login: "claude-fan", type: "User" } };
  const run = confirm({ reviews: [stale, human] });
  assert.notEqual(run.status, 0);
  assert.match(run.summary, /Claude review posted nothing/);
});

test("the reviewer may submit a comment-only review, and nothing broader", () => {
  const tools = workflowText.match(/--allowedTools "([^"]+)"/)[1].split(",");
  assert.ok(tools.includes("Bash(gh pr review --comment:*)"));
  // A bare `gh pr review` grant would let the model approve or request changes.
  assert.ok(!tools.some((t) => /^Bash\(gh pr review(:\*|\s*\*)/.test(t)));
  assert.ok(!tools.some((t) => /^Bash\(gh api/.test(t)));
  // The comment fallback stays granted, so a failed review call is not silence.
  assert.ok(tools.includes("Bash(gh pr comment:*)"));
});

test("the prompt asks for the verdict as a comment-only review", () => {
  assert.match(workflowText, /gh pr review --comment \$\{\{ github\.event\.pull_request\.number \}\} --body/);
  assert.match(workflowText, /Never use --approve or --request-changes\./);
  assert.doesNotMatch(workflowText, /summary\s+comment on the pull request with `gh pr comment`/);
});
