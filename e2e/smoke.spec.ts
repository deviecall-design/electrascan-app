import { expect, test } from "@playwright/test";

/**
 * ElectraScan smoke suite for the Vesh beta (auth is off; the app opens
 * straight into that workspace).
 *
 * Tests marked test.fail() document gaps found in the 4 Dec 2026 audit.
 * They fail on purpose. When a fix lands, that test starts passing and
 * this file should drop the test.fail() mark.
 *
 * The suite does not approve quotes, send DocuSign envelopes, or save costs.
 */

const SAVED_SCAN = "/detection/1646fd75-7a80-4d50-aee0-8bf35243784b";
const APPROVED_JOB = "/jobs/EST-2611-0003";
const LIVE_JOB = "/jobs/EST-2611-0004";

function desktopOnly(name: string) {
  test.skip(name !== "desktop", "Known-failure checks run once, on desktop.");
}

test("dashboard opens the Vesh workspace without a login wall", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: /Good morning, Vesh/ })).toBeVisible();
});

test("projects use a cleaned plan name, an EST reference, and a v2 suffix", async ({ page }) => {
  await page.goto("/jobs");
  await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible();
  await expect(page.getByText("EST-2611-0003").first()).toBeVisible();
  await expect(page.getByText("Mark Arnesen Quoted Plans 6.03.2026 (v2)").first()).toBeVisible();
  await expect(page.getByText("EST-2611-0001").first()).toBeVisible();
});

test("phone and tablet keep a bottom nav; desktop keeps the sidebar", async ({ page }, info) => {
  await page.goto("/jobs");
  const bottom = page.getByRole("navigation", { name: "Primary" });
  if (info.project.name === "desktop") {
    await expect(bottom).toBeHidden();
    await expect(page.getByRole("link", { name: "Rate Library" })).toBeVisible();
  } else {
    await expect(bottom).toBeVisible();
    await expect(bottom.getByRole("link", { name: "Jobs" })).toBeVisible();
    await expect(bottom.getByRole("link", { name: "Estimates" })).toBeVisible();
  }
});

test("a job exposes estimate, scope, burndown, milestones, and documents", async ({ page }) => {
  await page.goto(`${APPROVED_JOB}/estimate`);
  const tabs = page.getByRole("navigation", { name: "Job sections" });
  for (const tab of ["Estimate", "Scope", "Burndown", "Milestones", "Documents"]) {
    await expect(tabs.getByRole("link", { name: tab, exact: true })).toBeVisible();
  }
  await tabs.getByRole("link", { name: "Scope", exact: true }).click();
  await expect(page).toHaveURL(/\/scope$/);
  await tabs.getByRole("link", { name: "Documents", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Documents" })).toBeVisible();
});

test("burndown for a job with costs shows the ledger and the cost drawers", async ({ page }) => {
  await page.goto(`${LIVE_JOB}/burndown`);
  await expect(page.getByText("EST-2611-0004")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add timesheet" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add TLE invoice" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add other cost" })).toBeVisible();
  await expect(page.getByText("Spent to Date")).toBeVisible();
  await page.getByRole("tab", { name: /Burndown/ }).click();
  await expect(page.getByText(/Budget Burndown/)).toBeVisible();
  await page.getByRole("tab", { name: /Accounting/ }).click();
  await expect(page.getByText("Not connected").first()).toBeVisible();
});

test("a timesheet prices two hours from the Tradesman rate with no overtime", async ({ page }) => {
  await page.goto(`${APPROVED_JOB}/burndown`);
  await page.getByRole("button", { name: "Add timesheet" }).click();
  await page.getByLabel("Timesheet hours").fill("2");
  await expect(page.getByText(/Tradesman · \$280\.00 ex GST/)).toBeVisible();
  await expect(page.getByText(/× 1\.5|overtime/i)).toHaveCount(0);
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Add TLE invoice" }).click();
  await expect(page.getByLabel("Supplier name")).toHaveValue("TLE");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Add other cost" }).click();
  await expect(page.getByLabel("Cost amount")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
});

test("settings show the device count role, TLE, and an empty price list", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByLabel("Who uses this device")).toBeVisible();
  await expect(page.getByLabel("Supplier name")).toHaveValue("TLE");
  await expect(page.getByText("No workspace price list yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save labour rates" })).toBeVisible();
});

test("quote excel downloads under the cleaned name and round-trips with no changes", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "File download is checked on desktop.");
  await page.goto(SAVED_SCAN);
  await page.getByRole("button", { name: /Price & send/ }).click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: /Download Excel/ }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toContain("Mark Arnesen Quoted Plans 6.03.2026 (v2)");
  const file = await download.path();
  expect(file).toBeTruthy();
  await page.getByLabel("Upload Excel").setInputFiles(file!);
  await expect(page.getByText("No line changes. Totals stay the same.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Apply changes" })).toBeDisabled();
  await page.getByRole("button", { name: "Cancel" }).click();
});

