---
title: Emergency Documents
description: Put PDFs on the status page that everyone can open, even when other systems are down
---

Emergency documents are PDFs (emergency plans, contact lists, instructions) that anyone can open from the status page without signing in. Kener stores them as files on its own server, so they stay available when SharePoint, Teams or the identity provider are down.

## Where visitors find them {#where}

Once at least one document is shown:

- **Menu**: an **Emergency documents** link in the menu bar, on every screen size. It opens `/documents`, a page that lists all shown documents with their description, size and last update.
- **Side panel**: on wide screens (1536 px and wider), a list on the left of the status page. Each title opens its PDF.

PDFs open in a new browser tab at `/documents/<id>`.

## Manage documents {#manage}

Go to **Manage → Emergency documents**.

| Action       | How                                                                                       |
| ------------ | ----------------------------------------------------------------------------------------- |
| Upload       | Pick a PDF (up to 50 MB), give it a title and optionally a description, click **Upload**. |
| Replace      | **Replace PDF** on a document. Title, place and link stay the same.                       |
| Show or hide | The switch on each document. Hidden documents are not on the status page.                 |
| Rename       | **Edit title** changes the title and description.                                         |
| Order        | **Move up** / **Move down**. Visitors see the same order.                                 |
| Delete       | **Delete** removes the PDF from the server. Its link stops working.                       |

Uploads are sent in pieces of 1.5 MB, so PDFs larger than [`BODY_SIZE_LIMIT`](/docs/v4/setup/environment-variables#body-size-limit) work without changing it.

## Permissions {#permissions}

| Permission        | Allows                                                             |
| ----------------- | ------------------------------------------------------------------ |
| `documents.read`  | See the list in Manage, and open hidden documents.                 |
| `documents.write` | Upload, replace, edit, show or hide, reorder and delete documents. |

The built-in **Administrator** and **Editor** roles have both, **Member** has `documents.read`. Give `documents.write` to another role under **Manage → Roles**. See [User Management](/docs/v4/user-management).

## Storage and backup {#storage}

The PDFs and `documents.json` (titles, order, which are shown) are kept in one folder: [`DOCUMENTS_DIR`](/docs/v4/setup/environment-variables#documents-dir), by default `database/documents` (`/app/database/documents` in Docker). The standard Docker setup keeps `/app/database` on a volume, so the documents survive updates and restarts.

> [!IMPORTANT]
> Back up this folder together with the database. If `/app/database` is not on a volume in your setup, mount one there or set `DOCUMENTS_DIR` to a folder that is.

> [!NOTE]
> The documents are only as available as the Kener server itself. Keep a copy of the most important ones elsewhere too (printed or offline).
