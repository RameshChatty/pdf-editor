import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";

type DocumentItem = {
  id: string;
  name: string;
  originalName: string;
  size: number;
  pages: number;
  favorite: boolean;
  trashed: boolean;
  createdAt: string;
  updatedAt: string;
  annotations?: Annotation[];
};

type Annotation = {
  id: string;
  page: number;
  type: "highlight" | "rectangle" | "circle" | "draw" | "text" | "signature" | "image";
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  text?: string;
  points?: Array<{ x: number; y: number }>;
  data?: string;
};

type VersionItem = { id: string; createdAt: string; size: number };
type EditorTool = "select" | "highlight" | "rectangle" | "circle" | "draw" | "text" | "image" | "signature";
type Operation = "merge" | "split" | "compress" | null;

const configuredApiBase = import.meta.env.VITE_API_BASE;
const apiBase = import.meta.env.PROD
  ? configuredApiBase?.startsWith("/") ? configuredApiBase : "/api"
  : configuredApiBase || "https://pdf-editor-backend-3qjl.onrender.com/api";

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${apiBase}${url}`, init);
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error || `Request failed (${response.status}).`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

function humanSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function cleanPdfName(name: string) {
  return name.replace(/\.pdf$/i, "").trim() || "document";
}

function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const paths: Record<string, ReactNode> = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
    folder: <path d="M3 7.5h7l2 2h9v9.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>,
    clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
    star: <path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/> ,
    trash: <><path d="M4 7h16M9 7V4h6v3M7 7l1 14h8l1-14"/><path d="M10 11v6M14 11v6"/></>,
    upload: <><path d="M12 16V4M7 9l5-5 5 5"/><path d="M5 20h14"/></>,
    search: <><circle cx="11" cy="11" r="7"/><path d="m16 16 5 5"/></>,
    file: <><path d="M6 2h8l4 4v16H6z"/><path d="M14 2v5h5M9 12h6M9 16h6"/></>,
    merge: <><rect x="3" y="4" width="11" height="14" rx="2"/><rect x="10" y="7" width="11" height="14" rx="2"/></>,
    split: <><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 3v18M12 8l-4 4 4 4M12 12h9"/></>,
    compress: <><path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/><path d="m3 8 6-6M21 8l-6-6M3 16l6 6M21 16l-6 6"/></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

export default function App() {
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [activeNav, setActiveNav] = useState("All documents");
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editing, setEditing] = useState<DocumentItem | null>(null);
  const [operation, setOperation] = useState<Operation>(null);
  const [splitRange, setSplitRange] = useState("1");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const uploadInput = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    const items = await api<DocumentItem[]>("/documents?includeTrash=true");
    setDocuments(items);
  }, []);

  useEffect(() => {
    refresh().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not connect to the API."));
  }, [refresh]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        document.querySelector<HTMLInputElement>(".search-box input")?.focus();
      }
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, []);

  const visibleDocuments = useMemo(() => {
    let result = documents.filter((item) => {
      if (activeNav === "Trash") return item.trashed;
      if (item.trashed) return false;
      if (activeNav === "Favorites") return item.favorite;
      return true;
    }).filter((item) => item.name.toLowerCase().includes(search.toLowerCase()));
    if (activeNav === "Recent") result = [...result].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return result;
  }, [activeNav, documents, search]);

  async function uploadFiles(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setError("");
    try {
      const body = new FormData();
      Array.from(files).forEach((file) => body.append("files", file));
      const additions = await api<DocumentItem[]>("/documents/upload", { method: "POST", body });
      setDocuments((current) => [...additions, ...current]);
      setNotice(`Uploaded ${additions.length} PDF${additions.length === 1 ? "" : "s"}.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Upload failed.");
    } finally {
      setBusy(false);
      if (uploadInput.current) uploadInput.current.value = "";
    }
  }

  async function updateDocument(id: string, changes: Partial<DocumentItem>): Promise<boolean> {
    try {
      const updated = await api<DocumentItem>(`/documents/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changes),
      });
      setDocuments((current) => current.map((item) => item.id === id ? updated : item));
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update the document.");
      return false;
    }
  }

  async function toggleTrash(item: DocumentItem) {
    if (await updateDocument(item.id, { trashed: !item.trashed })) setNotice(item.trashed ? "Document restored." : "Document moved to Trash.");
  }

  async function deletePermanently(item: DocumentItem) {
    if (!window.confirm(`Permanently delete "${item.name}" and its versions?`)) return;
    try {
      await api<void>(`/documents/${item.id}`, { method: "DELETE" });
      setDocuments((current) => current.filter((entry) => entry.id !== item.id));
      setSelectedIds((current) => current.filter((id) => id !== item.id));
      setNotice("Document permanently deleted.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not delete the document.");
    }
  }

  function toggleSelected(id: string) {
    setSelectedIds((current) => current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]);
  }

  async function downloadSource(item: DocumentItem) {
    try {
      const response = await fetch(`${apiBase}/documents/${item.id}/download`);
      if (!response.ok) throw new Error("Could not download the PDF.");
      saveBlob(await response.blob(), item.originalName);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Download failed.");
    }
  }

  async function loadSource(item: DocumentItem) {
    const response = await fetch(`${apiBase}/documents/${item.id}/file`);
    if (!response.ok) throw new Error("Could not load the PDF file.");
    return new Uint8Array(await response.arrayBuffer());
  }

  async function runMerge() {
    const items = documents.filter((item) => selectedIds.includes(item.id));
    if (items.length < 2) {
      setError("Select at least two documents to merge.");
      return;
    }
    setBusy(true);
    try {
      const { PDFDocument } = await import("pdf-lib");
      const merged = await PDFDocument.create();
      for (const item of items) {
        const source = await PDFDocument.load(await loadSource(item));
        const pages = await merged.copyPages(source, source.getPageIndices());
        pages.forEach((page) => merged.addPage(page));
      }
      saveBlob(new Blob([await merged.save()], { type: "application/pdf" }), "merged-document.pdf");
      setNotice(`${items.length} PDFs merged and downloaded.`);
      setOperation(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not merge these PDFs.");
    } finally {
      setBusy(false);
    }
  }

  async function runSplit() {
    const item = documents.find((entry) => selectedIds.includes(entry.id)) || documents.find((entry) => !entry.trashed);
    if (!item) {
      setError("Upload a PDF before splitting pages.");
      return;
    }
    setBusy(true);
    try {
      const { PDFDocument } = await import("pdf-lib");
      const source = await PDFDocument.load(await loadSource(item));
      const indices = parsePageRanges(splitRange, source.getPageCount());
      const output = await PDFDocument.create();
      const pages = await output.copyPages(source, indices);
      pages.forEach((page) => output.addPage(page));
      saveBlob(new Blob([await output.save()], { type: "application/pdf" }), `${cleanPdfName(item.name)}-pages.pdf`);
      setNotice(`Downloaded ${indices.length} selected page${indices.length === 1 ? "" : "s"}.`);
      setOperation(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not split this PDF.");
    } finally {
      setBusy(false);
    }
  }

  async function runCompress() {
    const item = documents.find((entry) => selectedIds.includes(entry.id)) || documents.find((entry) => !entry.trashed);
    if (!item) {
      setError("Upload a PDF before optimizing it.");
      return;
    }
    setBusy(true);
    try {
      const { PDFDocument } = await import("pdf-lib");
      const source = await PDFDocument.load(await loadSource(item));
      const optimized = await source.save({ useObjectStreams: true });
      saveBlob(new Blob([optimized], { type: "application/pdf" }), `${cleanPdfName(item.name)}-optimized.pdf`);
      setNotice("Optimized PDF downloaded. Size reduction depends on the source file.");
      setOperation(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not optimize this PDF.");
    } finally {
      setBusy(false);
    }
  }

  if (editing) {
    return <Editor document={editing} onBack={async () => {
      setEditing(null);
      try { await refresh(); } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not refresh documents."); }
    }} onError={setError} onNotice={setNotice} />;
  }

  const navItems = [["All documents", "grid"], ["My files", "folder"], ["Recent", "clock"], ["Favorites", "star"], ["Trash", "trash"]];
  const selectedItem = documents.find((item) => selectedIds.includes(item.id));

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><span /><span /><span /></div><span>PDF Utility</span></div>
        <button className="upload-button" disabled={busy} onClick={() => uploadInput.current?.click()}><Icon name="upload" size={18} />{busy ? "Working…" : "Upload PDF"}</button>
        <input ref={uploadInput} type="file" accept=".pdf,application/pdf" multiple hidden onChange={(event) => uploadFiles(event.target.files)} />
        <nav>{navItems.map(([label, icon]) => <button key={label} className={activeNav === label ? "active" : ""} onClick={() => setActiveNav(label)}><Icon name={icon} /><span>{label}</span></button>)}</nav>
        <div className="storage"><div className="storage-head"><span>Local storage</span><span>{documents.length} files</span></div><p>Files stay on this server.</p></div>
      </aside>

      <main>
        <header className="topbar"><div className="search-box"><Icon name="search" size={19} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search documents" /><kbd>Ctrl K</kbd></div><span className="demo-badge">LOCAL DEMO</span></header>
        <section className="content">
          <div className="title-row"><div><p className="eyebrow">Workspace</p><h1>{activeNav}</h1></div><div className="view-toggle"><button className={view === "grid" ? "active" : ""} onClick={() => setView("grid")} aria-label="Grid view"><Icon name="grid" size={18} /></button><button className={view === "list" ? "active" : ""} onClick={() => setView("list")} aria-label="List view">≡</button></div></div>
          {selectedIds.length > 0 && activeNav !== "Trash" && <div className="selection-bar"><span>{selectedIds.length} selected</span><button disabled={busy} onClick={runMerge}><Icon name="merge" size={16} /> Merge selected PDFs</button><button onClick={() => setSelectedIds([])}>Clear</button></div>}

          {visibleDocuments.length === 0 ? (
            <div className="empty-state"><div><Icon name={search ? "search" : "file"} size={28} /></div><h2>{search ? "No documents found" : activeNav === "Trash" ? "Trash is empty" : "Your workspace is ready"}</h2><p>{search ? "Try another search." : activeNav === "Trash" ? "Deleted documents will appear here." : "Upload a PDF to start reading, editing, and organizing."}</p>{!search && activeNav !== "Trash" && <button className="upload-button" onClick={() => uploadInput.current?.click()}><Icon name="upload" size={18} />Upload your first PDF</button>}</div>
          ) : (
            <div className={view === "grid" ? "document-grid" : "document-list"}>
              {visibleDocuments.map((item, index) => (
                <article className={`document-card ${selectedIds.includes(item.id) ? "selected" : ""}`} key={item.id}>
                  <button className="document-open" onClick={() => setEditing(item)} aria-label={`Open ${item.name}`}>
                    <div className="preview"><div className="paper" style={{ "--accent": ["#5b65d8", "#d66c66", "#d69c45", "#3c9a79"][index % 4] } as CSSProperties}><div className="paper-accent" /><div className="paper-lines"><i /><i /><i /><i /><i /></div><span>{item.pages || "PDF"}</span></div></div>
                    <div className="card-details"><div><h3>{item.name}</h3><p>{item.pages || "PDF"} {item.pages === 1 ? "page" : "pages"} · {humanSize(item.size)}</p></div><time>{new Date(item.updatedAt).toLocaleDateString()}</time></div>
                  </button>
                  <div className="card-actions">
                    {activeNav !== "Trash" && <label className="select-document" title="Select for merge"><input type="checkbox" checked={selectedIds.includes(item.id)} onChange={() => toggleSelected(item.id)} /><span>Select</span></label>}
                    <button className={item.favorite ? "favorite active" : "favorite"} aria-label={item.favorite ? "Remove favorite" : "Add favorite"} onClick={() => void updateDocument(item.id, { favorite: !item.favorite })}>★</button>
                    {activeNav !== "Trash" && <button onClick={() => downloadSource(item)} title="Download PDF">↓</button>}
                    <button onClick={() => toggleTrash(item)} title={item.trashed ? "Restore document" : "Move to trash"}>{item.trashed ? "↶" : "×"}</button>
                    {item.trashed && <button className="danger-text" onClick={() => deletePermanently(item)} title="Delete forever">Delete</button>}
                  </div>
                </article>
              ))}
            </div>
          )}

          {activeNav !== "Trash" && <div className="quick-actions"><h2>PDF tools</h2><div className="tools">
            {[["merge", "Merge PDFs", "Combine selected files"], ["split", "Split PDF", "Extract chosen pages"], ["compress", "Optimize PDF", "Re-save to reduce overhead"]].map(([icon, title, description]) => <button key={title} onClick={() => {
              if (title === "Merge PDFs") void runMerge();
              else if (title === "Split PDF") { setSplitRange("1"); setOperation("split"); }
              else setOperation("compress");
            }}><span className="tool-icon"><Icon name={icon} size={21} /></span><span><strong>{title}</strong><small>{description}</small></span><span className="tool-arrow">›</span></button>)}
          </div></div>}
        </section>
      </main>
      {(error || notice) && <div className={error ? "toast error-toast" : "toast"} role="status">{error || notice}<button onClick={() => { setError(""); setNotice(""); }}>×</button></div>}
      {operation && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setOperation(null); }}><section className="operation-modal"><button className="modal-close" onClick={() => setOperation(null)}>×</button><p className="eyebrow">PDF tool</p><h2>{operation === "split" ? "Extract pages" : operation === "compress" ? "Optimize PDF" : "Merge PDFs"}</h2>
        {operation === "split" ? <><p>Choose page numbers or ranges, such as <code>1-3, 5, 8-10</code>. Pages are counted from 1.</p><label className="field-label">Pages to extract<input value={splitRange} onChange={(event) => setSplitRange(event.target.value)} placeholder="1-3, 5" /></label><button className="primary-action" disabled={busy} onClick={runSplit}>{busy ? "Preparing…" : "Extract and download"}</button></> :
          <><p>{operation === "compress" ? "Re-save a PDF with object streams. This may reduce overhead, but cannot shrink every source PDF." : "Select two or more PDF cards, then choose Merge selected PDFs."}</p>{operation === "compress" && <button className="primary-action" disabled={busy} onClick={runCompress}>{busy ? "Optimizing…" : "Optimize and download"}</button>}</>}
      </section></div>}
    </div>
  );
}

function parsePageRanges(value: string, pageCount: number) {
  const selected = new Set<number>();
  const parts = value.split(",").map((part) => part.trim()).filter(Boolean);
  if (!parts.length) throw new Error("Enter at least one page number or range.");
  for (const part of parts) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
    if (!match) throw new Error(`Invalid page range: "${part}".`);
    const start = Number(match[1]);
    const end = Number(match[2] || match[1]);
    if (start < 1 || end < start || end > pageCount) throw new Error(`Page range "${part}" is outside this PDF (1-${pageCount}).`);
    for (let page = start; page <= end; page++) selected.add(page - 1);
  }
  return [...selected].sort((a, b) => a - b);
}

function PageThumbnail({ pdf, pageNumber, active, onClick }: { pdf: PDFDocumentProxy; pageNumber: number; active: boolean; onClick: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let renderTask: ReturnType<PDFPageProxy["render"]> | undefined;
    let cancelled = false;
    pdf.getPage(pageNumber).then((page) => {
      if (cancelled || !canvasRef.current) return;
      const viewport = page.getViewport({ scale: 0.14 });
      const canvas = canvasRef.current;
      const context = canvas.getContext("2d");
      if (!context) return;
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      renderTask = page.render({ canvasContext: context, viewport });
      return renderTask.promise.catch((reason: unknown) => {
        if (!(reason instanceof Error) || reason.name !== "RenderingCancelledException") console.error(reason);
      });
    }).catch((reason: unknown) => console.error("Could not render PDF thumbnail.", reason));
    return () => { cancelled = true; renderTask?.cancel(); };
  }, [pageNumber, pdf]);
  return <button className={active ? "thumbnail active" : "thumbnail"} onClick={onClick}><canvas ref={canvasRef} /><span>{pageNumber}</span></button>;
}

function PdfPageView({ page, zoom, annotations, tool, highlightColor, selectedAnnotationId, onAdd, onSelect, onMove, onMoveEnd, onImageRequested }: {
  page: PDFPageProxy;
  zoom: number;
  annotations: Annotation[];
  tool: EditorTool;
  highlightColor: string;
  selectedAnnotationId: string | null;
  onAdd: (annotation: Annotation) => void;
  onSelect: (id: string | null) => void;
  onMove: (id: string, annotation: Annotation) => void;
  onMoveEnd: () => void;
  onImageRequested: (position: { x: number; y: number }) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<SVGSVGElement>(null);
  const pointerStart = useRef<{ x: number; y: number } | null>(null);
  const dragStart = useRef<{ id: string; x: number; y: number; annotation: Annotation } | null>(null);
  const [draft, setDraft] = useState<Annotation | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const viewport = page.getViewport({ scale: zoom });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    let task: ReturnType<PDFPageProxy["render"]> | undefined;
    task = page.render({ canvasContext: context, viewport });
    task.promise.catch((reason: unknown) => {
      if (!(reason instanceof Error) || reason.name !== "RenderingCancelledException") console.error("Could not render PDF page.", reason);
    });
    return () => task?.cancel();
  }, [page, zoom]);

  function point(event: Pick<PointerEvent<Element>, "clientX" | "clientY">) {
    const bounds = overlayRef.current?.getBoundingClientRect();
    if (!bounds) return { x: 0, y: 0 };
    return { x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)), y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)) };
  }

  function pointerDown(event: PointerEvent<SVGSVGElement>) {
    if (tool === "select") {
      onSelect(null);
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    const position = point(event);
    pointerStart.current = position;
    if (tool === "text" || tool === "signature") {
      const text = window.prompt(tool === "signature" ? "Type your signature:" : "Text to add:");
      if (text?.trim()) onAdd({ id: crypto.randomUUID(), page: page.pageNumber, type: tool, x: position.x, y: position.y, width: 0, height: 0, color: tool === "signature" ? "#344cb3" : "#222222", text: text.trim() });
      pointerStart.current = null;
      return;
    }
    if (tool === "image") {
      onImageRequested(position);
      return;
    }
    setDraft({ id: "draft", page: page.pageNumber, type: tool, x: position.x, y: position.y, width: 0, height: 0, color: tool === "highlight" ? highlightColor : "#5c65cf", points: tool === "draw" ? [position] : [] });
  }

  function pointerDownAnnotation(event: PointerEvent<SVGGElement>, annotation: Annotation) {
    if (tool !== "select") return;
    event.stopPropagation();
    const position = point(event);
    overlayRef.current?.setPointerCapture(event.pointerId);
    dragStart.current = { id: annotation.id, x: position.x, y: position.y, annotation };
    onSelect(annotation.id);
  }

  function updateDraggedAnnotation(event: PointerEvent<SVGSVGElement>) {
    const drag = dragStart.current;
    if (!drag) return;
    const position = point(event);
    const moved = moveAnnotationWithinPage(drag.annotation, position.x - drag.x, position.y - drag.y);
    onMove(drag.id, moved);
  }

  function pointerMove(event: PointerEvent<SVGSVGElement>) {
    if (dragStart.current) {
      updateDraggedAnnotation(event);
      return;
    }
    if (!pointerStart.current || !draft) return;
    const position = point(event);
    if (draft.type === "draw") setDraft({ ...draft, points: [...(draft.points || []), position] });
    else setDraft({ ...draft, x: Math.min(pointerStart.current.x, position.x), y: Math.min(pointerStart.current.y, position.y), width: Math.abs(position.x - pointerStart.current.x), height: Math.abs(position.y - pointerStart.current.y) });
  }

  function pointerUp(event: PointerEvent<SVGSVGElement>) {
    if (dragStart.current) {
      updateDraggedAnnotation(event);
      dragStart.current = null;
      onMoveEnd();
      return;
    }
    if (!pointerStart.current || !draft) return;
    const position = point(event);
    const start = pointerStart.current;
    const finalDraft = draft.type === "draw"
      ? { ...draft, points: [...(draft.points || []), position] }
      : { ...draft, x: Math.min(start.x, position.x), y: Math.min(start.y, position.y), width: Math.abs(position.x - start.x), height: Math.abs(position.y - start.y) };
    if (finalDraft.type === "draw" ? (finalDraft.points?.length || 0) > 1 : finalDraft.width > 0.004 && finalDraft.height > 0.004) onAdd({ ...finalDraft, id: crypto.randomUUID() });
    pointerStart.current = null;
    setDraft(null);
  }

  function shape(annotation: Annotation) {
    const common = { stroke: annotation.color, strokeWidth: 0.003 };
    if (annotation.type === "highlight") return <rect key={annotation.id} {...common} x={annotation.x} y={annotation.y} width={annotation.width} height={annotation.height} fill={annotation.color} fillOpacity={0.28} stroke="none" />;
    if (annotation.type === "rectangle") return <rect key={annotation.id} {...common} x={annotation.x} y={annotation.y} width={annotation.width} height={annotation.height} fill="none" />;
    if (annotation.type === "circle") return <ellipse key={annotation.id} {...common} cx={annotation.x + annotation.width / 2} cy={annotation.y + annotation.height / 2} rx={annotation.width / 2} ry={annotation.height / 2} fill="none" />;
    if (annotation.type === "draw") return <polyline key={annotation.id} {...common} points={(annotation.points || []).map((p) => `${p.x},${p.y}`).join(" ")} fill="none" strokeLinecap="round" strokeLinejoin="round" />;
    if (annotation.type === "image" && annotation.data) return <image key={annotation.id} href={annotation.data} x={annotation.x} y={annotation.y} width={annotation.width} height={annotation.height} preserveAspectRatio="xMidYMid meet" />;
    if (annotation.type === "text" || annotation.type === "signature") return <text key={annotation.id} x={annotation.x} y={annotation.y} fill={annotation.color} fontFamily={annotation.type === "signature" ? "cursive" : "sans-serif"} fontStyle={annotation.type === "signature" ? "italic" : "normal"} fontSize={annotation.type === "signature" ? 0.045 : 0.03}>{annotation.text}</text>;
    return null;
  }

  return <div className="pdf-canvas-wrap" style={{ width: page.getViewport({ scale: zoom }).width, height: page.getViewport({ scale: zoom }).height }}><canvas ref={canvasRef} /><svg ref={overlayRef} className={tool === "select" ? "annotation-layer" : "annotation-layer drawing"} viewBox="0 0 1 1" preserveAspectRatio="none" onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp}><rect className="annotation-background" width="1" height="1" />{annotations.map((item) => <g key={item.id} className={selectedAnnotationId === item.id ? "annotation-selected" : ""} onPointerDown={(event) => pointerDownAnnotation(event, item)}>{shape(item)}{selectedAnnotationId === item.id && <SelectionOutline annotation={item} />}</g>)}{draft && shape(draft)}</svg></div>;
}

function SelectionOutline({ annotation }: { annotation: Annotation }) {
  const bounds = annotationBounds(annotation);
  return <rect className="annotation-selection-outline" x={bounds.x} y={bounds.y} width={bounds.width} height={bounds.height} pointerEvents="none" />;
}

function annotationBounds(annotation: Annotation) {
  if (annotation.type === "draw" && annotation.points?.length) {
    const xs = annotation.points.map((point) => point.x);
    const ys = annotation.points.map((point) => point.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, width: Math.max(0.02, Math.max(...xs) - x), height: Math.max(0.02, Math.max(...ys) - y) };
  }
  if (annotation.type === "text" || annotation.type === "signature") {
    const width = Math.min(0.94, Math.max(0.06, (annotation.text?.length || 1) * (annotation.type === "signature" ? 0.026 : 0.018)));
    const height = annotation.type === "signature" ? 0.055 : 0.04;
    return { x: annotation.x, y: Math.max(0, annotation.y - height), width, height };
  }
  return { x: annotation.x, y: annotation.y, width: Math.max(annotation.width, 0.02), height: Math.max(annotation.height, 0.02) };
}

function moveAnnotationWithinPage(annotation: Annotation, deltaX: number, deltaY: number): Annotation {
  if (annotation.type === "draw" && annotation.points?.length) {
    const bounds = annotationBounds(annotation);
    const maxX = Math.max(...annotation.points.map((point) => point.x));
    const maxY = Math.max(...annotation.points.map((point) => point.y));
    const shiftX = Math.max(-bounds.x, Math.min(1 - maxX, deltaX));
    const shiftY = Math.max(-bounds.y, Math.min(1 - maxY, deltaY));
    return { ...annotation, points: annotation.points.map((point) => ({ x: point.x + shiftX, y: point.y + shiftY })) };
  }
  const bounds = annotationBounds(annotation);
  const x = Math.max(0, Math.min(1 - bounds.width, annotation.x + deltaX));
  const y = annotation.type === "text" || annotation.type === "signature"
    ? Math.max(bounds.height, Math.min(1, annotation.y + deltaY))
    : Math.max(0, Math.min(1 - bounds.height, annotation.y + deltaY));
  return { ...annotation, x, y };
}

function Editor({ document, onBack, onError, onNotice }: { document: DocumentItem; onBack: () => void; onError: (message: string) => void; onNotice: (message: string) => void }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [pdfPage, setPdfPage] = useState<PDFPageProxy | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1.05);
  const [tool, setTool] = useState<EditorTool>("select");
  const [annotations, setAnnotations] = useState<Annotation[]>(document.annotations || []);
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);
  const [highlightColor, setHighlightColor] = useState("#ffdd57");
  const annotationsRef = useRef(annotations);
  const [pageOrder, setPageOrder] = useState<number[]>([]);
  const [rotations, setRotations] = useState<Record<number, number>>({});
  const [versions, setVersions] = useState<VersionItem[]>([]);
  const [showVersions, setShowVersions] = useState(false);
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const imageInput = useRef<HTMLInputElement>(null);
  const imagePosition = useRef<{ page: number; x: number; y: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    let loaded: PDFDocumentProxy | null = null;
    async function openPdf() {
      try {
        const [response, versionItems, annotationResult] = await Promise.all([
          fetch(`${apiBase}/documents/${document.id}/file`),
          api<VersionItem[]>(`/documents/${document.id}/versions`),
          api<{ annotations: Annotation[] }>(`/documents/${document.id}/annotations`),
        ]);
        if (!response.ok) throw new Error("Could not load the PDF.");
        const data = new Uint8Array(await response.arrayBuffer());
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
        loaded = await pdfjs.getDocument({ data }).promise;
        if (cancelled) { await loaded.destroy(); return; }
        setPdf(loaded);
        setPageOrder(Array.from({ length: loaded.numPages }, (_, index) => index));
        setVersions(versionItems);
        setAnnotations(annotationResult.annotations);
        annotationsRef.current = annotationResult.annotations;
        setLoading(false);
        void api<DocumentItem>(`/documents/${document.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pages: loaded.numPages }),
        }).catch((reason: unknown) => onError(reason instanceof Error ? reason.message : "Could not save page count."));
      } catch (reason) {
        if (!cancelled) {
          onError(reason instanceof Error ? reason.message : "Could not open this PDF.");
          setLoading(false);
        }
      }
    }
    void openPdf();
    return () => { cancelled = true; void loaded?.destroy(); };
  }, [document.id, onError]);

  const actualPageNumber = pageOrder[page - 1] + 1;
  const currentAnnotations = annotations.filter((annotation) => annotation.page === actualPageNumber);
  const selectedAnnotation = currentAnnotations.find((annotation) => annotation.id === selectedAnnotationId);
  const firstThumbnail = Math.max(0, Math.min(page - 4, pageOrder.length - 8));
  const visiblePositions = pageOrder.slice(firstThumbnail, firstThumbnail + 8).map((_, index) => firstThumbnail + index);

  useEffect(() => {
    if (selectedAnnotationId && !currentAnnotations.some((annotation) => annotation.id === selectedAnnotationId)) {
      setSelectedAnnotationId(null);
    }
  }, [currentAnnotations, selectedAnnotationId]);

  useEffect(() => {
    if (!pdf || !pageOrder.length) return;
    let cancelled = false;
    pdf.getPage(pageOrder[page - 1] + 1).then((loadedPage) => {
      if (!cancelled) setPdfPage(loadedPage);
    }).catch((reason: unknown) => onError(reason instanceof Error ? reason.message : "Could not load this page."));
    return () => { cancelled = true; };
  }, [onError, page, pageOrder, pdf]);

  async function persistAnnotations(next: Annotation[]) {
    annotationsRef.current = next;
    setAnnotations(next);
    try {
      await api(`/documents/${document.id}/annotations`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ annotations: next }) });
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : "Could not save annotations.");
    }
  }

  function addAnnotation(annotation: Annotation) {
    setTool("select");
    setSelectedAnnotationId(annotation.id);
    void persistAnnotations([...annotationsRef.current, annotation]);
  }

  function moveAnnotation(id: string, movedAnnotation: Annotation) {
    const next = annotationsRef.current.map((annotation) => annotation.id === id ? movedAnnotation : annotation);
    annotationsRef.current = next;
    setAnnotations(next);
  }

  function changeAnnotationColor(id: string, color: string) {
    const next = annotationsRef.current.map((annotation) => annotation.id === id ? { ...annotation, color } : annotation);
    void persistAnnotations(next);
  }

  function handleHighlightColorChange(color: string) {
    setHighlightColor(color);
    if (selectedAnnotation?.type === "highlight") changeAnnotationColor(selectedAnnotation.id, color);
  }

  function insertImage(file: File | undefined) {
    const position = imagePosition.current;
    if (!file || !position) return;
    if (file.type !== "image/png" && file.type !== "image/jpeg") { onError("Choose a PNG or JPEG image."); return; }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") { onError("Could not read the selected image."); return; }
      addAnnotation({ id: crypto.randomUUID(), page: position.page, type: "image", x: position.x, y: position.y, width: 0.25, height: 0.25, color: "#222222", data: reader.result });
    };
    reader.onerror = () => onError("Could not read the selected image.");
    reader.readAsDataURL(file);
    imagePosition.current = null;
  }

  function requestImage(position: { x: number; y: number }) {
    if (pdf) {
      imagePosition.current = { page: actualPageNumber, ...position };
      imageInput.current?.click();
    }
  }

  async function changePage(delta: number) {
    setPage((current) => Math.max(1, Math.min(pageOrder.length, current + delta)));
  }

  async function findText() {
    if (!pdf || !search.trim()) return;
    const start = actualPageNumber;
    for (let offset = 0; offset < pdf.numPages; offset++) {
      const pageNumber = ((start - 1 + offset) % pdf.numPages) + 1;
      const content = await (await pdf.getPage(pageNumber)).getTextContent();
      const text = content.items.map((item) => "str" in item ? item.str : "").join(" ").toLowerCase();
      if (text.includes(search.trim().toLowerCase())) {
        const position = pageOrder.indexOf(pageNumber - 1);
        setPage(position + 1);
        onNotice(`Found "${search}" on page ${position + 1}.`);
        return;
      }
    }
    onNotice(`No matches for "${search}".`);
  }

  function movePage(position: number, delta: number) {
    const target = position + delta;
    if (target < 0 || target >= pageOrder.length) return;
    setPageOrder((current) => {
      const next = [...current];
      [next[position], next[target]] = [next[target], next[position]];
      return next;
    });
    setPage(target + 1);
  }

  function removePage(position: number) {
    if (pageOrder.length <= 1) { onError("A PDF must contain at least one page."); return; }
    if (!window.confirm(`Delete page ${position + 1} from the exported PDF?`)) return;
    setPageOrder((current) => current.filter((_, index) => index !== position));
    setPage((current) => Math.max(1, Math.min(current, pageOrder.length - 1)));
  }

  async function createOutput() {
    if (!pdf) throw new Error("The PDF is not ready yet.");
    const { PDFDocument, rgb, StandardFonts, degrees } = await import("pdf-lib");
    const colorFromHex = (hex: string) => {
      const safe = /^#[0-9a-f]{6}$/i.test(hex) ? hex : "#222222";
      return rgb(parseInt(safe.slice(1, 3), 16) / 255, parseInt(safe.slice(3, 5), 16) / 255, parseInt(safe.slice(5, 7), 16) / 255);
    };
    const source = await PDFDocument.load(await pdf.getData());
    const output = await PDFDocument.create();
    const copiedPages = await output.copyPages(source, pageOrder);
    copiedPages.forEach((pageItem, index) => {
      const originalPage = pageOrder[index] + 1;
      const rotation = rotations[originalPage] || 0;
      if (rotation) pageItem.setRotation(degrees(pageItem.getRotation().angle + rotation));
      output.addPage(pageItem);
    });
    const font = await output.embedFont(StandardFonts.Helvetica);
    const italicFont = await output.embedFont(StandardFonts.HelveticaOblique);
    const outputPages = output.getPages();
    for (let position = 0; position < pageOrder.length; position++) {
      const originalPage = pageOrder[position] + 1;
      const target = outputPages[position];
      const { width, height } = target.getSize();
      for (const annotation of annotations.filter((item) => item.page === originalPage)) {
        const x = annotation.x * width;
        const y = (1 - annotation.y) * height;
        const w = annotation.width * width;
        const h = annotation.height * height;
        const color = colorFromHex(annotation.color);
        if (annotation.type === "highlight") target.drawRectangle({ x, y: y - h, width: w, height: h, color, opacity: 0.3, borderOpacity: 0 });
        else if (annotation.type === "rectangle") target.drawRectangle({ x, y: y - h, width: w, height: h, borderColor: color, borderWidth: 2 });
        else if (annotation.type === "circle") target.drawEllipse({ x: x + w / 2, y: y - h / 2, xScale: w / 2, yScale: h / 2, borderColor: color, borderWidth: 2 });
        else if (annotation.type === "draw") {
          const points = annotation.points || [];
          for (let index = 1; index < points.length; index++) target.drawLine({
            start: { x: points[index - 1].x * width, y: (1 - points[index - 1].y) * height },
            end: { x: points[index].x * width, y: (1 - points[index].y) * height },
            color, thickness: 2,
          });
        } else if (annotation.type === "text" || annotation.type === "signature") {
          const safeText = (annotation.text || "").replace(/[^\x20-\x7E]/g, "?");
          target.drawText(safeText, { x, y: height - y - (annotation.type === "signature" ? 26 : 16), size: annotation.type === "signature" ? 24 : 14, font: annotation.type === "signature" ? italicFont : font, color });
        } else if (annotation.type === "image" && annotation.data) {
          const imageBytes = dataUrlBytes(annotation.data);
          const image = annotation.data.startsWith("data:image/png") ? await output.embedPng(imageBytes) : await output.embedJpg(imageBytes);
          target.drawImage(image, { x, y: y - h, width: w, height: h });
        }
      }
    }
    return output.save({ useObjectStreams: true });
  }

  async function exportPdf(saveToLibrary: boolean) {
    setSaving(true);
    try {
      const output = await createOutput();
      const blob = new Blob([output], { type: "application/pdf" });
      if (saveToLibrary) {
        const body = new FormData();
        body.append("file", blob, document.originalName);
        body.append("clearAnnotations", "true");
        body.append("pages", String(pageOrder.length));
        await api<DocumentItem>(`/documents/${document.id}/file`, { method: "PUT", body });
        setAnnotations([]);
        annotationsRef.current = [];
        const updatedVersions = await api<VersionItem[]>(`/documents/${document.id}/versions`);
        setVersions(updatedVersions);
        onNotice("Saved as a new document version.");
      } else {
        saveBlob(blob, `${cleanPdfName(document.name)}-edited.pdf`);
        onNotice("Edited PDF downloaded.");
      }
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : "Could not export this PDF.");
    } finally {
      setSaving(false);
    }
  }

  async function restoreVersion(version: VersionItem) {
    try {
      await api<DocumentItem>(`/documents/${document.id}/versions/${version.id}/restore`, { method: "POST" });
      onNotice("Version restored. Close and reopen the document to reload it.");
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : "Could not restore this version.");
    }
  }

  const tools: Array<[EditorTool, string, string]> = [["select", "↖", "Select"], ["text", "T", "Text"], ["highlight", "H", "Highlight"], ["draw", "✎", "Draw"], ["rectangle", "□", "Rectangle"], ["circle", "○", "Circle"], ["image", "▧", "Image"], ["signature", "✒", "Sign"]];

  return <div className="editor-shell">
    <header className="editor-header"><button className="back-button" onClick={onBack} aria-label="Back to documents">←</button><div className="document-name"><Icon name="file" size={18} /><strong>{document.name}</strong><span>Local</span></div><div className="editor-actions"><button onClick={() => void exportPdf(false)} disabled={saving || loading}>Download</button><button onClick={() => void exportPdf(true)} disabled={saving || loading} className="share">{saving ? "Saving…" : "Save version"}</button></div></header>
    <div className="editor-layout">
      <aside className="tool-panel">{tools.map(([toolName, symbol, label]) => <button key={toolName} className={tool === toolName ? "active" : ""} onClick={() => setTool(toolName)} title={label}><span>{symbol}</span><small>{label}</small></button>)}{(tool === "highlight" || selectedAnnotation?.type === "highlight") && <label className="tool-color-picker" title="Choose highlight color"><input aria-label="Highlight color" type="color" value={selectedAnnotation?.type === "highlight" ? selectedAnnotation.color : highlightColor} onChange={(event) => handleHighlightColorChange(event.target.value)} /><small>Color</small></label>}</aside>
      <aside className="page-panel"><h3>Pages ({pageOrder.length || "…"})</h3>{pdf && visiblePositions.map((position) => <div key={position} className={`page-thumb-row ${page === position + 1 ? "active" : ""}`}><PageThumbnail pdf={pdf} pageNumber={pageOrder[position] + 1} active={page === position + 1} onClick={() => setPage(position + 1)} /><div className="page-actions"><button disabled={position === 0} title="Move page up" onClick={() => movePage(position, -1)}>↑</button><button disabled={position === pageOrder.length - 1} title="Move page down" onClick={() => movePage(position, 1)}>↓</button><button title="Rotate page" onClick={() => setRotations((current) => { const original = pageOrder[position] + 1; return { ...current, [original]: ((current[original] || 0) + 90) % 360 }; })}>↻</button><button title="Delete page" onClick={() => removePage(position)}>×</button></div></div>)}{pageOrder.length > 8 && <div className="thumbnail-pager"><button onClick={() => setPage((current) => Math.max(1, current - 8))}>‹ 8</button><button onClick={() => setPage((current) => Math.min(pageOrder.length, current + 8))}>8 ›</button></div>}<button className="versions-button" onClick={async () => { try { setVersions(await api<VersionItem[]>(`/documents/${document.id}/versions`)); setShowVersions((current) => !current); } catch (reason) { onError(reason instanceof Error ? reason.message : "Could not load versions."); } }}>Version history ({versions.length})</button>{showVersions && versions.map((version, index) => <div className="version-item" key={version.id}><span>Version {versions.length - index}<small>{new Date(version.createdAt).toLocaleString()}</small></span><button onClick={() => restoreVersion(version)}>Restore</button></div>)}</aside>
      <section className="canvas-area"><div className="canvas-toolbar"><button onClick={() => void changePage(-1)} disabled={page <= 1}>‹</button><span><input type="number" min={1} max={pageOrder.length} value={page} onChange={(event) => setPage(Math.max(1, Math.min(pageOrder.length, Number(event.target.value) || 1)))} /> / {pageOrder.length || "…"}</span><button onClick={() => void changePage(1)} disabled={page >= pageOrder.length}>›</button><i /><input className="page-search" placeholder="Find text…" value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void findText(); }} /><button onClick={() => void findText()}>Find</button><i /><button onClick={() => setZoom((value) => Math.max(0.5, value - 0.1))}>−</button><span>{Math.round(zoom * 100)}%</span><button onClick={() => setZoom((value) => Math.min(2, value + 0.1))}>+</button><button onClick={() => setRotations((current) => ({ ...current, [actualPageNumber]: ((current[actualPageNumber] || 0) + 90) % 360 }))}>Rotate</button></div>
        <div className="canvas-scroll">{loading && <div className="loading-pdf">Loading PDF…</div>}{pdfPage && <PdfPageView page={pdfPage} zoom={zoom} annotations={currentAnnotations} tool={tool} highlightColor={highlightColor} selectedAnnotationId={selectedAnnotationId} onAdd={addAnnotation} onSelect={setSelectedAnnotationId} onMove={moveAnnotation} onMoveEnd={() => void persistAnnotations(annotationsRef.current)} onImageRequested={requestImage} />}</div>
        <input ref={imageInput} type="file" accept="image/*" hidden onChange={(event) => insertImage(event.target.files?.[0])} />
      </section>
      <aside className="annotation-panel">
        <h3>Annotations</h3>
        {selectedAnnotation && <div className="annotation-properties">
          <strong>Selected {selectedAnnotation.type}</strong>
          <span>Drag it on the page to reposition.</span>
          {selectedAnnotation.type === "highlight" && <label>Highlight color<input aria-label="Selected highlight color" type="color" value={selectedAnnotation.color} onChange={(event) => changeAnnotationColor(selectedAnnotation.id, event.target.value)} /></label>}
          <button className="delete-annotation" onClick={() => { setSelectedAnnotationId(null); void persistAnnotations(annotationsRef.current.filter((item) => item.id !== selectedAnnotation.id)); }}>Delete annotation</button>
        </div>}
        {currentAnnotations.length === 0 ? <p className="annotation-empty">Choose a tool, then add an annotation on the page.</p> : currentAnnotations.map((annotation) => <button className={`annotation-item ${selectedAnnotationId === annotation.id ? "selected" : ""}`} key={annotation.id} onClick={() => { setTool("select"); setSelectedAnnotationId(annotation.id); }}><span className="annotation-dot" style={{ background: annotation.color }} /><span>{annotation.type}{annotation.text ? `: ${annotation.text}` : ""}</span></button>)}
        <p className="annotation-tip">Choose Select, then click and drag an annotation to move it. Edits save with the document.</p>
      </aside>
    </div>
  </div>;
}

function dataUrlBytes(data: string) {
  const encoded = data.slice(data.indexOf(",") + 1);
  const binary = atob(encoded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}
