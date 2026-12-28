export interface CatalogIntegrityStoreInput {
  id: number;
  merchantId: number;
  type: string;
  isOpen: boolean;
  isTemporarilyClosed?: boolean;
  imageUrl?: string | null;
}

export interface CatalogIntegrityMerchantInput {
  id: number;
  verificationStatus: string;
  isOpen: boolean;
}

export interface CatalogIntegrityCategoryInput {
  id: number;
  merchantId: number | null;
  storeId: number | null;
  isActive: boolean;
}

export interface CatalogIntegrityProductInput {
  id: number;
  merchantId: number | null;
  storeId: number | null;
  categoryId: number;
  imageUrl?: string | null;
  isAvailable: boolean;
  stockQty: number;
}

export interface StoreDependencyCounts {
  ordersCount: number;
  paymentsCount: number;
  commissionsCount: number;
  settlementsCount: number;
  reviewsCount: number;
  documentsCount: number;
  cartsCount: number;
}

export interface RemediationPlanResult {
  needsDefaultCategory: boolean;
  categoriesToActivate: number[];
  categoriesToAlignMerchant: number[];
  productsToAlignMerchant: number[];
  productsToReassignCategory: Array<{ productId: number; targetCategoryId: number | 'NEW_DEFAULT' }>;
  productsWithBrokenLocalAsset: Array<{ productId: number; currentUrl: string; fallbackUrl: string }>;
  storeBrokenLocalAssetFallback: string | null;
  activateMerchantOpenFlag: boolean;
  activateStoreOpenFlag: boolean;
  hasAnyIssue: boolean;
}

const DEFAULT_CATALOG_ASSET_BY_STORE_TYPE: Record<string, string> = {
  restaurant: '/assets/catalog/yemeni-cuisine.jpg',
  grocery: '/assets/catalog/grocery-market.jpg',
  pharmacy: '/assets/catalog/pharmacy-care.jpg',
  retail: '/assets/catalog/coffee-retail.jpg',
};

export function getDefaultStoreTypeAsset(storeType: string): string {
  const key = String(storeType || '').trim().toLowerCase();
  return DEFAULT_CATALOG_ASSET_BY_STORE_TYPE[key] || '/assets/catalog/yemeni-cuisine.jpg';
}

const DEFAULT_CATEGORY_BY_STORE_TYPE: Record<string, { nameAr: string; nameEn: string }> = {
  restaurant: { nameAr: 'القائمة الرئيسية', nameEn: 'Main Menu' },
  grocery: { nameAr: 'الأقسام الرئيسية', nameEn: 'Main Aisles' },
  pharmacy: { nameAr: 'الأدوية والعناية', nameEn: 'Medicines & Care' },
  retail: { nameAr: 'المنتجات الرئيسية', nameEn: 'Main Products' },
};

export function getDefaultCategoryNameByStoreType(storeType: string): { nameAr: string; nameEn: string } {
  const key = String(storeType || '').trim().toLowerCase();
  return DEFAULT_CATEGORY_BY_STORE_TYPE[key] || DEFAULT_CATEGORY_BY_STORE_TYPE.restaurant;
}

export function isLocalAssetBroken(url: string | null | undefined, existingAssetsSet: ReadonlySet<string>): boolean {
  const trimmed = String(url || '').trim();
  if (!trimmed) return false;
  // Remote http(s) URLs or authenticated /api/uploads/ binary files are not public /assets/ paths
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/api/uploads/')) return false;
  if (trimmed.startsWith('/assets/')) {
    return !existingAssetsSet.has(trimmed);
  }
  return false;
}

