import { afterEach, describe, expect, it } from "vitest";
import { loadPage, settle } from "./dom";
// @ts-expect-error -- plain ESM helper
import { OPERATIONS, OPERATIONS_WITH_PARAMS } from "../render.mjs";

type Page = Awaited<ReturnType<typeof loadPage>>;
let page: Page;
afterEach(() => page?.close());

const rows = (p: Page) => [...p.document.querySelectorAll("#inputs-container .input-row")];
const inputRows = (p: Page) => rows(p).filter((r) => r.id.startsWith("input-"));
const suggestions = (p: Page) => [...p.document.querySelectorAll("#autocomplete-list > div")].map((d) => d.textContent!.replace(/\s+/g, " ").trim());

describe("template + startup", () => {
  it("builds ALL_OPERATIONS from every category in app.py", async () => {
    page = await loadPage();
    const all = page.global<Array<{ name: string; category: string }>>("ALL_OPERATIONS");
    const expected = Object.entries(OPERATIONS as Record<string, string[]>).flatMap(([category, ops]) => ops.map((name) => ({ name, category })));
    expect(all.map((o) => ({ ...o }))).toEqual(expected);
    expect(page.global<string[]>("BINARY_OPS")).toContain("add");
  });

  it("loads params, git info and machine info on startup", async () => {
    page = await loadPage();
    expect(page.requests.map((r) => `${r.method} ${r.path}`).sort()).toEqual([
      "GET /api/git/info",
      "GET /api/machine/info",
      "GET /api/operations/params",
    ]);
    expect(page.$("#git-info")!.textContent).toContain("abc1234");
    expect(page.$("#machine-type")!.textContent).toBe("Wormhole N150");
  });

  it("starts without console errors", async () => {
    page = await loadPage();
    expect(page.consoleErrors).toEqual([]);
  });

  it("shows a fallback when git info is unavailable", async () => {
    page = await loadPage({ "GET /api/git/info": () => ({ success: false }) });
    expect(page.$("#git-info")!.textContent).toBe("Git info unavailable");
  });

  it("renders git info as text, not HTML (commit messages come from upstream)", async () => {
    page = await loadPage({
      "GET /api/git/info": () => ({ success: true, short_hash: "abc", time_ago: "now", message: '<img src=x onerror="window.pwned=1">' }),
    });
    expect(page.$("#git-info img")).toBeNull();
    expect(page.$("#git-info")!.textContent).toContain("<img src=x");
  });
});

describe("updateInputs: arity and optional parameters", () => {
  it.each([
    ["relu", 1],
    ["add", 2],
    ["addcmul", 3],
    ["not_a_known_op", 1],
  ])("%s → %i input row(s)", async (op, n) => {
    page = await loadPage();
    (page.$("#operation") as HTMLInputElement).value = op;
    page.call("updateInputs");
    expect(inputRows(page).map((r) => r.id)).toEqual(Array.from({ length: n }, (_, i) => `input-${i}`));
  });

  it("adds the optional parameter with its default", async () => {
    page = await loadPage();
    (page.$("#operation") as HTMLInputElement).value = "elu";
    page.call("updateInputs");
    expect((page.$("#optional-param") as HTMLInputElement).value).toBe("1");
    expect(page.$("#optional-param-2")).toBeNull();
  });

  it("adds both parameters for threshold", async () => {
    page = await loadPage();
    (page.$("#operation") as HTMLInputElement).value = "threshold";
    page.call("updateInputs");
    expect(page.$("#optional-param")).not.toBeNull();
    expect(page.$("#optional-param-2")).not.toBeNull();
    expect(page.$("#inputs-container")!.textContent).toContain("Optional Parameter: value");
  });

  // KNOWN ISSUE (reported, not fixed): app.py lists "threshold" in
  // OPERATIONS_WITH_PARAMS but not in OPERATIONS, so the autocomplete can never
  // select it and its two-parameter form is unreachable from the UI.
  it.skip("every operation with optional params is selectable in the UI", () => {
    const listed = new Set(Object.values(OPERATIONS as Record<string, string[]>).flat());
    expect(Object.keys(OPERATIONS_WITH_PARAMS).filter((op) => !listed.has(op))).toEqual([]);
  });

  it("clears the inputs when the operation is emptied", async () => {
    page = await loadPage();
    (page.$("#operation") as HTMLInputElement).value = "add";
    page.call("updateInputs");
    (page.$("#operation") as HTMLInputElement).value = "";
    page.call("updateInputs");
    expect(rows(page)).toEqual([]);
  });
});

