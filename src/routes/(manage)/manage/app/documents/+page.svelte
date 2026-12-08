<script lang="ts">
  import { tm, tmMessage } from "$lib/uiLocale.svelte";
  // Emergency documents: PDFs everyone can open from the status page, kept as files on the server so
  // they stay available when other systems are down. Upload, replace, rename, show or hide, order, delete.
  import { Button } from "$lib/components/ui/button/index.js";
  import { Input } from "$lib/components/ui/input/index.js";
  import { Label } from "$lib/components/ui/label/index.js";
  import { Switch } from "$lib/components/ui/switch/index.js";
  import { Spinner } from "$lib/components/ui/spinner/index.js";
  import * as Card from "$lib/components/ui/card/index.js";
  import * as AlertDialog from "$lib/components/ui/alert-dialog/index.js";
  import FileTextIcon from "@lucide/svelte/icons/file-text";
  import UploadIcon from "@lucide/svelte/icons/upload";
  import RefreshIcon from "@lucide/svelte/icons/refresh-cw";
  import TrashIcon from "@lucide/svelte/icons/trash-2";
  import ArrowUpIcon from "@lucide/svelte/icons/arrow-up";
  import ArrowDownIcon from "@lucide/svelte/icons/arrow-down";
  import ExternalLinkIcon from "@lucide/svelte/icons/external-link";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import { toast } from "svelte-sonner";
  import { onMount } from "svelte";
  import { resolve } from "$app/paths";
  import clientResolver from "$lib/client/resolver.js";
  import { DocumentPath, FormatDocumentDate, FormatFileSize } from "$lib/documents";
  import type { EmergencyDocument } from "$lib/server/documentStore.js";

  let { data }: { data: { userPermissions: string[] } } = $props();
  const canWrite = $derived((data.userPermissions ?? []).includes("documents.write"));

  let documents = $state<EmergencyDocument[]>([]);
  let loading = $state(true);
  let busy = $state<string | null>(null);
  let progress = $state(0);

  // New document
  let title = $state("");
  let description = $state("");
  let visible = $state(true);
  let file = $state<File | null>(null);
  let fileInput = $state<HTMLInputElement | null>(null);

  // Editing one document's text
  let editId = $state<string | null>(null);
  let editTitle = $state("");
  let editDescription = $state("");

  let replaceInput = $state<HTMLInputElement | null>(null);
  let replaceId = $state<string | null>(null);
  let deleteDoc = $state<EmergencyDocument | null>(null);

  async function call(action: string, payload: Record<string, unknown> = {}) {
    const response = await fetch(clientResolver(resolve, "/manage/api"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, data: payload })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.error) throw new Error(result.error ? tmMessage(result.error) : tm("Request failed"));
    return result;
  }

  async function load() {
    try {
      documents = (await call("listDocuments")).documents;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tm("Request failed"));
    } finally {
      loading = false;
    }
  }
  onMount(load);

  function toBase64(bytes: Uint8Array): string {
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
  }

  /** Sends a PDF in pieces, then keeps it as a new document or as the new PDF of `id`. */
  async function sendPdf(pdf: File, finish: Record<string, unknown>) {
    progress = 0;
    const { uploadId, chunkBytes } = await call("startDocumentUpload", { size: pdf.size });
    const bytes = new Uint8Array(await pdf.arrayBuffer());
    for (let at = 0; at < bytes.length; at += chunkBytes) {
      await call("appendDocumentUpload", { uploadId, chunk: toBase64(bytes.subarray(at, at + chunkBytes)) });
      progress = Math.round((Math.min(at + chunkBytes, bytes.length) / bytes.length) * 100);
    }
    return call("finishDocumentUpload", { uploadId, fileName: pdf.name, ...finish });
  }

  async function upload(event: SubmitEvent) {
    event.preventDefault();
    if (!file) return;
    busy = "upload";
    try {
      await sendPdf(file, { title, description, visible });
      toast.success(tm("Document uploaded"));
      title = "";
      description = "";
      visible = true;
      file = null;
      if (fileInput) fileInput.value = "";
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tm("Upload failed"));
    } finally {
      busy = null;
    }
  }

  function pickFile(event: Event) {
    const picked = (event.currentTarget as HTMLInputElement).files?.[0] ?? null;
    file = picked;
    if (picked && !title.trim()) title = picked.name.replace(/\.pdf$/i, "");
  }

  function startReplace(id: string) {
    replaceId = id;
    replaceInput?.click();
  }

  async function replace(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const picked = input.files?.[0];
    input.value = "";
    if (!picked || !replaceId) return;
    busy = `replace:${replaceId}`;
    try {
      await sendPdf(picked, { id: replaceId });
      toast.success(tm("PDF replaced. The link stays the same."));
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tm("Upload failed"));
    } finally {
      busy = null;
      replaceId = null;
    }
  }

  async function update(id: string, changes: Record<string, unknown>, message = tm("Saved")) {
    busy = `update:${id}`;
    try {
      const updated: EmergencyDocument = await call("updateDocument", { id, ...changes });
      documents = documents.map((d) => (d.id === id ? updated : d));
      toast.success(message);
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tm("Could not save"));
      return false;
    } finally {
      busy = null;
    }
  }

  function startEdit(doc: EmergencyDocument) {
    editId = doc.id;
    editTitle = doc.title;
    editDescription = doc.description;
  }

  async function saveEdit(event: SubmitEvent) {
    event.preventDefault();
    if (editId && (await update(editId, { title: editTitle, description: editDescription }))) editId = null;
  }

  async function move(id: string, direction: number) {
    busy = `move:${id}`;
    try {
      documents = (await call("moveDocument", { id, direction })).documents;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tm("Could not save"));
    } finally {
      busy = null;
    }
  }

  async function confirmDelete() {
    const doc = deleteDoc;
    if (!doc) return;
    busy = `delete:${doc.id}`;
    try {
      await call("deleteDocument", { id: doc.id });
      documents = documents.filter((d) => d.id !== doc.id);
      toast.success(tm("Document deleted"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tm("Could not delete"));
    } finally {
      busy = null;
      deleteDoc = null;
    }
  }
</script>

<div class="flex w-full flex-col gap-4 p-4">
  <div>
    <h1 class="text-2xl font-semibold">{tm("Emergency documents")}</h1>
    <p class="text-muted-foreground text-sm">
      {tm(
        "PDFs everyone can open from the status page, without signing in: in the menu, on their own page, and on wide screens in a list on the left. They are stored on the Kener server, so they stay available when other systems are down."
      )}
    </p>
  </div>

  {#if canWrite}
    <Card.Root>
      <Card.Header>
        <Card.Title>{tm("Upload a PDF")}</Card.Title>
        <Card.Description>{tm("Only PDF files, up to 50 MB.")}</Card.Description>
      </Card.Header>
      <Card.Content>
        <form class="grid gap-4 sm:grid-cols-2" onsubmit={upload}>
          <div class="flex flex-col gap-2 sm:col-span-2">
            <Label for="doc-file">{tm("PDF file")}</Label>
            <input
              id="doc-file"
              type="file"
              accept="application/pdf,.pdf"
              bind:this={fileInput}
              onchange={pickFile}
              class="file:bg-muted file:text-foreground text-sm file:mr-3 file:rounded-md file:border-0 file:px-3 file:py-1.5"
            />
          </div>
          <div class="flex flex-col gap-2">
            <Label for="doc-title">{tm("Title")}</Label>
            <Input id="doc-title" bind:value={title} maxlength={120} placeholder={tm("e.g. IT emergency plan")} />
          </div>
          <div class="flex flex-col gap-2">
            <Label for="doc-description">{tm("Description (optional)")}</Label>
            <Input id="doc-description" bind:value={description} maxlength={300} />
          </div>
          <div class="flex items-center gap-2">
            <Switch id="doc-visible" bind:checked={visible} />
            <Label for="doc-visible">{tm("Show on the status page")}</Label>
          </div>
          <div class="flex items-center justify-end gap-3">
            {#if busy === "upload"}
              <span class="text-muted-foreground text-sm">{progress} %</span>
            {/if}
            <Button type="submit" disabled={!file || !title.trim() || busy !== null}>
              {#if busy === "upload"}<Spinner />{:else}<UploadIcon class="size-4" />{/if}
              {tm("Upload")}
            </Button>
          </div>
        </form>
      </Card.Content>
    </Card.Root>
  {/if}

  <input type="file" accept="application/pdf,.pdf" class="hidden" bind:this={replaceInput} onchange={replace} />

  <Card.Root>
    <Card.Header>
      <Card.Title>{tm("Documents")}</Card.Title>
      <Card.Description>
        {tm("Shown in this order. Replacing a PDF keeps its link, so links people saved still work.")}
      </Card.Description>
    </Card.Header>
    <Card.Content>
      {#if loading}
        <Spinner />
      {:else if documents.length === 0}
        <p class="text-muted-foreground text-sm">{tm("No documents yet.")}</p>
      {:else}
        <ul class="divide-y">
          {#each documents as doc, index (doc.id)}
            <li class="flex flex-col gap-3 py-4 sm:flex-row sm:items-start">
              <FileTextIcon class="text-muted-foreground mt-1 hidden size-5 shrink-0 sm:block" />
              <div class="flex min-w-0 flex-1 flex-col gap-1">
                {#if editId === doc.id}
                  <form class="grid gap-2 sm:grid-cols-2" onsubmit={saveEdit}>
                    <Input bind:value={editTitle} maxlength={120} aria-label={tm("Title")} />
                    <Input
                      bind:value={editDescription}
                      maxlength={300}
                      aria-label={tm("Description (optional)")}
                      placeholder={tm("Description (optional)")}
                    />
                    <div class="flex gap-2 sm:col-span-2">
                      <Button type="submit" size="sm" disabled={!editTitle.trim() || busy !== null}>{tm("Save")}</Button
                      >
                      <Button type="button" size="sm" variant="outline" onclick={() => (editId = null)}>
                        {tm("Cancel")}
                      </Button>
                    </div>
                  </form>
                {:else}
                  <span class="font-medium break-words">
                    {doc.title}
                    {#if !doc.visible}
                      <span class="text-muted-foreground ml-1 rounded border px-1.5 py-0.5 text-xs font-normal">
                        {tm("Hidden")}
                      </span>
                    {/if}
                  </span>
                  {#if doc.description}
                    <span class="text-muted-foreground text-sm">{doc.description}</span>
                  {/if}
                {/if}
                <span class="text-muted-foreground text-xs break-all">
                  {doc.fileName} · {FormatFileSize(doc.size)} · {tm("Updated")}
                  {FormatDocumentDate(doc.fileUpdatedAt, undefined)}
                </span>
              </div>
              <div class="flex flex-wrap items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  href={clientResolver(resolve, DocumentPath(doc.id))}
                  target="_blank"
                  rel="noopener"
                  data-sveltekit-reload
                  title={tm("Open")}
                  aria-label={tm("Open")}
                >
                  <ExternalLinkIcon class="size-4" />
                </Button>
                {#if canWrite}
                  <div class="mr-1 flex items-center gap-1.5" title={tm("Show on the status page")}>
                    <Switch
                      checked={doc.visible}
                      disabled={busy !== null}
                      aria-label={tm("Show on the status page")}
                      onCheckedChange={(on) =>
                        update(doc.id, { visible: on }, on ? tm("Shown on the status page") : tm("Hidden"))}
                    />
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    title={tm("Edit title")}
                    aria-label={tm("Edit title")}
                    disabled={busy !== null}
                    onclick={() => startEdit(doc)}
                  >
                    <PencilIcon class="size-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    title={tm("Replace PDF")}
                    aria-label={tm("Replace PDF")}
                    disabled={busy !== null}
                    onclick={() => startReplace(doc.id)}
                  >
                    {#if busy === `replace:${doc.id}`}<Spinner />{:else}<RefreshIcon class="size-4" />{/if}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    title={tm("Move up")}
                    aria-label={tm("Move up")}
                    disabled={busy !== null || index === 0}
                    onclick={() => move(doc.id, -1)}
                  >
                    <ArrowUpIcon class="size-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    title={tm("Move down")}
                    aria-label={tm("Move down")}
                    disabled={busy !== null || index === documents.length - 1}
                    onclick={() => move(doc.id, 1)}
                  >
                    <ArrowDownIcon class="size-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    class="text-destructive"
                    title={tm("Delete")}
                    aria-label={tm("Delete")}
                    disabled={busy !== null}
                    onclick={() => (deleteDoc = doc)}
                  >
                    <TrashIcon class="size-4" />
                  </Button>
                {/if}
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    </Card.Content>
  </Card.Root>
</div>

<AlertDialog.Root open={deleteDoc !== null} onOpenChange={(open) => !open && (deleteDoc = null)}>
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>{tm("Delete document?")}</AlertDialog.Title>
      <AlertDialog.Description>
        {deleteDoc?.title} — {tm(
          "The PDF is removed from the server and its link stops working. This cannot be undone."
        )}
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel>{tm("Cancel")}</AlertDialog.Cancel>
      <AlertDialog.Action onclick={confirmDelete}>{tm("Delete")}</AlertDialog.Action>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