export function planStoreCatalogRemediation(input: {
  store: CatalogIntegrityStoreInput;
  merchant: CatalogIntegrityMerchantInput;
  categories: readonly CatalogIntegrityCategoryInput[];
  products: readonly CatalogIntegrityProductInput[];
  existingLocalAssets: ReadonlySet<string>;
  ensureOpenFlags?: boolean;
}): RemediationPlanResult {
  const { store, merchant, categories, products, existingLocalAssets, ensureOpenFlags = true } = input;
  const fallbackAsset = getDefaultStoreTypeAsset(store.type);

  const storeCategories = categories.filter((c) => c.storeId === store.id);
  const storeProducts = products.filter((p) => p.storeId === store.id);

  const activeCategoryIds = new Set(storeCategories.filter((c) => c.isActive).map((c) => c.id));
  const firstCategory = storeCategories.find((c) => c.isActive) ?? storeCategories[0] ?? null;

  const categoriesToActivate: number[] = [];
  if (storeCategories.length > 0 && activeCategoryIds.size === 0 && firstCategory && !firstCategory.isActive) {
    categoriesToActivate.push(firstCategory.id);
    activeCategoryIds.add(firstCategory.id);
  }

  const categoriesToAlignMerchant = storeCategories
    .filter((c) => c.merchantId !== store.merchantId)
    .map((c) => c.id);

  const needsDefaultCategory =
    storeCategories.length === 0 && (storeProducts.length > 0 || merchant.verificationStatus === 'APPROVED');

  const productsToAlignMerchant = storeProducts
    .filter((p) => p.merchantId !== store.merchantId)
    .map((p) => p.id);

  const productsToReassignCategory: Array<{ productId: number; targetCategoryId: number | 'NEW_DEFAULT' }> = [];
  for (const prod of storeProducts) {
    if (!prod.categoryId || !activeCategoryIds.has(prod.categoryId)) {
      productsToReassignCategory.push({
        productId: prod.id,
        targetCategoryId: firstCategory ? firstCategory.id : 'NEW_DEFAULT',
      });
    }
  }

  const productsWithBrokenLocalAsset: Array<{ productId: number; currentUrl: string; fallbackUrl: string }> = [];
  for (const prod of storeProducts) {
    if (isLocalAssetBroken(prod.imageUrl, existingLocalAssets)) {
      productsWithBrokenLocalAsset.push({
        productId: prod.id,
        currentUrl: String(prod.imageUrl || ''),
        fallbackUrl: fallbackAsset,
      });
    }
  }

  const storeBrokenLocalAssetFallback = isLocalAssetBroken(store.imageUrl, existingLocalAssets)
    ? fallbackAsset
    : null;

  const isApproved = merchant.verificationStatus === 'APPROVED';
  const activateMerchantOpenFlag = ensureOpenFlags && isApproved && !merchant.isOpen;
  const activateStoreOpenFlag = ensureOpenFlags && isApproved && !store.isTemporarilyClosed && !store.isOpen;

  const hasAnyIssue = Boolean(
    needsDefaultCategory ||
      categoriesToActivate.length > 0 ||
      categoriesToAlignMerchant.length > 0 ||
      productsToAlignMerchant.length > 0 ||
      productsToReassignCategory.length > 0 ||
      productsWithBrokenLocalAsset.length > 0 ||
      storeBrokenLocalAssetFallback ||
      activateMerchantOpenFlag ||
      activateStoreOpenFlag,
  );

  return {
    needsDefaultCategory,
    categoriesToActivate,
    categoriesToAlignMerchant,
    productsToAlignMerchant,
    productsToReassignCategory,
    productsWithBrokenLocalAsset,
    storeBrokenLocalAssetFallback,
    activateMerchantOpenFlag,
    activateStoreOpenFlag,
    hasAnyIssue,
  };
}

