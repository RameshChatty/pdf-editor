# PDF Utility

A local PDF workspace built with React, TypeScript, PDF.js, pdf-lib, and an Express demo API.

## Run locally

Requires Node.js 20 or later.

```sh
npm install
npm run dev:full
```

Open [http://localhost:5173](http://localhost:5173). The Express API runs on port 3001. Its local document files and JSON metadata are created in `data/`.
Set `VITE_API_BASE` if the API is hosted at a different URL.

Run the production frontend build and API tests with:

```sh
npm run build
npm test
```

## Available features

- Upload, search, download, favorite, restore, and delete PDFs.
- Read PDF pages, zoom, navigate page thumbnails, and search extracted text.
- Add text, typed signatures, highlights, rectangles, circles, freehand marks, and PNG/JPEG images.
- Choose highlight colors, then select and drag annotations (including signatures) anywhere within their page; adjust a selected highlight's color in the annotation panel.
- Reorder, rotate, and remove pages; export an edited PDF or save a new document version.
- Merge selected PDFs, extract page ranges, and re-save PDFs with object streams.
- Express endpoints for document metadata, uploaded files, annotations, and version history.

## Demo API

- `GET /api/health`
- `GET /api/documents`
- `POST /api/documents/upload` (multipart field `files`)
- `GET /api/documents/:id`, `PATCH /api/documents/:id`, `DELETE /api/documents/:id`
- `GET /api/documents/:id/file` and `/download`
- `GET|PUT /api/documents/:id/annotations`
- `GET /api/documents/:id/versions`
- `PUT /api/documents/:id/file` to save a new version
- `POST /api/documents/:id/versions/:versionId/restore`

This is a local development/demo service, not a production backend. It has no authentication or access control; do not expose it to untrusted networks or store sensitive files in it.
