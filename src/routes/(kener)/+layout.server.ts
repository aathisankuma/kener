import { redirect } from "@sveltejs/kit";
import type { LayoutServerLoad } from "./$types";
import { resolve } from "$app/paths";
import { GetLayoutServerData } from "$lib/server/controllers/layoutController";
import serverResolve from "$lib/server/resolver.js";
import { ListDocuments } from "$lib/server/documentStore";

export const load: LayoutServerLoad = async ({ cookies, request }) => {
  const data = await GetLayoutServerData(cookies, request);
  if (!data.isSetupComplete) {
    throw redirect(302, serverResolve(`/account/signin`));
  }

  // Emergency documents for the menu link and the side panel: title and id only.
  const emergencyDocuments = (await ListDocuments().catch(() => [])).map(({ id, title }) => ({ id, title }));
  return { ...data, emergencyDocuments };
};
