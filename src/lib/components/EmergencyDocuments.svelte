<script lang="ts">
  import { page } from "$app/state";
  import { resolve } from "$app/paths";
  import clientResolver from "$lib/client/resolver.js";
  import { t } from "$lib/stores/i18n";
  import { DocumentPath } from "$lib/documents";
  import FileTextIcon from "@lucide/svelte/icons/file-text";

  // Emergency documents beside the page on wide screens; narrower ones reach them from the menu.
  const documents = $derived<Array<{ id: string; title: string }>>(page.data?.emergencyDocuments ?? []);
  const onDocumentsPage = $derived(page.route.id === "/(kener)/documents");
</script>

{#if documents.length > 0 && !onDocumentsPage}
  <aside
    class="kener-documents-panel bg-background fixed top-24 z-[25] hidden max-h-[calc(100vh-8rem)] w-52 overflow-y-auto rounded-2xl border p-3 shadow-sm 2xl:block"
    style="left: max(1rem, calc(50% - 32rem - 14.5rem))"
    aria-label={$t("Emergency documents")}
  >
    <a
      href={clientResolver(resolve, "/documents")}
      class="text-muted-foreground hover:text-foreground mb-2 block px-2 text-xs font-semibold tracking-wide uppercase"
    >
      {$t("Emergency documents")}
    </a>
    <ul class="flex flex-col">
      {#each documents as doc (doc.id)}
        <li>
          <a
            href={clientResolver(resolve, DocumentPath(doc.id))}
            target="_blank"
            rel="noopener"
            data-sveltekit-reload
            class="hover:bg-muted flex items-start gap-2 rounded-lg px-2 py-1.5 text-sm"
          >
            <FileTextIcon class="text-muted-foreground mt-0.5 size-4 shrink-0" />
            <span class="min-w-0 break-words">{doc.title}</span>
          </a>
        </li>
      {/each}
    </ul>
  </aside>
{/if}
