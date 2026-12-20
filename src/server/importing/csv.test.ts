import { describe, expect, it } from "vitest";
import { decodeCsv, parseCsv } from "./csv";

describe("parseCsv", () => {
  it("parses simple rows", () => {
    expect(parseCsv("a,b\n1,2\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("parses CRLF rows", () => {
    expect(parseCsv("a,b\r\n1,2\r\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("parses quoted commas, quotes, and newlines", () => {
    expect(parseCsv('a,b\n"1,000","x""y"\n"line1\nline2",z')).toEqual([
      ["a", "b"],
      ["1,000", 'x"y'],
      ["line1\nline2", "z"],
    ]);
  });

  it("keeps empty cells", () => {
    expect(parseCsv("a,,c\n,,")).toEqual([
      ["a", "", "c"],
      ["", "", ""],
    ]);
  });

  it("returns no rows for empty input", () => {
    expect(parseCsv("")).toEqual([]);
  });

  it("rejects an unclosed quote", () => {
    expect(() => parseCsv('a,b\n"broken,2')).toThrow("引用符");
  });

  it("rejects characters after a closing quote", () => {
    expect(() => parseCsv('a,b\n"1"x,2')).toThrow("引用符");
  });
});

describe("decodeCsv", () => {
  it("removes a UTF-8 BOM", () => {
    expect(decodeCsv(new TextEncoder().encode("\uFEFFa,b"), "utf-8")).toBe("a,b");
  });

  it("decodes Shift_JIS", () => {
    expect(decodeCsv(new Uint8Array([0x93, 0xfa, 0x96, 0x7b]), "shift_jis")).toBe("日本");
  });
});
