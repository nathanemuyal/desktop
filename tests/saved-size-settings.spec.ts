import { test, expect, _electron as electron } from "@playwright/test";
import { mkdtemp } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { settled } from "./profile";

// A saved paper size also keeps the sizes chosen for the code and the text.
test("saved sizes restore the barcode and text settings", async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), "barcodemate-size-"));
  await settled(temp);
  const app = await electron.launch({
    ...(process.env.BARCODEMATE_EXECUTABLE
      ? { executablePath: process.env.BARCODEMATE_EXECUTABLE, args: [] }
      : { args: ["."] }),
    env: { ...process.env, BARCODEMATE_TEST_DIR: temp },
  });
  try {
    const p = await app.firstWindow();
    await p.locator("#language-select").selectOption("en");
    await p.locator("[data-workspace=scenarios]").click();
    await p.locator("#case-warehouse .hm-case-open").click();
    await p.getByRole("button", { name: /Thermal printer/ }).first().click();
    await p.getByRole("button", { name: "SKU labels" }).click();
    await p.getByLabel("Code 1").fill("C00473");
    await p.getByLabel("Name 1").fill("Hand gel");
    const paper = p.getByTestId("warehouse-paper");
    await p.locator(".wh-paper-settings summary").click();
    await p.locator("[data-field=width] input").fill("76");
    await p.locator("[data-field=pageWidth] input").fill("80");
    await p.getByRole("checkbox", { name: /Name size/ }).uncheck();
    await p.locator("[data-field=titlePt] input").fill("15");
    await p.getByTestId("warehouse-paper-name").fill("Gel 70");
    await p
      .getByRole("button", { name: "Save as new size", exact: true })
      .click();
    await expect(p.locator(".wh-notice")).toHaveCount(0);
    const saved = await paper.inputValue();
    expect(saved).toMatch(/^saved:/);
    // Change the settings, pick another size, then pick the saved one again.
    await p.getByRole("checkbox", { name: /Name size/ }).check();
    await paper.selectOption("roll-2");
    await expect(paper).not.toHaveValue(saved);
    await paper.selectOption(saved);
    await expect(p.locator("[data-field=titlePt] input")).toHaveValue("15");
  } finally {
    await app.close();
  }
});
