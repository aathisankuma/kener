import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, readdir, readFile, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  AppendDocumentUpload,
  DeleteDocument,
  DOCUMENT_CHUNK_BYTES,
  DocumentsDir,
  FinishDocumentUpload,
  ListDocuments,
  MoveDocument,
  OpenDocument,
  StartDocumentUpload,
  UpdateDocument,
} from "./documentStore";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "kener-docs-"));
  process.env.DOCUMENTS_DIR = dir;
});
afterAll(() => {
  delete process.env.DOCUMENTS_DIR;
});

const pdf = (body: string) => Buffer.from(`%PDF-1.7\n${body}\n%%EOF`);

/** Uploads a file the way the admin page does: in pieces. */
async function upload(bytes: Buffer, extra: Record<string, unknown> = {}) {
  const { uploadId, chunkBytes } = await StartDocumentUpload({ size: bytes.length });
  for (let at = 0; at < bytes.length; at += chunkBytes) {
    await AppendDocumentUpload({ uploadId, chunk: bytes.subarray(at, at + chunkBytes).toString("base64") });
  }
  return FinishDocumentUpload({ uploadId, ...extra });
}

const read = async (id: string, hidden = false) => {
  const opened = await OpenDocument(id, hidden);
  if (!opened) return null;
  const parts: Buffer[] = [];
  for await (const part of opened.stream()) parts.push(part as Buffer);
  return Buffer.concat(parts).toString();
};

describe("emergency documents", () => {
  it("keeps PDFs and their list in DOCUMENTS_DIR", async () => {
    expect(DocumentsDir()).toBe(path.resolve(dir));
    const big = Buffer.concat([pdf("x"), Buffer.alloc(DOCUMENT_CHUNK_BYTES * 2 + 10, 65)]);
    const doc = await upload(big, { title: "  Notfallplan\nIT ", fileName: "../../etc/Notfall plan.PDF" });
    expect(doc).toMatchObject({
      title: "Notfallplan IT",
      description: "",
      fileName: "Notfall plan.PDF",
      visible: true,
    });
    expect(doc.size).toBe(big.length);
    expect((await readFile(path.join(dir, `${doc.id}.pdf`))).equals(big)).toBe(true);
    expect(JSON.parse(await readFile(path.join(dir, "documents.json"), "utf8"))).toEqual([doc]);
    // The finished upload leaves no piece behind.
    expect(await readdir(path.join(dir, "uploads"))).toEqual([]);
  });

  it("lists and serves only shown documents, unless hidden ones are asked for", async () => {
    const a = await upload(pdf("a"), { title: "A" });
    const b = await upload(pdf("b"), { title: "B", visible: false });
    expect((await ListDocuments()).map((d) => d.title)).toEqual(["A"]);
    expect((await ListDocuments(true)).map((d) => d.title)).toEqual(["A", "B"]);
    expect(await read(a.id)).toContain("%PDF");
    expect(await read(b.id)).toBeNull();
    expect(await read(b.id, true)).toContain("b");
    expect(await OpenDocument("../documents.json")).toBeNull();
    expect(await OpenDocument("00000000-0000-4000-8000-000000000000")).toBeNull();
  });

  it("replaces a PDF and keeps its title, place and link", async () => {
    const a = await upload(pdf("old"), { title: "Plan", description: "Stand 2025" });
    await upload(pdf("other"), { title: "Other" });
    const replaced = await upload(pdf("new"), { id: a.id, title: "ignored", fileName: "Plan 2026.pdf" });
    expect(replaced).toMatchObject({ id: a.id, title: "Plan", description: "Stand 2025", fileName: "Plan 2026.pdf" });
    expect(await read(a.id)).toContain("new");
    expect((await ListDocuments()).map((d) => d.title)).toEqual(["Plan", "Other"]);
  });

  it("edits, reorders and deletes", async () => {
    const a = await upload(pdf("a"), { title: "A" });
    const b = await upload(pdf("b"), { title: "B" });
    expect(await UpdateDocument({ id: a.id, title: "A2", visible: false })).toMatchObject({
      title: "A2",
      visible: false,
    });
    expect((await MoveDocument({ id: b.id, direction: -1 })).map((d) => d.title)).toEqual(["B", "A2"]);
    expect((await MoveDocument({ id: b.id, direction: -1 })).map((d) => d.title)).toEqual(["B", "A2"]);
    expect(await DeleteDocument({ id: b.id })).toEqual({ deleted: true });
    expect((await ListDocuments(true)).map((d) => d.title)).toEqual(["A2"]);
    expect((await readdir(dir)).sort()).toEqual([`${a.id}.pdf`, "documents.json", "uploads"].sort());
    await expect(DeleteDocument({ id: b.id })).rejects.toThrow("Unknown document");
    await expect(UpdateDocument({ id: a.id, title: " " })).rejects.toThrow("Title is required");
  });

  it("refuses what is not a PDF, too large or unknown", async () => {
    await expect(upload(Buffer.from("<html>not a pdf</html>"), { title: "X" })).rejects.toThrow(
      "Only PDF files can be uploaded",
    );
    expect(await readdir(path.join(dir, "uploads"))).toEqual([]);
    await expect(StartDocumentUpload({ size: 51 * 1024 * 1024 })).rejects.toThrow("too large");
    await expect(StartDocumentUpload({ size: 0 })).rejects.toThrow("empty");
    await expect(upload(pdf("x"), { title: "" })).rejects.toThrow("Title is required");
    await expect(AppendDocumentUpload({ uploadId: "../../x", chunk: "QQ==" })).rejects.toThrow("Unknown document");
    await expect(
      FinishDocumentUpload({ uploadId: "00000000-0000-4000-8000-000000000000", title: "X" }),
    ).rejects.toThrow("expired");
    await expect(upload(pdf("x"), { id: "00000000-0000-4000-8000-000000000000" })).rejects.toThrow("Unknown document");
  });

  it("forgets uploads that were never finished", async () => {
    const { uploadId } = await StartDocumentUpload({ size: 10 });
    const stale = path.join(dir, "uploads", `${uploadId}.part`);
    await utimes(stale, new Date(Date.now() - 2 * 3600_000), new Date(Date.now() - 2 * 3600_000));
    await StartDocumentUpload({ size: 10 });
    expect(await readdir(path.join(dir, "uploads"))).not.toContain(`${uploadId}.part`);
  });

  it("reads an empty folder as no documents", async () => {
    await rm(dir, { recursive: true });
    expect(await ListDocuments(true)).toEqual([]);
  });
});
