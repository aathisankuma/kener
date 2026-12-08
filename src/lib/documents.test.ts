import { describe, expect, it } from "vitest";
import { DocumentPath, FormatDocumentDate, FormatFileSize } from "./documents";

describe("emergency documents, as shown", () => {
  it("formats size, date and link", () => {
    expect(FormatFileSize(300)).toBe("1 KB");
    expect(FormatFileSize(850 * 1024)).toBe("850 KB");
    expect(FormatFileSize(2.44 * 1024 * 1024)).toBe("2.4 MB");
    expect(FormatDocumentDate(1796688000, "en")).toBe("Dec 8, 2026");
    expect(FormatDocumentDate(1796688000, "not a locale!")).toBe("2026-12-08");
    expect(DocumentPath("abc")).toBe("/documents/abc");
  });
});
