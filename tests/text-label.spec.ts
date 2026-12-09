import { test, expect, _electron as electron } from "@playwright/test";
import { mkdtemp } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { settled } from "./profile";

// A label with words only: no barcode, type sized to the label, long text wrapped.
test("text-only labels show no barcode and wrap long text", async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), "barcodemate-text-"));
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
    await p.locator(".design-controls select").first().selectOption("text");
    const lines = p.locator(".preview svg text, svg text");
    await expect(lines.first()).toContainText("Fragile");
    const sizeOf = async () =>
      Number(await lines.first().getAttribute("font-size"));
    const sample = await sizeOf();
    expect(await p.locator("svg rect[fill=black]").count()).toBe(0);
    const field = p.locator("textarea.barcode-data");
    await field.fill(
      "Fragile glassware, keep upright and away from moisture at all times",
    );
    await expect.poll(() => lines.count()).toBeGreaterThan(1);
    expect(await sizeOf()).toBeLessThan(sample);
  } finally {
    await app.close();
  }
});
