import { useEffect, useState, type FormEvent } from "react";
import { Activity, Users } from "lucide-react";
import { api, type Administration as AdministrationData } from "../services/api";

const formatTime = (value: string) => new Date(value).toLocaleString();

export default function Administration({ onWorkspace, onSignOut }: {
  onWorkspace: () => void;
  onSignOut: () => void;
}) {
  const [data, setData] = useState<AdministrationData | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [editingWorker, setEditingWorker] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function refresh() {
      try {
        const latest = await api.administration();
        if (!cancelled) setData(latest);
      } catch (failure) {
        if (!cancelled) setError(failure instanceof Error ? failure.message : "Could not load worker activity.");
      }
    }
    void refresh();
    const interval = window.setInterval(() => void refresh(), 4_000);
    return () => { cancelled = true; window.clearInterval(interval); };
  }, []);

  async function saveTracker(event: FormEvent<HTMLFormElement>, id: number) {
    event.preventDefault();
    const tracker = String(new FormData(event.currentTarget).get("tracker")).trim().toUpperCase();
    setSaving(true);
    setError("");
    try {
      setData(await api.assignTracker(id, tracker || null));
      setEditing(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not assign the tracker.");
    } finally {
      setSaving(false);
    }
  }

  async function change(action: () => Promise<AdministrationData>, done?: () => void) {
    setSaving(true);
    setError("");
    try {
      setData(await action());
      done?.();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save the change.");
    } finally {
      setSaving(false);
    }
  }

  function addWorker(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    void change(() => api.addWorker(String(values.get("name")), String(values.get("email")), String(values.get("password")), String(values.get("phone"))), () => form.reset());
  }

  function editWorker(event: FormEvent<HTMLFormElement>, id: number) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void change(() => api.updateWorker(id, String(values.get("name")), String(values.get("email")), String(values.get("phone"))), () => setEditingWorker(null));
  }

  return (
    <main className="administration">
      <header className="admin-header">
        <div><p className="account-brand">WarePath</p><h1>Administration</h1></div>
        <div className="admin-actions">
          <button className="secondary-button" onClick={onWorkspace}>Warehouse workspace</button>
          <button className="secondary-button" onClick={onSignOut}>Sign out</button>
        </div>
      </header>
      {error && <p role="alert" className="account-error">{error}</p>}
      {data ? <>
        <section className="admin-panel">
          <header><h2>Add worker</h2></header>
          <form className="account-form" onSubmit={addWorker}>
            <label>Name<input name="name" required maxLength={100} /></label>
            <label>Email<input name="email" type="email" required /></label>
            <label>Phone<input name="phone" type="tel" maxLength={20} /></label>
            <label>Temporary password (12+ characters)<input name="password" type="password" required minLength={12} maxLength={128} autoComplete="new-password" /></label>
            <button className="secondary-button" disabled={saving}>Add worker</button>
          </form>
        </section>
        <section className="admin-panel">
          <header><h2><Users size={21} /> Workers</h2>
            <span className="admin-online">{data.workers.filter((worker) => worker.signedIn).length} signed in</span>
          </header>
          {!data.workers.length ? <p>No worker accounts have been registered yet.</p> :
            <div className="admin-table"><table>
              <thead><tr><th scope="col">ID</th><th scope="col">Worker</th><th scope="col">Phone</th><th scope="col">Session</th><th scope="col">ESP32 tracker</th><th scope="col">Last location</th><th scope="col">Actions</th></tr></thead>
              <tbody>{data.workers.map((worker) => <tr key={worker.id}>
                <td>EMP-{String(worker.id).padStart(3, "0")}</td>
                <td>{editingWorker === worker.id ? <form className="admin-actions" onSubmit={(event) => editWorker(event, worker.id)}>
                  <input name="name" defaultValue={worker.name} required aria-label="Name" style={{ width: 150 }} />
                  <input name="email" type="email" defaultValue={worker.email} required aria-label="Email" style={{ width: 220 }} />
                  <input name="phone" type="tel" defaultValue={worker.phone} placeholder="Phone" maxLength={20} aria-label="Phone" style={{ width: 150 }} />
                  <button className="secondary-button" disabled={saving}>Save</button>
                  <button type="button" className="secondary-button" onClick={() => setEditingWorker(null)}>Cancel</button>
                </form> : <><strong>{worker.name}</strong><small>{worker.email}</small></>}</td>
                <td>{worker.phone || "—"}</td>
                <td><span className={worker.signedIn ? "admin-online" : "admin-offline"}>{worker.signedIn ? "Signed in" : "Signed out"}</span></td>
                <td>{editing === worker.id ? <form className="admin-actions" onSubmit={(event) => void saveTracker(event, worker.id)}>
                  <input name="tracker" defaultValue={worker.trackerId ?? ""} placeholder="W001"
                    maxLength={4} aria-label={`Tracker ID for ${worker.name}`} />
                  <button className="secondary-button" disabled={saving}>Save</button>
                  <button type="button" className="secondary-button" disabled={saving} onClick={() => setEditing(null)}>Cancel</button>
                </form> : <>
                  <span>{worker.trackerId ?? "Unassigned"}</span>{" "}
                  <button className="account-switch" onClick={() => setEditing(worker.id)}>Assign tracker</button>
                </>}</td>
                <td>{worker.lastLocationAt ? formatTime(worker.lastLocationAt) : "—"}</td>
                <td>
                  <button className="account-switch" onClick={() => setEditingWorker(worker.id)}>Edit</button>
                  <button className="account-switch" disabled={saving} onClick={() => {
                    if (window.confirm(`Remove ${worker.name}?`)) void change(() => api.removeWorker(worker.id));
                  }}>Remove</button>
                </td>
              </tr>)}</tbody>
            </table></div>}
        </section>
        <section className="admin-panel">
          <header><h2><Activity size={21} /> ESP32 activity log</h2></header>
          {!data.activity.length ? <p>Location changes will appear here when a tracker reports in physical mode.</p> :
            <div className="admin-table"><table>
              <thead><tr><th scope="col">Time</th><th scope="col">Worker</th><th scope="col">Tracker</th><th scope="col">Location</th></tr></thead>
              <tbody>{data.activity.map((event) => <tr key={event.id}>
                <td>{formatTime(event.reportedAt)}</td><td>{event.workerName ?? "Unassigned"}</td>
                <td>{event.trackerId}</td><td>({event.x}, {event.y})</td>
              </tr>)}</tbody>
            </table></div>}
        </section>
      </> : !error && <p>Loading worker activity…</p>}
    </main>
  );
}
