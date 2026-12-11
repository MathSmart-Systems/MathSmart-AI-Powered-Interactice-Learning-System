import { expect, test } from "@playwright/test";

import { TEACHER_ADMIN_ACCOUNT, hasAccount, signIn } from "../support/accounts.js";

const SETTINGS_ROUTE = "**/teacher-admin/settings";
const SETTINGS_DATA = {
  thresholds: { activity_pass_percentage: 80 },
  intervention: { unsuccessful_attempts: 3 },
};
const VIEWPORTS = [
  { name: "phone", width: 375, height: 812 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1440, height: 900 },
];

function controls(page) {
  return {
    threshold: page.getByLabel("Default Activity Pass Threshold", { exact: true }),
    attempts: page.getByLabel("Auto-Intervention Alert Trigger", { exact: true }),
    restore: page.getByRole("button", { name: "Restore DepEd Defaults", exact: true }),
    save: page.getByRole("button", { name: "Save Changes", exact: true }),
  };
}

async function settingsReply(route, data = SETTINGS_DATA) {
  await route.fulfill({ status: 200, json: { data } });
}

async function noHorizontalOverflow(page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
    .toBeLessThanOrEqual(1);
}

test.describe("teacher API configuration and recovery", () => {
  test.skip(!hasAccount(TEACHER_ADMIN_ACCOUNT), "No teacher test account configured.");

  test.beforeEach(async ({ page }) => {
    await signIn(page, TEACHER_ADMIN_ACCOUNT);
    await page.waitForURL("**/teacher/**");
  });

  for (const viewport of VIEWPORTS) {
    test(`${viewport.name}: failed settings load locks classroom edits until retry succeeds`, async ({ page }, testInfo) => {
      await page.setViewportSize(viewport);
      let retrying = false;
      let releaseRetry;
      const retryGate = new Promise((resolve) => { releaseRetry = resolve; });
      let retryStarted;
      const retryRequest = new Promise((resolve) => { retryStarted = resolve; });
      let submitted = null;

      await page.route(SETTINGS_ROUTE, async (route) => {
        if (route.request().method() === "PATCH") {
          submitted = route.request().postDataJSON();
          await settingsReply(route, { updated: ["thresholds.activity_pass_percentage"] });
          return;
        }
        if (!retrying) {
          await route.fulfill({
            status: 503,
            json: { error: { code: "service_unavailable", message: "Settings temporarily unavailable." } },
          });
          return;
        }
        retryStarted();
        await retryGate;
        await settingsReply(route);
      });

      await page.goto("/teacher/settings");
      await expect(page.getByRole("heading", { name: "Teacher Settings", exact: true })).toBeVisible();
      await expect(page.getByRole("alert").filter({ hasText: "Settings temporarily unavailable." })).toBeVisible();
      const form = controls(page);
      for (const control of Object.values(form)) await expect(control).toBeDisabled();
      await noHorizontalOverflow(page);
      if (viewport.name === "desktop") {
        await page.screenshot({ path: testInfo.outputPath("settings-failed.png"), fullPage: true });
      }

      const retry = page.getByRole("button", { name: "Try again", exact: true });
      await retry.focus();
      await expect(retry).toBeFocused();
      retrying = true;
      await retry.press("Enter");
      try {
        await retryRequest;
        for (const control of Object.values(form)) await expect(control).toBeDisabled();
      } finally {
        releaseRetry();
      }

      await expect(form.threshold).toHaveValue("80");
      await expect(form.attempts).toHaveValue("3");
      await expect(page.getByRole("alert").filter({ hasText: "Settings temporarily unavailable." })).toHaveCount(0);
      for (const control of Object.values(form)) await expect(control).toBeEnabled();
      await noHorizontalOverflow(page);
      if (viewport.name === "desktop") {
        await page.screenshot({ path: testInfo.outputPath("settings-recovered.png"), fullPage: true });
      }

      // The save is intercepted: no school setting is changed by this check.
      await form.save.click();
      await expect(page.getByRole("status").filter({ hasText: "Classroom rules saved." })).toBeVisible();
      expect(submitted).toEqual({
        settings: {
          "thresholds.activity_pass_percentage": 80,
          "intervention.unsuccessful_attempts": 3,
        },
      });
    });
  }

  test("a profile request failure does not block loaded classroom rules", async ({ page }) => {
    await page.route(SETTINGS_ROUTE, (route) => settingsReply(route));
    await page.route("**/api/v1/auth/me", (route) => route.abort("failed"));
    await page.goto("/teacher/settings");
    const form = controls(page);
    await expect(form.threshold).toHaveValue("80");
    await expect(form.save).toBeEnabled();
    await expect(page.getByLabel("Loading settings", { exact: true })).toHaveCount(0);
  });

  test("a failed connection leaves a retryable page instead of a permanent skeleton", async ({ page }) => {
    await page.route(SETTINGS_ROUTE, (route) => route.abort("failed"));
    await page.goto("/teacher/settings");
    await expect(page.getByRole("heading", { name: "Teacher Settings", exact: true })).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("Could not connect to the server");
    await expect(page.getByRole("button", { name: "Try again", exact: true })).toBeEnabled();
    await expect(controls(page).save).toBeDisabled();
    await expect(page.getByLabel("Loading settings", { exact: true })).toHaveCount(0);
  });

  test("a successful HTTP response without classroom rules cannot enable saving defaults", async ({ page }) => {
    await page.route(SETTINGS_ROUTE, (route) => settingsReply(route, {}));
    await page.goto("/teacher/settings");
    await expect(page.getByRole("heading", { name: "Teacher Settings", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again", exact: true })).toBeEnabled();
    await expect(controls(page).save).toBeDisabled();
    await expect(controls(page).threshold).toBeDisabled();
    await expect(page.getByLabel("Loading settings", { exact: true })).toHaveCount(0);
  });

  const workspaces = [
    { path: "/teacher/interventions", heading: "Teacher Intervention Dashboard", error: "Could not load intervention cases" },
    { path: "/teacher/learning-modules", heading: "Learning Modules", error: "The Learning Modules could not be loaded" },
    { path: "/teacher/question-bank", heading: "Question Bank", error: "The Question Bank could not be loaded" },
  ];

  for (const workspace of workspaces) {
    test(`${workspace.heading} loads through the authenticated API`, async ({ page }) => {
      await page.goto(workspace.path);
      await expect(page.getByRole("heading", { name: workspace.heading, exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText(workspace.error, { exact: true })).toHaveCount(0);
      await expect(page.getByText(/not configured (?:on|for) this deployment/)).toHaveCount(0);
      for (const viewport of VIEWPORTS) {
        await page.setViewportSize(viewport);
        await noHorizontalOverflow(page);
      }
    });
  }
});
