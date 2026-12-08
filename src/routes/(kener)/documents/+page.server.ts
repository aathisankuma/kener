import type { PageServerLoad } from "./$types";
import { ListDocuments } from "$lib/server/documentStore";

export const load: PageServerLoad = async () => {
  return { documents: await ListDocuments() };
};