export function evaluateEmptyStoreRemovalSafety(deps: StoreDependencyCounts): {
  safeToDelete: boolean;
  safeToDeactivate: boolean;
  blockers: string[];
} {
  const blockers: string[] = [];
  if (deps.ordersCount > 0) blockers.push(`orders:${deps.ordersCount}`);
  if (deps.paymentsCount > 0) blockers.push(`payments:${deps.paymentsCount}`);
  if (deps.commissionsCount > 0) blockers.push(`commissions:${deps.commissionsCount}`);
  if (deps.settlementsCount > 0) blockers.push(`settlements:${deps.settlementsCount}`);
  if (deps.reviewsCount > 0) blockers.push(`reviews:${deps.reviewsCount}`);
  if (deps.documentsCount > 0) blockers.push(`documents:${deps.documentsCount}`);
  if (deps.cartsCount > 0) blockers.push(`carts:${deps.cartsCount}`);

  return {
    safeToDelete: blockers.length === 0,
    safeToDeactivate: deps.ordersCount === 0,
    blockers,
  };
}

export interface VerifiedCatalogCategoryPayload {
  nameAr: string;
  nameEn: string;
  slug?: string;
  sortOrder?: number;
  isActive?: boolean;
}

export interface VerifiedCatalogProductPayload {
  nameAr: string;
  nameEn: string;
  descriptionAr?: string;
  descriptionEn?: string;
  price: number;
  compareAtPrice?: number | null;
  imageUrl?: string;
  stockQty?: number;
  isAvailable?: boolean;
  categoryNameAr?: string;
  sortOrder?: number;
}

export interface VerifiedStoreCatalogPayload {
  store: {
    nameAr: string;
    nameEn: string;
    slug?: string;
    type?: string;
    descriptionAr?: string;
    descriptionEn?: string;
    imageUrl?: string;
    addressText?: string;
    city?: string;
    deliveryFee?: number;
    minOrderAmount?: number;
    prepTimeMins?: number;
    lat?: number;
    lng?: number;
  };
  categories: VerifiedCatalogCategoryPayload[];
  products: VerifiedCatalogProductPayload[];
}

