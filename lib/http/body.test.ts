import { describe, expect, it } from "vitest";
import { BodyTooLargeError, readBodyLimited } from "./body";

const post = (body: BodyInit, headers: Record<string, string> = {}) =>
  new Request("http://localhost/x", { method: "POST", body, headers });

describe("readBodyLimited", () => {
  it("returns the bytes when under the limit", async () => {
    const out = await readBodyLimited(post("hello"), 10);
    expect(new TextDecoder().decode(out)).toBe("hello");
  });

  it("rejects a body over the limit while streaming", async () => {
    await expect(readBodyLimited(post("x".repeat(100)), 10)).rejects.toBeInstanceOf(BodyTooLargeError);
  });

  it("rejects early on a declared Content-Length over the limit", async () => {
    const req = post("x", { "content-length": "999" });
    await expect(readBodyLimited(req, 10)).rejects.toBeInstanceOf(BodyTooLargeError);
  });

  it("handles an empty body", async () => {
    const req = new Request("http://localhost/x", { method: "POST" });
    expect((await readBodyLimited(req, 10)).byteLength).toBe(0);
  });
});
