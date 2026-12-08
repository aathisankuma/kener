import { randomUUID } from "node:crypto";
import { createReadStream, type ReadStream } from "node:fs";
import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { GetNowTimestampUTC } from "./tool.js";

/**
 * Emergency documents: PDFs anyone can open from the status page, kept as files on the server so they
 * stay available when other systems (SharePoint, Teams) are down. The PDFs and the list that describes
 * them (documents.json: titles, order, which ones are shown) live in one folder, DOCUMENTS_DIR, by
 * default database/documents next to the SQLite database, on the volume Kener's setup already keeps.
 * Uploads arrive in pieces, so a PDF can be larger than the request size limit (BODY_SIZE_LIMIT).
 */

export interface EmergencyDocument {
  id: string;
  title: string;
  description: string;
  /** The uploaded file's name, offered when the PDF is saved. */
  fileName: string;
  size: number;
  /** Shown on the status page. Hidden ones are only listed in the admin. */
  visible: boolean;
  /** UTC seconds. */
  createdAt: number;
  /** UTC seconds: when the PDF was last uploaded or replaced. */
  fileUpdatedAt: number;
}

/** A change the uploader must fix: its message is safe to show. */
export class DocumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DocumentError";
  }
}

export const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;
/** Raw bytes per upload piece: base64 and JSON stay below the default 3 MB request limit. */
export const DOCUMENT_CHUNK_BYTES = 1536 * 1024;
const MAX_TITLE = 120;
const MAX_DESCRIPTION = 300;
const UPLOAD_TTL_SECONDS = 60 * 60;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function DocumentsDir(): string {
  return path.resolve(process.env.DOCUMENTS_DIR || path.join("database", "documents"));
}
const listPath = () => path.join(DocumentsDir(), "documents.json");
const pdfPath = (id: string) => path.join(DocumentsDir(), `${id}.pdf`);
const uploadPath = (id: string) => path.join(DocumentsDir(), "uploads", `${id}.part`);

// One change at a time, so two uploads cannot overwrite each other's list.
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work);
  queue = next.catch(() => {});
  return next;
}

