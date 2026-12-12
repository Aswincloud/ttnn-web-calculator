import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// The page fetches the optional-parameter table on DOMContentLoaded; an op
// picked before it arrives renders without its parameter fields. Wait for it.
async function open(page: Page) {
  await page.goto("/");
  await page.waitForFunction("Object.keys(OPERATIONS_WITH_PARAMS).length > 0");
}

test("calculator: pick an op, run it, see TTNN vs PyTorch", async ({ page, api }) => {
  let sent: any;
  api.on("POST /api/execute", (body) => {
    sent = body;
    return {
      success: true,
      shape: [1, 1, 32, 32],
      value: 5,
      torch_value: 5.0004,
      ttnn_dtype: "DataType.BFLOAT16",
      torch_dtype: "torch.bfloat16",
      status_log: ["✅ Complete!"],
    };
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await open(page);
  await expect(page.getByRole("heading", { name: /TTNN Operation Calculator/ })).toBeVisible();
  await expect(page.locator("#git-info")).toContainText("abc1234");
  await expect(page.locator("#machine-type")).toHaveText("Wormhole N150 (mock)");

  await page.locator("#operation").pressSequentially("add");
  await page.locator("#autocomplete-list > div", { hasText: /^\s*ttnn\.add\s*\(/ }).click();
  await expect(page.locator("#operation")).toHaveValue("add");
  await expect(page.locator("#inputs-container .input-row")).toHaveCount(2);

  await page.locator("#value-0").fill("2");
  await page.locator("#value-1").fill("3");
  await page.locator("#type-1").selectOption("scalar");
  await expect(page.locator("#shape-div-1")).toBeHidden();
  await page.getByRole("button", { name: "Calculate Result" }).click();

  await expect(page.locator("#result")).toContainText("Operation: ttnn.add");
  await expect(page.locator("#result .match-yes")).toHaveText("Yes");
  expect(sent).toEqual({
    operation: "add",
    inputs: [
      { type: "tensor", value: 2, dtype: "bfloat16", shape: "1,1,32,32" },
      { type: "scalar", value: 3, dtype: "float32" },
    ],
  });

  expect(errors).toEqual([]);
  expect(api.unmocked).toEqual([]);
  expect(api.external).toEqual([]);
});

test("optional params: threshold sends both values", async ({ page, api }) => {
  let sent: any;
  api.on("POST /api/execute", (body) => ((sent = body), { success: true, shape: [1], value: 0, torch_value: 0 }));
  await open(page);
  await page.locator("#operation").fill("threshold");
  await page.locator("#operation").press("Enter");
  await expect(page.locator("#optional-param")).toHaveValue("0");
  await page.locator("#value-0").fill("1");
  await page.locator("#optional-param").fill("0.5");
  await page.locator("#optional-param-2").fill("7");
  await page.getByRole("button", { name: "Calculate Result" }).click();
  await expect(page.locator("#result")).toContainText("ttnn.threshold");
  expect(sent).toMatchObject({ operation: "threshold", optional_param: 0.5, optional_param_2: 7 });
});

test("backend errors are shown as text", async ({ page, api }) => {
  api.on("POST /api/execute", () => ({ success: false, error: 'Operation "<b>nope</b>" not found in ttnn' }));
  await open(page);
  await page.locator("#operation").fill("relu");
  await page.locator("#operation").press("Enter");
  await page.getByRole("button", { name: "Calculate Result" }).click();
  await expect(page.locator("#result .error-message")).toHaveText('Operation "<b>nope</b>" not found in ttnn');
  await expect(page.locator("#result b")).toHaveCount(0);
});

test("bug report posts the last operation", async ({ page, api }) => {
  let report: any;
  api.on("POST /api/execute", () => ({ success: true, result: "True" }));
  api.on("POST /api/bug-report", (b) => ((report = b), { success: true }));
  page.on("dialog", (d) => d.accept());
  await open(page);
  await page.locator("#operation").fill("isfinite");
  await page.locator("#operation").press("Enter");
  await page.locator("#value-0").fill("1");
  await page.getByRole("button", { name: "Calculate Result" }).click();
  await expect(page.locator("#result")).toContainText("True");

  await page.getByRole("button", { name: /Report Bug/ }).click();
  await page.locator("#bugDescription").fill("looks off");
  await page.getByRole("button", { name: "Submit Report" }).click();
  await expect(page.locator("#bugReportModal")).toBeHidden();
  expect(report).toMatchObject({ description: "looks off", report_data: { operation: "isfinite", result: { result: "True" } } });
});

test("login page renders, including the lockout state", async ({ page }) => {
  await page.goto("/login");
  await expect(page.locator('input[type="password"]')).toBeEnabled();
  await page.goto("/login-locked");
  await expect(page.locator(".lockout-message")).toContainText("Account locked");
  await expect(page.locator('input[type="password"]')).toBeDisabled();
});
