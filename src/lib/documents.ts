/** Shared by the status page and the admin: how emergency documents are shown. */

/** File size for people: "830 KB", "2.4 MB". */
export function FormatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** A date in UTC seconds, in the reader's language and time zone, e.g. "8. Dez. 2026". */
export function FormatDocumentDate(seconds: number, locale: string | undefined): string {
  try {
    return new Intl.DateTimeFormat(locale || "de", { dateStyle: "medium" }).format(new Date(seconds * 1000));
  } catch {
    return new Date(seconds * 1000).toISOString().slice(0, 10);
  }
}

/** Where a document's PDF opens. */
export const DocumentPath = (id: string) => `/documents/${id}`;
