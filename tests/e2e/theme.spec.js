// The theme picker works as on jayantgoswami.com: dark first, light or system on request, remembered.
import { test, expect } from "@playwright/test";
import { freshVisitor } from "./helpers.js";

const LIGHT = "rgb(245, 248, 250)", DARK = "rgb(17, 24, 34)";
const toggle = (page) => page.locator("#theme-toggle");
const pick = async (page, name) => { await toggle(page).click(); await page.getByRole("menuitemradio", { name }).click(); };
const back = (page) => expect(page.locator("body"));
test.beforeEach(async ({ page }, testInfo) => { await freshVisitor(page, testInfo); });

test("dark is the default, a choice is remembered", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await back(page).toHaveCSS("background-color", DARK);
  await expect(toggle(page)).toHaveAccessibleName("Change theme (current: Dark)");
  await pick(page, "Light");
  await expect(toggle(page)).toBeFocused();
  await back(page).toHaveCSS("background-color", LIGHT);
  await page.reload();
  await back(page).toHaveCSS("background-color", LIGHT);
  await expect(page.locator("meta[name=theme-color]")).toHaveAttribute("content", "#f5f8fa");
});
test("system follows the device", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await pick(page, "System");
  await back(page).toHaveCSS("background-color", LIGHT);
  await page.emulateMedia({ colorScheme: "dark" });
  await back(page).toHaveCSS("background-color", DARK);
});
test("the menu works from the keyboard", async ({ page }) => {
  await page.goto("/");
  await toggle(page).focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitemradio", { name: "Dark" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitemradio", { name: "Light" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu", { name: "Theme" })).toBeHidden();
  await expect(toggle(page)).toBeFocused();
});
test("open tabs stay in step, and a bad saved value falls back to dark", async ({ page, context }) => {
  await page.goto("/");
  const other = await context.newPage();
  await other.goto("/");
  await pick(other, "Light");
  await back(page).toHaveCSS("background-color", LIGHT);
  await page.evaluate(() => localStorage.setItem("la-theme", "constructor"));
  await page.reload();
  await back(page).toHaveCSS("background-color", DARK);
});
