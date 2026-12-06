import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity, ArrowDownRight, ArrowLeft, ArrowRight, BadgeCheck, Bell, CalendarDays,
  ChartNoAxesCombined, Check, ChevronDown, CircleCheck, CircleDollarSign, Clock3,
  Command, Download, FileText, Filter, LayoutDashboard, LoaderCircle, LogOut,
  Menu, MoreHorizontal, Pencil, Plus, Search, Settings2, ShieldCheck, Sparkles,
  WalletCards, X, Landmark, Building2, LockKeyhole, RotateCw, KeyRound,
  UserRound,
} from "lucide-react";

type User = { username: string; name: string; role: "admin" | "viewer" | "sig"; sig?: Sig };
type Account = { username: string; role: "admin" | "viewer" | "sig"; sig: Sig | null; createdAt: string };
type Status = "approved" | "processing" | "received";
type Sig = "Cipher" | "Rovisp" | "Torsion" | "Venture";
type Split = { category: string; amount: number; spent: number };
type Event = { id: string; name: string; sig: Sig; date: string; venue: string; budget: number; spent: number; status: Status; approvalStatus: "pending" | "approved"; createdBy?: string; splits: Split[] };
type SigBudget = { name: Sig; allocated: number; plannedBudget: number; spent: number; received: number; events: number };
type Overview = { totalBudget: number; sampleData: boolean; sigs: SigBudget[]; events: Event[]; categories: string[]; refreshedAt: string };
type AuthConfig = { loginEnabled: boolean };
type Page = "Overview" | "SIG budgets" | "Events" | "Approvals" | "Accounts";
const COLORS: Record<Sig, string> = { Cipher: "#60a5fa", Rovisp: "#a78bfa", Torsion: "#fbbf24", Venture: "#34d399" };
const STATUS_LABEL: Record<Status, string> = { approved: "Event Approved", processing: "Bills submitted", received: "Reimbursed" };
const money = (amount: number, compact = false) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0, notation: compact && amount >= 100000 ? "compact" : "standard" }).format(amount);
const pct = (a: number, b: number) => b > 0 ? Math.min(100, (a / b) * 100) : 0;
const shortDate = (date: string) => new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(`${date}T00:00:00`));

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, { ...init, credentials: "same-origin", headers: { "Content-Type": "application/json", ...(init.headers || {}) } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `Request failed (${response.status})`);
  return body as T;
}

