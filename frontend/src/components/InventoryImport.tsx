import { useRef, useState } from "react";
import { Download, FileSpreadsheet } from "lucide-react";
import { api } from "../services/api";
import type { InventoryImportPreview, InventoryImportResult } from "../services/api";
import "./InventoryImport.css";

const columns = ["item id", "item name", "shelf", "quantity"];
const actionLabel = { add: "Add", update: "Update", unchanged: "Unchanged" };

interface Props {
  connected: boolean;
  onImported: (result: InventoryImportResult) => void;
}

export default function InventoryImport({ connected, onImported }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [sheet, setSheet] = useState<unknown[][]>([]);
  const [preview, setPreview] = useState<InventoryImportPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const added = preview?.rows.filter(({ action }) => action === "add").length ?? 0;
  const updated = preview?.rows.filter(({ action }) => action === "update").length ?? 0;

  async function loadPreview(file: File) {
    setBusy(true);
    setError("");
    setStatus("");
    setFileName(file.name);
    setPreview(null);
    setSheet([]);
    try {
      if (!file.name.toLowerCase().endsWith(".xlsx")) throw new Error("Choose an Excel .xlsx file.");
      if (file.size > 2 * 1024 * 1024) throw new Error("Choose an Excel file smaller than 2 MB.");
      const { readSheet } = await import("read-excel-file/browser");
      const [headers, ...data] = await readSheet(file);
      const names = headers?.map((cell) => typeof cell === "string" ? cell.trim().toLowerCase() : "");
      const indexes = columns.map((column) => names?.indexOf(column) ?? -1);
      if (indexes.some((index) => index < 0) || columns.some((column) => names.filter((name) => name === column).length !== 1)) {
        throw new Error("The first sheet needs one header for each column: Item ID, Item name, Shelf, Quantity.");
      }
      const rows = data.map((row) => indexes.map((index) => {
        const value = row[index] ?? null;
        return value instanceof Date ? null : value;
      }));
      setPreview(await api.previewInventoryImport(rows));
      setSheet(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read the workbook.");
    } finally {
      setBusy(false);
    }
  }

  async function saveImport() {
    if (!preview || preview.errors.length || added + updated === 0) return;
    setBusy(true);
    setError("");
    try {
      const result = await api.importInventory(sheet, preview.revision);
      onImported(result);
      setStatus(`Import complete. ${result.added} added, ${result.updated} updated.`);
      setPreview(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not apply the import.");
      setPreview(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="stock-import" aria-labelledby="stock-import-heading">
      <div className="stock-import-header">
        <div>
          <h2 id="stock-import-heading">Import inventory</h2>
          <p>Upload an Excel sheet to set stock counts. Use the shelf IDs shown in Inventory.</p>
        </div>
        <div className="stock-import-actions">
          <a className="secondary-button" href={`${import.meta.env.BASE_URL}warepath-inventory-template.xlsx`} download>
            <Download size={16} /> Excel template
          </a>
          <button className="primary-button" disabled={!connected || busy} onClick={() => fileInput.current?.click()}>
            <FileSpreadsheet size={17} /> {busy ? "Working…" : "Import Excel"}
          </button>
          <input type="file" ref={fileInput} hidden aria-label="Inventory Excel file" accept=".xlsx"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void loadPreview(file);
            }} />
        </div>
      </div>
      {error && <p className="stock-import-error" role="alert">{error}</p>}
      {status && <p className="stock-import-status" role="status">{status}</p>}
      {preview && (
        <div className="stock-import-preview">
          <p><strong>{fileName}</strong> · {added} new · {updated} updates · {preview.rows.length - added - updated} unchanged</p>
          {!preview.persistent && <p className="stock-import-status">PostgreSQL is offline. These changes last until the backend restarts.</p>}
          {preview.errors.length > 0 && (
            <div className="stock-import-error" role="alert">
              <strong>Fix these rows before importing.</strong>
              <ul>{preview.errors.map((message) => <li key={message}>{message}</li>)}</ul>
            </div>
          )}
          {preview.rows.length > 0 && (
            <div className="stock-import-table">
              <table>
                <thead><tr><th scope="col">Item ID</th><th scope="col">Name</th><th scope="col">Shelf</th><th scope="col">Quantity</th><th scope="col">Action</th></tr></thead>
                <tbody>{preview.rows.map(({ row, item, previous, action }) => (
                  <tr key={row}>
                    <td>{item.id}</td>
                    <td>{previous && previous.name !== item.name ? `${previous.name} → ${item.name}` : item.name}</td>
                    <td>{previous && previous.shelf !== item.shelf ? `${previous.shelf} → ${item.shelf}` : item.shelf}</td>
                    <td>{previous && previous.quantity !== item.quantity ? `${previous.quantity} → ${item.quantity}` : item.quantity}</td>
                    <td>{actionLabel[action]}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          <div className="stock-import-actions">
            <button className="primary-button" disabled={busy || !connected || preview.errors.length > 0 || added + updated === 0}
              onClick={() => void saveImport()}>{preview.persistent ? "Apply import" : "Apply for this session"}</button>
            <button className="secondary-button" disabled={busy} onClick={() => setPreview(null)}>Cancel</button>
          </div>
        </div>
      )}
    </section>
  );
}
