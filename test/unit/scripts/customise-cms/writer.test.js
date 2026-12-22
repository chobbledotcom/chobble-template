import { afterEach, describe, expect, test, vi } from "vitest";
import { runWithErrorHandling } from "#scripts/customise-cms/writer.js";

afterEach(() => vi.restoreAllMocks());

describe("runWithErrorHandling", () => {
  test("reports a rejected main function and exits non-zero", async () => {
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const exit = vi.spyOn(process, "exit").mockImplementation(() => undefined);

    runWithErrorHandling(() => Promise.reject(new Error("broken")));

    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));
    expect(error).toHaveBeenCalledWith("Error:", "broken");
  });
});
