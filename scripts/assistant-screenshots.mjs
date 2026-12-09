import { chromium } from "@playwright/test";
import fs from "node:fs";

const outDir = "/opt/cursor/artifacts";
fs.mkdirSync(outDir, { recursive: true });

const viewports = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844 },
];

async function settle(page) {
  await page.evaluate(async () => {
    const running = document.getAnimations().filter(animation => animation.playState === "running");
    await Promise.all(running.map(animation => animation.finished.catch(() => undefined)));
  });
  await page.waitForTimeout(400);
}

async function openAsk(page) {
  await page.goto("http://127.0.0.1:3000/dashboard", { waitUntil: "networkidle" });
  const ask = page.getByRole("button", { name: /^Ask$/ });
  await ask.waitFor({ timeout: 15000 });
  await ask.click();
  await page.getByRole("dialog", { name: /Ask ElectraScan/i }).waitFor();
  await settle(page);
}

const browser = await chromium.launch();
const notes = [];

for (const viewport of viewports) {
  const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height } });
  const errors = [];
  page.on("pageerror", error => errors.push(String(error)));
  page.on("console", msg => {
    if (msg.type() === "error") errors.push(msg.text());
  });

  await openAsk(page);
  await page.getByRole("button", { name: /How many GPOs on level 2/i }).waitFor();
  const emptyPath = `${outDir}/assistant-empty-${viewport.name}.png`;
  await page.screenshot({ path: emptyPath, fullPage: false });
  notes.push(emptyPath);

  await page.getByRole("button", { name: /How many GPOs on level 2/i }).click();
  await page.getByText("There are 14 GPOs on Level 2.").waitFor({ timeout: 15000 });
  await page.getByRole("list", { name: "Sources" }).getByText("From takeoff on EST-DEMO-0001, Level 2").waitFor();
  await settle(page);
  const answerPath = `${outDir}/assistant-answer-${viewport.name}.png`;
  await page.screenshot({ path: answerPath, fullPage: false });
  notes.push(answerPath);

  await openAsk(page);
  await page.locator("#ask-assistant-input").fill("what colour are the switchboard labels?");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByText("I don't know from this job's data.").waitFor({ timeout: 15000 });
  await settle(page);
  const unknownPath = `${outDir}/assistant-unknown-${viewport.name}.png`;
  await page.screenshot({ path: unknownPath, fullPage: false });
  notes.push(unknownPath);

  if (errors.length) notes.push(`${viewport.name} console: ${errors.join(" | ")}`);
  await page.close();
}

await browser.close();
console.log(notes.join("\n"));
