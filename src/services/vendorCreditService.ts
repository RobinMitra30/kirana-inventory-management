
import { PurchaseOrder, Vendor, PaymentStatus } from '@/types';
import { calculatePOPaymentDetails, isActivePOForCredit, getMaterialOutstandings } from '@/utils/paymentUtils';

export const VendorCreditService = {
  /**
   * Returns POs that are eligible for credit calculations.
   * Excludes VOIDED, CANCELLED, DELETED, REJECTED, and DRAFT POs.
   * Also ensures they are either 'Credit' mode OR 'Advance' with 'Pending Advance' status.
   */
  getActiveCreditPOs: (pos: PurchaseOrder[]) => {
    return pos.filter(po => {
      const isEligible = isActivePOForCredit(po);
      if (!isEligible) return false;

      const details = calculatePOPaymentDetails(po);
      const isCredit = po.paymentMode === 'Credit';
      const isPendingAdvance = po.paymentMode === 'Advance' && details.paymentStatus === 'Pending Advance';

      return isCredit || isPendingAdvance;
    });
  },

  /**
   * Calculates comprehensive credit data for a list of vendors and POs.
   */
  calculateVendorCredit: (
    pos: PurchaseOrder[],
    vendors: Vendor[],
    filters: {
      projectId?: string;
      vendorId?: string;
      dateFrom?: string;
      dateTo?: string;
      dueThisMonth?: boolean;
      paymentStatus?: string;
      materialSearch?: string;
      showOutstandingOnly?: boolean;
      products?: any[];
    } = {}
  ) => {
    const {
      projectId = 'ALL',
      vendorId: selectedVendorId = 'ALL',
      dateFrom,
      dateTo,
      dueThisMonth,
      paymentStatus,
      materialSearch,
      showOutstandingOnly,
      products = []
    } = filters;

    const activePos = VendorCreditService.getActiveCreditPOs(pos);
    
    const vData: Record<string, {
      vendor: Vendor;
      pos: PurchaseOrder[];
      totalPurchase: number;
      amountPaid: number;
      outstanding: number;
      overdue: number;
      pendingAdvance: number;
      lastPaymentDate?: string;
    }> = {};

    let totalPurchase = 0;
    let amountPaid = 0;
    let outstanding = 0;
    let overdue = 0;
    let pendingAdvance = 0;
    let vendorsWithOutstanding = 0;
    let totalCreditPos = 0;

    const materials: any[] = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    activePos.forEach(po => {
      const vendor = vendors.find(v => v.id === po.vendorId);
      if (!vendor) return;

      // Basic Filters
      if (projectId !== 'ALL' && po.projectId !== projectId) return;
      if (dateFrom && new Date(po.createdAt) < new Date(dateFrom)) return;
      if (dateTo && new Date(po.createdAt) > new Date(dateTo + 'T23:59:59')) return;

      const details = calculatePOPaymentDetails(po);
      
      let isOverdue = false;
      let isDueThisMonth = false;

      if (po.paymentDueDate) {
        const dueDate = new Date(po.paymentDueDate);
        // Business Rule: VOIDED/CANCELLED/DELETED POs should not contribute to overdue.
        // This is handled by activePos filtering, but we re-verify here.
        isOverdue = dueDate < today && details.outstandingAmount > 0;
        
        if (dueDate.getMonth() === today.getMonth() && dueDate.getFullYear() === today.getFullYear()) {
          isDueThisMonth = true;
        }
      }

      if (dueThisMonth && !isDueThisMonth) return;
      
      if (paymentStatus && paymentStatus !== 'ALL') {
        const pStatus = details.paymentStatus;
        if (paymentStatus === 'Overdue' && !isOverdue) return;
        if (paymentStatus === 'Pending' && pStatus !== 'Pending' && pStatus !== 'Pending Advance') return;
        if (paymentStatus === 'Partial' && pStatus !== 'Partially Paid') return;
        if (paymentStatus === 'Paid' && pStatus !== 'Paid') return;
      }

      // Material Breakdown
      const matLines = getMaterialOutstandings(po).map(ml => {
        const product = products.find(p => p.id === ml.productId);
        const materialName = product?.name || ml.materialName;
        return { ...ml, materialName };
      });
      
      let poMatchesMaterial = false;
      matLines.forEach(ml => {
        const matchesSearch = !materialSearch || ml.materialName.toLowerCase().includes(materialSearch.toLowerCase());
        const matchesOutstanding = !showOutstandingOnly || ml.lineOutstanding > 0;
        
        if (matchesSearch && matchesOutstanding) {
          poMatchesMaterial = true;
          materials.push({
            ...ml,
            poId: po.id,
            poNumber: po.poNumber,
            vendorId: vendor.id,
            vendorName: vendor.name,
            paymentMode: po.paymentMode
          });
        }
      });

      // Filter by Material Search if active
      if (materialSearch && !poMatchesMaterial) return;

      // Outstanding Only Filter
      if (showOutstandingOnly && details.outstandingAmount <= 0) return;
      
      // Vendor Filter
      if (selectedVendorId !== 'ALL' && selectedVendorId !== vendor.id) return;

      if (!vData[po.vendorId]) {
        vData[po.vendorId] = {
          vendor,
          pos: [],
          totalPurchase: 0,
          amountPaid: 0,
          outstanding: 0,
          overdue: 0,
          pendingAdvance: 0,
          lastPaymentDate: undefined
        };
      }

      vData[po.vendorId].pos.push(po);
      vData[po.vendorId].totalPurchase += details.totalPoAmount;
      vData[po.vendorId].amountPaid += details.amountPaid;

      if (po.paymentMode === 'Credit') {
        vData[po.vendorId].outstanding += details.outstandingAmount;
        if (isOverdue) {
          vData[po.vendorId].overdue += details.outstandingAmount;
        }
      } else if (po.paymentMode === 'Advance' && details.paymentStatus === 'Pending Advance') {
        vData[po.vendorId].pendingAdvance += details.outstandingAmount;
      }

      if (details.lastPaymentDate) {
        const currLast = vData[po.vendorId].lastPaymentDate;
        if (!currLast || new Date(details.lastPaymentDate) > new Date(currLast)) {
          vData[po.vendorId].lastPaymentDate = details.lastPaymentDate;
        }
      }
    });

    const vList = Object.values(vData).sort((a, b) => b.outstanding - a.outstanding);

    vList.forEach(curr => {
      totalPurchase += curr.totalPurchase;
      amountPaid += curr.amountPaid;
      outstanding += curr.outstanding;
      pendingAdvance += curr.pendingAdvance;
      overdue += curr.overdue;
      if (curr.outstanding > 0) vendorsWithOutstanding++;
      totalCreditPos += curr.pos.filter(p => p.paymentMode === 'Credit').length;
    });

    return {
      vendorData: vList,
      globalKpis: { 
        totalPurchase, 
        amountPaid, 
        outstanding, 
        pendingAdvance, 
        overdue, 
        vendorsWithOutstanding, 
        totalCreditPos 
      },
      allMaterialOutstandings: materials
    };
  },

  /**
   * Calculates outstanding amount for a specific vendor.
   */
  calculateVendorOutstanding: (vendorId: string, pos: PurchaseOrder[]) => {
    const activeVendorPos = VendorCreditService.getActiveCreditPOs(pos).filter(po => po.vendorId === vendorId);
    return activeVendorPos.reduce((sum, po) => {
      if (po.paymentMode !== 'Credit') return sum;
      const { outstandingAmount } = calculatePOPaymentDetails(po);
      return sum + outstandingAmount;
    }, 0);
  },

  /**
   * Calculates outstanding amount for all vendors.
   */
  calculateAllVendorsOutstanding: (pos: PurchaseOrder[]) => {
    const activePos = VendorCreditService.getActiveCreditPOs(pos);
    const outMap: Record<string, number> = {};
    activePos.forEach(po => {
      if (po.paymentMode !== 'Credit') return;
      const { outstandingAmount } = calculatePOPaymentDetails(po);
      outMap[po.vendorId] = (outMap[po.vendorId] || 0) + outstandingAmount;
    });
    return outMap;
  },

  /**
   * Calculates overdue amount for a specific vendor.
   */
  calculateVendorOverdue: (vendorId: string, pos: PurchaseOrder[]) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const activeVendorPos = VendorCreditService.getActiveCreditPOs(pos).filter(po => po.vendorId === vendorId);
    
    return activeVendorPos.reduce((sum, po) => {
      if (po.paymentMode !== 'Credit' || !po.paymentDueDate) return sum;
      const { outstandingAmount } = calculatePOPaymentDetails(po);
      const dueDate = new Date(po.paymentDueDate);
      if (dueDate < today && outstandingAmount > 0) {
        return sum + outstandingAmount;
      }
      return sum;
    }, 0);
  }
};
