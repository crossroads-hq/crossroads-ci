# Screen reader tests

`.github/workflows/_screen-reader.yml` runs a repository's own Playwright tests with the
real NVDA screen reader in Chrome, Edge and Firefox. The tests assert on what NVDA says,
as text. Nobody has to listen, and no audio is recorded.

Start on GitHub-hosted Windows, which is the default and needs no setup. Move to a
dedicated machine only if hosted minutes cost too much; the second half of this page covers it.

## What has been shown to work

`screen-reader-smoke.yml` runs `fixtures/screen-reader` through the workflow on
`windows-2025`. On 2026-12-21, NVDA said the following in all three browsers:

- `settings, heading, level 2`
- `dark mode, toggle button, not pressed`
- `settings saved`, from a status message, with focus still on the button

Each browser's job took about a minute and a half. A dedicated PC has not been tested.

## Limits

- **Firefox is Playwright's own build**, because Playwright cannot drive the Firefox people
  install. Chrome and Edge are the released versions.
- **It does not replace a person using a screen reader.** It catches a name, role, state or
  announcement that goes missing. It does not judge whether a page makes sense by ear.
- **Speech wording changes** between NVDA versions and browsers. Assert on the words that
  matter (`/dark mode.*not pressed/`), not on a snapshot of the full speech log.
- **It is slow**, so test a few important journeys here. Static checks such as axe stay in
  the repository's ordinary tests on Linux, which need no screen reader.

## Add it to a repository

1. Copy the four `devDependencies` and the `overrides` entry from
   `fixtures/screen-reader/package.json`, then commit the lockfile. The override replaces a
   `plist` version with a known high-severity advisory
   ([GHSA-rwwr-mcmf-whxp](https://github.com/advisories/GHSA-rwwr-mcmf-whxp)). Guidepup
   uses `plist` only on macOS, but a lockfile scan fails without the override.
2. Copy `playwright.config.mjs` and keep the project names `chrome`, `msedge` and
   `firefox`. Start the app under test with Playwright's `webServer` setting. Install
   scripts are off; set `install-scripts: true` only if the app cannot start without them.
3. Write tests as in `smoke.spec.mjs`. Every page needs a `<title>`, because Guidepup uses
   it to find the browser window.
4. Call the workflow, pinned to a commit:

```yaml
  screen-reader:
    uses: crossroads-hq/crossroads-ci/.github/workflows/_screen-reader.yml@<commit-sha>
    permissions:
      contents: read
    with:
      working-directory: web
      config: playwright.screen-reader.config.ts
```

The workflow accepts no secrets, so the app must start without any.

Begin with a nightly or on-demand run. Add the job to the `PR Validation` gate only after
it has been stable for a while: list it in both the gate's `needs` and its `results`, and
never under `allow-skipped`.

**Cost.** A private repository pays for hosted Windows minutes. GitHub listed $0.010 a
minute for a 2-core Windows machine in December 2026, and rounds each job up to a whole
minute, so three 2-minute jobs are about $0.06. Check the
[current price](https://docs.github.com/en/billing/reference/actions-runner-pricing).
Public repositories run free.

## Optional: a dedicated Windows PC

Everything in this section is for the owner to do by hand. No workflow or agent does it.

### Why the setup is strict

A self-hosted machine runs the repository's own code and its dependencies, and keeps its
disk afterwards. Assume that code can read and change anything the runner's Windows account can,
including the runner itself, the stored copy of NVDA and the results of later jobs.

- **Use a separate PC or a virtual machine with its own Windows**, never a second account
  on a PC that hosts other CI runners or that someone works on. While a test runs, Guidepup
  controls NVDA over TCP port 6837 with a password published in its source. Another account
  on the same PC could use that port to type into the unlocked desktop.
- **Use it from private repositories only.** GitHub
  [advises against](https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/manage-access)
  self-hosted runners on public ones.
- **Use it for merged code only.** The workflow refuses a self-hosted machine unless it runs
  on the default branch: nightly, after a merge, or by hand. Pull requests use hosted
  machines, which are new for every job. A branch can edit its own workflows, so the runner
  group below is needed as well: it limits the machine to this workflow, with this check.
- **Reset it.** With a virtual machine, take a snapshot when setup is finished, before
  registering the runner, and go back to it regularly and after any change you do not trust.
  With a PC, reinstall Windows in that case.

### Steps

1. **Create a local, standard (non-administrator) Windows account** for the runner. Do not
   sign it in to GitHub, a Microsoft account, a password manager, a browser profile or
   Claude, and store no keys in it. As an administrator, add a Windows Firewall rule that
   blocks inbound TCP port 6837, and never choose "Allow" if Windows asks about NVDA.
2. **Keep its desktop signed in and unlocked.** NVDA needs a real desktop. Turn off sleep,
   the screen saver and automatic locking for the account. Automatic sign-in after a restart
   stores the password on the machine, so use a password that is used nowhere else. Closing a
   Remote Desktop window normally leaves the session locked, so check on the machine's own
   screen.
3. **Install Git, PowerShell 7 and Google Chrome** as an administrator. Edge comes with
   Windows. Do not install NVDA: the workflow fetches the version Guidepup expects.
4. **Create a runner group** in the organization settings, for this machine only. Limit it to
   the private repositories that need it, leave public repositories off, and under workflow
   access select only
   `crossroads-hq/crossroads-ci/.github/workflows/_screen-reader.yml@<commit-sha>`, using
   the commit the callers pin. Jobs written anywhere else then cannot reach the machine.
   Update this entry whenever callers move to a new commit. If the organization's plan does
   not offer workflow access, stop here and stay on hosted machines.
5. **Register the runner from the runner account**, with GitHub's "New self-hosted runner"
   instructions for Windows x64, in a folder inside that account's own profile rather than
   the suggested `C:\actions-runner`. Choose the new group, and add one label:
   `screen-reader`. Do not add the shared fleet labels `light` or `fast`, or ordinary CI jobs
   will land here.
6. **Answer no when asked to run as a service**, and start it with `run.cmd` from a shortcut
   in the account's Startup folder. A service has no desktop, and the workflow refuses to run
   in one.
7. **Point one caller at it**, in a nightly or manual workflow, and run it by hand on the
   default branch first:

```yaml
    with:
      runner-labels: '["self-hosted","Windows","X64","screen-reader"]'
```

One runner takes one job at a time, so the three browsers run one after another. NVDA takes
over the keyboard focus while a job runs, so nobody can use that desktop at the same time.

To remove the machine, delete the runner in the organization settings, then delete the
Windows account and its files.

### Claude desktop app

It is not needed for these tests and cannot replace them. Its computer use feature is
[limited to viewing browsers](https://code.claude.com/docs/en/desktop): it can take
screenshots of Chrome, Edge or Firefox, but cannot click or type in them. It also needs a
person to approve each app, and its answers are not repeatable the way a test is.

It can help look into a failure by hand. Install it on another computer, never on the
runner machine, because test code could otherwise reach the signed-in session.
