import cors from "cors";
import express from "express";
import multer from "multer";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDirectory = path.resolve(process.env.PDF_DATA_DIR || path.join(here, "..", "data"));
const documentDirectory = path.join(dataDirectory, "documents");
const versionDirectory = path.join(dataDirectory, "versions");
const databasePath = path.join(dataDirectory, "documents.json");
const upload = multer({
  dest: path.join(dataDirectory, "incoming"),
  limits: { fileSize: 100 * 1024 * 1024, files: 20 },
  fileFilter(_request, file, done) {
    if (path.extname(file.originalname).toLowerCase() !== ".pdf") {
      done(new Error("Only PDF files are accepted."));
      return;
    }
    done(null, true);
  },
});

for (const directory of [documentDirectory, versionDirectory, path.join(dataDirectory, "incoming")]) {
  fs.mkdirSync(directory, { recursive: true });
}
if (!fs.existsSync(databasePath)) fs.writeFileSync(databasePath, "[]");

function readDocuments() {
  return JSON.parse(fs.readFileSync(databasePath, "utf8"));
}

function writeDocuments(documents) {
  const temporaryPath = `${databasePath}.tmp`;
  fs.writeFileSync(temporaryPath, JSON.stringify(documents, null, 2));
  fs.renameSync(temporaryPath, databasePath);
}

function findDocument(id) {
  const documents = readDocuments();
  const document = documents.find((item) => item.id === id);
  return { documents, document };
}

function publicDocument(document, includeAnnotations = false) {
  const { storagePath: _storagePath, ...result } = document;
  const safeDocument = {
    ...result,
    versions: (document.versions || []).map(({ storagePath: _versionPath, ...version }) => version),
  };
  if (!includeAnnotations) delete safeDocument.annotations;
  return safeDocument;
}

function isPdf(filePath) {
  const descriptor = fs.openSync(filePath, "r");
  const header = Buffer.alloc(5);
  try {
    return fs.readSync(descriptor, header, 0, 5, 0) === 5 && header.toString("ascii") === "%PDF-";
  } finally {
    fs.closeSync(descriptor);
  }
}

function removeFile(filePath) {
  if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
}

const app = express();
app.use(cors({ origin: process.env.FRONTEND_ORIGIN || true }));
app.use(express.json({ limit: "30mb" }));

app.get("/api/health", (_request, response) => response.json({ status: "ok", mode: "local-demo" }));

app.get("/api/documents", (request, response) => {
  const documents = readDocuments();
  const includeTrash = request.query.includeTrash === "true";
  response.json(documents.filter((item) => includeTrash || !item.trashed).map(publicDocument));
});

app.post("/api/documents/upload", upload.array("files", 20), (request, response) => {
  const files = request.files || [];
  if (!files.length) {
    response.status(400).json({ error: "Select at least one PDF to upload." });
    return;
  }

  const invalidFiles = files.filter((file) => !isPdf(file.path));
  if (invalidFiles.length) {
    files.forEach((file) => removeFile(file.path));
    response.status(400).json({ error: "One or more selected files are not valid PDFs." });
    return;
  }

  const documents = readDocuments();
  const created = files.map((file) => {
    const id = crypto.randomUUID();
    const storagePath = path.join(documentDirectory, `${id}.pdf`);
    fs.renameSync(file.path, storagePath);
    const document = {
      id,
      name: path.basename(file.originalname, path.extname(file.originalname)),
      originalName: file.originalname,
      size: file.size,
      pages: 0,
      favorite: false,
      trashed: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      annotations: [],
      versions: [],
      storagePath,
    };
    documents.unshift(document);
    return publicDocument(document);
  });
  writeDocuments(documents);
  response.status(201).json(created);
});

app.get("/api/documents/:id", (request, response) => {
  const { document } = findDocument(request.params.id);
  if (!document) {
    response.status(404).json({ error: "Document not found." });
    return;
  }
  response.json(publicDocument(document, true));
});

app.get("/api/documents/:id/file", (request, response) => {
  const { document } = findDocument(request.params.id);
  if (!document || !fs.existsSync(document.storagePath)) {
    response.status(404).json({ error: "PDF file not found." });
    return;
  }
  response.type("application/pdf").sendFile(document.storagePath);
});

app.get("/api/documents/:id/download", (request, response) => {
  const { document } = findDocument(request.params.id);
  if (!document || !fs.existsSync(document.storagePath)) {
    response.status(404).json({ error: "PDF file not found." });
    return;
  }
  response.download(document.storagePath, document.originalName);
});

