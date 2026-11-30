import Link from "next/link";
import { ProductCard } from "@/components/product-card";
import { PropertyCard } from "@/components/property-card";
import type { FeedItem } from "@/lib/home-feed";

/** « À la une » : les produits de la boutique (les biens immobiliers ont leur propre section sur l'accueil). */
export function HomeFeed({ items, productCount }: { items: FeedItem[]; productCount: number }) {
  if (items.length === 0) return null;

  return (
    <section id="a-la-une" className="mt-12 scroll-mt-28">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-brand">Boutique</p>
          <h2 className="mt-1 font-display text-2xl font-extrabold">À la une</h2>
          <p className="mt-1 text-sm text-ink-2">Nos produits et ceux de nos partenaires, à prix accessibles.</p>
        </div>
        <Link href="/boutique" className="text-sm font-bold text-brand">
          {productCount > 1 ? `Les ${productCount} produits →` : "Voir la boutique →"}
        </Link>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {items.map((item) =>
          item.kind === "product" ? <ProductCard key={`p-${item.product.id}`} product={item.product} price={item.price} /> : <PropertyCard key={`h-${item.property.id}`} property={item.property} />,
        )}
      </div>

      <div className="mt-6 flex justify-center">
        <Link href="/boutique" className="inline-block rounded-xl border-2 border-ink px-8 py-3 text-sm font-bold hover:bg-ink hover:text-app">
          Toute la boutique
        </Link>
      </div>
    </section>
  );
}
