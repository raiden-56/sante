import type { BrandDTO, CategoryDTO, ProductCardDTO, ProductDetailDTO, ReviewDTO, ShopCardDTO, ShopCategory, FulfilmentSourceType, PageMeta } from '@santhe/shared';

/** Catalogue reference price returned with every card (used when no delivery point is chosen). */
export interface ListPrice {
  variantId: string;
  variantLabel: string;
  mrpPaise: number;
  pricePaise: number;
}

export type CatalogCard = ProductCardDTO & { listPrice: ListPrice | null };
export type ProductDetail = Omit<ProductDetailDTO, 'related'> & { listPrice: ListPrice | null; related: CatalogCard[] };

export interface Banner {
  id: string;
  title: string;
  titleKn: string | null;
  subtitle: string | null;
  imageUrl: string | null;
  linkUrl: string | null;
  placement: string;
}

export type CategoryNode = CategoryDTO & { productCount: number; children: CategoryNode[] };

export interface HomeSection {
  key: string;
  title: string;
  titleKn: string;
  items: CatalogCard[];
}

export interface HomeFeed {
  banners: Banner[];
  categories: CategoryNode[];
  sections: HomeSection[];
  nearbyShops: ShopCardDTO[];
}

export type CatalogSort = 'relevance' | 'price_asc' | 'price_desc' | 'rating' | 'distance' | 'newest' | 'discount';
export type Collection = 'bestsellers' | 'trending' | 'local' | 'festival' | 'offers' | 'warehouse';

export interface ProductListArgs {
  q?: string;
  category?: string;
  brand?: string;
  shopId?: string;
  source?: FulfilmentSourceType;
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  maxDistanceKm?: number;
  sort?: CatalogSort;
  collection?: Collection;
  lat?: number;
  lng?: number;
  page: number;
  pageSize: number;
}

export interface Suggestions {
  products: Array<{ slug: string; name: string; nameKn: string | null; imageUrl: string | null }>;
  categories: CategoryDTO[];
  brands: BrandDTO[];
  shops: Array<{ id: string; name: string; nameKn: string | null; category: ShopCategory }>;
}

export interface ShopDetail {
  shop: ShopCardDTO & { description: string | null; openingTime: string; closingTime: string };
  categories: CategoryDTO[];
  products: { data: CatalogCard[]; meta: PageMeta };
  reviews: ReviewDTO[];
  isFavourite: boolean;
}

export interface ReviewTargets {
  orderId: string;
  canReview: boolean;
  shop: { shopId: string; name: string; nameKn: string | null; myRating: number | null } | null;
  products: Array<{ productId: string; slug: string; name: string; nameKn: string | null; imageUrl: string | null; myRating: number | null }>;
}

/** Query args identifying where the cart is priced for. */
export type CartPointArgs = { addressId?: string; lat?: number; lng?: number };
