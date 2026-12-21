// The project names are the contract with _screen-reader.yml: its `browsers`
// input is passed to `playwright test --project`.
import { withGuidepup } from "@guidepup/playwright";

export default withGuidepup({
  testDir: ".",
  // NVDA start-up plus a first browser launch takes far longer than a page test.
  timeout: 3 * 60 * 1000,
  // No retries here: this smoke test exists to show whether the setup is
  // reliable, and a retry would hide that. Real suites may allow one.
  retries: 0,
  forbidOnly: true,
  reporter: [["list"], ["html", { open: "never" }]],
  projects: [
    { name: "chrome", use: { browserName: "chromium", channel: "chrome" } },
    { name: "msedge", use: { browserName: "chromium", channel: "msedge" } },
    // Playwright's own Firefox build. Playwright cannot drive a stock Firefox.
    { name: "firefox", use: { browserName: "firefox" } },
  ],
});
