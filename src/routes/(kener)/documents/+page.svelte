<script lang="ts">
  import { resolve } from "$app/paths";
  import clientResolver from "$lib/client/resolver.js";
  import { t, currentLocale } from "$lib/stores/i18n";
  import { DocumentPath, FormatDocumentDate, FormatFileSize } from "$lib/documents";
  import FileTextIcon from "@lucide/svelte/icons/file-text";
  import ExternalLinkIcon from "@lucide/svelte/icons/external-link";

  let { data } = $props();
</script>

<svelte:head>
  <title>{$t("Emergency documents")}</title>
</svelte:head>

<div class="kener-documents-page flex flex-col gap-6 pt-16 pb-10 sm:pt-14">
  <div class="px-1">
    <h1 class="text-3xl font-semibold">{$t("Emergency documents")}</h1>
    <p class="text-muted-foreground">
      {$t("Available here even when other systems are down. The PDFs open in a new tab.")}
    </p>
  </div>

  {#if data.documents.length === 0}
    <p class="bg-background rounded-3xl border p-6">{$t("There are no documents yet.")}</p>
  {:else}
    <ul class="flex flex-col gap-3">
      {#each data.documents as doc (doc.id)}
        <li>
          <a
            href={clientResolver(resolve, DocumentPath(doc.id))}
            target="_blank"
            rel="noopener"
            data-sveltekit-reload
            class="kener-document bg-background hover:border-foreground/30 flex items-start gap-4 rounded-3xl border p-5 transition-colors"
          >
            <FileTextIcon class="text-muted-foreground mt-0.5 size-6 shrink-0" />
            <span class="flex min-w-0 flex-1 flex-col gap-1">
              <span class="font-medium">{doc.title}</span>
              {#if doc.description}
                <span class="text-muted-foreground text-sm">{doc.description}</span>
              {/if}
              <span class="text-muted-foreground text-xs">
                PDF · {FormatFileSize(doc.size)} · {$t("Updated")}
                {FormatDocumentDate(doc.fileUpdatedAt, $currentLocale)}
              </span>
            </span>
            <ExternalLinkIcon class="text-muted-foreground mt-1 size-4 shrink-0" />
          </a>
        </li>
      {/each}
    </ul>
  {/if}
</div>
