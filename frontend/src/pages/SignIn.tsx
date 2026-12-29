import { useState, type FormEvent } from "react";
import { Warehouse } from "lucide-react";
import { api, type Account } from "../services/api";

export default function SignIn({ initialRegistration, onSignedIn }: {
  initialRegistration: boolean;
  onSignedIn: (account: Account) => void;
}) {
  const [register, setRegister] = useState(initialRegistration);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password"));
    setBusy(true);
    setError("");
    try {
      const result = register
        ? await api.register(String(form.get("name")), email, password)
        : await api.signIn(email, password);
      onSignedIn(result.account);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="account-entry">
      <div className="account-panel">
        <div className="account-brand"><Warehouse size={25} /> WarePath</div>
        <h1>{register ? "Create a worker account" : "Sign in"}</h1>
        <form onSubmit={submit} className="account-form">
          {register && <label>Full name<input name="name" autoComplete="name" required maxLength={100} /></label>}
          <label>Email<input name="email" type="email" autoComplete="username" required maxLength={254} /></label>
          <label>Password<input name="password" type="password" required maxLength={128}
            minLength={register ? 12 : undefined} autoComplete={register ? "new-password" : "current-password"} />
            {register && <small>Use at least 12 characters.</small>}
          </label>
          {error && <p role="alert" className="account-error">{error}</p>}
          <button className="primary-button" disabled={busy}>{busy ? "Please wait…" : register ? "Register" : "Sign in"}</button>
        </form>
        <button className="account-switch" disabled={busy} onClick={() => {
          setRegister(!register);
          setError("");
          window.history.replaceState(null, "", register ? "/sign-in" : "/register");
        }}>{register ? "Already registered? Sign in" : "Register a worker account"}</button>
      </div>
    </main>
  );
}