describe("autocomplete", () => {
  it("filters case-insensitively, shows at most 10 matches with their category", async () => {
    page = await loadPage();
    page.type("#operation", "LOG");
    const s = suggestions(page);
    expect(s).toHaveLength(10);
    expect(s[0]).toMatch(/^ttnn\.\w*log\w* \(Pointwise (Unary|Binary)\)$/);
    expect(s.every((x) => /log/i.test(x))).toBe(true);
    expect(page.$("#autocomplete-list strong[style]")!.textContent!.toLowerCase()).toBe("log");
  });

  it("says when nothing matches", async () => {
    page = await loadPage();
    page.type("#operation", "zzz");
    expect(suggestions(page)).toEqual(["No operations found"]);
  });

  it("clicking a suggestion selects it and builds the inputs", async () => {
    page = await loadPage();
    page.type("#operation", "squared_d");
    (page.$("#autocomplete-list > div") as HTMLElement).click();
    expect((page.$("#operation") as HTMLInputElement).value).toBe("squared_difference");
    expect(page.$("#autocomplete-list")).toBeNull();
    expect(inputRows(page)).toHaveLength(2);
  });

  it("arrow keys + Enter pick a suggestion, wrapping around", async () => {
    page = await loadPage();
    page.type("#operation", "lerp");
    page.key("#operation", 38); // Up from -1 wraps to the last item
    expect(page.$(".autocomplete-active")!.textContent).toContain("lerp");
    page.key("#operation", 13);
    expect((page.$("#operation") as HTMLInputElement).value).toBe("lerp");
    expect(inputRows(page)).toHaveLength(3);
  });

  it("Enter without a highlighted item accepts an exact (case-insensitive) name", async () => {
    page = await loadPage();
    page.type("#operation", "MAXIMUM");
    page.key("#operation", 13);
    expect((page.$("#operation") as HTMLInputElement).value).toBe("maximum");
    expect(inputRows(page)).toHaveLength(2);
  });

  it("clearing the field closes the list and the inputs", async () => {
    page = await loadPage();
    page.type("#operation", "add");
    page.type("#operation", "");
    expect(page.$("#autocomplete-list")).toBeNull();
    expect(rows(page)).toEqual([]);
  });
});

describe("tensor/scalar switch", () => {
  it("scalar shows float/int and hides the shape; tensor restores all dtypes", async () => {
    page = await loadPage();
    (page.$("#operation") as HTMLInputElement).value = "add";
    page.call("updateInputs");
    const type = page.$("#type-1") as HTMLSelectElement;
    type.value = "scalar";
    page.call("updateDtypeAndShapeOptions", 1);
    expect([...(page.$("#dtype-1") as HTMLSelectElement).options].map((o) => o.value)).toEqual(["float32", "int32"]);
    expect((page.$("#shape-div-1") as HTMLElement).style.display).toBe("none");

    type.value = "tensor";
    page.call("updateDtypeAndShapeOptions", 1);
    expect([...(page.$("#dtype-1") as HTMLSelectElement).options].map((o) => o.value)).toEqual([
      "bfloat16", "float32", "bfloat8_b", "bfloat4_b", "uint8", "uint16", "int32", "uint32",
    ]);
    expect((page.$("#shape-div-1") as HTMLElement).style.display).toBe("block");
  });

  it("ignores an unknown row", async () => {
    page = await loadPage();
    expect(() => page.call("updateDtypeAndShapeOptions", 9)).not.toThrow();
  });
});