app.patch("/api/documents/:id", (request, response) => {
  const { documents, document } = findDocument(request.params.id);
  if (!document) {
    response.status(404).json({ error: "Document not found." });
    return;
  }
  const { name, favorite, trashed, pages } = request.body || {};
  if (name !== undefined) {
    if (typeof name !== "string" || !name.trim()) {
      response.status(400).json({ error: "Document name cannot be empty." });
      return;
    }
    document.name = name.trim().slice(0, 200);
  }
  if (typeof favorite === "boolean") document.favorite = favorite;
  if (typeof trashed === "boolean") document.trashed = trashed;
  if (Number.isInteger(pages) && pages > 0) document.pages = pages;
  document.updatedAt = new Date().toISOString();
  writeDocuments(documents);
  response.json(publicDocument(document));
});

app.put("/api/documents/:id/annotations", (request, response) => {
  const { documents, document } = findDocument(request.params.id);
  if (!document) {
    response.status(404).json({ error: "Document not found." });
    return;
  }
  if (!Array.isArray(request.body?.annotations) || request.body.annotations.length > 500) {
    response.status(400).json({ error: "Annotations must be an array containing at most 500 items." });
    return;
  }
  document.annotations = request.body.annotations;
  document.updatedAt = new Date().toISOString();
  writeDocuments(documents);
  response.json({ annotations: document.annotations });
});

app.get("/api/documents/:id/annotations", (request, response) => {
  const { document } = findDocument(request.params.id);
  if (!document) {
    response.status(404).json({ error: "Document not found." });
    return;
  }
  response.json({ annotations: document.annotations || [] });
});

app.get("/api/documents/:id/versions", (request, response) => {
  const { document } = findDocument(request.params.id);
  if (!document) {
    response.status(404).json({ error: "Document not found." });
    return;
  }
  response.json((document.versions || []).map(({ storagePath: _storagePath, ...version }) => version));
});

app.post("/api/documents/:id/versions/:versionId/restore", (request, response) => {
  const { documents, document } = findDocument(request.params.id);
  const version = document?.versions?.find((item) => item.id === request.params.versionId);
  if (!document || !version || !fs.existsSync(version.storagePath)) {
    response.status(404).json({ error: "Document version not found." });
    return;
  }
  fs.copyFileSync(version.storagePath, document.storagePath);
  document.size = fs.statSync(document.storagePath).size;
  if (Number.isInteger(version.pages) && version.pages > 0) document.pages = version.pages;
  document.updatedAt = new Date().toISOString();
  writeDocuments(documents);
  response.json(publicDocument(document));
});

app.put("/api/documents/:id/file", upload.single("file"), (request, response) => {
  const { documents, document } = findDocument(request.params.id);
  if (!document) {
    removeFile(request.file?.path);
    response.status(404).json({ error: "Document not found." });
    return;
  }
  if (!request.file || !isPdf(request.file.path)) {
    removeFile(request.file?.path);
    response.status(400).json({ error: "A valid PDF file is required." });
    return;
  }

  document.versions ||= [];
  const versionId = crypto.randomUUID();
  const versionPath = path.join(versionDirectory, `${request.params.id}-${versionId}.pdf`);
  fs.copyFileSync(document.storagePath, versionPath);
  document.versions.unshift({
    id: versionId,
    createdAt: new Date().toISOString(),
    size: document.size,
    pages: document.pages,
    storagePath: versionPath,
  });
  fs.renameSync(request.file.path, document.storagePath);
  document.size = request.file.size;
  if (request.body?.clearAnnotations === "true") document.annotations = [];
  const pageCount = Number(request.body?.pages);
  if (Number.isInteger(pageCount) && pageCount > 0) document.pages = pageCount;
  document.updatedAt = new Date().toISOString();
  writeDocuments(documents);
  response.json(publicDocument(document));
});

app.delete("/api/documents/:id", (request, response) => {
  const documents = readDocuments();
  const index = documents.findIndex((item) => item.id === request.params.id);
  if (index < 0) {
    response.status(404).json({ error: "Document not found." });
    return;
  }
  const [document] = documents.splice(index, 1);
  removeFile(document.storagePath);
  for (const version of document.versions || []) removeFile(version.storagePath);
  writeDocuments(documents);
  response.status(204).end();
});

app.use((error, _request, response, _next) => {
  if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
    response.status(413).json({ error: "PDFs must be 100 MB or smaller." });
    return;
  }
  if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_COUNT") {
    response.status(413).json({ error: "Upload no more than 20 PDFs at once." });
    return;
  }
  response.status(400).json({ error: error.message || "The request could not be completed." });
});

const port = Number(process.env.PORT || 3001);
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  app.listen(port, () => console.log(`PDF demo API listening on http://localhost:${port}`));
}

export default app;
