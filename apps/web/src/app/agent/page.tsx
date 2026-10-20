"use client";

import { useState } from "react";
import { useAuth } from "@/components/auth-provider";
import { Logo } from "@/components/logo";
import { PageLoading } from "@/components/page-state";
import { PasswordInput } from "@/components/password-input";
import { cleanPhone, passwordLogin } from "@/lib/api";
import { FieldApp } from "./field-app";

const FIELD_ROLES = ["AGENT", "GESTIONNAIRE_PRIX", "ADMIN"];
const field = "w-full rounded-xl border border-line bg-surface px-3 py-3 text-lg outline-none focus:border-brand";

/** Connexion de l'agent de terrain : numéro de téléphone et mot de passe (donné par l'équipe OBP à la création du compte). */
function AgentLogin() {
  const { setSession } = useAuth();
  const [phone, setPhone] = useState("+229");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function login() {
    setBusy(true);
    setError(null);
    try {
      const { accessToken, user } = await passwordLogin(phone, password);
      setSession(accessToken, user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Connexion impossible.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-5 px-4 py-12">
      <div>
        <Logo markClassName="size-11" textClassName="text-xl" />
        <h1 className="mt-5 font-display text-2xl font-extrabold">Relevé de prix</h1>
        <p className="mt-1 text-sm text-ink-2">Espace des agents de terrain. Connectez-vous avec votre numéro et votre mot de passe.</p>
      </div>
      {error && <p className="rounded-xl border border-down/30 bg-down/10 px-3 py-2 text-sm text-down">{error}</p>}
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (cleanPhone(phone).length >= 8 && password) login();
        }}
      >
        <div className="grid gap-1.5">
          <label htmlFor="agent-phone" className="text-xs font-semibold text-ink-2">
            Numéro de téléphone
          </label>
          <input id="agent-phone" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={field} />
        </div>
        <div className="grid gap-1.5">
          <label htmlFor="agent-password" className="text-xs font-semibold text-ink-2">
            Mot de passe
          </label>
          <PasswordInput id="agent-password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={field} />
        </div>
        <button type="submit" disabled={busy || cleanPhone(phone).length < 8 || !password} className="rounded-xl bg-brand py-3.5 font-bold text-on-brand disabled:opacity-60">
          {busy ? "Connexion…" : "Se connecter"}
        </button>
        <p className="text-center text-xs text-ink-2">Mot de passe oublié ? Demandez-en un nouveau à l&apos;équipe OBP Market.</p>
      </form>
    </main>
  );
}

export default function AgentPage() {
  const { user, token, ready, logout } = useAuth();

  if (!ready) return <PageLoading />;
  if (!token || !user) return <AgentLogin />;

  if (!FIELD_ROLES.includes(user.role)) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-20 text-center">
        <p className="max-w-sm text-sm text-ink-2">Ce compte n&apos;est pas un compte d&apos;agent de terrain.</p>
        <button type="button" onClick={logout} className="rounded-xl border border-line px-5 py-2.5 text-sm font-bold">
          Changer de compte
        </button>
      </main>
    );
  }

  return <FieldApp token={token} agent={user} onLogout={logout} />;
}