export default function Home() {
  const [authConfig, setAuthConfig] = useState<AuthConfig | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [page, setPage] = useState<Page>("Overview");
  const [loading, setLoading] = useState(true);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [pageError, setPageError] = useState("");
  const [toast, setToast] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<Status | "all">("all");
  const [sigFilter, setSigFilter] = useState<Sig | "all">("all");
  const [eventModal, setEventModal] = useState<Event | null | false>(false);
  const [budgetModal, setBudgetModal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loginUsername, setLoginUsername] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginError, setLoginError] = useState("");

  const reloadOverview = useCallback(async () => {
    setDashboardLoading(true);
    try { setOverview(await api<Overview>("/api/iet/overview")); setPageError(""); }
    catch (error) { setPageError(error instanceof Error ? error.message : "Could not refresh the budget data."); }
    finally { setDashboardLoading(false); }
  }, []);

  useEffect(() => {
    let alive = true;
    Promise.all([api<AuthConfig>("/api/iet/config"), api<{ user: User }>("/api/iet/auth/me").catch(() => null)])
      .then(async ([config, session]) => {
        if (!alive) return;
        setAuthConfig(config);
        if (session?.user) {
          setUser(session.user);
          try { setOverview(await api<Overview>("/api/iet/overview")); }
          catch (error) { setLoginError(error instanceof Error ? error.message : "Budget data could not be loaded."); }
        }
      })
      .catch(error => { if (alive) setLoginError(error instanceof Error ? error.message : "The sign-in service could not be reached."); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const isAdmin = user?.role === "admin";
  const plannedBudget = overview?.events.reduce((sum, event) => sum + event.budget, 0) || 0;
  const actualSpent = overview?.events.reduce((sum, event) => sum + event.spent, 0) || 0;
  const allocated = overview?.sigs.reduce((sum, sig) => sum + sig.allocated, 0) || 0;
  const availableToAllocate = Math.max(0, (overview?.totalBudget || 0) - allocated);
  const remainingAllocated = Math.max(0, allocated - actualSpent);
  const receivedTotal = overview?.events.filter(event => event.approvalStatus === "approved" && event.status === "received").reduce((sum, event) => sum + event.budget, 0) || 0;
  const filteredEvents = useMemo(() => (overview?.events || []).filter(event => {
    const terms = `${event.name} ${event.sig} ${event.venue}`.toLowerCase();
    return terms.includes(search.toLowerCase()) && (statusFilter === "all" || event.status === statusFilter) && (sigFilter === "all" || event.sig === sigFilter);
  }), [overview, search, statusFilter, sigFilter]);

  async function adminSignIn(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setLoginError("");
    try {
      const result = await api<{ user: User }>("/api/iet/auth/login", { method: "POST", body: JSON.stringify({ username: loginUsername, password: loginPassword }) });
      setUser(result.user); setLoginPassword(""); setOverview(await api<Overview>("/api/iet/overview"));
    } catch (error) { setLoginError(error instanceof Error ? error.message : "Sign-in could not be completed."); }
    finally { setBusy(false); }
  }

  async function signOut() {
    try { await api("/api/iet/auth/logout", { method: "POST", body: "{}" }); } catch { /* Local state still clears. */ }
    setUser(null); setOverview(null); setPage("Overview"); setLoginPassword("");
  }

  async function saveEvent(event: EventInput) {
    setBusy(true);
    try {
      const result = await api<Overview>("/api/iet/events", { method: "POST", body: JSON.stringify(event) });
      setOverview(result); setEventModal(false); setToast(event.id ? "Event details updated" : "Event added to the ledger");
    } catch (error) { throw error; }
    finally { setBusy(false); }
  }

  async function setStatus(id: string, status: Status) {
    try {
      const result = await api<Overview>(`/api/iet/events/${encodeURIComponent(id)}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
      setOverview(result); setToast(`Status changed to ${STATUS_LABEL[status].toLowerCase()}`);
    } catch (error) { setToast(error instanceof Error ? error.message : "Status could not be changed."); }
  }

  async function setApproval(id: string) {
    try {
      const result = await api<Overview>(`/api/iet/events/${encodeURIComponent(id)}/approval`, { method: "PATCH", body: JSON.stringify({ approvalStatus: "approved" }) });
      setOverview(result); setToast("Event approved");
    } catch (error) { setToast(error instanceof Error ? error.message : "Approval could not be updated."); }
  }

  async function deleteEvent(event: Event) {
    if (!window.confirm(`Remove “${event.name}” and its budget split? This cannot be undone.`)) return;
    try {
      const result = await api<Overview>(`/api/iet/events/${encodeURIComponent(event.id)}`, { method: "DELETE" });
      setOverview(result); setToast("Event removed");
    } catch (error) { setToast(error instanceof Error ? error.message : "Event could not be removed."); }
  }

  async function saveBudgets(totalBudget: number, sigs: SigBudget[]) {
    setBusy(true);
    try {
      const result = await api<Overview>("/api/iet/budgets", { method: "PUT", body: JSON.stringify({ totalBudget, sigs: sigs.map(({ name, allocated }) => ({ name, allocated })) }) });
      setOverview(result); setBudgetModal(false); setToast("Budget allocations saved");
    } catch (error) { throw error; }
    finally { setBusy(false); }
  }

  function exportCsv() {
    if (!overview) return;
    const rows = [["Event", "SIG", "Date", "Venue", "Budget (INR)", "Actually spent (INR)", "Status", "Expense item", "Item budget (INR)", "Item spent (INR)"], ...overview.events.flatMap(event => (event.splits.length ? event.splits : [{ category: "", amount: 0, spent: 0 }]).map(split => [event.name, event.sig, event.date, event.venue, String(event.budget), String(event.spent), event.status, split.category, String(split.amount), String(split.spent)]))];
    const csv = rows.map(row => row.map(value => `"${String(value).replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "iet-nitk-budget-ledger.csv"; link.click(); URL.revokeObjectURL(url);
    setToast("Budget ledger exported as CSV");
  }

  if (loading) return <div className="loading-screen"><div className="loading-brand"><span className="brand-mark"><img src="/iet-mark.svg" alt="" /></span><span>IET<span className="brand-light"> NITK</span></span></div><LoaderCircle className="spin" size={22} /><span>Opening the budget workspace…</span></div>;
  if (!user || !overview) return <SignIn config={authConfig} username={loginUsername} setUsername={setLoginUsername} password={loginPassword} setPassword={setLoginPassword} onSubmit={adminSignIn} busy={busy} error={loginError} />;

  return (
    <div className={`app-shell ${user.role === "viewer" ? "viewer-mode" : user.role === "sig" ? "sig-mode" : ""}`}>
      <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`}>
        <div className="brand-row"><div className="brand-mark"><img src="/iet-mark.svg" alt="" /></div><div className="brand-copy"><b>IET <span>NITK</span></b><small>BUDGET OFFICE</small></div><button className="icon-btn mobile-close" onClick={() => setSidebarOpen(false)} aria-label="Close navigation"><X size={18} /></button></div>
        <div className="workspace-chip"><span className="live-dot" /> FINANCE WORKSPACE <ChevronDown size={13} /></div>
        <div className="nav-section-label">WORKSPACE</div>
        <nav className="main-nav" aria-label="Main navigation">
          <NavItem icon={<LayoutDashboard size={17} />} label="Overview" active={page === "Overview"} onClick={() => { setPage("Overview"); setSidebarOpen(false); }} />
          <NavItem icon={<ChartNoAxesCombined size={17} />} label="SIG budgets" active={page === "SIG budgets"} onClick={() => { setPage("SIG budgets"); setSidebarOpen(false); }} />
          <NavItem icon={<CalendarDays size={17} />} label="Events" active={page === "Events"} onClick={() => { setSigFilter("all"); setPage("Events"); setSidebarOpen(false); }} count={overview.events.length} />
          <NavItem icon={<BadgeCheck size={17} />} label="Approvals" active={page === "Approvals"} onClick={() => { setPage("Approvals"); setSidebarOpen(false); }} count={overview.events.filter(item => item.approvalStatus === "pending").length} />
          {isAdmin && <NavItem icon={<KeyRound size={17} />} label="Accounts" active={page === "Accounts"} onClick={() => { setPage("Accounts"); setSidebarOpen(false); }} />}
        </nav>
        <div className="nav-section-label sig-nav-label">STUDENT INTEREST GROUPS <button className="tiny-more" aria-label="SIG options"><MoreHorizontal size={16} /></button></div>
        <div className="sig-nav-list">{overview.sigs.map(sig => <button key={sig.name} className={`sig-nav-item ${page === "Events" && sigFilter === sig.name ? "sig-nav-active" : ""}`} onClick={() => { setSigFilter(sig.name); setStatusFilter("all"); setSearch(""); setPage("Events"); setSidebarOpen(false); }}><span className="sig-dot" style={{ background: COLORS[sig.name] }} />{sig.name}<span className="sig-nav-value">{money(sig.allocated, true)}</span></button>)}</div>
        <div className="sidebar-bottom"><div className="sidebar-budget"><div className="sidebar-budget-top"><span>FY 2026–27</span><span className="fiscal-pill">ACTIVE</span></div><strong>{money(overview.totalBudget)}</strong><div className="sidebar-track"><span style={{ width: `${pct(actualSpent, overview.totalBudget)}%` }} /></div><small>{pct(actualSpent, overview.totalBudget).toFixed(0)}% spent across events</small></div><div className="sidebar-account"><div className="avatar">{user.name.slice(0, 1).toUpperCase()}</div><div className="account-copy"><b>{user.name}</b><small>{isAdmin ? "Workspace administrator" : user.role === "sig" ? `${user.sig} SIG account` : "View-only access"}</small></div><button className="icon-btn signout-btn" aria-label="Sign out" title="Sign out" onClick={() => void signOut()}><LogOut size={16} /></button></div></div>
      </aside>
      {sidebarOpen && <button className="scrim" onClick={() => setSidebarOpen(false)} aria-label="Close navigation" />}
      <main className="main-panel">
        <header className="topbar"><div className="breadcrumb"><button className="icon-btn hamburger" aria-label="Open navigation" onClick={() => setSidebarOpen(true)}><Menu size={19} /></button><span>Finance</span><span className="crumb-sep">/</span><b>{page === "Events" && sigFilter !== "all" ? `${sigFilter} events` : page}</b></div><div className="topbar-right"><div className="fiscal-select"><span className="live-dot" />FY 2026–27<ChevronDown size={13} /></div><span className="topbar-divider" /><div className="topbar-tools"><span className="role-chip"><ShieldCheck size={14} />{isAdmin ? "Admin workspace" : user.role === "sig" ? `${user.sig} SIG account` : "View-only access"}</span></div></div></header>
        <div className="content-wrap">
          {pageError && <div className="inline-error"><span>{pageError}</span><button onClick={() => void reloadOverview()}><RotateCw size={14} /> Retry</button></div>}
          {overview.sampleData && <div className="sample-banner"><div><Sparkles size={15} /><span><b>Starter illustration</b> — sample amounts and fictional events. Replace these with your approved figures.</span></div>{isAdmin && <button onClick={() => setBudgetModal(true)}>Set approved budget <ArrowRight size={13} /></button>}</div>}
          {page === "Overview" && <OverviewPage data={overview} plannedBudget={plannedBudget} actualSpent={actualSpent} allocated={allocated} received={receivedTotal} available={availableToAllocate} remaining={remainingAllocated} isAdmin={isAdmin} events={filteredEvents.slice(0, 5)} onCreate={() => setEventModal(null)} onEditBudget={() => setBudgetModal(true)} onEdit={event => setEventModal(event)} onViewEvents={() => { setSigFilter("all"); setPage("Events"); }} onViewSig={sig => { setSigFilter(sig); setPage("SIG budgets"); }} onExport={exportCsv} onStatus={setStatus} />}
          {page === "SIG budgets" && <SigPage data={overview} plannedBudget={plannedBudget} isAdmin={isAdmin} onEdit={() => setBudgetModal(true)} onCreate={() => setEventModal(null)} onFilter={sig => { setSigFilter(sig); setPage("Events"); }} />}
          {page === "Events" && <EventsPage events={filteredEvents} allCount={sigFilter === "all" ? overview.events.length : overview.events.filter(event => event.sig === sigFilter).length} search={search} setSearch={setSearch} statusFilter={statusFilter} setStatusFilter={setStatusFilter} sigFilter={sigFilter} setSigFilter={setSigFilter} user={user} isAdmin={isAdmin} onCreate={() => setEventModal(null)} onEdit={event => setEventModal(event)} onStatus={setStatus} onDelete={deleteEvent} onExport={exportCsv} onClear={() => { setSearch(""); setStatusFilter("all"); setSigFilter("all"); }} />}
          {page === "Approvals" && <ApprovalsPage events={overview.events} isAdmin={isAdmin} onStatus={setStatus} onApproval={setApproval} onEdit={event => setEventModal(event)} />}
          {page === "Accounts" && isAdmin && <AccountsPage currentUsername={user.username} onPasswordReset={(username, requiresLogin) => {
            if (requiresLogin) {
              setUser(null); setOverview(null); setPage("Overview"); setLoginError("Your password was reset. Sign in with the new password.");
            } else setToast(`Password reset for ${username}.`);
          }} />}
          <footer className="page-footer"><span><span className="live-dot" /> Data synced {dashboardLoading ? "· syncing…" : "· just now"}</span><span>IET NITK <i>·</i> Finance workspace <i>·</i> FY 2026–27</span></footer>
        </div>
      </main>
      {eventModal !== false && <EventModal event={eventModal || undefined} defaultSig={user.role === "sig" ? user.sig || "Cipher" : page === "Events" && sigFilter !== "all" ? sigFilter : "Cipher"} isSigUser={user.role === "sig"} sigs={overview.sigs} busy={busy} onClose={() => setEventModal(false)} onSave={saveEvent} />}
      {budgetModal && <BudgetModal data={overview} busy={busy} onClose={() => setBudgetModal(false)} onSave={saveBudgets} />}
      {toast && <div className="toast-message"><CircleCheck size={17} />{toast}</div>}
    </div>
  );
}

function SignIn({ config, username, setUsername, password, setPassword, onSubmit, busy, error }: { config: AuthConfig | null; username: string; setUsername: (value: string) => void; password: string; setPassword: (value: string) => void; onSubmit: (event: React.FormEvent) => void; busy: boolean; error: string }) {
  return <div className="login-page">
    <div className="login-brand-lockup"><div className="brand-mark"><img src="/iet-mark.svg" alt="" /></div><div><b>IET <span>NITK</span></b><small>BUDGET HUB</small></div></div>
    <section className="login-side"><div className="login-card">
      <div className="login-card-top"><div className="login-icon"><LockKeyhole size={19} /></div><span className="secure-label"><ShieldCheck size={13} /> PRIVATE WORKSPACE</span></div>
      <div className="login-heading"><div className="login-kicker">FINANCE · FY 2026—27</div><h2>Welcome back</h2><p>Sign in to view the budget workspace or manage it as an administrator.</p></div>
      <form className="admin-form login-form" onSubmit={onSubmit}>
        <label>Username<span className="input-wrap"><UserRound size={16} /><input type="text" autoComplete="username" placeholder="Enter your username" value={username} onChange={event => setUsername(event.target.value)} required /></span></label>
        <label>Password<span className="input-wrap"><LockKeyhole size={16} /><input type="password" autoComplete="current-password" placeholder="Enter your password" value={password} onChange={event => setPassword(event.target.value)} required /></span></label>
        <button className="primary-button login-submit" type="submit" disabled={busy || !config?.loginEnabled}>{busy ? <LoaderCircle className="spin" size={16} /> : <ShieldCheck size={16} />}{busy ? "Verifying credentials…" : config?.loginEnabled ? "Sign in securely" : "Sign-in is not configured"}<ArrowRight size={16} /></button>
        {!config?.loginEnabled && <div className="config-hint">Configure admin or viewer credentials and a 32+ character <code>IET_SESSION_SECRET</code> on the server.</div>}
      </form>
      {error && <div className="login-error">{error}</div>}
      <div className="login-privacy"><LockKeyhole size={13} /> This workspace is protected by secure sign-in.</div>
    </div></section>
    <footer className="login-footer"><span>© IET NITK · FINANCE WORKSPACE</span><span>FY 2026—27</span></footer>
  </div>;
}

function NavItem({ icon, label, active, onClick, count }: { icon: React.ReactNode; label: string; active: boolean; onClick: () => void; count?: number }) {
  return <button className={`nav-item ${active ? "nav-active" : ""}`} onClick={onClick}>{icon}<span>{label}</span>{count !== undefined && <small>{count}</small>}</button>;
}
function PageHeading({ eyebrow, title, description, actions }: { eyebrow: string; title: string; description: string; actions?: React.ReactNode }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{actions && <div className="heading-actions">{actions}</div>}</div>;
}

function AccountsPage({ currentUsername, onPasswordReset }: { currentUsername: string; onPasswordReset: (username: string, requiresLogin: boolean) => void }) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [selectedAccount, setSelectedAccount] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    api<{ accounts: Account[] }>("/api/iet/accounts")
      .then(result => { if (active) setAccounts(result.accounts); })
      .catch(loadError => { if (active) setError(loadError instanceof Error ? loadError.message : "Account list could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function resetPassword(username: string, password: string) {
    setBusy(true);
    try {
      const result = await api<{ username: string; requiresLogin: boolean }>(`/api/iet/accounts/${encodeURIComponent(username)}/password`, {
        method: "PATCH",
        body: JSON.stringify({ password }),
      });
      setSelectedAccount(null);
      onPasswordReset(result.username, result.requiresLogin);
    } finally {
      setBusy(false);
    }
  }

  return <>
    <PageHeading eyebrow="ADMINISTRATION" title="Account access" description="Review account roles and set new passwords. Existing passwords are never displayed." />
    <section className="panel account-panel">
      <div className="panel-head"><div><div className="eyebrow">REGISTERED USERS</div><h2>Accounts</h2><p>Resetting a password signs that account out of its current sessions.</p></div><KeyRound className="muted-icon" size={18} /></div>
      {error && <div className="inline-error"><span>{error}</span></div>}
      {loading ? <div className="group-empty">Loading accounts…</div> : <div className="table-scroll"><table className="data-table"><thead><tr><th>USERNAME</th><th>ROLE</th><th>SIG</th><th>CREATED</th><th /></tr></thead><tbody>
        {accounts.map(account => <tr key={account.username}>
          <td><b>{account.username}</b>{account.username === currentUsername && <small className="account-you-tag">YOU</small>}</td>
          <td>{account.role === "admin" ? "Administrator" : account.role === "viewer" ? "Read-only viewer" : "SIG account"}</td>
          <td>{account.sig || "—"}</td>
          <td>{new Date(account.createdAt).toLocaleDateString()}</td>
          <td><button className="secondary-button account-reset-button" onClick={() => setSelectedAccount(account)}><KeyRound size={14} /> Reset password</button></td>
        </tr>)}
        {!accounts.length && <tr><td colSpan={5} className="empty-row">No accounts were found.</td></tr>}
      </tbody></table></div>}
    </section>
    {selectedAccount && <PasswordResetModal account={selectedAccount} busy={busy} onClose={() => setSelectedAccount(null)} onSave={resetPassword} />}
  </>;
}

function PasswordResetModal({ account, busy, onClose, onSave }: { account: Account; busy: boolean; onClose: () => void; onSave: (username: string, password: string) => Promise<void> }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (password.length < 12 || password.length > 256) { setError("New passwords must be 12–256 characters."); return; }
    if (password !== confirmation) { setError("The passwords do not match."); return; }
    try { await onSave(account.username, password); }
    catch (saveError) { setError(saveError instanceof Error ? saveError.message : "Password could not be reset."); }
  }

  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <form className="modal-card password-reset-modal" onSubmit={submit}>
      <div className="modal-header"><div><div className="eyebrow">ACCOUNT SECURITY</div><h2>Reset password</h2></div><button className="icon-btn" type="button" onClick={onClose} aria-label="Close" disabled={busy}><X size={18} /></button></div>
      <p className="modal-description">Set a new password for <b>{account.username}</b>. The previous password cannot be viewed or recovered.</p>
      <div className="form-grid">
        <label className="field-full">New password<input type="password" autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} minLength={12} maxLength={256} required /></label>
        <label className="field-full">Confirm new password<input type="password" autoComplete="new-password" value={confirmation} onChange={event => setConfirmation(event.target.value)} minLength={12} maxLength={256} required /></label>
      </div>
      {error && <div className="modal-error">{error}</div>}
      <div className="modal-actions"><button className="secondary-button" type="button" onClick={onClose} disabled={busy}>Cancel</button><button className="primary-button" type="submit" disabled={busy}>{busy ? <LoaderCircle size={15} className="spin" /> : <KeyRound size={15} />}Set new password</button></div>
    </form>
  </div>;
}

function OverviewPage({ data, plannedBudget, actualSpent, allocated, received, available, remaining, isAdmin, events, onCreate, onEditBudget, onEdit, onViewEvents, onViewSig, onExport, onStatus }: { data: Overview; plannedBudget: number; actualSpent: number; allocated: number; received: number; available: number; remaining: number; isAdmin: boolean; events: Event[]; onCreate: () => void; onEditBudget: () => void; onEdit: (event: Event) => void; onViewEvents: () => void; onViewSig: (sig: Sig) => void; onExport: () => void; onStatus: (id: string, status: Status) => void }) {
  const fundingEvents = data.events.filter(event => event.approvalStatus === "approved");
  const fundingBudget = fundingEvents.reduce((sum, event) => sum + event.budget, 0);
  const processingBudget = fundingEvents.filter(event => event.status === "processing").reduce((sum, event) => sum + event.budget, 0);
  const reimbursedBudget = fundingEvents.filter(event => event.status === "received").reduce((sum, event) => sum + event.budget, 0);
  return <><PageHeading eyebrow="FY 2026—27 · FINANCIAL SUMMARY" title="Financial overview" description="Track SIG allocations, planned event budgets and actual spending." actions={<><button className="secondary-button" onClick={onExport}><Download size={15} /> Export ledger</button>{isAdmin && <><button className="secondary-button" onClick={onEditBudget}><Settings2 size={15} /> Manage budgets</button><button className="primary-button" onClick={onCreate}><Plus size={16} /> Create event</button></>}</>} />
    <div className="metric-grid"><MetricCard label="Total IET budget" value={money(data.totalBudget)} note="FY 2026—27 · institution-wide" icon={<Landmark size={17} />} accent="blue" /><MetricCard label="Allocated to SIGs" value={money(allocated)} note={`${data.sigs.length} student interest groups`} icon={<ChartNoAxesCombined size={17} />} accent="violet" /><MetricCard label="Actually spent" value={money(actualSpent)} note={`Against ${money(plannedBudget)} in planned event budgets`} icon={<WalletCards size={17} />} accent="amber" /><MetricCard label="Budget remaining" value={money(available + remaining)} note={`${money(available)} unallocated · ${money(remaining)} allocated to SIGs`} icon={<CircleDollarSign size={17} />} accent="green" /></div>
    <div className="overview-grid"><section className="panel allocation-panel"><div className="panel-head"><div><div className="eyebrow">DISTRIBUTION</div><h2>SIG allocation</h2><p>Actual spending against each SIG allocation.</p></div><button className="panel-link" onClick={() => onViewSig("Cipher")}>View breakdown <ArrowRight size={14} /></button></div><div className="allocation-legend"><span><i className="legend-dot allocated-legend" />Allocated budget</span><span><i className="legend-dot committed-legend" />Actually spent</span></div><div className="allocation-list">{data.sigs.map(sig => <button key={sig.name} className="allocation-row" onClick={() => onViewSig(sig.name)}><span className="sig-icon" style={{ color: COLORS[sig.name], background: `${COLORS[sig.name]}16` }}>{sig.name.slice(0, 1)}</span><span className="allocation-info"><b>{sig.name}</b><small>{sig.events} event{sig.events === 1 ? "" : "s"} · {pct(sig.spent, sig.allocated).toFixed(0)}% spent</small></span><span className="allocation-bar"><i className="allocated-bar" style={{ width: `${pct(sig.allocated, data.totalBudget)}%`, background: `${COLORS[sig.name]}28` }} /><i className="commit-bar" style={{ width: `${pct(sig.spent, data.totalBudget)}%`, background: COLORS[sig.name] }} /></span><span className="allocation-numbers"><b>{money(sig.allocated)}</b><small>{money(Math.max(0, sig.allocated - sig.spent))} remaining</small></span><ArrowRight className="row-arrow" size={15} /></button>)}</div><div className="allocation-footer"><span><span className="blue-bullet" />{money(allocated)} assigned across four SIGs</span><span className="footer-available">{money(available)} unallocated <span>·</span> {pct(allocated, data.totalBudget).toFixed(0)}% of total</span></div></section>
      <section className="panel status-panel"><div className="panel-head"><div><div className="eyebrow">FUNDING PIPELINE</div><h2>Event status</h2><p>Current funding position for approved events.</p></div><Activity className="muted-icon" size={18} /></div><div className="status-donut-row"><div className="status-ring" style={{ background: `conic-gradient(#39d98a 0 ${pct(reimbursedBudget, fundingBudget)}%, #fbba52 ${pct(reimbursedBudget, fundingBudget)}% ${pct(reimbursedBudget + processingBudget, fundingBudget)}%, #8b91ff ${pct(reimbursedBudget + processingBudget, fundingBudget)}% 100%)` }}><div><b>{fundingEvents.length.toString().padStart(2, "0")}</b><small>PIPELINE</small></div></div><div className="status-legend">{(["received", "processing", "approved"] as Status[]).map(status => <div key={status} className="status-key"><i className={`status-dot ${status}`} /><span>{STATUS_LABEL[status]}</span><b>{fundingEvents.filter(event => event.status === status).length.toString().padStart(2, "0")}</b></div>)}</div></div><div className="pipeline-summary"><div><span>Reimbursed</span><b>{money(received)}</b></div><div><span>Bills submitted</span><b>{money(processingBudget)}</b></div></div><div className="status-note"><span className="status-note-icon"><CircleCheck size={14} /></span><span><b>{money(received)}</b> has been reimbursed <small>of {money(data.totalBudget)} total IET budget</small></span><span className="status-note-percent">{pct(received, data.totalBudget).toFixed(0)}%</span></div></section></div>
    <section className="panel event-panel"><div className="panel-head events-heading"><div><div className="eyebrow">THE LEDGER</div><h2>Event ledger</h2><p>Event budgets, actual spend and funding status.</p></div><button className="panel-link" onClick={onViewEvents}>All events <ArrowRight size={14} /></button></div><div className="table-scroll"><table className="data-table"><thead><tr><th>EVENT</th><th>SIG</th><th>DATE</th><th>BUDGET</th><th>SPENT</th><th>FUNDING STATUS</th><th aria-label="Actions" /></tr></thead><tbody>{events.length ? events.map(event => <tr key={event.id}><td><div className="event-name-cell"><span className="event-icon" style={{ background: `${COLORS[event.sig]}16`, color: COLORS[event.sig] }}><CalendarDays size={15} /></span><span><b>{event.name}</b><small>{event.venue || "Venue not set"}</small></span></div></td><td><span className="sig-tag"><i style={{ background: COLORS[event.sig] }} />{event.sig}</span></td><td className="date-cell">{shortDate(event.date)}</td><td className="amount-cell">{money(event.budget)}</td><td className="amount-cell spent-cell">{money(event.spent)}</td><td><StatusControl event={event} isAdmin={isAdmin} onChange={onStatus} /></td><td><button className="table-more" aria-label={`Edit ${event.name}`} onClick={() => onEdit(event)}><Pencil size={15} /></button></td></tr>) : <tr><td colSpan={7} className="empty-row">No events to show yet.</td></tr>}</tbody></table></div><div className="table-foot"><span>Showing <b>{events.length}</b> of <b>{data.events.length}</b> events</span><span>Planned event budgets <b>{money(plannedBudget)}</b></span></div></section>
    <div className="overview-footer"><span><Sparkles size={14} /> Funds are tracked at event level for clear SIG reporting.</span><button onClick={onExport}>Download full ledger <ArrowRight size={14} /></button></div>
  </>;
}
function MetricCard({ label, value, note, icon, accent }: { label: string; value: string; note: string; icon: React.ReactNode; accent: string }) {
  return <article className={`metric-card metric-${accent}`}><div className="metric-top"><span>{label}</span><span className="metric-icon">{icon}</span></div><div className="metric-value">{value}</div><div className="metric-note"><span className="metric-tick" />{note}</div></article>;
}
function StatusPill({ status }: { status: Status }) {
  const Icon = status === "received" ? CircleCheck : status === "approved" ? BadgeCheck : Clock3;
  return <span className={`status-pill pill-${status}`}><Icon size={13} strokeWidth={2.2} />{STATUS_LABEL[status]}</span>;
}
function StatusControl({ event, isAdmin, onChange }: { event: Event; isAdmin: boolean; onChange: (id: string, status: Status) => void }) {
  if (event.approvalStatus === "pending") return <span className="approval-pill approval-pending">Awaiting admin approval</span>;
  return <div className="status-control"><StatusPill status={event.status} />{isAdmin && <select className="status-select" aria-label={`Change status for ${event.name}`} value={event.status} onChange={e => onChange(event.id, e.target.value as Status)}><option value="approved">Event Approved</option><option value="processing">Bills submitted</option><option value="received">Reimbursed</option></select>}</div>;
}
function SigPage({ data, plannedBudget, isAdmin, onEdit, onCreate, onFilter }: { data: Overview; plannedBudget: number; isAdmin: boolean; onEdit: () => void; onCreate: () => void; onFilter: (sig: Sig) => void }) {
  const allocations = data.sigs.reduce((sum, sig) => sum + sig.allocated, 0);
  return <><PageHeading eyebrow="STUDENT INTEREST GROUPS · FY 2026—27" title="SIG budgets" description="Four teams. One transparent view of allocation, event plans and actual spending." actions={<>{isAdmin && <button className="secondary-button" onClick={onEdit}><Settings2 size={15} /> Manage budgets</button>}{isAdmin && <button className="primary-button" onClick={onCreate}><Plus size={16} /> Create event</button>}</>} /><div className="sig-summary-strip"><div><small>IET TOTAL BUDGET</small><b>{money(data.totalBudget)}</b></div><span className="summary-divider" /><div><small>ALLOCATED TO SIGs</small><b>{money(allocations)}</b></div><span className="summary-divider" /><div><small>PLANNED EVENT BUDGETS</small><b>{money(plannedBudget)}</b></div><span className="summary-divider" /><div><small>UNALLOCATED</small><b className="green-text">{money(Math.max(0, data.totalBudget - allocations))}</b></div></div><div className="sig-cards">{data.sigs.map((sig, index) => { const remaining = Math.max(0, sig.allocated - sig.spent); return <article className="sig-card" key={sig.name} style={{ "--sig-color": COLORS[sig.name] } as React.CSSProperties}><div className="sig-card-head"><div className="sig-mark">{sig.name.slice(0, 1)}</div><div><span className="eyebrow">SIG 0{index + 1}</span><h2>{sig.name}</h2></div><button className="icon-btn" onClick={() => onFilter(sig.name)} aria-label={`View ${sig.name} events`}><ArrowRight size={16} /></button></div><div className="sig-card-number"><small>ALLOCATED BUDGET</small><b>{money(sig.allocated)}</b></div><div className="sig-card-progress"><div><span>Actually spent</span><b>{money(sig.spent)}</b></div><div className="progress-track"><i style={{ width: `${pct(sig.spent, sig.allocated)}%` }} /></div><div className="progress-caption"><span>{pct(sig.spent, sig.allocated).toFixed(0)}% of allocation spent</span><b>{money(remaining)} remaining</b></div></div><div className="sig-card-foot"><span><CalendarDays size={14} />{sig.events} active event{sig.events === 1 ? "" : "s"}</span><span><CircleCheck size={14} />{money(sig.received)} reimbursed</span></div><button className="sig-card-view" onClick={() => onFilter(sig.name)}>View {sig.name} events <ArrowRight size={14} /></button></article>; })}</div><div className="panel sig-ledger"><div className="panel-head"><div><div className="eyebrow">ALLOCATION LEDGER</div><h2>Budget by SIG</h2><p>Planned event budgets and actual spending by group.</p></div>{isAdmin && <button className="text-action" onClick={onEdit}><Pencil size={14} /> Edit allocation</button>}</div><div className="table-scroll"><table className="data-table"><thead><tr><th>SIG</th><th>ALLOCATED</th><th>PLANNED EVENT BUDGETS</th><th>ACTUALLY SPENT</th><th>FUNDS RECEIVED</th><th>REMAINING</th><th>EVENTS</th></tr></thead><tbody>{data.sigs.map(sig => <tr key={sig.name}><td><span className="sig-table-name"><i style={{ background: COLORS[sig.name] }} />{sig.name}</span></td><td className="amount-cell">{money(sig.allocated)}</td><td className="amount-cell">{money(sig.plannedBudget)}</td><td className="amount-cell spent-cell">{money(sig.spent)}</td><td className="amount-cell received-amount">{money(sig.received)}</td><td className="amount-cell">{money(Math.max(0, sig.allocated - sig.spent))}</td><td>{sig.events.toString().padStart(2, "0")}</td></tr>)}</tbody><tfoot><tr><td>Total</td><td>{money(allocations)}</td><td>{money(plannedBudget)}</td><td>{money(data.sigs.reduce((a, s) => a + s.spent, 0))}</td><td>{money(data.sigs.reduce((a, s) => a + s.received, 0))}</td><td>{money(Math.max(0, allocations - data.sigs.reduce((a, s) => a + s.spent, 0)))}</td><td>{data.events.length.toString().padStart(2, "0")}</td></tr></tfoot></table></div></div></>;
}
function EventsPage({ events, allCount, search, setSearch, statusFilter, setStatusFilter, sigFilter, setSigFilter, user, isAdmin, onCreate, onEdit, onStatus, onDelete, onExport, onClear }: { events: Event[]; allCount: number; search: string; setSearch: (value: string) => void; statusFilter: Status | "all"; setStatusFilter: (value: Status | "all") => void; sigFilter: Sig | "all"; setSigFilter: (value: Sig | "all") => void; user: User; isAdmin: boolean; onCreate: () => void; onEdit: (event: Event) => void; onStatus: (id: string, status: Status) => void; onDelete: (event: Event) => void; onExport: () => void; onClear: () => void }) {
  const hasFilter = Boolean(search || statusFilter !== "all" || sigFilter !== "all");
  const heading = sigFilter === "all" ? "Event ledger" : `${sigFilter} events`;
  const canEditEvent = (event: Event) => isAdmin || (user.role === "sig" && event.sig === user.sig && event.createdBy === user.username && event.approvalStatus === "pending");
  return <>
    <PageHeading eyebrow={`${sigFilter === "all" ? "ALL GROUPS" : `${sigFilter.toUpperCase()} · EVENTS`} · FY 2026—27`} title={heading} description="Plan each event budget and keep actual spending up to date." actions={<button className="primary-button" onClick={onCreate}><Plus size={16} /> Create event</button>} />
    <div className="event-count-strip"><div><span className="count-emphasis">{allCount.toString().padStart(2, "0")}</span><span>{sigFilter === "all" ? "events in this fiscal year" : `events for ${sigFilter}`}</span></div><div className="event-count-status">{(["approved", "processing", "received"] as Status[]).map(status => <span key={status}><i className={`status-dot ${status}`} />{events.filter(e => e.approvalStatus === "approved" && e.status === status).length} {STATUS_LABEL[status].toLowerCase()}</span>)}</div></div>
    <section className="panel event-list-panel">
      <div className="event-toolbar"><div className="search-box"><Search size={16} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search event, SIG or venue…" /><kbd>⌘ K</kbd></div><label className="select-filter"><Filter size={14} /><select value={sigFilter} onChange={e => setSigFilter(e.target.value as Sig | "all")}><option value="all">All SIGs</option>{(["Cipher", "Rovisp", "Torsion", "Venture"] as Sig[]).map(sig => <option key={sig}>{sig}</option>)}</select></label><label className="select-filter"><Activity size={14} /><select value={statusFilter} onChange={e => setStatusFilter(e.target.value as Status | "all")}><option value="all">All statuses</option><option value="approved">Event Approved</option><option value="processing">Bills submitted</option><option value="received">Reimbursed</option></select></label><button className="icon-btn filter-reset" title="Clear filters" onClick={onClear}><RotateCw size={15} /></button></div>
      <div className="table-scroll"><table className="data-table events-table"><thead><tr><th>EVENT</th><th>SIG</th><th>DATE & VENUE</th><th>BUDGET</th><th>SPENT</th><th>FUNDING STATUS</th><th>ADMIN REVIEW</th><th>EXPENSES</th>{user.role !== "viewer" && <th />}</tr></thead><tbody>{events.length ? events.map(event => <tr key={event.id}><td><div className="event-name-cell"><span className="event-icon" style={{ background: `${COLORS[event.sig]}16`, color: COLORS[event.sig] }}><CalendarDays size={15} /></span><span><b>{event.name}</b><small>{event.splits.length} expense items</small></span></div></td><td><span className="sig-tag"><i style={{ background: COLORS[event.sig] }} />{event.sig}</span></td><td><div className="date-venue"><b>{shortDate(event.date)}</b><small>{event.venue || "Venue not set"}</small></div></td><td className="amount-cell">{money(event.budget)}</td><td className="amount-cell spent-cell">{money(event.spent)}</td><td><StatusControl event={event} isAdmin={isAdmin} onChange={onStatus} /></td><td><span className={`approval-pill approval-${event.approvalStatus}`}>{event.approvalStatus === "approved" ? "Approved" : "Pending review"}</span></td><td>{canEditEvent(event) ? <button className="split-link" onClick={() => onEdit(event)}><FileText size={13} />Edit items</button> : <span>{event.splits.length} items</span>}</td>{user.role !== "viewer" && <td><div className="row-actions">{canEditEvent(event) && <><button className="icon-btn" title="Edit event" onClick={() => onEdit(event)}><Pencil size={14} /></button><button className="icon-btn danger-action" title="Delete event" onClick={() => onDelete(event)}><X size={14} /></button></>}</div></td>}</tr>) : <tr><td colSpan={user.role === "viewer" ? 8 : 9} className="empty-row">{hasFilter ? <>No events match those filters. <button onClick={onClear}>Clear filters</button></> : "No events have been added."}</td></tr>}</tbody></table></div>
      <div className="table-foot"><span>Showing <b>{events.length}</b> of <b>{allCount}</b> events</span><button className="table-export" onClick={onExport}><Download size={13} /> Export CSV</button></div>
    </section>
    <div className="ledger-caption"><ShieldCheck size={15} />Each expense item tracks its planned budget separately from actual spend.</div>
  </>;
}
function ApprovalsPage({ events, isAdmin, onStatus, onApproval, onEdit }: { events: Event[]; isAdmin: boolean; onStatus: (id: string, status: Status) => void; onApproval: (id: string) => void; onEdit: (event: Event) => void }) {
  const fundingEvents = events.filter(event => event.approvalStatus === "approved");
  const waiting = fundingEvents.filter(e => e.status === "processing").sort((a, b) => a.date.localeCompare(b.date));
  const approved = fundingEvents.filter(e => e.status === "approved").sort((a, b) => a.date.localeCompare(b.date));
  const received = fundingEvents.filter(e => e.status === "received").sort((a, b) => a.date.localeCompare(b.date));
  const pendingApproval = events.filter(event => event.approvalStatus === "pending").sort((a, b) => a.date.localeCompare(b.date));
  const groups = [
    { name: STATUS_LABEL.processing, status: "processing" as Status, list: waiting, note: "Bills submitted and awaiting reimbursement", icon: <Clock3 size={16} /> },
    { name: STATUS_LABEL.approved, status: "approved" as Status, list: approved, note: "Event approved; bills are pending", icon: <BadgeCheck size={16} /> },
    { name: STATUS_LABEL.received, status: "received" as Status, list: received, note: "Reimbursement acknowledged by SIG", icon: <CircleCheck size={16} /> },
  ];
  return <>
    <PageHeading eyebrow="FUNDING OPERATIONS · FY 2026—27" title="Funding pipeline" description="Review SIG event submissions and follow funding through reimbursement." actions={<span className="role-chip"><ShieldCheck size={14} />{isAdmin ? "Admin control" : "View-only access"}</span>} />
    <section className="panel approval-review-panel">
      <div className="panel-head"><div><div className="eyebrow">EVENT APPROVAL</div><h2>Awaiting admin review</h2><p>Approval is separate from the event’s funding status.</p></div><span className="pipeline-group-count">{pendingApproval.length.toString().padStart(2, "0")}</span></div>
      {pendingApproval.length === 0 ? <div className="group-empty">No event submissions are waiting for approval.</div> : <div className="approval-review-list">{pendingApproval.map(event => <article className="pipeline-event" key={event.id}><span className="sig-icon" style={{ color: COLORS[event.sig], background: `${COLORS[event.sig]}16` }}>{event.sig.slice(0, 1)}</span><div className="pipeline-event-info"><b>{event.name}</b><small>{event.sig} · {shortDate(event.date)} · submitted by {event.createdBy}</small></div><b className="pipeline-event-amount">{money(event.budget)}</b>{isAdmin ? <><button className="secondary-button" onClick={() => onEdit(event)}>Review details</button><button className="primary-button" onClick={() => onApproval(event.id)}><Check size={14} />Approve</button></> : <span className="approval-pill approval-pending">Pending review</span>}</article>)}</div>}
    </section>
    <div className="pipeline-banners">
      <div className="pipeline-banner banner-processing"><div className="pipeline-banner-icon"><Clock3 size={18} /></div><div><small>BILLS SUBMITTED</small><b>{waiting.length} event{waiting.length === 1 ? "" : "s"}</b><span>{money(waiting.reduce((a, e) => a + e.budget, 0))} in submitted event budgets</span></div></div>
      <div className="pipeline-banner banner-approved"><div className="pipeline-banner-icon"><BadgeCheck size={18} /></div><div><small>EVENT APPROVED</small><b>{approved.length} event{approved.length === 1 ? "" : "s"}</b><span>{money(approved.reduce((a, e) => a + e.budget, 0))} approved event budgets</span></div></div>
      <div className="pipeline-banner banner-received"><div className="pipeline-banner-icon"><CircleCheck size={18} /></div><div><small>REIMBURSED</small><b>{received.length} event{received.length === 1 ? "" : "s"}</b><span>{money(received.reduce((a, e) => a + e.budget, 0))} in reimbursed event budgets</span></div></div>
    </div>
    <div className="pipeline-groups">{groups.map(group => <section className="panel pipeline-group" key={group.status}><div className="pipeline-group-head"><div className={`pipeline-group-mark ${group.status}`}>{group.icon}</div><div><h2>{group.name}</h2><p>{group.note}</p></div><span className="pipeline-group-count">{group.list.length.toString().padStart(2, "0")}</span></div>{group.list.length === 0 ? <div className="group-empty">No events currently in this step.</div> : <div className="pipeline-event-list">{group.list.map(event => <article className="pipeline-event" key={event.id}><span className="sig-icon" style={{ color: COLORS[event.sig], background: `${COLORS[event.sig]}16` }}>{event.sig.slice(0, 1)}</span><div className="pipeline-event-info"><b>{event.name}</b><small>{event.sig} <i>·</i> {shortDate(event.date)}</small></div><b className="pipeline-event-amount">{money(event.budget)}</b><select className="pipeline-status-select" aria-label={`Update ${event.name} funding status`} value={event.status} onChange={e => onStatus(event.id, e.target.value as Status)}><option value="approved">Event Approved</option><option value="processing">Bills submitted</option><option value="received">Reimbursed</option></select><button className="icon-btn" title="Edit event budget and expenses" onClick={() => onEdit(event)}><ArrowRight size={15} /></button></article>)}</div>}</section>)}</div>
  </>;
}

type EventInput = { id?: string; name: string; sig: Sig; date: string; venue: string; budget: number; splits: Split[] };
type SplitDraft = { id: string; category: string; amount: string; spent: string };
const newSplitId = () => `${Date.now()}-${Math.random()}`;
function EventModal({ event, defaultSig, isSigUser, sigs, busy, onClose, onSave }: { event?: Event; defaultSig: Sig; isSigUser: boolean; sigs: SigBudget[]; busy: boolean; onClose: () => void; onSave: (input: EventInput) => Promise<void> }) {
  const [name, setName] = useState(event?.name || "");
  const [sig, setSig] = useState<Sig>(event?.sig || defaultSig);
  const [date, setDate] = useState(event?.date || "");
  const [venue, setVenue] = useState(event?.venue || "");
  const [budget, setBudget] = useState(event?.budget ? String(event.budget) : "");
  const [splits, setSplits] = useState<SplitDraft[]>(event?.splits?.length
    ? event.splits.map((split, index) => ({ id: `existing-${index}`, category: split.category, amount: String(split.amount), spent: String(split.spent) }))
    : ["Venue", "Equipment", "Travel", "Marketing"].map((category, index) => ({ id: `initial-${index}`, category, amount: "0", spent: "0" })));
  const [error, setError] = useState("");
  const selectedSig = sigs.find(item => item.name === sig)!;
  const otherSpend = selectedSig.spent - (event?.sig === sig ? event.spent : 0);
  const available = Math.max(0, selectedSig.allocated - otherSpend);
  const budgetAmount = Number(budget) || 0;
  const splitTotal = splits.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  const spentTotal = splits.reduce((sum, item) => sum + (Number(item.spent) || 0), 0);
  const splitDelta = budgetAmount - splitTotal;
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError("");
    if (!Number.isSafeInteger(budgetAmount) || budgetAmount <= 0) { setError("Enter a positive whole-number event budget."); return; }
    if (splits.some(split => !split.category.trim() || !Number.isSafeInteger(Number(split.amount) || 0) || !Number.isSafeInteger(Number(split.spent) || 0))) { setError("Each expense needs a name and whole-number budget and spend amounts."); return; }
    if (splitTotal !== budgetAmount) { setError(`Budget split total is ${money(splitTotal)}. It needs to match ${money(budgetAmount)} exactly.`); return; }
    if (spentTotal > available) { setError(`This SIG has ${money(available)} available for actual spending.`); return; }
    try { await onSave({ id: event?.id, name, sig, date, venue, budget: budgetAmount, splits: splits.map(({ category, amount, spent }) => ({ category: category.trim(), amount: Number(amount) || 0, spent: Number(spent) || 0 })) }); }
    catch (saveError) { setError(saveError instanceof Error ? saveError.message : "This event could not be saved."); }
  }
  return <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <form className="modal-card event-modal" onSubmit={submit}>
      <div className="modal-header"><div><div className="eyebrow">{event ? "EDIT LEDGER ENTRY" : "NEW LEDGER ENTRY"}</div><h2>{event ? "Event details" : "Create an event"}</h2></div><button className="icon-btn" type="button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
      <p className="modal-description">Set the event budget, then add expense lines with planned and actual amounts.</p>
      <div className="form-grid">
        <label className="field-full">Event name<input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. CipherCon '27" required maxLength={180} /></label>
        <label>Student interest group<select value={sig} disabled={isSigUser} onChange={e => setSig(e.target.value as Sig)}>{(["Cipher", "Rovisp", "Torsion", "Venture"] as Sig[]).map(item => <option key={item}>{item}</option>)}</select></label>
        <label>Event date<input type="date" value={date} onChange={e => setDate(e.target.value)} required /></label>
        <label className="field-full">Venue<input value={venue} onChange={e => setVenue(e.target.value)} placeholder="Event location" maxLength={180} /></label>
        <label className="field-full budget-input-label">Event budget <span>Available for actual spend in {sig}: <b>{money(available)}</b></span><span className="currency-input"><span>₹</span><input type="number" min="1" step="1" value={budget} onChange={e => setBudget(e.target.value)} placeholder="0" required /></span></label>
      </div>
      <div className="split-editor">
        <div className="split-editor-head"><div><div className="eyebrow">EXPENSE BREAKDOWN</div><b>Plan vs. actual</b></div><span className={`split-total ${splitDelta === 0 ? "balanced" : ""}`}><span>Budget</span>{money(splitTotal)}</span></div>
        <div className="split-column-head"><span>Expense item</span><span>Budget</span><span>Actually spent</span><span /></div>
        <div className="split-rows">{splits.map((split, index) => <div className="split-edit-row" key={split.id}>
          <span className="split-category-icon">{index === 0 ? <Building2 size={14} /> : index === 1 ? <Settings2 size={14} /> : index === 2 ? <ArrowRight size={14} /> : <Sparkles size={14} />}</span>
          <input aria-label={`Expense item ${index + 1}`} value={split.category} onChange={e => setSplits(current => current.map(item => item.id === split.id ? { ...item, category: e.target.value } : item))} required maxLength={80} placeholder="e.g. Venue" />
          <label className="split-money-input"><span>Budget ₹</span><input aria-label={`${split.category || "Expense"} budget`} type="number" min="0" step="1" value={split.amount} onChange={e => setSplits(current => current.map(item => item.id === split.id ? { ...item, amount: e.target.value } : item))} /></label>
          <label className="split-money-input"><span>{isSigUser ? "Spent (admin)" : "Spent ₹"}</span><input aria-label={`${split.category || "Expense"} actually spent`} type="number" min="0" step="1" value={split.spent} disabled={isSigUser} onChange={e => setSplits(current => current.map(item => item.id === split.id ? { ...item, spent: e.target.value } : item))} /></label>
          <button type="button" className="icon-btn split-remove" onClick={() => setSplits(current => current.filter(item => item.id !== split.id))} disabled={splits.length <= 1} aria-label={`Remove ${split.category || "expense"} line`} title="Remove expense line"><X size={15} /></button>
        </div>)}</div>
        <div className="split-editor-actions"><button type="button" className="text-action" onClick={() => setSplits(current => current.length < 12 ? [...current, { id: newSplitId(), category: "", amount: "", spent: "" }] : current)} disabled={splits.length >= 12}><Plus size={14} /> Add expense item</button><span>Actually spent <b>{money(spentTotal)}</b></span></div>
        <div className={`split-balance ${splitDelta === 0 ? "balanced" : "unbalanced"}`}>{splitDelta === 0 ? <><Check size={14} /> Balanced · item budgets equal the event budget</> : <><Activity size={14} /> {splitDelta > 0 ? `${money(splitDelta)} still to assign` : `${money(Math.abs(splitDelta))} over event budget`}</>}</div>
      </div>
      {error && <div className="modal-error">{error}</div>}
      <div className="modal-actions"><button className="secondary-button" type="button" onClick={onClose}>Cancel</button><button className="primary-button" type="submit" disabled={busy}>{busy ? <LoaderCircle size={15} className="spin" /> : <Check size={15} />}{event ? "Save event" : "Add event to ledger"}</button></div>
    </form>
  </div>;
}
function BudgetModal({ data, busy, onClose, onSave }: { data: Overview; busy: boolean; onClose: () => void; onSave: (totalBudget: number, sigs: SigBudget[]) => Promise<void> }) {
  const [total, setTotal] = useState(data.totalBudget);
  const [sigs, setSigs] = useState(data.sigs.map(item => ({ ...item })));
  const [error, setError] = useState("");
  const sum = sigs.reduce((a, sig) => a + Number(sig.allocated || 0), 0);
  const actualSpent = sigs.reduce((a, sig) => a + sig.spent, 0);
  async function submit(event: React.FormEvent) { event.preventDefault(); setError(""); if (sum > total) { setError("SIG allocations cannot exceed the IET NITK total budget."); return; } for (const sig of sigs) if (sig.allocated < sig.spent) { setError(`${sig.name} allocation cannot be below its actual spending.`); return; } try { await onSave(total, sigs); } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "Budget could not be saved."); } }
  return <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}><form className="modal-card budget-modal" onSubmit={submit}><div className="modal-header"><div><div className="eyebrow">BUDGET ADMINISTRATION · FY 2026—27</div><h2>Manage allocations</h2></div><button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button></div><p className="modal-description">Set the institution-wide total and allocate it across the four SIGs.</p><label className="total-budget-field"><span><Landmark size={15} /> IET NITK total budget</span><span className="currency-input"><b>₹</b><input type="number" min={1} step={1} value={total || ""} onChange={e => setTotal(Math.max(0, Number(e.target.value)))} required /></span></label><div className="budget-modal-list">{sigs.map((sig, index) => <label className="budget-sig-row" key={sig.name}><span className="sig-icon" style={{ color: COLORS[sig.name], background: `${COLORS[sig.name]}16` }}>{sig.name[0]}</span><span className="budget-sig-name"><b>{sig.name}</b><small>{money(sig.spent)} spent · {money(sig.plannedBudget)} planned</small></span><span className="currency-input"><b>₹</b><input type="number" min={sig.spent} step={1} value={sig.allocated} onChange={e => setSigs(current => current.map((item, at) => at === index ? { ...item, allocated: Math.max(0, Number(e.target.value)) } : item))} /></span></label>)}</div><div className={`budget-total-line ${sum > total ? "over-budget" : ""}`}><span>Allocated <b>{money(sum)}</b></span><span>{money(Math.max(0, total - sum))} unallocated</span></div><div className="budget-modal-note"><ShieldCheck size={15} />Actual SIG spending of {money(actualSpent)} cannot be underfunded.</div>{error && <div className="modal-error">{error}</div>}<div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button type="submit" className="primary-button" disabled={busy || sum > total}>{busy ? <LoaderCircle size={15} className="spin" /> : <Check size={15} />}Save budget</button></div></form></div>;
}


