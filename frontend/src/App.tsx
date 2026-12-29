import { useEffect, useState } from "react";
import Dashboard from "./pages/Dashboard";
import Administration from "./pages/Administration";
import SignIn from "./pages/SignIn";
import { api, type Account } from "./services/api";
import "./App.css";
import "./Account.css";

export default function App() {
  const [account, setAccount] = useState<Account | null | undefined>();
  const [workspace, setWorkspace] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [registration] = useState(() => window.location.pathname === "/register");

  useEffect(() => {
    let cancelled = false;
    async function refreshSession() {
      try {
        const result = await api.session();
        if (!cancelled) setAccount(result.account);
      } catch (failure) {
        if (!cancelled) setError(failure instanceof Error ? failure.message : "Could not connect to WarePath.");
      }
    }
    void refreshSession();
    const timer = window.setInterval(() => void refreshSession(), 30_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [attempt]);

  const path = account?.role === "admin" ? workspace ? "/administration/workspace" : "/administration"
    : account?.role === "worker" ? "/worker" : registration ? "/register" : "/sign-in";
  useEffect(() => {
    if (account !== undefined) window.history.replaceState(null, "", path);
  }, [account, path]);

  async function signOut() {
    setError("");
    try {
      await api.signOut();
      setWorkspace(false);
      setAccount(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not sign out.");
    }
  }

  if (account === undefined) return <main className="account-entry"><div className="account-panel">
    <h1>WarePath</h1>
    {error ? <><p role="alert" className="account-error">{error}</p><button className="secondary-button"
      onClick={() => { setError(""); setAttempt(attempt + 1); }}>Try again</button></> : <p>Checking your session…</p>}
  </div></main>;
  if (!account) return <SignIn initialRegistration={registration} onSignedIn={(user) => { setError(""); setAccount(user); }} />;
  return <>
    {error && <p role="alert" className="account-error">{error}</p>}
    {account.role === "admin" && !workspace
      ? <Administration onWorkspace={() => setWorkspace(true)} onSignOut={() => void signOut()} />
      : <Dashboard account={account} onSignOut={() => void signOut()}
          onAdministration={account.role === "admin" ? () => setWorkspace(false) : undefined} />}
  </>;
}