async function readList(): Promise<EmergencyDocument[]> {
  try {
    const parsed = JSON.parse(await readFile(listPath(), "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}

async function writeList(list: EmergencyDocument[]): Promise<void> {
  await mkdir(DocumentsDir(), { recursive: true });
  const tmp = `${listPath()}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(list, null, 2));
  await rename(tmp, listPath());
}

function checkId(id: unknown): string {
  if (typeof id !== "string" || !ID.test(id)) throw new DocumentError("Unknown document");
  return id;
}

function cleanText(value: unknown, max: number, label: string, required: boolean): string {
  const text = String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .trim();
  if (required && !text) throw new DocumentError(`${label} is required`);
  if (text.length > max) throw new DocumentError(`${label} must be ${max} characters or fewer`);
  return text;
}

function cleanFileName(value: unknown): string {
  const name = path
    .basename(String(value ?? ""))
    .replace(/[^\p{L}\p{N} ._()-]/gu, "_")
    .trim()
    .slice(0, 120);
  if (!name) return "document.pdf";
  return name.toLowerCase().endsWith(".pdf") ? name : `${name}.pdf`;
}

/** Every document, in the order shown; hidden ones only with includeHidden. */
export async function ListDocuments(includeHidden = false): Promise<EmergencyDocument[]> {
  const list = await readList();
  return includeHidden ? list : list.filter((d) => d.visible);
}

/** One document and a stream of its PDF, or null. Hidden ones only with includeHidden. */
export async function OpenDocument(
  id: string,
  includeHidden = false,
): Promise<{ document: EmergencyDocument; size: number; stream: () => ReadStream } | null> {
  if (!ID.test(id)) return null;
  const document = (await readList()).find((d) => d.id === id);
  if (!document || (!document.visible && !includeHidden)) return null;
  try {
    const { size } = await stat(pdfPath(id));
    return { document, size, stream: () => createReadStream(pdfPath(id)) };
  } catch {
    return null;
  }
}

/** Starts an upload; the PDF arrives with AppendDocumentUpload and is kept by FinishDocumentUpload. */
export async function StartDocumentUpload(data: { size?: unknown }): Promise<{ uploadId: string; chunkBytes: number }> {
  const size = Number(data.size);
  if (!Number.isFinite(size) || size <= 0) throw new DocumentError("The file is empty");
  if (size > MAX_DOCUMENT_BYTES) {
    throw new DocumentError(`The PDF is too large. Maximum size is ${MAX_DOCUMENT_BYTES / 1024 / 1024} MB`);
  }
  await mkdir(path.dirname(uploadPath("x")), { recursive: true });
  await removeStaleUploads();
  const uploadId = randomUUID();
  await writeFile(uploadPath(uploadId), "");
  return { uploadId, chunkBytes: DOCUMENT_CHUNK_BYTES };
}

/** Adds the next piece (base64) of an upload. */
export async function AppendDocumentUpload(data: {
  uploadId?: unknown;
  chunk?: unknown;
}): Promise<{ received: number }> {
  const uploadId = checkId(data.uploadId);
  const chunk = Buffer.from(String(data.chunk ?? ""), "base64");
  if (!chunk.length) throw new DocumentError("Empty upload piece");
  if (chunk.length > DOCUMENT_CHUNK_BYTES) throw new DocumentError("Upload piece too large");
  let handle;
  try {
    handle = await open(uploadPath(uploadId), "r+");
  } catch {
    throw new DocumentError("The upload has expired. Please upload the PDF again");
  }
  try {
    const { size } = await handle.stat();
    if (size + chunk.length > MAX_DOCUMENT_BYTES) {
      throw new DocumentError(`The PDF is too large. Maximum size is ${MAX_DOCUMENT_BYTES / 1024 / 1024} MB`);
    }
    await handle.write(chunk, 0, chunk.length, size);
    return { received: size + chunk.length };
  } finally {
    await handle.close();
  }
}

async function takeUpload(uploadIdValue: unknown): Promise<{ tmp: string; size: number }> {
  const tmp = uploadPath(checkId(uploadIdValue));
  let size: number;
  try {
    size = (await stat(tmp)).size;
  } catch {
    throw new DocumentError("The upload has expired. Please upload the PDF again");
  }
  const handle = await open(tmp, "r");
  const head = Buffer.alloc(1024);
  try {
    await handle.read(head, 0, head.length, 0);
  } finally {
    await handle.close();
  }
  // "%PDF-" in the first kilobyte, as PDF readers accept it.
  if (!head.includes(Buffer.from("%PDF-"))) {
    await rm(tmp, { force: true });
    throw new DocumentError("Only PDF files can be uploaded");
  }
  return { tmp, size };
}

/**
 * Keeps a finished upload: as a new document, or, with id, as the new PDF of an existing one
 * (its title, description and place stay).
 */
export async function FinishDocumentUpload(data: {
  uploadId?: unknown;
  id?: unknown;
  title?: unknown;
  description?: unknown;
  visible?: unknown;
  fileName?: unknown;
}): Promise<EmergencyDocument> {
  return serial(async () => {
    const replacing = data.id !== undefined && data.id !== null && data.id !== "";
    const list = await readList();
    const existing = replacing ? list.find((d) => d.id === checkId(data.id)) : undefined;
    if (replacing && !existing) throw new DocumentError("Unknown document");
    const title = replacing ? existing!.title : cleanText(data.title, MAX_TITLE, "Title", true);
    const description = replacing
      ? existing!.description
      : cleanText(data.description, MAX_DESCRIPTION, "Description", false);

    const { tmp, size } = await takeUpload(data.uploadId);
    const now = GetNowTimestampUTC();
    const document: EmergencyDocument = existing
      ? { ...existing, fileName: cleanFileName(data.fileName), size, fileUpdatedAt: now }
      : {
          id: randomUUID(),
          title,
          description,
          fileName: cleanFileName(data.fileName),
          size,
          visible: data.visible !== false,
          createdAt: now,
          fileUpdatedAt: now,
        };
    await rename(tmp, pdfPath(document.id));
    await writeList(existing ? list.map((d) => (d.id === document.id ? document : d)) : [...list, document]);
    return document;
  });
}

/** Changes a document's title, description or whether it is shown. */
export async function UpdateDocument(data: {
  id?: unknown;
  title?: unknown;
  description?: unknown;
  visible?: unknown;
}): Promise<EmergencyDocument> {
  return serial(async () => {
    const id = checkId(data.id);
    const list = await readList();
    const current = list.find((d) => d.id === id);
    if (!current) throw new DocumentError("Unknown document");
    const document: EmergencyDocument = {
      ...current,
      ...(data.title !== undefined ? { title: cleanText(data.title, MAX_TITLE, "Title", true) } : {}),
      ...(data.description !== undefined
        ? { description: cleanText(data.description, MAX_DESCRIPTION, "Description", false) }
        : {}),
      ...(data.visible !== undefined ? { visible: data.visible === true } : {}),
    };
    await writeList(list.map((d) => (d.id === id ? document : d)));
    return document;
  });
}

/** Moves a document one place up (-1) or down (1). */
export async function MoveDocument(data: { id?: unknown; direction?: unknown }): Promise<EmergencyDocument[]> {
  return serial(async () => {
    const id = checkId(data.id);
    const list = await readList();
    const from = list.findIndex((d) => d.id === id);
    if (from < 0) throw new DocumentError("Unknown document");
    const to = from + (Number(data.direction) < 0 ? -1 : 1);
    if (to >= 0 && to < list.length) [list[from], list[to]] = [list[to], list[from]];
    await writeList(list);
    return list;
  });
}

/** Removes a document and its PDF. */
export async function DeleteDocument(data: { id?: unknown }): Promise<{ deleted: boolean }> {
  return serial(async () => {
    const id = checkId(data.id);
    const list = await readList();
    if (!list.some((d) => d.id === id)) throw new DocumentError("Unknown document");
    await writeList(list.filter((d) => d.id !== id));
    await rm(pdfPath(id), { force: true });
    return { deleted: true };
  });
}

/** Uploads that were never finished, older than an hour. */
async function removeStaleUploads(): Promise<void> {
  const dir = path.dirname(uploadPath("x"));
  const limit = Date.now() - UPLOAD_TTL_SECONDS * 1000;
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    const file = path.join(dir, name);
    const info = await stat(file).catch(() => null);
    if (info && info.mtimeMs < limit) await rm(file, { force: true });
  }
}
