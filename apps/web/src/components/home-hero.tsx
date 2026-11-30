import Link from "next/link";
import { Photo } from "@/components/photo";

const POINTS = ["Paiement Mobile Money ou carte", "Retrait au magasin ou livraison", "Parcelles et maisons proposées par OBP"];

/** Grande bannière d'accueil : la promesse d'OBP Market (prix accessibles), sans rien dire de la façon dont les prix sont fixés. */
export function HomeHero() {
  return (
    <section className="relative mt-5 overflow-hidden rounded-3xl bg-[#062a17] sm:mt-6">
      <div className="absolute inset-0">
        <Photo src="/promos/hero-3.jpg" alt="" sizes="(max-width: 1152px) 100vw, 1152px" priority className="object-cover object-[70%_center]" />
      </div>
      {/* Voile vert sombre à gauche : le texte reste lisible quelle que soit la photo. */}
      <div className="absolute inset-0 bg-gradient-to-r from-[#062a17] via-[#062a17]/65 via-45% to-transparent max-sm:bg-gradient-to-t max-sm:from-[#062a17] max-sm:via-[#062a17]/80 max-sm:to-[#062a17]/20" />

      <div className="relative flex min-h-[360px] flex-col justify-end gap-5 px-5 py-8 sm:min-h-[420px] sm:justify-center sm:px-10 sm:py-12 lg:px-14">
        <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#8fe0b0]">OBP Market · Bénin</p>
        <h1 className="max-w-xl text-balance font-display text-[32px] font-extrabold leading-[1.08] text-white sm:text-[46px]">
          Le quotidien et l&apos;immobilier, à prix accessibles.
        </h1>
        <p className="max-w-md text-[15px] leading-relaxed text-white/85">
          Produits vivriers, agricoles et électroménagers, parcelles et maisons : choisissez en ligne, payez en toute sécurité.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link href="/boutique" className="rounded-xl bg-white px-5 py-3 text-sm font-bold text-[#062a17] transition-transform hover:-translate-y-0.5">
            Voir la boutique
          </Link>
          <Link href="/immobilier" className="rounded-xl border border-white/60 px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-white/10">
            Parcelles et maisons
          </Link>
        </div>
        <ul className="flex flex-wrap gap-x-5 gap-y-2 pt-1 text-xs font-semibold text-white/80">
          {POINTS.map((p) => (
            <li key={p} className="flex items-center gap-1.5">
              <svg viewBox="0 0 24 24" className="size-4 flex-none text-[#8fe0b0]" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
              {p}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
