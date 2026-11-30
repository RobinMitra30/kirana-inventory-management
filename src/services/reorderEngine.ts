import { Product, Stock, SalesRecord, SupplierProductMapping, Supplier, PurchaseOrder, StockMovement, GRN, MAIN_WAREHOUSE_PROJECT_ID } from '../types';
import { calculateStockForProduct, filterTenantScoped } from '../utils/inventory';

export interface ReorderRecommendation {
  productId: string;
  productName: string;
  sku: string;
  category: string;
  currentStock: number;
  incomingStock: number;
  effectiveStock: number;
  totalSold: number;
  validSalesDays: number;
  ads: number; // Average Daily Sales
  targetCoverageDays: number;
  targetStock: number;
  rawNeeded: number;
  packSize: number;
  moq: number;
  leadTimeDays: number;
  purchasePrice: number;
  recommendedQty: number;
  estimatedCost: number;
  preferredSupplier: {
    supplierId: string;
    supplierName: string;
    phone: string;
  } | null;
  status: 'NEEDS_REORDER' | 'AT_RISK' | 'SUFFICIENT_STOCK' | 'INSUFFICIENT_SALES_DATA';
  explanation: string;
}

export const ReorderCalculationEngine = {
  calculateRecommendations: (
    products: Product[],
    stocks: Stock[],
    salesRecords: SalesRecord[],
    mappings: SupplierProductMapping[],
    suppliers: Supplier[],
    purchaseOrders: PurchaseOrder[],
    targetCoverageDays: number = 15,
    shopId?: string,
    movements: StockMovement[] = [],
    grns: GRN[] = []
  ): ReorderRecommendation[] => {
    const scopedProducts = filterTenantScoped(products as any[], shopId) as Product[];
    const scopedSales = filterTenantScoped(salesRecords as any[], shopId) as SalesRecord[];
    const scopedMappings = filterTenantScoped(mappings as any[], shopId) as SupplierProductMapping[];
    const scopedSuppliers = filterTenantScoped(suppliers as any[], shopId) as Supplier[];
    const scopedPOs = filterTenantScoped(purchaseOrders as any[], shopId) as PurchaseOrder[];

    return scopedProducts.map(product => {
      // 1 & 2. Canonical Current Stock & Incoming Stock calculation (single source of truth)
      const stockInfo = calculateStockForProduct(
        product.id,
        MAIN_WAREHOUSE_PROJECT_ID,
        movements,
        scopedPOs,
        grns,
        [],
        product.purchasePrice || product.unitPrice || 0,
        stocks,
        shopId
      );
      const currentStock = stockInfo.currentStock;
      const incomingStock = stockInfo.incomingQuantity;
      const effectiveStock = currentStock + incomingStock;

      // 3. Sales History & ADS calculation
      const productSales = scopedSales.filter(r => r.productId === product.id);
      const totalSold = productSales.reduce((sum, r) => sum + (Number(r.quantitySold) || 0), 0);
      
      const distinctDates = new Set(productSales.map(r => r.saleDate ? r.saleDate.substring(0, 10) : '').filter(Boolean));
      const validSalesDays = distinctDates.size;

      if (validSalesDays === 0 || totalSold === 0) {
        return {
          productId: product.id,
          productName: product.name,
          sku: product.sku || '',
          category: product.category || 'General',
          currentStock,
          incomingStock,
          effectiveStock,
          totalSold: 0,
          validSalesDays: 0,
          ads: 0,
          targetCoverageDays,
          targetStock: 0,
          rawNeeded: 0,
          packSize: 1,
          moq: 0,
          leadTimeDays: 2,
          purchasePrice: product.unitPrice || 0,
          recommendedQty: 0,
          estimatedCost: 0,
          preferredSupplier: null,
          status: 'INSUFFICIENT_SALES_DATA',
          explanation: 'Insufficient sales history available to calculate Average Daily Sales (ADS).'
        };
      }

      const ads = totalSold / validSalesDays;
      const targetStock = Math.ceil(ads * targetCoverageDays);
      const rawNeeded = Math.max(0, targetStock - effectiveStock);

      // 4. Supplier Mapping Lookup (Preferred Supplier first)
      const productMappings = scopedMappings.filter(m => m.productId === product.id && m.isActive);
      const preferredMapping = productMappings.find(m => m.isPreferred) || productMappings[0];

      const packSize = preferredMapping && Number(preferredMapping.packSize) > 0 ? Number(preferredMapping.packSize) : 1;
      const moq = preferredMapping ? Number(preferredMapping.minimumOrderQuantity) || 0 : 0;
      const leadTimeDays = preferredMapping ? Number(preferredMapping.leadTimeDays) || 2 : 2;
      const purchasePrice = preferredMapping ? Number(preferredMapping.purchasePrice) || product.unitPrice || 0 : product.unitPrice || 0;

      const supplierObj = preferredMapping ? scopedSuppliers.find(s => s.supplierId === preferredMapping.supplierId && s.isActive) : null;
      const preferredSupplier = supplierObj ? {
        supplierId: supplierObj.supplierId,
        supplierName: supplierObj.supplierName,
        phone: supplierObj.phone
      } : null;

      // 5. Pack size & MOQ adjustment
      let recommendedQty = 0;
      if (rawNeeded > 0) {
        // Round up to pack size multiple
        const packMultiple = Math.ceil(rawNeeded / packSize);
        recommendedQty = packMultiple * packSize;
        // Apply MOQ
        if (recommendedQty < moq) {
          const moqMultiple = Math.ceil(moq / packSize);
          recommendedQty = moqMultiple * packSize;
        }
      }

      const estimatedCost = recommendedQty * purchasePrice;

      // 6. Status determination
      let status: ReorderRecommendation['status'] = 'SUFFICIENT_STOCK';
      if (rawNeeded > 0) {
        status = effectiveStock <= (product.minStockLevel || 5) ? 'NEEDS_REORDER' : 'AT_RISK';
      }

      const explanation = rawNeeded > 0
        ? `Effective stock (${effectiveStock}) is below target stock (${targetStock}) based on Average Daily Sales (ADS: ${ads.toFixed(2)} units/day) over ${validSalesDays} sales days. Recommended reorder: ${recommendedQty} units (rounded to pack size ${packSize}, meeting MOQ ${moq}) from ${preferredSupplier?.supplierName || 'Default Supplier'}.`
        : `Effective stock (${effectiveStock}) meets or exceeds target stock (${targetStock}) based on ADS (${ads.toFixed(2)} units/day). No replenishment needed at this time.`;

      return {
        productId: product.id,
        productName: product.name,
        sku: product.sku || '',
        category: product.category || 'General',
        currentStock,
        incomingStock,
        effectiveStock,
        totalSold,
        validSalesDays,
        ads,
        targetCoverageDays,
        targetStock,
        rawNeeded,
        packSize,
        moq,
        leadTimeDays,
        purchasePrice,
        recommendedQty,
        estimatedCost,
        preferredSupplier,
        status,
        explanation
      };
    });
  }
};
