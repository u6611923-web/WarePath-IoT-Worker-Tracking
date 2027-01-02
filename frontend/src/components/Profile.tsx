import { useEffect, useState, type FormEvent } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { api, type Profile as ProfileData } from "../services/api";
import "./Profile.css";

const themes = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "System", Icon: Monitor },
];

export default function Profile() {
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [message, setMessage] = useState({ text: "", error: false });
  const [theme, setTheme] = useState(() => localStorage.getItem("warepath.theme") ?? "light");

  useEffect(() => {
    api.profile().then(setProfile).catch(() => setMessage({ text: "Could not load your profile.", error: true }));
  }, []);

  function changeTheme(value: string) {
    localStorage.setItem("warepath.theme", value);
    document.documentElement.dataset.theme = value;
    setTheme(value);
  }

  async function run(action: () => Promise<void>, success: string) {
    try {
      await action();
      setMessage({ text: success, error: false });
    } catch (failure) {
      setMessage({ text: failure instanceof Error ? failure.message : "Could not save.", error: true });
    }
  }

  function savePhone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const phone = String(new FormData(event.currentTarget).get("phone"));
    void run(async () => setProfile(await api.savePhone(phone)), "Phone number saved.");
  }

  function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const next = String(values.get("next"));
    if (next !== values.get("confirm")) {
      setMessage({ text: "New passwords do not match.", error: true });
      return;
    }
    void run(async () => {
      await api.changePassword(String(values.get("current")), next);
      form.reset();
    }, "Password changed.");
  }

  const status = message.text && (
    <p role="status" className={message.error ? "pf-message pf-error" : "pf-message"}>{message.text}</p>
  );
  if (!profile) return <div className="pf">{status || <p>Loading profile…</p>}</div>;

  const id = `EMP-${String(profile.id).padStart(3, "0")}`;
  const role = profile.role === "admin" ? "Admin" : "Worker";
  const initials = profile.name.split(/\s+/).map((word) => word.charAt(0)).join("").slice(0, 2).toUpperCase();

  return (
    <div className="pf">
      {status}
      <section className="pf-card">
        <h2>My profile</h2>
        <div className="pf-hero">
          <div className="pf-avatar">{initials}</div>
          <div><strong>{profile.name}</strong><span>{profile.email}</span></div>
          <span className="pf-badge">Role: {role} • ID: {id}</span>
        </div>
      </section>

      <section className="pf-card">
        <h2>Profile Information</h2>
        <div className="pf-grid">
          <div><span>Full Name</span><p>{profile.name}</p></div>
          <div><span>Email</span><p>{profile.email}</p></div>
          <div><span>Employee ID</span><p>{id}</p></div>
          <form onSubmit={savePhone}>
            <label htmlFor="pf-phone">Phone Number</label>
            <div className="pf-row">
              <input id="pf-phone" name="phone" type="tel" maxLength={20} defaultValue={profile.phone} placeholder="Add phone number" />
              <button className="pf-outline">Save changes</button>
            </div>
          </form>
          <div><span>Role</span><p>{role}</p></div>
        </div>
      </section>

      <section className="pf-card">
        <h2>Security &amp; Password</h2>
        <h3>Change password</h3>
        <form onSubmit={savePassword}>
          <div className="pf-grid">
            <label>Current password<input name="current" type="password" required placeholder="Current password" autoComplete="current-password" /></label>
            <label>New password (12+ characters)<input name="next" type="password" required minLength={12} maxLength={128} placeholder="New password" autoComplete="new-password" /></label>
            <label>Confirm new password<input name="confirm" type="password" required minLength={12} maxLength={128} placeholder="Confirm new password" autoComplete="new-password" /></label>
          </div>
          <button className="pf-primary">Update password</button>
        </form>
      </section>

      <section className="pf-card">
        <h2>Appearance &amp; Display</h2>
        <h3>Theme preference</h3>
        <div className="pf-toggle">
          {themes.map(({ value, label, Icon }) => (
            <button key={value} type="button" aria-pressed={theme === value} onClick={() => changeTheme(value)}>
              <Icon size={15} /> {label}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