export function validateVerifiedStoreCatalogPayload(raw: unknown): {
  valid: boolean;
  error?: string;
  payload?: VerifiedStoreCatalogPayload;
} {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'Catalog payload object is required' };
  }
  const obj = raw as Record<string, unknown>;
  const storeRaw = obj.store as Record<string, unknown> | undefined;
  if (!storeRaw || typeof storeRaw !== 'object') {
    return { valid: false, error: 'Catalog store metadata is required' };
  }
  const nameAr = String(storeRaw.nameAr || '').trim();
  const nameEn = String(storeRaw.nameEn || nameAr).trim();
  if (!nameAr) {
    return { valid: false, error: 'Store Arabic name (store.nameAr) is required' };
  }

  const rawProducts = Array.isArray(obj.products) ? obj.products : [];
  if (rawProducts.length === 0) {
    return { valid: false, error: 'Verified catalog must contain at least one product' };
  }

  const cleanProducts: VerifiedCatalogProductPayload[] = [];
  for (let i = 0; i < rawProducts.length; i += 1) {
    const p = rawProducts[i] as Record<string, unknown> | null;
    if (!p || typeof p !== 'object') {
      return { valid: false, error: `Invalid product entry at index ${i}` };
    }
    const pNameAr = String(p.nameAr || '').trim();
    const pPrice = Number(p.price);
    if (!pNameAr || !Number.isFinite(pPrice) || pPrice <= 0) {
      return { valid: false, error: `Product at index ${i} must have a valid nameAr and positive price` };
    }
    cleanProducts.push({
      nameAr: pNameAr,
      nameEn: String(p.nameEn || pNameAr).trim(),
      descriptionAr: String(p.descriptionAr || '').trim(),
      descriptionEn: String(p.descriptionEn || '').trim(),
      price: Number(pPrice.toFixed(2)),
      compareAtPrice: Number(p.compareAtPrice) > 0 ? Number(Number(p.compareAtPrice).toFixed(2)) : null,
      imageUrl: String(p.imageUrl || '').trim(),
      stockQty: Math.max(0, Math.round(Number(p.stockQty ?? 40))),
      isAvailable: p.isAvailable !== false,
      categoryNameAr: String(p.categoryNameAr || '').trim() || undefined,
      sortOrder: Number.isFinite(Number(p.sortOrder)) ? Number(p.sortOrder) : i + 1,
    });
  }

  const rawCategories = Array.isArray(obj.categories) ? obj.categories : [];
  const cleanCategories: VerifiedCatalogCategoryPayload[] = rawCategories
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
    .map((c, idx) => ({
      nameAr: String(c.nameAr || 'القائمة الرئيسية').trim(),
      nameEn: String(c.nameEn || c.nameAr || 'Main Menu').trim(),
      slug: c.slug ? String(c.slug).trim() : undefined,
      sortOrder: Number.isFinite(Number(c.sortOrder)) ? Number(c.sortOrder) : idx + 1,
      isActive: c.isActive !== false,
    }))
    .filter((c) => Boolean(c.nameAr));

  return {
    valid: true,
    payload: {
      store: {
        nameAr,
        nameEn,
        slug: storeRaw.slug ? String(storeRaw.slug).trim() : undefined,
        type: storeRaw.type ? String(storeRaw.type).trim() : 'restaurant',
        descriptionAr: String(storeRaw.descriptionAr || '').trim(),
        descriptionEn: String(storeRaw.descriptionEn || '').trim(),
        imageUrl: String(storeRaw.imageUrl || '').trim(),
        addressText: storeRaw.addressText ? String(storeRaw.addressText).trim() : undefined,
        city: storeRaw.city ? String(storeRaw.city).trim() : undefined,
        deliveryFee: Number.isFinite(Number(storeRaw.deliveryFee)) ? Number(storeRaw.deliveryFee) : undefined,
        minOrderAmount: Number.isFinite(Number(storeRaw.minOrderAmount)) ? Number(storeRaw.minOrderAmount) : undefined,
        prepTimeMins: Number.isFinite(Number(storeRaw.prepTimeMins)) ? Number(storeRaw.prepTimeMins) : undefined,
        lat: Number.isFinite(Number(storeRaw.lat)) ? Number(storeRaw.lat) : undefined,
        lng: Number.isFinite(Number(storeRaw.lng)) ? Number(storeRaw.lng) : undefined,
      },
      categories: cleanCategories.length > 0 ? cleanCategories : [{ nameAr: 'القائمة الرئيسية', nameEn: 'Main Menu', sortOrder: 1, isActive: true }],
      products: cleanProducts,
    },
  };
}

export function shouldAutoPromotePendingEntityByDocs(input: {
  currentStatus: string;
  docStatuses: readonly string[];
  minDocsRequired: number;
}): boolean {
  const status = String(input.currentStatus || '').toUpperCase();
  if (status !== 'PENDING' && status !== 'NEEDS_INFO' && status !== 'NEEDS_MORE_INFO') {
    return false;
  }
  if (!Array.isArray(input.docStatuses) || input.docStatuses.length < input.minDocsRequired) {
    return false;
  }
  return input.docStatuses.every((d) => String(d || '').toUpperCase() === 'APPROVED');
}

export function buildStoreSlugLookupCandidates(rawSlug: string): string[] {
  const seen = new Set<string>();
  const addVariant = (val: string) => {
    const trimmed = val.trim();
    if (!trimmed) return;
    seen.add(trimmed);
    seen.add(trimmed.normalize('NFC'));
    seen.add(trimmed.toLowerCase());
    seen.add(trimmed.normalize('NFC').toLowerCase());
  };

  let cur = String(rawSlug || '').trim();
  addVariant(cur);
  for (let i = 0; i < 2; i += 1) {
    try {
      const decoded = decodeURIComponent(cur);
      if (!decoded || decoded === cur) break;
      cur = decoded;
      addVariant(cur);
    } catch {
      break;
    }
  }
  return Array.from(seen);
}


