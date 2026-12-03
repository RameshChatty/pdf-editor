import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";

let app;
let server;
let baseUrl;
let temporaryDirectory;
let originalPdf;
let replacementPdf;

before(async () => {
  const original = await PDFDocument.create();
  const font = await original.embedFont(StandardFonts.Helvetica);
  original.addPage([612, 792]).drawText("Original sample PDF", { x: 40, y: 740, font, size: 12 });
  originalPdf = Buffer.from(await original.save());
  const replacement = await PDFDocument.create();
  replacement.addPage([612, 792]).drawText("Replacement page one", { x: 40, y: 740, font, size: 12 });
  replacement.addPage([612, 792]).drawText("Replacement page two", { x: 40, y: 740, font, size: 12 });
  replacementPdf = Buffer.from(await replacement.save());

  temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "pdf-utility-api-"));
  process.env.PDF_DATA_DIR = temporaryDirectory;
  const module = await import("./index.js");
  app = module.default;
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  if (temporaryDirectory) fs.rmSync(temporaryDirectory, { recursive: true, force: true });
});

test("document API uploads PDFs, persists annotations and versions, and supports restore/trash/delete", async () => {
  const health = await fetch(`${baseUrl}/health`);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).mode, "local-demo");

  const uploadBody = new FormData();
  uploadBody.append("files", new Blob([originalPdf], { type: "application/pdf" }), "sample.pdf");
  const uploadResponse = await fetch(`${baseUrl}/documents/upload`, { method: "POST", body: uploadBody });
  assert.equal(uploadResponse.status, 201);
  const [document] = await uploadResponse.json();
  assert.equal(document.name, "sample");
  assert.equal(document.size, originalPdf.length);
  assert.equal("storagePath" in document, false);
  assert.equal("annotations" in document, false);

  const annotations = [{ id: "annotation-1", page: 1, type: "text", x: 0.1, y: 0.2, text: "Demo" }];
  const annotationResponse = await fetch(`${baseUrl}/documents/${document.id}/annotations`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ annotations }),
  });
  assert.equal(annotationResponse.status, 200);
  const details = await fetch(`${baseUrl}/documents/${document.id}`).then((response) => response.json());
  assert.deepEqual(details.annotations, annotations);
  assert.deepEqual(await fetch(`${baseUrl}/documents/${document.id}/annotations`).then((response) => response.json()), { annotations });
  await fetch(`${baseUrl}/documents/${document.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pages: 1 }),
  });

  const replaceBody = new FormData();
  replaceBody.append("file", new Blob([replacementPdf], { type: "application/pdf" }), "sample.pdf");
  replaceBody.append("clearAnnotations", "true");
  replaceBody.append("pages", "2");
  const replacement = await fetch(`${baseUrl}/documents/${document.id}/file`, { method: "PUT", body: replaceBody });
  assert.equal(replacement.status, 200);
  const versions = await fetch(`${baseUrl}/documents/${document.id}/versions`).then((response) => response.json());
  assert.equal(versions.length, 1);
  assert.equal("storagePath" in versions[0], false);
  const savedDocument = await replacement.json();
  assert.equal("annotations" in savedDocument, false);
  assert.equal(savedDocument.pages, 2);
  assert.deepEqual(await fetch(`${baseUrl}/documents/${document.id}/annotations`).then((response) => response.json()), { annotations: [] });

  const restored = await fetch(`${baseUrl}/documents/${document.id}/versions/${versions[0].id}/restore`, { method: "POST" });
  assert.equal(restored.status, 200);
  const restoredBytes = new Uint8Array(await (await fetch(`${baseUrl}/documents/${document.id}/file`)).arrayBuffer());
  const restoredPdf = await PDFDocument.load(restoredBytes);
  assert.equal(restoredPdf.getPageCount(), 1);
  assert.equal((await restored.json()).pages, 1);

  const trashed = await fetch(`${baseUrl}/documents/${document.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ favorite: true, trashed: true, pages: 1 }),
  });
  assert.equal((await trashed.json()).trashed, true);
  const remainingDocuments = await fetch(`${baseUrl}/documents`).then((response) => response.json());
  assert.equal(remainingDocuments.length, 0);

  const deleted = await fetch(`${baseUrl}/documents/${document.id}`, { method: "DELETE" });
  assert.equal(deleted.status, 204);
  assert.equal((await fetch(`${baseUrl}/documents/${document.id}`)).status, 404);
});

test("upload rejects files without a PDF extension or PDF header", async () => {
  const wrongExtension = new FormData();
  wrongExtension.append("files", new Blob(["not a PDF"]), "notes.txt");
  assert.equal((await fetch(`${baseUrl}/documents/upload`, { method: "POST", body: wrongExtension })).status, 400);

  const wrongHeader = new FormData();
  wrongHeader.append("files", new Blob(["not a PDF"]), "notes.pdf");
  assert.equal((await fetch(`${baseUrl}/documents/upload`, { method: "POST", body: wrongHeader })).status, 400);
});
