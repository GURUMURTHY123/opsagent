// Documents page: a table of uploaded PDFs (GET /documents, polled every 3s
// while any document is still PENDING/PROCESSING), an upload form
// (multipart POST /documents), a delete button per row, and a "Test search"
// box that hits POST /documents/search and lists the matching chunks.
"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Search, Trash2, Upload } from "lucide-react";
import {
  documents as docsApi,
  errorMessage,
  formatDate,
  type Document,
  type SearchResult,
} from "@/lib/api";
import { Alert, Badge, Button, Card, Spinner } from "@/components/ui";

const POLL_MS = 3000;

export function DocumentsPage() {
  const [docs, setDocs] = useState<Document[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setDocs(await docsApi.list());
      setError(null);
    } catch (e) {
      setError(`Could not load documents: ${errorMessage(e)}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Poll only while something is still being processed by the worker.
  const busy = docs.some((d) => d.status === "PENDING" || d.status === "PROCESSING");
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(t);
  }, [busy, load]);

  async function handleDelete(d: Document) {
    if (!confirm(`Delete "${d.title}"? This removes its embedded chunks too.`)) return;
    try {
      await docsApi.remove(d.id);
      setDocs((prev) => prev.filter((x) => x.id !== d.id));
    } catch (e) {
      setError(`Delete failed: ${errorMessage(e)}`);
    }
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-6">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-xl font-semibold">Documents</h1>
          <p className="text-sm text-muted">
            PDFs the assistant can cite. New uploads are chunked and embedded in the background.
          </p>
        </div>
        {busy && (
          <span className="flex items-center gap-1.5 text-xs text-muted">
            <Spinner className="h-3 w-3" /> processing… refreshing every 3s
          </span>
        )}
      </div>

      {error && <Alert>{error}</Alert>}

      <UploadForm onUploaded={(d) => setDocs((prev) => [d, ...prev])} onError={setError} />

      <Card>
        <table className="w-full text-sm">
          <thead className="bg-canvas text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-3 py-2">Title</th>
              <th className="px-3 py-2">File</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2 text-right">Pages</th>
              <th className="px-3 py-2 text-right">Chunks</th>
              <th className="px-3 py-2">Uploaded</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-muted">
                  <Spinner className="inline" />
                </td>
              </tr>
            )}
            {!loading && docs.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-muted">
                  No documents yet. Upload a PDF above.
                </td>
              </tr>
            )}
            {docs.map((d) => (
              <tr key={d.id} className="border-t border-line">
                <td className="px-3 py-2 font-medium">{d.title}</td>
                <td className="px-3 py-2 font-mono text-xs text-muted">{d.filename}</td>
                <td className="px-3 py-2">
                  <Badge status={d.status} />
                  {d.status === "FAILED" && d.error && (
                    <div className="mt-1 max-w-xs text-xs text-red-700">{d.error}</div>
                  )}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{d.pages ?? "—"}</td>
                <td className="px-3 py-2 text-right tabular-nums">{d.chunkCount ?? "—"}</td>
                <td className="px-3 py-2 text-xs text-muted">{formatDate(d.createdAt)}</td>
                <td className="px-3 py-2 text-right">
                  <Button size="sm" variant="ghost" onClick={() => handleDelete(d)} title="Delete">
                    <Trash2 size={14} />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <SearchBox />
    </div>
  );
}

function UploadForm({
  onUploaded,
  onError,
}: {
  onUploaded: (d: Document) => void;
  onError: (msg: string | null) => void;
}) {
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    setUploading(true);
    onError(null);
    try {
      const d = await docsApi.upload(file, title.trim() || undefined);
      onUploaded(d);
      setTitle("");
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
    } catch (err) {
      onError(`Upload failed: ${errorMessage(err)}`);
    } finally {
      setUploading(false);
    }
  }

  return (
    <Card className="p-4">
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          PDF file
          <input
            ref={fileInput}
            type="file"
            accept="application/pdf,.pdf"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="text-sm text-ink file:mr-3 file:rounded-md file:border file:border-line file:bg-surface file:px-3 file:py-1.5 file:text-xs"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          Title (optional)
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. 2026 Price List"
            className="w-64 rounded-md border border-line px-3 py-1.5 text-sm text-ink outline-none focus:border-brand"
          />
        </label>
        <Button type="submit" disabled={!file || uploading}>
          {uploading ? <Spinner className="h-3.5 w-3.5" /> : <Upload size={15} />}
          Upload
        </Button>
      </form>
    </Card>
  );
}

function SearchBox() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setError(null);
    try {
      const { results } = await docsApi.search(query.trim(), 5);
      setResults(results);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSearching(false);
    }
  }

  return (
    <Card className="p-4">
      <h2 className="mb-1 text-sm font-semibold">Test search</h2>
      <p className="mb-3 text-xs text-muted">
        Runs the same vector search the <code className="font-mono">search_docs</code> tool uses, so
        you can check what the assistant would retrieve.
      </p>
      <form onSubmit={submit} className="flex gap-2">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="e.g. warranty period for water heaters"
          className="flex-1 rounded-md border border-line px-3 py-2 text-sm outline-none focus:border-brand"
        />
        <Button type="submit" disabled={searching || !query.trim()}>
          {searching ? <Spinner className="h-3.5 w-3.5" /> : <Search size={15} />}
          Search
        </Button>
      </form>
      {error && (
        <div className="mt-3">
          <Alert>{error}</Alert>
        </div>
      )}
      {results && (
        <ul className="mt-4 space-y-2">
          {results.length === 0 && <li className="text-sm text-muted">No results.</li>}
          {results.map((r, i) => (
            <li key={`${r.documentId}-${r.page}-${i}`} className="rounded-md border border-line p-3">
              <div className="mb-1 flex items-center gap-2 text-xs">
                <span className="font-semibold">{r.documentTitle}</span>
                <span className="text-muted">p.{r.page}</span>
                <span className="ml-auto font-mono text-muted">score {r.score.toFixed(3)}</span>
              </div>
              <p className="whitespace-pre-wrap text-sm text-ink/90">{r.text}</p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
