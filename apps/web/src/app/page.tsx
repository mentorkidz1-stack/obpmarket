import { getBanners, getLatestReferencePrices, getProducts, getProperties, parseProductPhotos } from "@/lib/api";
import { HomeFeed } from "@/components/home-feed";
import { PROPERTY_TYPES } from "@/lib/property";
import { buildHomeFeed } from "@/lib/home-feed";
import { HowItWorks } from "@/components/how-it-works";
import { BannerCarousel } from "@/components/banner-carousel";
import { CategorySidebar } from "@/components/category-sidebar";
import { CategoryTiles, type CategoryCount } from "@/components/category-tiles";
import { PriceMovers } from "@/components/price-movers";
import { PromoBanners } from "@/components/promo-banners";
import { TrustStrip } from "@/components/trust-strip";
import { HomeHero } from "@/components/home-hero";
import { HomeProperties } from "@/components/home-properties";
import { HomeVideo } from "@/components/home-video";

/** En dessous de ce nombre d'articles, les compteurs feraient paraître le site vide : on ne les montre pas. */
const STATS_THRESHOLD = 20;

// Page régénérée au plus toutes les 30 s : servie instantanément depuis le CDN, sans attendre l'API.
export const revalidate = 30;

export default async function Home() {
  let products, prices, banners, properties;
  try {
    [products, prices, banners, properties] = await Promise.all([
      getProducts(),
      getLatestReferencePrices(),
      getBanners(),
      getProperties().catch(() => []),
    ]);
  } catch {
    return (
      <main className="flex flex-1 items-center justify-center p-8 text-center">
        <p className="max-w-sm text-sm text-ink-2">
          La boutique est momentanément indisponible. Réessayez dans quelques instants, ou écrivez-nous sur WhatsApp.
        </p>
      </main>
    );
  }

  const priceByProduct = new Map(prices.map((p) => [p.productId, p]));

  const categoryCounts = new Map<string, CategoryCount>();
  for (const p of products) {
    const photo = parseProductPhotos(p)[0];
    const entry = categoryCounts.get(p.category.id);
    if (entry) {
      entry.count += 1;
      if (!entry.photo && photo) entry.photo = photo;
    } else {
      categoryCounts.set(p.category.id, { id: p.category.id, name: p.category.name, count: 1, photo });
    }
  }
  const categories = [...categoryCounts.values()].sort((a, b) => a.name.localeCompare(b.name, "fr"));

  // Les biens immobiliers ont leur propre section (HomeProperties) : la grille « À la une » ne montre que les produits.
  const feed = buildHomeFeed(products, priceByProduct, []);

  const stats = [
    { label: "Produits", value: products.length },
    { label: "Biens immobiliers", value: properties.length },
    { label: "Catégories", value: categories.length },
  ];

  const propertyTypes = PROPERTY_TYPES.flatMap((t) => {
    const count = properties.filter((p) => p.type === t.value).length;
    return count > 0 ? [{ value: t.value, label: t.plural, count }] : [];
  });
  const propertyPhoto = properties.map((p) => parseProductPhotos(p)[0]).find(Boolean);

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-16 sm:px-6">
      <HomeHero />

      {banners.length > 0 && (
        <section className="mt-8 grid gap-4 lg:grid-cols-[250px_1fr]">
          <CategorySidebar categories={categories} propertyTypes={propertyTypes} />
          <BannerCarousel banners={banners} />
        </section>
      )}

      {products.length + properties.length >= STATS_THRESHOLD && (
        <section className="mt-8 grid grid-cols-3 gap-2 sm:flex sm:justify-end sm:gap-3">
          {stats.map((s) => (
            <div key={s.label} className="rounded-2xl border border-line bg-surface px-3 py-2.5 text-center sm:min-w-24">
              <p className="font-display text-xl font-extrabold tabular-nums sm:text-2xl">{s.value}</p>
              <p className="text-[11px] text-ink-2">{s.label}</p>
            </div>
          ))}
        </section>
      )}

      <CategoryTiles categories={categories} realEstate={{ count: properties.length, photo: propertyPhoto }} />

      <HomeProperties properties={properties} />

      <HomeVideo />

      <HomeFeed items={feed} productCount={products.length} />

      {products.length === 0 ? (
        <>
          <p className="py-12 text-center text-sm text-ink-2">De nouveaux produits arrivent très bientôt dans la boutique.</p>
          <HowItWorks />
          <TrustStrip />
        </>
      ) : (
        <>
          <PriceMovers
            items={products.flatMap((product) => {
              const price = priceByProduct.get(product.id);
              return price ? [{ product, price }] : [];
            })}
          />

          <HowItWorks />

          <PromoBanners />
          <TrustStrip />
        </>
      )}
    </main>
  );
}
