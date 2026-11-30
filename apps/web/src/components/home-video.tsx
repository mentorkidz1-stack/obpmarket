"use client";

import { useState } from "react";

const VIDEO_ID = "CI2o-sLTXAs";
const TITLE = "Descente à Kétou sur l’un des sites agricoles de One Build Plus (OBP)";

/**
 * Reportage de Benin Eden TV sur un site agricole d'OBP : la preuve sur le terrain que l'entreprise existe et produit.
 * Le lecteur YouTube n'est chargé qu'au clic (vignette d'abord) : la page reste rapide et YouTube ne dépose
 * rien chez le visiteur tant qu'il ne lance pas la vidéo (domaine youtube-nocookie).
 */
export function HomeVideo() {
  const [playing, setPlaying] = useState(false);

  return (
    <section className="mt-12 grid items-center gap-6 overflow-hidden rounded-3xl bg-[#062a17] p-5 text-white sm:p-8 lg:grid-cols-[1fr_1.35fr] lg:gap-10">
      <div className="grid gap-3">
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#8fe0b0]">OBP sur le terrain</p>
        <h2 className="text-balance font-display text-2xl font-extrabold leading-tight sm:text-3xl">Nos sites agricoles, vus par la presse</h2>
        <p className="text-sm leading-relaxed text-white/80">
          Benin Eden TV s&apos;est rendue à Kétou, sur l&apos;un des sites agricoles de One Build Plus, la société derrière OBP Market.
        </p>
        <p className="text-xs font-semibold text-white/60">Reportage · Benin Eden TV</p>
      </div>

      <div className="relative aspect-video w-full overflow-hidden rounded-2xl bg-black">
        {playing ? (
          <iframe
            className="absolute inset-0 size-full"
            src={`https://www.youtube-nocookie.com/embed/${VIDEO_ID}?autoplay=1&rel=0`}
            title={TITLE}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
        ) : (
          <button type="button" onClick={() => setPlaying(true)} className="group absolute inset-0 size-full" aria-label={`Lire la vidéo : ${TITLE}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`https://i.ytimg.com/vi/${VIDEO_ID}/hqdefault.jpg`} alt="" loading="lazy" className="size-full object-cover opacity-90 transition-opacity group-hover:opacity-100" />
            <span className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent" />
            <span className="absolute left-1/2 top-1/2 grid size-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-[#062a17] shadow-xl transition-transform group-hover:scale-110 sm:size-20">
              <svg viewBox="0 0 24 24" className="ml-1 size-7 sm:size-8" fill="currentColor" aria-hidden>
                <path d="M8 5.5v13l11-6.5z" />
              </svg>
            </span>
            <span className="absolute bottom-3 left-3 right-3 hidden text-left text-sm font-bold text-white drop-shadow sm:block">{TITLE}</span>
          </button>
        )}
      </div>
    </section>
  );
}