describe("executeOperation: request body", () => {
  const tensorResult = { success: true, shape: [1, 1, 32, 32], value: 3, torch_value: 3, ttnn_dtype: "DataType.BFLOAT16", torch_dtype: "torch.bfloat16", status_log: ["✅ Complete!"] };

  it("alerts and sends nothing without an operation", async () => {
    page = await loadPage();
    await page.call("executeOperation");
    expect(page.alerts).toEqual(["Please select an operation"]);
    expect(page.requests.some((r) => r.path === "/api/execute")).toBe(false);
  });

  it("sends each input's type/value/dtype, shape only for tensors, and the optional params", async () => {
    let sent: any;
    page = await loadPage({ "POST /api/execute": (b) => ((sent = b), tensorResult) });
    (page.$("#operation") as HTMLInputElement).value = "addcmul";
    page.call("updateInputs");
    (page.$("#value-0") as HTMLInputElement).value = "1.5";
    (page.$("#value-1") as HTMLInputElement).value = "2";
    (page.$("#dtype-1") as HTMLSelectElement).value = "float32";
    (page.$("#shape-1") as HTMLInputElement).value = "1,1,64,64";
    (page.$("#type-2") as HTMLSelectElement).value = "scalar";
    page.call("updateDtypeAndShapeOptions", 2);
    (page.$("#value-2") as HTMLInputElement).value = "-4";
    (page.$("#optional-param") as HTMLInputElement).value = "0.5";

    await page.call("executeOperation");
    expect(sent).toEqual({
      operation: "addcmul",
      inputs: [
        { type: "tensor", value: 1.5, dtype: "bfloat16", shape: "1,1,32,32" },
        { type: "tensor", value: 2, dtype: "float32", shape: "1,1,64,64" },
        { type: "scalar", value: -4, dtype: "float32" },
      ],
      optional_param: 0.5,
    });
    expect(page.$("#result")!.classList.contains("show")).toBe(true);
    expect(page.$("#loading")!.classList.contains("show")).toBe(false);
  });

  it("sends both threshold parameters", async () => {
    let sent: any;
    page = await loadPage({ "POST /api/execute": (b) => ((sent = b), tensorResult) });
    (page.$("#operation") as HTMLInputElement).value = "threshold";
    page.call("updateInputs");
    (page.$("#value-0") as HTMLInputElement).value = "1";
    (page.$("#optional-param") as HTMLInputElement).value = "0.25";
    (page.$("#optional-param-2") as HTMLInputElement).value = "9";
    await page.call("executeOperation");
    expect(sent.inputs).toHaveLength(1);
    expect(sent).toMatchObject({ optional_param: 0.25, optional_param_2: 9 });
  });

  it("shows a network failure as an error result", async () => {
    page = await loadPage({ "POST /api/execute": () => { throw new TypeError("Failed to fetch"); } });
    (page.$("#operation") as HTMLInputElement).value = "relu";
    page.call("updateInputs");
    await page.call("executeOperation");
    expect(page.$("#result")!.classList.contains("error")).toBe(true);
    expect(page.$("#result .error-message")!.textContent).toBe("Failed to fetch");
  });
});

