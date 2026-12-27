import fs from 'node:fs/promises';
import path from 'node:path';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  carts,
  categories,
  commissions,
  documents,
  merchants,
  orders,
  payments,
  products,
  reviews,
  settlements,
  stores,
} from '../db/schema.ts';
import {
  evaluateEmptyStoreRemovalSafety,
  planStoreCatalogRemediation,
  type StoreDependencyCounts,
  type VerifiedStoreCatalogPayload,
} from '../core/catalogIntegrity.ts';
import { wsHub } from './wsHub.ts';

function simpleSlug(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${cleaned || 'item'}-${Math.random().toString(36).slice(2, 6)}`;
}

export async function listVerifiedPublicAssetPaths(): Promise<Set<string>> {
  const result = new Set<string>();
  const publicAssetsDir = path.resolve(process.cwd(), 'public', 'assets');
  async function walk(dir: string, prefix: string) {
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        const nextUrl = `${prefix}/${entry.name}`;
        if (entry.isDirectory()) {
          await walk(path.join(dir, entry.name), nextUrl);
        } else if (entry.isFile()) {
          result.add(nextUrl);
        }
      }
    } catch {
      // Directory missing in some test contexts; safely return what exists
    }
  }
  await walk(publicAssetsDir, '/assets');
  return result;
}

export async function inspectStoreDependencies(storeId: number): Promise<{
  store: typeof stores.$inferSelect | null;
  merchant: typeof merchants.$inferSelect | null;
  dependencies: StoreDependencyCounts;
  categoriesCount: number;
  productsCount: number;
  safety: ReturnType<typeof evaluateEmptyStoreRemovalSafety>;
}> {
  const [store] = await db.select().from(stores).where(eq(stores.id, storeId)).limit(1);
  if (!store) {
    const zeroDeps: StoreDependencyCounts = {
      ordersCount: 0,
      paymentsCount: 0,
      commissionsCount: 0,
      settlementsCount: 0,
      reviewsCount: 0,
      documentsCount: 0,
      cartsCount: 0,
    };
    return {
      store: null,
      merchant: null,
      dependencies: zeroDeps,
      categoriesCount: 0,
      productsCount: 0,
      safety: evaluateEmptyStoreRemovalSafety(zeroDeps),
    };
  }

  const [merchant] = await db.select().from(merchants).where(eq(merchants.id, store.merchantId)).limit(1);

  const [ordRows, revRows, cartRows, catRows, prodRows, commRows, settRows, docRows] = await Promise.all([
    db.select({ id: orders.id }).from(orders).where(eq(orders.storeId, storeId)),
    db.select({ cnt: sql<number>`count(*)::int` }).from(reviews).where(eq(reviews.storeId, storeId)),
    db.select({ cnt: sql<number>`count(*)::int` }).from(carts).where(eq(carts.storeId, storeId)),
    db.select({ cnt: sql<number>`count(*)::int` }).from(categories).where(eq(categories.storeId, storeId)),
    db.select({ cnt: sql<number>`count(*)::int` }).from(products).where(eq(products.storeId, storeId)),
    db.select({ cnt: sql<number>`count(*)::int` }).from(commissions).where(eq(commissions.merchantId, store.merchantId)),
    db
      .select({ cnt: sql<number>`count(*)::int` })
      .from(settlements)
      .where(and(eq(settlements.entityType, 'MERCHANT'), eq(settlements.entityId, store.merchantId))),
    db
      .select({ cnt: sql<number>`count(*)::int` })
      .from(documents)
      .where(and(eq(documents.entityType, 'MERCHANT'), eq(documents.entityId, store.merchantId))),
  ]);

  const orderIds = ordRows.map((o) => o.id);
  let paymentsCount = 0;
  if (orderIds.length > 0) {
    const [payRow] = await db
      .select({ cnt: sql<number>`count(*)::int` })
      .from(payments)
      .where(inArray(payments.orderId, orderIds));
    paymentsCount = payRow?.cnt ?? 0;
  }

  const dependencies: StoreDependencyCounts = {
    ordersCount: orderIds.length,
    paymentsCount,
    commissionsCount: commRows[0]?.cnt ?? 0,
    settlementsCount: settRows[0]?.cnt ?? 0,
    reviewsCount: revRows[0]?.cnt ?? 0,
    documentsCount: docRows[0]?.cnt ?? 0,
    cartsCount: cartRows[0]?.cnt ?? 0,
  };

  return {
    store,
    merchant: merchant ?? null,
    dependencies,
    categoriesCount: catRows[0]?.cnt ?? 0,
    productsCount: prodRows[0]?.cnt ?? 0,
    safety: evaluateEmptyStoreRemovalSafety(dependencies),
  };
}

export interface StoreRemediationReport {
  storeId: number;
  merchantId: number;
  storeNameAr: string;
  remediated: boolean;
  actions: string[];
  before: { categoriesCount: number; productsCount: number; storeIsOpen: boolean };
  after: { categoriesCount: number; productsCount: number; storeIsOpen: boolean };
}

export async function remediateStoreCatalogIntegrity(params: {
  storeId?: number;
  merchantId?: number;
  actorUserId: number | null;
  ipAddress?: string;
  reason?: string;
}): Promise<StoreRemediationReport[]> {
  const existingAssets = await listVerifiedPublicAssetPaths();

  const targetStores = params.storeId
    ? await db.select().from(stores).where(eq(stores.id, params.storeId))
    : params.merchantId
      ? await db.select().from(stores).where(eq(stores.merchantId, params.merchantId))
      : await db.select().from(stores);

  if (targetStores.length === 0) return [];

  const reports: StoreRemediationReport[] = [];

  for (const store of targetStores) {
    const [merchant] = await db.select().from(merchants).where(eq(merchants.id, store.merchantId)).limit(1);
    if (!merchant) continue;

    const [storeCategories, storeProducts] = await Promise.all([
      db.select().from(categories).where(eq(categories.storeId, store.id)),
      db.select().from(products).where(eq(products.storeId, store.id)),
    ]);

    const plan = planStoreCatalogRemediation({
      store,
      merchant,
      categories: storeCategories,
      products: storeProducts,
      existingLocalAssets: existingAssets,
    });

    if (!plan.hasAnyIssue) {
      reports.push({
        storeId: store.id,
        merchantId: merchant.id,
        storeNameAr: store.nameAr,
        remediated: false,
        actions: [],
        before: {
          categoriesCount: storeCategories.length,
          productsCount: storeProducts.length,
          storeIsOpen: store.isOpen,
        },
        after: {
          categoriesCount: storeCategories.length,
          productsCount: storeProducts.length,
          storeIsOpen: store.isOpen,
        },
      });
      continue;
    }

    const actions: string[] = [];
    await db.transaction(async (tx) => {
      let createdDefaultCatId: number | null = null;
      if (plan.needsDefaultCategory) {
        const [newCat] = await tx
          .insert(categories)
          .values({
            merchantId: store.merchantId,
            storeId: store.id,
            nameAr: 'القائمة الرئيسية',
            nameEn: 'Main Menu',
            slug: simpleSlug(`main-menu-${store.id}`),
            sortOrder: 1,
            isActive: true,
          })
          .returning();
        createdDefaultCatId = newCat.id;
        actions.push(`CREATED_DEFAULT_CATEGORY:${newCat.id}`);
      }

      if (plan.categoriesToActivate.length > 0) {
        await tx
          .update(categories)
          .set({ isActive: true })
          .where(inArray(categories.id, plan.categoriesToActivate));
        actions.push(`ACTIVATED_CATEGORIES:${plan.categoriesToActivate.join(',')}`);
      }

      if (plan.categoriesToAlignMerchant.length > 0) {
        await tx
          .update(categories)
          .set({ merchantId: store.merchantId })
          .where(inArray(categories.id, plan.categoriesToAlignMerchant));
        actions.push(`ALIGNED_CATEGORY_MERCHANT:${plan.categoriesToAlignMerchant.join(',')}`);
      }

      if (plan.productsToAlignMerchant.length > 0) {
        await tx
          .update(products)
          .set({ merchantId: store.merchantId })
          .where(inArray(products.id, plan.productsToAlignMerchant));
        actions.push(`ALIGNED_PRODUCT_MERCHANT:${plan.productsToAlignMerchant.join(',')}`);
      }

      for (const item of plan.productsToReassignCategory) {
        const nextCatId = item.targetCategoryId === 'NEW_DEFAULT' ? createdDefaultCatId : item.targetCategoryId;
        if (nextCatId) {
          await tx.update(products).set({ categoryId: nextCatId }).where(eq(products.id, item.productId));
          actions.push(`REASSIGNED_PRODUCT_CATEGORY:${item.productId}->${nextCatId}`);
        }
      }

      for (const assetFix of plan.productsWithBrokenLocalAsset) {
        await tx
          .update(products)
          .set({ imageUrl: assetFix.fallbackUrl })
          .where(eq(products.id, assetFix.productId));
        actions.push(`REPAIRED_PRODUCT_ASSET:${assetFix.productId}`);
      }

      if (plan.activateMerchantOpenFlag) {
        await tx.update(merchants).set({ isOpen: true }).where(eq(merchants.id, merchant.id));
        actions.push('ACTIVATED_MERCHANT_OPEN');
      }

      if (plan.activateStoreOpenFlag || plan.storeBrokenLocalAssetFallback) {
        await tx
          .update(stores)
          .set({
            ...(plan.activateStoreOpenFlag ? { isOpen: true } : {}),
            ...(plan.storeBrokenLocalAssetFallback ? { imageUrl: plan.storeBrokenLocalAssetFallback } : {}),
          })
          .where(eq(stores.id, store.id));
        if (plan.activateStoreOpenFlag) actions.push('ACTIVATED_STORE_OPEN');
        if (plan.storeBrokenLocalAssetFallback) actions.push('REPAIRED_STORE_ASSET');
      }

      const [catCountAfterRow, prodCountAfterRow, storeAfterRow] = await Promise.all([
        tx.select({ cnt: sql<number>`count(*)::int` }).from(categories).where(eq(categories.storeId, store.id)),
        tx.select({ cnt: sql<number>`count(*)::int` }).from(products).where(eq(products.storeId, store.id)),
        tx.select({ isOpen: stores.isOpen }).from(stores).where(eq(stores.id, store.id)).limit(1),
      ]);

      await tx.insert(auditLogs).values({
        actorUserId: params.actorUserId,
        action: 'CATALOG_AUTO_REMEDIATED',
        entityType: 'STORE',
        entityId: String(store.id),
        metadataJson: {
          reason: params.reason || 'INTEGRITY_ENGINE',
          merchantId: merchant.id,
          actions,
          before: {
            categoriesCount: storeCategories.length,
            productsCount: storeProducts.length,
            storeIsOpen: store.isOpen,
          },
          after: {
            categoriesCount: catCountAfterRow[0]?.cnt ?? storeCategories.length,
            productsCount: prodCountAfterRow[0]?.cnt ?? storeProducts.length,
            storeIsOpen: storeAfterRow[0]?.isOpen ?? store.isOpen,
          },
        },
        ipAddress: params.ipAddress ?? '',
      });
    });

    const [catAfter, prodAfter, storeAfter] = await Promise.all([
      db.select({ cnt: sql<number>`count(*)::int` }).from(categories).where(eq(categories.storeId, store.id)),
      db.select({ cnt: sql<number>`count(*)::int` }).from(products).where(eq(products.storeId, store.id)),
      db.select({ isOpen: stores.isOpen }).from(stores).where(eq(stores.id, store.id)).limit(1),
    ]);

    if (merchant.verificationStatus === 'APPROVED') {
      wsHub.broadcast(
        'catalog:updated',
        {
          merchantId: merchant.id,
          storeId: store.id,
          storeSlug: store.slug,
          status: 'REMEDIATED',
          actions,
        },
        { publicEvent: true },
      );
    }

    reports.push({
      storeId: store.id,
      merchantId: merchant.id,
      storeNameAr: store.nameAr,
      remediated: true,
      actions,
      before: {
        categoriesCount: storeCategories.length,
        productsCount: storeProducts.length,
        storeIsOpen: store.isOpen,
      },
      after: {
        categoriesCount: catAfter[0]?.cnt ?? storeCategories.length,
        productsCount: prodAfter[0]?.cnt ?? storeProducts.length,
        storeIsOpen: storeAfter[0]?.isOpen ?? store.isOpen,
      },
    });
  }

  return reports;
}

export async function replaceEmptyStoreWithVerifiedCatalog(params: {
  targetStoreId: number;
  catalog: VerifiedStoreCatalogPayload;
  mode: 'FILL_TARGET_IN_PLACE' | 'ARCHIVE_OR_DELETE_EMPTY_AND_ACTIVATE';
  actorUserId: number;
  ipAddress?: string;
}): Promise<{
  ok: boolean;
  actionTaken: string;
  activeStore: typeof stores.$inferSelect;
  categoriesCreatedOrMatched: number;
  productsUpserted: number;
  emptyStoreDisposition: 'UPDATED_IN_PLACE' | 'DELETED_SAFELY' | 'DEACTIVATED_WITH_HISTORY';
  blockers: string[];
}> {
  const inspection = await inspectStoreDependencies(params.targetStoreId);
  if (!inspection.store || !inspection.merchant) {
    throw new Error(`Target store #${params.targetStoreId} not found`);
  }
  if (inspection.productsCount > 0) {
    throw new Error(`Target store #${params.targetStoreId} is not empty (${inspection.productsCount} products exist)`);
  }
  if (inspection.dependencies.ordersCount > 0) {
    throw new Error(`Target store #${params.targetStoreId} has ${inspection.dependencies.ordersCount} existing order(s) and cannot be replaced destructively`);
  }

  const targetStore = inspection.store;
  const targetMerchant = inspection.merchant;
  const source = params.catalog;

  const result = await db.transaction(async (tx) => {
    await tx.insert(auditLogs).values({
      actorUserId: params.actorUserId,
      action: 'EMPTY_STORE_BACKUP_SNAPSHOT',
      entityType: 'STORE',
      entityId: String(targetStore.id),
      metadataJson: {
        mode: params.mode,
        targetStoreSnapshot: targetStore,
        targetMerchantSnapshot: {
          id: targetMerchant.id,
          nameAr: targetMerchant.nameAr,
          nameEn: targetMerchant.nameEn,
          verificationStatus: targetMerchant.verificationStatus,
          ownerUserId: targetMerchant.ownerUserId,
        },
        dependencies: inspection.dependencies,
      },
      ipAddress: params.ipAddress ?? '',
    });

    let activeStore = targetStore;
    let emptyStoreDisposition: 'UPDATED_IN_PLACE' | 'DELETED_SAFELY' | 'DEACTIVATED_WITH_HISTORY' = 'UPDATED_IN_PLACE';

    const desiredSlug = source.store.slug?.trim() || targetStore.slug;

    if (params.mode === 'FILL_TARGET_IN_PLACE') {
      const [slugCollision] = await tx
        .select({ id: stores.id })
        .from(stores)
        .where(and(eq(stores.slug, desiredSlug), sql`${stores.id} <> ${targetStore.id}`))
        .limit(1);

      const [updatedMerchant] = await tx
        .update(merchants)
        .set({
          nameAr: source.store.nameAr,
          nameEn: source.store.nameEn,
          verificationStatus: 'APPROVED',
          isOpen: true,
        })
        .where(eq(merchants.id, targetMerchant.id))
        .returning();

      const [updatedStore] = await tx
        .update(stores)
        .set({
          nameAr: source.store.nameAr,
          nameEn: source.store.nameEn,
          slug: slugCollision ? targetStore.slug : desiredSlug,
          type: source.store.type || targetStore.type,
          descriptionAr: source.store.descriptionAr ?? targetStore.descriptionAr,
          descriptionEn: source.store.descriptionEn ?? targetStore.descriptionEn,
          imageUrl: source.store.imageUrl || targetStore.imageUrl,
          addressText: source.store.addressText || targetStore.addressText,
          city: source.store.city || targetStore.city,
          ...(source.store.deliveryFee !== undefined ? { deliveryFee: source.store.deliveryFee.toFixed(2) } : {}),
          ...(source.store.minOrderAmount !== undefined ? { minOrderAmount: source.store.minOrderAmount.toFixed(2) } : {}),
          ...(source.store.prepTimeMins !== undefined ? { prepTimeMins: source.store.prepTimeMins } : {}),
          isOpen: true,
          isTemporarilyClosed: false,
          closureReason: '',
        })
        .where(eq(stores.id, targetStore.id))
        .returning();

      activeStore = updatedStore;
      emptyStoreDisposition = 'UPDATED_IN_PLACE';
      void updatedMerchant;
    } else {
      const safeForDeletion =
        inspection.dependencies.ordersCount === 0 &&
        inspection.dependencies.paymentsCount === 0 &&
        inspection.dependencies.commissionsCount === 0 &&
        inspection.dependencies.settlementsCount === 0 &&
        inspection.dependencies.reviewsCount === 0 &&
        inspection.dependencies.cartsCount === 0;

      if (safeForDeletion) {
        await tx.delete(stores).where(eq(stores.id, targetStore.id));
        emptyStoreDisposition = 'DELETED_SAFELY';
      } else {
        await tx
          .update(stores)
          .set({
            isOpen: false,
            isTemporarilyClosed: true,
            closureReason: 'Replaced by verified store record',
          })
          .where(eq(stores.id, targetStore.id));
        emptyStoreDisposition = 'DEACTIVATED_WITH_HISTORY';
      }

      await tx
        .update(merchants)
        .set({
          nameAr: source.store.nameAr,
          nameEn: source.store.nameEn,
          verificationStatus: 'APPROVED',
          isOpen: true,
        })
        .where(eq(merchants.id, targetMerchant.id));

      const [existingTargetBySlug] = await tx
        .select()
        .from(stores)
        .where(eq(stores.slug, desiredSlug))
        .limit(1);

      if (existingTargetBySlug) {
        const [repairedStore] = await tx
          .update(stores)
          .set({
            merchantId: targetMerchant.id,
            nameAr: source.store.nameAr,
            nameEn: source.store.nameEn,
            type: source.store.type || targetStore.type,
            imageUrl: source.store.imageUrl || targetStore.imageUrl,
            isOpen: true,
            isTemporarilyClosed: false,
            closureReason: '',
          })
          .where(eq(stores.id, existingTargetBySlug.id))
          .returning();
        activeStore = repairedStore;
      } else {
        const [insertedStore] = await tx
          .insert(stores)
          .values({
            merchantId: targetMerchant.id,
            zoneId: targetStore.zoneId,
            nameAr: source.store.nameAr,
            nameEn: source.store.nameEn,
            slug: desiredSlug,
            type: source.store.type || targetStore.type || 'restaurant',
            descriptionAr: source.store.descriptionAr || targetStore.descriptionAr || '',
            descriptionEn: source.store.descriptionEn || targetStore.descriptionEn || '',
            imageUrl: source.store.imageUrl || targetStore.imageUrl || '/assets/catalog/yemeni-cuisine.jpg',
            logoUrl: targetStore.logoUrl || '',
            addressText: source.store.addressText || targetStore.addressText || 'صنعاء',
            country: targetStore.country || 'اليمن',
            city: source.store.city || targetStore.city || 'صنعاء',
            district: targetStore.district || '',
            currencyCode: targetStore.currencyCode || 'YER',
            lat: source.store.lat ?? targetStore.lat,
            lng: source.store.lng ?? targetStore.lng,
            workingHours: targetStore.workingHours || '08:00 - 23:59',
            deliveryRadiusKm: targetStore.deliveryRadiusKm || 18,
            deliveryFee: (source.store.deliveryFee ?? Number(targetStore.deliveryFee || 1000)).toFixed(2),
            minOrderAmount: (source.store.minOrderAmount ?? Number(targetStore.minOrderAmount || 1500)).toFixed(2),
            prepTimeMins: source.store.prepTimeMins ?? targetStore.prepTimeMins ?? 20,
            isOpen: true,
            isTemporarilyClosed: false,
          })
          .returning();
        activeStore = insertedStore;
      }
    }

    // Upsert categories idempotently (preserve existing matching names)
    const existingCats = await tx.select().from(categories).where(eq(categories.storeId, activeStore.id));
    const categoryIdByName = new Map<string, number>();
    for (const c of existingCats) {
      categoryIdByName.set(c.nameAr.trim(), c.id);
    }
    let categoriesCreatedOrMatched = existingCats.length;
    for (const catInput of source.categories) {
      const key = catInput.nameAr.trim();
      if (!categoryIdByName.has(key)) {
        const [insertedCat] = await tx
          .insert(categories)
          .values({
            merchantId: activeStore.merchantId,
            storeId: activeStore.id,
            nameAr: key,
            nameEn: catInput.nameEn.trim(),
            slug: catInput.slug?.trim() || simpleSlug(catInput.nameEn || key),
            sortOrder: catInput.sortOrder ?? 1,
            isActive: true,
          })
          .returning();
        categoryIdByName.set(key, insertedCat.id);
        categoriesCreatedOrMatched += 1;
      }
    }

    const fallbackCatId = Array.from(categoryIdByName.values())[0];
    const existingProds = await tx.select().from(products).where(eq(products.storeId, activeStore.id));
    const existingProdNames = new Set(existingProds.map((p) => p.nameAr.trim()));
    let productsUpserted = 0;

    for (const prodInput of source.products) {
      const pName = prodInput.nameAr.trim();
      const catId = (prodInput.categoryNameAr && categoryIdByName.get(prodInput.categoryNameAr.trim())) || fallbackCatId;
      if (existingProdNames.has(pName)) {
        const matched = existingProds.find((p) => p.nameAr.trim() === pName);
        if (matched) {
          await tx
            .update(products)
            .set({
              merchantId: activeStore.merchantId,
              categoryId: catId,
              price: prodInput.price.toFixed(2),
              isAvailable: prodInput.isAvailable !== false,
              stockQty: prodInput.stockQty ?? 40,
              ...(prodInput.imageUrl ? { imageUrl: prodInput.imageUrl } : {}),
            })
            .where(eq(products.id, matched.id));
          productsUpserted += 1;
        }
      } else {
        await tx.insert(products).values({
          merchantId: activeStore.merchantId,
          storeId: activeStore.id,
          categoryId: catId,
          nameAr: pName,
          nameEn: prodInput.nameEn.trim(),
          descriptionAr: prodInput.descriptionAr ?? '',
          descriptionEn: prodInput.descriptionEn ?? '',
          price: prodInput.price.toFixed(2),
          compareAtPrice: prodInput.compareAtPrice ? prodInput.compareAtPrice.toFixed(2) : null,
          imageUrl: prodInput.imageUrl || activeStore.imageUrl || '/assets/catalog/yemeni-cuisine.jpg',
          stockQty: prodInput.stockQty ?? 40,
          isAvailable: prodInput.isAvailable !== false,
          sortOrder: prodInput.sortOrder ?? productsUpserted + 1,
        });
        productsUpserted += 1;
      }
    }

    await tx.insert(auditLogs).values({
      actorUserId: params.actorUserId,
      action: 'EMPTY_STORE_REPLACED_WITH_VERIFIED_CATALOG',
      entityType: 'STORE',
      entityId: String(activeStore.id),
      metadataJson: {
        replacedStoreId: targetStore.id,
        activeStoreId: activeStore.id,
        emptyStoreDisposition,
        categoriesCreatedOrMatched,
        productsUpserted,
      },
      ipAddress: params.ipAddress ?? '',
    });

    return { activeStore, emptyStoreDisposition, categoriesCreatedOrMatched, productsUpserted };
  });

  await remediateStoreCatalogIntegrity({
    storeId: result.activeStore.id,
    actorUserId: params.actorUserId,
    ipAddress: params.ipAddress,
    reason: 'POST_REPLACE_EMPTY_STORE',
  });

  wsHub.broadcast(
    'catalog:updated',
    {
      merchantId: result.activeStore.merchantId,
      storeId: result.activeStore.id,
      storeSlug: result.activeStore.slug,
      replacedStoreId: targetStore.id,
      status: 'APPROVED',
      storeNameAr: result.activeStore.nameAr,
      storeNameEn: result.activeStore.nameEn,
    },
    { publicEvent: true },
  );

  return {
    ok: true,
    actionTaken: params.mode,
    activeStore: result.activeStore,
    categoriesCreatedOrMatched: result.categoriesCreatedOrMatched,
    productsUpserted: result.productsUpserted,
    emptyStoreDisposition: result.emptyStoreDisposition,
    blockers: inspection.safety.blockers,
  };
}
