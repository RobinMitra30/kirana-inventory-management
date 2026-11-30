import { Stock, Product, MAIN_WAREHOUSE_PROJECT_ID } from '../types';
import { safeNum } from '../lib/utils';
import { filterTenantScoped, resolveAuthoritativeStockRecord } from '../utils/inventory';

function deduplicateStocks(stocks: Stock[], shopId?: string): Stock[] {
  const scoped = filterTenantScoped(stocks as any[], shopId) as Stock[];
  const seenKeys = new Set<string>();
  const result: Stock[] = [];
  for (const s of scoped) {
    const projId = s.projectId || MAIN_WAREHOUSE_PROJECT_ID;
    const key = `${s.productId}::${projId}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const resolved = resolveAuthoritativeStockRecord(s.productId, projId, scoped, shopId);
    if (resolved) result.push(resolved);
  }
  return result;
}

export const InventoryValuationService = {
  /**
   * Calculates valuation for a single material at a specific project/location.
   */
  getMaterialValuation(
    productId: string,
    projectId: string,
    stocks: Stock[],
    products: Product[],
    shopId?: string
  ): { currentQty: number; unitCost: number; inventoryValue: number } {
    const scopedStocks = filterTenantScoped(stocks as any[], shopId) as Stock[];
    const stock = resolveAuthoritativeStockRecord(productId, projectId, scopedStocks, shopId);
    const product = products.find(p => p.id === productId);

    const currentQty = safeNum(stock?.physicalStock ?? (stock as any)?.quantity ?? 0);
    const unitCost = safeNum(stock?.unitCost ?? product?.purchasePrice ?? product?.unitPrice ?? 0);
    const inventoryValue = safeNum(currentQty * unitCost);

    return {
      currentQty,
      unitCost,
      inventoryValue
    };
  },

  /**
   * Calculates total inventory value for a specific project (Site Inventory Value).
   * Excludes Main Warehouse. Safe numeric parsing, ignores NaN/null/undefined.
   */
  calculateProjectInventoryValue(projectId: string, stocks: Stock[], products: Product[], shopId?: string): number {
    if (!projectId || projectId === MAIN_WAREHOUSE_PROJECT_ID) return 0;

    let totalValue = 0;
    const projectStocks = deduplicateStocks(stocks, shopId).filter(s => s.projectId === projectId);

    for (const s of projectStocks) {
      const prod = products.find(p => p.id === s.productId);
      const qty = safeNum(s.physicalStock ?? (s as any).quantity ?? 0);
      const cost = safeNum(s.unitCost ?? prod?.purchasePrice ?? prod?.unitPrice ?? 0);
      const val = safeNum(qty * cost);

      if (!isNaN(val)) {
        totalValue += val;
      } else {
        console.error(`Invalid valuation calculated for stock record:`, s);
      }
    }
    return safeNum(totalValue);
  },

  /**
   * Calculates total inventory value for Main Warehouse.
   */
  calculateWarehouseInventoryValue(stocks: Stock[], products: Product[], shopId?: string): number {
    let totalValue = 0;
    const whStocks = deduplicateStocks(stocks, shopId).filter(
      s => (s.projectId || MAIN_WAREHOUSE_PROJECT_ID) === MAIN_WAREHOUSE_PROJECT_ID
    );

    for (const s of whStocks) {
      const prod = products.find(p => p.id === s.productId);
      const qty = safeNum(s.physicalStock ?? (s as any).quantity ?? 0);
      const cost = safeNum(s.unitCost ?? prod?.purchasePrice ?? prod?.unitPrice ?? 0);
      const val = safeNum(qty * cost);

      if (!isNaN(val)) {
        totalValue += val;
      }
    }
    return safeNum(totalValue);
  },

  /**
   * Calculates total inventory value across all locations (Warehouse + all Projects).
   */
  calculateTotalInventoryValue(stocks: Stock[], products: Product[], shopId?: string): number {
    let totalValue = 0;
    const validStocks = deduplicateStocks(stocks, shopId);

    for (const s of validStocks) {
      const prod = products.find(p => p.id === s.productId);
      const qty = safeNum(s.physicalStock ?? (s as any).quantity ?? 0);
      const cost = safeNum(s.unitCost ?? prod?.purchasePrice ?? prod?.unitPrice ?? 0);
      const val = safeNum(qty * cost);

      if (!isNaN(val)) {
        totalValue += val;
      }
    }
    return safeNum(totalValue);
  }
};