test("a bad supplier link explains that it could not be opened", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  await page.goto("/supplier/not-a-real-token");
  await expect(page.getByText("This link could not be opened.")).toBeVisible();
});

test("saved scan has Find all like this", async ({ page }, info) => {
  desktopOnly(info.project.name);
  test.fail(true, "The plan file is kept in memory for the upload session only, so a saved scan never shows Find all like this.");
  await page.goto(SAVED_SCAN);
  await page.getByRole("button", { name: /Review takeoff/ }).click();
  await expect(page.getByRole("button", { name: "Find all like this" })).toBeVisible();
});

test("approved quote board shows the saved approval status", async ({ page }, info) => {
  desktopOnly(info.project.name);
  test.fail(true, "Price & send labels every saved quote Draft unless it was saved in this browser session.");
  await page.goto(SAVED_SCAN);
  await page.getByRole("button", { name: /Price & send/ }).click();
  await expect(page.getByText("Approved", { exact: true })).toBeVisible();
});

test("burndown baseline stays on the saved approved contract", async ({ page }, info) => {
  desktopOnly(info.project.name);
  test.fail(true, "EST-2611-0003 is stored at $31,809.25 inc GST. After detections load, the burndown shows $42,231.25 ex GST from a live recompute.");
  await page.goto(`${APPROVED_JOB}/burndown`);
  await expect(page.getByText("Approved contract")).toBeVisible();
  await expect(page.getByText("Loading the job")).toHaveCount(0);
  await expect(page.getByText("$42,231.25")).toHaveCount(0);
});

test("milestone claims use the saved contract, not the recomputed inc-GST total", async ({ page }, info) => {
  desktopOnly(info.project.name);
  test.fail(true, "The milestones tab takes 10% of $46,454.38, which is the recomputed inc-GST figure.");
  await page.goto(`${APPROVED_JOB}/milestones`);
  await expect(page.getByRole("heading", { name: "Milestones" })).toBeVisible();
  await expect(page.getByText("Loading the job")).toHaveCount(0);
  await expect(page.getByText("$31,809.25")).toBeVisible();
});

test("an approved quote is not described as awaiting review", async ({ page }, info) => {
  desktopOnly(info.project.name);
  test.fail(true, "The approvals hero always says awaiting review, including when the badge says Approved.");
  await page.goto("/approvals?estimate=EST-2611-0003");
  await expect(page.getByText("APPROVED")).toBeVisible();
  await expect(page.getByText(/awaiting review/i)).toHaveCount(0);
});

test("renaming a plan persists on the estimate", async ({ page }, info) => {
  desktopOnly(info.project.name);
  test.fail(true, "estimates.display_label is not in the database. The PATCH returns a schema-cache error and the new name stays in this browser only.");
  await page.goto(`${APPROVED_JOB}/estimate`);
  const response = page.waitForResponse(
    res => res.url().includes("/api/beta/estimates") && res.request().method() === "PATCH",
  );
  await page.getByRole("button", { name: "Rename" }).click();
  await page.getByLabel("Plan name").fill("Audit rename check");
  await page.getByRole("button", { name: "Save name" }).click();
  const saved = await response;
  expect(saved.ok()).toBeTruthy();
  const body = await saved.json();
  expect(body.stored).toBe("database");
});
