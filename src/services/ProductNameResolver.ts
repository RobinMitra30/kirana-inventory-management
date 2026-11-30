import { getFirestore, collection, getDocs } from "firebase/firestore";

class ProductNameResolverService {
  private productMap: Map<string, { name?: string; [key: string]: any }> = new Map();
  private loaded = false;
  private loadingPromise: Promise<void> | null = null;

  async loadProducts(db: any): Promise<void> {
    if (this.loaded) return;
    if (this.loadingPromise) return this.loadingPromise;

    this.loadingPromise = (async () => {
      try {
        const snap = await getDocs(collection(db, "products"));
        this.productMap.clear();
        snap.forEach(d => {
          const data = d.data();
          if (data && data.name) {
            this.productMap.set(d.id, data as any);
          }
        });
        this.loaded = true;
      } catch (err) {
        console.error("Error loading products in ProductNameResolver:", err);
      } finally {
        this.loadingPromise = null;
      }
    })();

    return this.loadingPromise;
  }

  setProducts(productsList: Array<{ id: string; name?: string; [key: string]: any }>) {
    this.productMap.clear();
    productsList.forEach(p => {
      if (p && p.id && p.name) {
        this.productMap.set(p.id, p);
      }
    });
    this.loaded = true;
  }

  resolve(productId?: string | null): string {
    if (!productId) return 'Product not found';
    const prod = this.productMap.get(productId);
    if (prod && prod.name && !this.isGeneratedName(prod.name)) {
      return prod.name;
    }
    // If not in map or name is suspicious, log and return fallback
    if (!prod) {
      console.warn(`[ProductNameResolver] Unresolved productId: ${productId}`);
    }
    return prod?.name || 'Product not found';
  }

  isGeneratedName(name?: string): boolean {
    if (!name) return true;
    const trimmed = name.trim();
    if (/^Material [A-Za-z0-9]+$/i.test(trimmed)) return true;
    if (/^Construction Material [A-Za-z0-9]+$/i.test(trimmed)) return true;
    if (/^Unknown Material/i.test(trimmed)) return true;
    if (/^Unknown Product/i.test(trimmed)) return true;
    if (/^[a-zA-Z0-9]{20}$/.test(trimmed)) return true;
    return false;
  }

  async auditDatabase(db: any): Promise<{
    poItemsChecked: number;
    prItemsChecked: number;
    badNamesFound: number;
    resolvedCount: number;
    unresolvedCount: number;
  }> {
    await this.loadProducts(db);

    const poSnap = await getDocs(collection(db, "purchaseOrders"));
    const prSnap = await getDocs(collection(db, "purchaseRequisitions"));

    let poItemsChecked = 0;
    let prItemsChecked = 0;
    let badNamesFound = 0;
    let resolvedCount = 0;
    const unresolvedSet = new Set<string>();

    poSnap.forEach(d => {
      const po = d.data();
      if (po.items && Array.isArray(po.items)) {
        po.items.forEach((item: any) => {
          poItemsChecked++;
          const nameToCheck = item.productName || item.name;
          if (this.isGeneratedName(nameToCheck)) {
            badNamesFound++;
            const prod = this.productMap.get(item.productId);
            if (prod && prod.name && !this.isGeneratedName(prod.name)) {
              resolvedCount++;
            } else {
              if (item.productId) unresolvedSet.add(item.productId);
            }
          }
        });
      }
    });

    prSnap.forEach(d => {
      const pr = d.data();
      if (pr.items && Array.isArray(pr.items)) {
        pr.items.forEach((item: any) => {
          prItemsChecked++;
          const nameToCheck = item.productName || item.name;
          if (this.isGeneratedName(nameToCheck)) {
            badNamesFound++;
            const prod = this.productMap.get(item.productId);
            if (prod && prod.name && !this.isGeneratedName(prod.name)) {
              resolvedCount++;
            } else {
              if (item.productId) unresolvedSet.add(item.productId);
            }
          }
        });
      }
    });

    return {
      poItemsChecked,
      prItemsChecked,
      badNamesFound,
      resolvedCount,
      unresolvedCount: unresolvedSet.size
    };
  }
}

export const ProductNameResolver = new ProductNameResolverService();
