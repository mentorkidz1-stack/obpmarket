"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  cleanPhone,
  getAuthOptions,
  passwordLogin,
  registerClient,
  requestOtp,
  resetPasswordWithCode,
  verifyOtp,
  type AuthOptions,
  type OtpChannel,
} from "@/lib/api";
import { SITE } from "@/lib/site";
import { useAuth } from "@/components/auth-provider";
import { Photo } from "@/components/photo";
import { Logo } from "@/components/logo";
import { PasswordInput } from "@/components/password-input";

type Mode = "login" | "register" | "forgot" | "code";

const input = "rounded-xl border border-line bg-surface px-3 py-2.5 text-lg outline-none focus:border-brand";
const primary = "rounded-xl bg-brand py-3 font-semibold text-on-brand disabled:opacity-60";
const link = "text-xs font-semibold text-brand underline";

export default function LoginPage() {
  const router = useRouter();
  const { setSession } = useAuth();
  const [mode, setMode] = useState<Mode>("login");
  const [options, setOptions] = useState<AuthOptions>({ passwordLogin: true, codeLogin: false, realCodes: false });
  const [phone, setPhone] = useState("+229");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [sentBy, setSentBy] = useState<OtpChannel | null>(null);
  const [otherChannel, setOtherChannel] = useState<OtpChannel | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getAuthOptions().then((o) => alive && setOptions(o));
    return () => {
      alive = false;
    };
  }, []);

  function go(next: Mode) {
    setMode(next);
    setError(null);
    setPassword("");
    setCode("");
    setCodeSent(false);
  }

  /** Retour à la page d'où l'on vient (ex. « Devenir vendeur »), limité aux adresses internes du site. */
  function leave() {
    const next = new URLSearchParams(window.location.search).get("next");
    router.push(next && next.startsWith("/") && !next.startsWith("//") ? next : "/");
  }

  async function run(action: () => Promise<{ accessToken: string; user: Parameters<typeof setSession>[1] }>, fallback: string) {
    setBusy(true);
    setError(null);
    try {
      const { accessToken, user } = await action();
      setSession(accessToken, user);
      leave();
    } catch (err) {
      setError(err instanceof Error ? err.message : fallback);
    } finally {
      setBusy(false);
    }
  }

  async function sendCode(channel?: OtpChannel) {
    setBusy(true);
    setError(null);
    try {
      const res = await requestOtp(cleanPhone(phone), channel);
      if (res.devCode) setCode(res.devCode);
      setSentBy(res.channel ?? null);
      setOtherChannel(res.availableChannels?.find((c) => c !== res.channel) ?? null);
      setCodeSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Échec de l'envoi du code.");
    } finally {
      setBusy(false);
    }
  }

  const phoneOk = cleanPhone(phone).length >= 8;
  const heading = { login: "Se connecter", register: "Créer mon compte", forgot: "Mot de passe oublié", code: "Connexion par code" }[mode];
  const subtitle = {
    login: "Avec votre numéro de téléphone et votre mot de passe.",
    register: "Quelques secondes : votre nom, votre numéro et un mot de passe.",
    forgot: codeSent ? `Code envoyé au ${phone}. Choisissez un nouveau mot de passe.` : "Nous vous envoyons un code pour en choisir un nouveau.",
    code: codeSent
      ? sentBy === "whatsapp"
        ? `Code envoyé par WhatsApp au ${phone}.`
        : sentBy === "sms"
          ? `Code envoyé par SMS au ${phone}.`
          : `Code envoyé au ${phone}.`
      : "Avec un code reçu sur votre téléphone.",
  }[mode];

  const phoneField = (
    <div className="grid gap-1.5">
      <label htmlFor="phone" className="text-xs font-semibold text-ink-2">
        Numéro de téléphone
      </label>
      <input id="phone" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={input} />
    </div>
  );

  const passwordField = (id: string, label: string, autoComplete: string, hint?: string) => (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-xs font-semibold text-ink-2">
        {label}
      </label>
      <PasswordInput id={id} autoComplete={autoComplete} value={password} onChange={(e) => setPassword(e.target.value)} className={input} />
      {hint && <p className="text-[11px] text-ink-2">{hint}</p>}
    </div>
  );

  const codeField = (
    <div className="grid gap-1.5">
      <label htmlFor="code" className="text-xs font-semibold text-ink-2">
        Code à 6 chiffres
      </label>
      <input
        id="code"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
        className="rounded-xl border border-line bg-surface px-3 py-2.5 text-center font-mono text-2xl tracking-[0.3em] outline-none focus:border-brand"
      />
    </div>
  );

  return (
    <main className="mx-auto grid w-full max-w-4xl flex-1 items-center px-4 py-10 sm:px-6 sm:py-14">
      <div className="grid overflow-hidden rounded-3xl border border-line bg-surface md:grid-cols-2">
        <div className="relative hidden min-h-[460px] md:block">
          <Photo src="/promos/hero-2.jpg" alt="" sizes="440px" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0b0d20]/90 via-[#0b0d20]/30 to-transparent" />
          <div className="relative flex h-full flex-col justify-end p-8 text-white">
            <p className="font-display text-2xl font-extrabold leading-tight">Des prix accessibles, pour tous.</p>
            <p className="mt-2 text-sm text-white/85">Achetez, retirez ou faites-vous livrer, en toute confiance.</p>
          </div>
        </div>

        <div className="flex flex-col justify-center gap-5 p-6 sm:p-10">
          <div>
            <Logo markClassName="size-11" textClassName="text-xl" />
            <h1 className="mt-4 font-display text-3xl font-extrabold">{heading}</h1>
            <p className="text-sm text-ink-2">{subtitle}</p>
          </div>

          {error && <p className="rounded-xl border border-down/30 bg-down/10 px-3 py-2 text-sm text-down">{error}</p>}

          {mode === "login" && (
            <form
              className="grid gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (phoneOk && password) run(() => passwordLogin(phone, password), "Connexion impossible.");
              }}
            >
              {phoneField}
              {passwordField("password", "Mot de passe", "current-password")}
              <button type="submit" disabled={busy || !phoneOk || !password} className={primary}>
                {busy ? "Connexion…" : "Se connecter"}
              </button>
              <div className="flex flex-wrap justify-between gap-2">
                <button type="button" onClick={() => go("forgot")} className={link}>
                  Mot de passe oublié ?
                </button>
                {options.codeLogin && (
                  <button type="button" onClick={() => go("code")} className={link}>
                    Me connecter avec un code
                  </button>
                )}
              </div>
              <p className="border-t border-line pt-4 text-center text-sm text-ink-2">
                Pas encore de compte ?{" "}
                <button type="button" onClick={() => go("register")} className="font-bold text-brand underline">
                  Créer mon compte
                </button>
              </p>
            </form>
          )}

          {mode === "register" && (
            <form
              className="grid gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (phoneOk && name.trim().length >= 2 && password) run(() => registerClient(phone, name, password), "Création du compte impossible.");
              }}
            >
              <div className="grid gap-1.5">
                <label htmlFor="name" className="text-xs font-semibold text-ink-2">
                  Nom complet
                </label>
                <input id="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className={input} />
              </div>
              {phoneField}
              {passwordField("new-password", "Mot de passe", "new-password", "8 caractères au moins. Évitez les suites comme 12345678.")}
              <button type="submit" disabled={busy || !phoneOk || name.trim().length < 2 || password.length < 8} className={primary}>
                {busy ? "Création…" : "Créer mon compte"}
              </button>
              <p className="text-center text-sm text-ink-2">
                Déjà un compte ?{" "}
                <button type="button" onClick={() => go("login")} className="font-bold text-brand underline">
                  Se connecter
                </button>
              </p>
            </form>
          )}

          {mode === "forgot" &&
            (options.codeLogin ? (
              codeSent ? (
                <form
                  className="grid gap-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (code.length === 6 && password) run(() => resetPasswordWithCode(phone, code, password), "Réinitialisation impossible.");
                  }}
                >
                  {codeField}
                  {passwordField("reset-password", "Nouveau mot de passe", "new-password", "8 caractères au moins.")}
                  <button type="submit" disabled={busy || code.length !== 6 || password.length < 8} className={primary}>
                    {busy ? "Enregistrement…" : "Enregistrer et me connecter"}
                  </button>
                  {otherChannel && (
                    <button type="button" disabled={busy} onClick={() => sendCode(otherChannel)} className={link}>
                      {otherChannel === "whatsapp" ? "Recevoir le code par WhatsApp" : "Recevoir le code par SMS"}
                    </button>
                  )}
                </form>
              ) : (
                <div className="grid gap-4">
                  {phoneField}
                  <button type="button" disabled={busy || !phoneOk} onClick={() => sendCode()} className={primary}>
                    {busy ? "Envoi…" : "Recevoir le code"}
                  </button>
                </div>
              )
            ) : (
              <div className="grid gap-3 rounded-2xl border border-line bg-bg p-4 text-sm leading-relaxed">
                <p>Pour réinitialiser votre mot de passe, contactez OBP Market : nous vous en donnons un provisoire que vous changerez dans « Mon compte ».</p>
                <a href={`https://wa.me/${SITE.whatsapp}`} target="_blank" rel="noopener noreferrer" className="font-bold text-brand underline">
                  Écrire sur WhatsApp
                </a>
                {SITE.phone && <p className="text-ink-2">ou appeler le {SITE.phone}</p>}
              </div>
            ))}

          {mode === "code" && (
            <div className="grid gap-4">
              {!codeSent ? (
                <>
                  {phoneField}
                  <button type="button" disabled={busy || !phoneOk} onClick={() => sendCode()} className={primary}>
                    {busy ? "Envoi…" : "Recevoir le code"}
                  </button>
                </>
              ) : (
                <>
                  {code && options.codeLogin && !options.realCodes && (
                    <p className="rounded-xl border border-accent/40 bg-accent-soft px-3 py-2 text-xs leading-relaxed">Votre code de connexion est affiché et pré-rempli ci-dessous.</p>
                  )}
                  {codeField}
                  <button
                    type="button"
                    disabled={busy || code.length !== 6}
                    onClick={() => run(() => verifyOtp(cleanPhone(phone), code), "Code invalide.")}
                    className={primary}
                  >
                    {busy ? "Vérification…" : "Valider"}
                  </button>
                  {otherChannel && (
                    <button type="button" disabled={busy} onClick={() => sendCode(otherChannel)} className={link}>
                      {otherChannel === "whatsapp" ? "Recevoir le code par WhatsApp" : "Recevoir le code par SMS"}
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          {mode !== "login" && mode !== "register" && (
            <button type="button" onClick={() => go("login")} className="text-xs text-ink-2 underline">
              Retour à la connexion
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
