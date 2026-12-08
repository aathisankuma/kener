import { error } from "@sveltejs/kit";
import { Readable } from "node:stream";
import type { RequestHandler } from "./$types";
import { OpenDocument } from "$lib/server/documentStore";
import { GetLoggedInSession } from "$lib/server/controllers/controller.js";
import { GetUserPermissions, RequirePermission } from "$lib/server/controllers/userController.js";

/** An emergency document's PDF, opened in the browser. Hidden ones only for who may manage them. */
export const GET: RequestHandler = async ({ params, cookies }) => {
  let opened = await OpenDocument(params.id);
  let hidden = false;
  if (!opened) {
    const user = await GetLoggedInSession(cookies);
    if (user) {
      try {
        RequirePermission(await GetUserPermissions(user.id), "documents.read");
        opened = await OpenDocument(params.id, true);
        hidden = true;
      } catch {
        /* no right to hidden documents: not found */
      }
    }
  }
  if (!opened) throw error(404, "Not found");

  const { document, size, stream } = opened;
  return new Response(Readable.toWeb(stream()) as ReadableStream, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(size),
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(document.fileName)}`,
      // Always the latest upload: a replaced PDF shows at once.
      "Cache-Control": hidden ? "private, no-store" : "no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
};
