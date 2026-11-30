import Link from "next/link";
import type { Property } from "@/lib/api";
import { PropertyCard } from "@/components/property-card";

/** Biens immobiliers mis en avant sur l'accueil : les biens « à la une » d'abord, puis les plus récents encore disponibles. */
export function HomeProperties({ properties }: { properties: Property[] }) {
  const available = properties.filter((p) => p.status === "DISPONIBLE");
  const pool = available.length > 0 ? available : properties;
  const picks = [...pool]
    .sort((a, b) => Number(b.featured) - Number(a.featured) || b.createdAt.localeCompare(a.createdAt))
    .slice(0, 3);
  if (picks.length === 0) return null;

  return (
    <section className="mt-12">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-brand">Immobilier</p>
          <h2 className="mt-1 font-display text-2xl font-extrabold">Parcelles et maisons du moment</h2>
          <p className="mt-1 text-sm text-ink-2">Proposées directement par OBP Market. Visite organisée avec notre équipe.</p>
        </div>
        <Link href="/immobilier" className="text-sm font-bold text-brand">
          Toutes les annonces →
        </Link>
      </div>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {picks.map((p) => (
          <PropertyCard key={p.id} property={p} />
        ))}
      </div>
    </section>
  );
}