describe("displayResult", () => {
  const show = async (data: unknown, op = "add") => {
    page = await loadPage();
    page.call("displayResult", data, op);
    return page.$("#result")!;
  };
  const cells = (el: Element) =>
    [...el.querySelectorAll(".result-item")].map((i) => [i.querySelector(".result-item-label")!.textContent, i.querySelector(".result-item-value")!.textContent]);

  it("formats values and dtypes, and reports a match within 0.001", async () => {
    const el = await show({ success: true, shape: [1, 1, 32, 32], value: 2.5, torch_value: 2.5004, ttnn_dtype: "DataType.BFLOAT16", torch_dtype: "torch.bfloat16" });
    expect(el.classList.contains("success")).toBe(true);
    expect(el.querySelector(".result-title")!.textContent).toContain("ttnn.add");
    expect(cells(el)).toEqual([["TTNN Result", "2.5"], ["PyTorch Result", "2.5004"], ["Match", "Yes"]]);
    expect(el.textContent).toContain("shape: [1, 1, 32, 32]");
    expect(el.textContent).toContain("dtype: BFLOAT16");
    expect(el.textContent).toContain("dtype: bfloat16");
  });

  it.each([
    [0, "0"],
    [7, "7"],
    [-3, "-3"],
    [0.1 + 0.2, "0.3"],
    [1 / 3, "0.333333"],
    [1e-7, "0"],
  ])("formats %d as %s", async (value, text) => {
    const el = await show({ success: true, shape: [1], value, torch_value: null, ttnn_dtype: null });
    expect(cells(el)[0]).toEqual(["TTNN Result", text]);
  });

  it("flags differences larger than 0.001", async () => {
    const el = await show({ success: true, shape: [1], value: 1, torch_value: 1.01, torch_shape: [2] });
    expect(cells(el)[2]).toEqual(["Match", "Differs"]);
    expect(el.querySelector(".match-differs")).not.toBeNull();
    expect(el.textContent).toContain("shape: [2]");
  });

  it("hides the PyTorch comparison when there is none", async () => {
    const el = await show({ success: true, shape: [1], value: 1, torch_value: null });
    expect(cells(el).map((c) => c[0])).toEqual(["TTNN Result"]);
    expect(el.textContent).toContain("dtype: N/A");
  });

  it("shows non-tensor results", async () => {
    const el = await show({ success: true, result: "True" });
    expect(cells(el)).toEqual([["Result", "True"]]);
  });

  it("renders a non-tensor result as text (Python reprs contain < and >)", async () => {
    const el = await show({ success: true, result: "<ttnn.Shape [1, 32]>" });
    expect(cells(el)).toEqual([["Result", "<ttnn.Shape [1, 32]>"]]);
  });

  it("renders server errors as text, not HTML", async () => {
    // The server echoes the user-supplied operation name in its error message.
    const el = await show({ success: false, error: 'Operation "<img src=x onerror=alert(1)>" not found in ttnn' }, "x");
    expect(el.classList.contains("error")).toBe(true);
    expect(el.querySelector("img")).toBeNull();
    expect(el.querySelector(".error-message")!.textContent).toBe('Operation "<img src=x onerror=alert(1)>" not found in ttnn');
  });
});

describe("device reset", () => {
  it("does nothing when the user cancels", async () => {
    page = await loadPage({}, { confirm: false });
    await page.call("resetDevice");
    expect(page.requests.some((r) => r.path === "/api/device/reset")).toBe(false);
  });

  it("posts the reset and reports the result", async () => {
    page = await loadPage({ "POST /api/device/reset": () => ({ success: false, error: "busy" }) });
    await page.call("resetDevice");
    expect(page.requests.at(-1)).toMatchObject({ method: "POST", path: "/api/device/reset" });
    expect(page.alerts).toEqual(["❌ Reset failed:\nbusy"]);
    expect((page.$("#reset-btn") as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("bug report", () => {
  it("requires a description", async () => {
    page = await loadPage();
    page.call("openBugReport");
    await page.call("submitBugReport");
    expect(page.alerts).toEqual(["Please describe the issue before submitting."]);
  });

  it("includes the last operation and its result", async () => {
    let report: any;
    const result = { success: true, shape: [1], value: 1, torch_value: 1 };
    page = await loadPage({
      "POST /api/execute": () => result,
      "POST /api/bug-report": (b) => ((report = b), { success: true }),
    });
    (page.$("#operation") as HTMLInputElement).value = "relu";
    page.call("updateInputs");
    (page.$("#value-0") as HTMLInputElement).value = "-1";
    await page.call("executeOperation");

    page.call("openBugReport");
    (page.$("#bugDescription") as HTMLTextAreaElement).value = "  wrong sign  ";
    await page.call("submitBugReport");
    expect(report).toEqual({
      description: "wrong sign",
      report_data: {
        operation: "relu",
        inputs: [{ type: "tensor", value: -1, dtype: "bfloat16", shape: "1,1,32,32" }],
        result,
      },
    });
    expect((page.$("#bugReportModal") as HTMLElement).style.display).toBe("none");
    await settle();
  });
});
