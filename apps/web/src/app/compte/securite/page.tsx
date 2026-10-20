"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth-provider";
import { PageHero } from "@/components/page-hero";
import { PasswordInput } from "@/components/password-input";
import { changeMyPassword, getAuthOptions, requestOtp, verifyMyPhone, type AuthOptions } from "@/lib/api";
import { SITE } from "@/lib/site";

const input = "w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-sm outline-none focus:border-brand";
const primary = "w-fit rounded-xl bg-brand px-5 py-2.5 text-sm font-bold text-on-brand disabled:opacity-60";

type Message = { kind: "ok" | "error"; text: string } | null;
const Notice = ({ m }: { m: Message }) =>
  m && <p className={`rounded-xl border px-3 py-2 text-sm ${m.kind === "ok" ? "border-up/30 bg-up/10 text-up" : "border-down/30 bg-down/10 text-down"}`}>{m.text}</p>;

/** Sécurité du compte : mot de passe et vérification du numéro (nécessaire avant un retrait d'argent). */
export default function SecurityPage() {
  const router = useRouter();
  const { user, token, ready, setSession } = useAuth();
  const [options, setOptions] = useState<AuthOptions | null>(null);

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [pwMsg, setPwMsg] = useState<Message>(null);
  const [pwBusy, setPwBusy] = useState(false);

  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState("");
  const [phoneMsg, setPhoneMsg] = useState<Message>(null);
  const [phoneBusy, setPhoneBusy] = useState(false);

  useEffect(() => {
    if (ready && !user) router.replace("/connexion?next=/compte/securite");
  }, [ready, user, router]);
  useEffect(() => {
    getAuthOptions().then(setOptions);
  }, []);

  if (!user || !token) return <main className="flex flex-1 items-center justify-center text-sm text-ink-2">Chargement…</main>;

  const verified = !!user.phoneVerifiedAt;
  const mismatch = again !== "" && next !== again;

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwBusy(true);
    setPwMsg(null);
    try {
      await changeMyPassword(token!, current, next);
      setPwMsg({ kind: "ok", text: "Mot de passe modifié." });
      setCurrent("");
      setNext("");
      setAgain("");
    } catch (err) {
      setPwMsg({ kind: "error", text: err instanceof Error ? err.message : "Échec de la modification." });
    } finally {
      setPwBusy(false);
    }
  }

  async function sendCode() {
    setPhoneBusy(true);
    setPhoneMsg(null);
    try {
      await requestOtp(user!.phone.replace(/[\s.-]/g, ""));
      setCodeSent(true);
      setPhoneMsg({ kind: "ok", text: `Code envoyé au ${user!.phone}.` });
    } catch (err) {
      setPhoneMsg({ kind: "error", text: err instanceof Error ? err.message : "Échec de l'envoi du code." });
    } finally {
      setPhoneBusy(false);
    }
  }

  async function confirmCode() {
    setPhoneBusy(true);
    setPhoneMsg(null);
    try {
      const res = await verifyMyPhone(token!, code);
      setSession(token!, res.user);
      setPhoneMsg({ kind: "ok", text: "Numéro vérifié : vous pouvez demander des retraits." });
      setCodeSent(false);
      setCode("");
    } catch (err) {
      setPhoneMsg({ kind: "error", text: err instanceof Error ? err.message : "Code invalide." });
    } finally {
      setPhoneBusy(false);
    }
  }

  return (
    <>
      <PageHero title="Sécurité du compte" crumb="Sécurité" subtitle="Votre mot de passe et la vérification de votre numéro." />
      <main className="mx-auto grid w-full max-w-xl flex-1 gap-6 px-4 py-8 sm:px-6">
        <section className="grid gap-3 rounded-2xl border border-line bg-surface p-5">
          <h2 className="font-display text-lg font-bold">Mon numéro de téléphone</h2>
          <p className="font-mono text-sm">{user.phone}</p>
          {verified ? (
            <p className="rounded-xl bg-up/10 px-3 py-2 text-sm font-semibold text-up">Numéro vérifié ✓</p>
          ) : (
            <>
              <p className="rounded-xl bg-accent-soft px-3 py-2 text-sm">
                Numéro <strong>non vérifié</strong>. C&apos;est sans effet pour acheter, mais indispensable pour <strong>retirer de l&apos;argent</strong>.
              </p>
              {options?.realCodes ? (
                codeSent ? (
                  <div className="grid gap-2">
                    <label htmlFor="verify-code" className="text-xs font-semibold text-ink-2">
                      Code à 6 chiffres
                    </label>
                    <input
                      id="verify-code"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                      className={`${input} max-w-48 text-center font-mono text-xl tracking-[0.3em]`}
                    />
                    <button type="button" disabled={phoneBusy || code.length !== 6} onClick={confirmCode} className={primary}>
                      {phoneBusy ? "Vérification…" : "Vérifier mon numéro"}
                    </button>
                  </div>
                ) : (
                  <button type="button" disabled={phoneBusy} onClick={sendCode} className={primary}>
                    {phoneBusy ? "Envoi…" : "Recevoir un code"}
                  </button>
                )
              ) : (
                <p className="text-sm text-ink-2">
                  La vérification par code arrive bientôt. En attendant, <strong>contactez OBP Market</strong> : après un appel, un administrateur vérifie votre numéro.{" "}
                  <a href={`https://wa.me/${SITE.whatsapp}`} target="_blank" rel="noopener noreferrer" className="font-bold text-brand underline">
                    Écrire sur WhatsApp
                  </a>
                </p>
              )}
            </>
          )}
          <Notice m={phoneMsg} />
        </section>

        <form onSubmit={changePassword} className="grid gap-3 rounded-2xl border border-line bg-surface p-5">
          <h2 className="font-display text-lg font-bold">Changer mon mot de passe</h2>
          <div className="grid gap-1 text-xs font-semibold text-ink-2">
            <label htmlFor="pw-current">Mot de passe actuel</label>
            <PasswordInput id="pw-current" autoComplete="current-password" className={input} value={current} onChange={(e) => setCurrent(e.target.value)} />
          </div>
          <div className="grid gap-1 text-xs font-semibold text-ink-2">
            <label htmlFor="pw-new">Nouveau mot de passe (8 caractères minimum)</label>
            <PasswordInput id="pw-new" autoComplete="new-password" className={input} value={next} onChange={(e) => setNext(e.target.value)} />
          </div>
          <div className="grid gap-1 text-xs font-semibold text-ink-2">
            <label htmlFor="pw-again">Confirmer le nouveau mot de passe</label>
            <PasswordInput id="pw-again" autoComplete="new-password" className={input} value={again} onChange={(e) => setAgain(e.target.value)} />
          </div>
          {mismatch && <Notice m={{ kind: "error", text: "Les deux mots de passe ne correspondent pas." }} />}
          <Notice m={pwMsg} />
          <button type="submit" disabled={pwBusy || !current || next.length < 8 || next !== again} className={primary}>
            {pwBusy ? "Enregistrement…" : "Modifier le mot de passe"}
          </button>
          <p className="text-xs text-ink-2">
            Vous n&apos;avez pas de mot de passe (compte créé avec un code) ? Utilisez{" "}
            <Link href="/connexion" className="font-bold text-brand underline">
              « Mot de passe oublié »
            </Link>{" "}
            sur la page de connexion.
          </p>
        </form>
      </main>
    </>
  );
}
