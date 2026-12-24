import { nvdaTest as test } from "@guidepup/playwright";
import { expect } from "@playwright/test";

// The title matters: Guidepup finds the browser window by page title first, and
// its fallback name for any Chromium channel is "Google Chrome for Testing".
const html = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>Screen reader smoke page</title></head>
  <body>
    <main>
      <h1>Smoke page</h1>
      <h2>Settings</h2>
      <button type="button" aria-pressed="false"
        onclick="this.setAttribute('aria-pressed','true');document.getElementById('s').textContent='Settings saved'">
        Dark mode
      </button>
      <p id="s" role="status"></p>
    </main>
  </body>
</html>`;

const heard = async (nvda) => (await nvda.spokenPhraseLog()).join(" | ").toLowerCase();

test.beforeEach(async ({ page, nvda }) => {
  await page.setContent(html, { waitUntil: "load" });
  await nvda.navigateToWebContent();
});

test("NVDA reads headings with their level", async ({ nvda }) => {
  for (let i = 0; i < 5 && !(await heard(nvda)).includes("settings"); i += 1) {
    await nvda.nextHeading();
  }
  const speech = await heard(nvda);
  test.info().annotations.push({ type: "speech", description: speech });
  console.log(`speech: ${speech}`);
  expect(speech).toMatch(/settings[^|]*heading[^|]*level 2|heading[^|]*level 2[^|]*settings/);
});

test("NVDA reads a button's name and state, then the status message", async ({ nvda, page }) => {
  const button = page.getByRole("button", { name: "Dark mode" });
  await nvda.press("Tab");
  await expect(button).toBeFocused();
  expect(await heard(nvda)).toMatch(/dark mode[^|]*not pressed|not pressed[^|]*dark mode/);

  await nvda.press("Space");
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => heard(nvda), { timeout: 15_000 }).toContain("settings saved");
  await expect(button).toBeFocused();
  console.log(`speech: ${await heard(nvda)}`);
});
