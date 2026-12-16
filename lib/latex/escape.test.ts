import { describe, expect, it } from "vitest";
import { escapeLatex, escapeUrl } from "./escape";

describe("escapeLatex", () => {
  it.each([
    ["{", "\\{"],
    ["}", "\\}"],
    ["$", "\\$"],
    ["&", "\\&"],
    ["#", "\\#"],
    ["^", "\\textasciicircum{}"],
    ["_", "\\_"],
    ["%", "\\%"],
    ["~", "\\textasciitilde{}"],
    ["\\", "\\textbackslash{}"],
  ])("escapes %s", (c, expected) => {
    expect(escapeLatex(c)).toBe(expected);
  });

  it("does not double-escape the braces produced for backslash", () => {
    expect(escapeLatex("\\{")).toBe("\\textbackslash{}\\{");
    expect(escapeLatex("\\input{x}")).toBe("\\textbackslash{}input\\{x\\}");
  });

  it("normalizes smart punctuation, nbsp and control chars", () => {
    expect(escapeLatex("\u201Chi\u201D \u2018x\u2019 a\u2013b\u2014c\u2026")).toBe("\"hi\" 'x' a--b---c...");
    expect(escapeLatex("a\u00A0b\u0000c\u200B")).toBe("a bc");
    expect(escapeLatex("line1\nline2\t x")).toBe("line1 line2 x");
    expect(escapeLatex("\u2022 item")).toBe("\\textbullet{} item");
  });

  it("keeps Latin-1 accents and drops emoji / unsupported chars", () => {
    expect(escapeLatex("José Müller Łódź")).toBe("José Müller Łódź");
    expect(escapeLatex("Ship it 🚀 now")).toBe("Ship it now");
    expect(escapeLatex("日本語")).toBe("");
  });

  it("handles empty and non-string input", () => {
    expect(escapeLatex("")).toBe("");
    expect(escapeLatex(undefined as unknown as string)).toBe("");
  });
});

describe("escapeUrl", () => {
  it("allows http, https and mailto", () => {
    expect(escapeUrl("https://example.com/a")).toBe("https://example.com/a");
    expect(escapeUrl("http://example.com")).toBe("http://example.com");
    expect(escapeUrl("mailto:a@b.co")).toBe("mailto:a@b.co");
  });

  it("escapes % # & _ ~", () => {
    expect(escapeUrl("https://x.com/a_b?c=1&d=2#f%20~")).toBe("https://x.com/a\\_b?c=1\\&d=2\\#f\\%20\\~");
  });

  it("percent-encodes backslash, braces and spaces-free hostile chars", () => {
    expect(escapeUrl("https://x.com/\\input{a}")).toBe("https://x.com/\\%5Cinput\\%7Ba\\%7D");
  });

  it("rejects other schemes and junk", () => {
    expect(escapeUrl("javascript:alert(1)")).toBe("");
    expect(escapeUrl("file:///etc/passwd")).toBe("");
    expect(escapeUrl("example.com")).toBe("");
    expect(escapeUrl("https://a.com/ b")).toBe("");
    expect(escapeUrl("")).toBe("");
  });
});
