import { db } from '../lib/firebase';
import { collection, query, where, getDocs, Timestamp, doc, getDoc } from 'firebase/firestore';
import { VendorKPI, PurchaseOrder, GRN, ReturnToVendor, Vendor } from '../types';
import { isActivePOForCredit } from '../utils/paymentUtils';

const safeDate = (dateField: any): Date | null => {
    if (!dateField) return null;
    if (dateField instanceof Timestamp) return dateField.toDate();
    const d = new Date(dateField);
    return isNaN(d.getTime()) ? null : d;
};

export const KPIService = {
  getVendor: async (vendorId: string): Promise<Vendor | null> => {
    const docRef = doc(db, 'vendors', vendorId);
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
        return { id: docSnap.id, ...docSnap.data() } as Vendor;
    }
    return null;
  },
  calculateVendorKPI: async (vendorId: string): Promise<VendorKPI> => {
    const pos = await getDocs(query(collection(db, 'purchaseOrders'), where('vendorId', '==', vendorId)));
    const vendorPOs = pos.docs
      .map(d => ({ id: d.id, ...d.data() } as PurchaseOrder))
      .filter(po => isActivePOForCredit(po));

    const grns = await getDocs(query(collection(db, 'grns'), where('vendorId', '==', vendorId)));
    const vendorGRNs = grns.docs.map(d => ({ id: d.id, ...d.data() } as GRN));

    const rtv = await getDocs(query(collection(db, 'returnsToVendor'), where('vendorId', '==', vendorId)));
    const vendorRTVs = rtv.docs.map(d => ({ id: d.id, ...d.data() } as ReturnToVendor));

    const totalPurchaseOrders = vendorPOs.length;
    const totalPurchaseValue = vendorPOs.reduce((acc, po) => acc + po.totalAmount, 0);
    
    let qcPassed = 0;
    let totalGRNs = 0;
    let returnedQty = 0;
    let purchasedQty = 0;

    const deliveryDetails = vendorGRNs.map(grn => {
        const po = vendorPOs.find(p => p.id === grn.poId);
        const expectedDate = safeDate(po?.createdAt);
        const actualDate = safeDate(grn.createdAt);
        
        let delayDays = 0;
        if (expectedDate && actualDate) {
            delayDays = Math.max(0, Math.floor((actualDate.getTime() - expectedDate.getTime()) / (1000 * 60 * 60 * 24)));
        }

        return { 
            poId: po?.id || '', 
            poNumber: po?.poNumber || '', 
            expectedDate: expectedDate ? expectedDate.toISOString() : 'N/A', 
            actualDate: actualDate ? actualDate.toISOString() : 'N/A', 
            delayDays 
        };
    });

    const qualityDetails = vendorGRNs.map(grn => {
        const rejectedQty = grn.items.reduce((acc, item) => acc + item.rejectedQuantity, 0);
        return { grnId: grn.id, grnNumber: grn.grnNumber, qcStatus: grn.qcStatus, rejectedQty };
    });

    const returnDetails = vendorRTVs.map(rtv => ({ rtvId: rtv.id, rtvNumber: rtv.rtvNumber, productId: rtv.productId, qty: rtv.quantity, reason: rtv.reason }));
    const reliabilityDetails = vendorPOs.map(po => ({ poId: po.id, poNumber: po.poNumber, status: po.status }));

    const qualityScore = vendorGRNs.length > 0 ? (vendorGRNs.filter(g => g.qcStatus === 'PASSED').length / vendorGRNs.length) * 100 : 100;
    const deliveryScore = 85; // Simplification
    const priceScore = 90; // Simplification
    const reliabilityScore = 95; // Simplification
    const returnScore = 98; // Simplification

    const score = (priceScore * 0.3) + (deliveryScore * 0.25) + (qualityScore * 0.2) + (reliabilityScore * 0.15) + (returnScore * 0.1);

    return {
        vendorId,
        totalPurchaseOrders,
        totalPurchaseValue,
        totalMaterialsSupplied: 0,
        onTimeDeliveries: 0,
        lateDeliveries: 0,
        totalDeliveries: vendorGRNs.length,
        qcPassed,
        totalGRNs: vendorGRNs.length,
        returnedQty,
        purchasedQty,
        priceVariations: [],
        projectsServed: [],
        lastPurchaseDate: '',
        score,
        rating: score >= 90 ? 5 : score >= 75 ? 4 : score >= 60 ? 3 : score >= 40 ? 2 : 1,
        status: score >= 90 ? 'Excellent' : score >= 75 ? 'Good' : score >= 60 ? 'Average' : score >= 40 ? 'Poor' : 'Blacklisted',
        breakdown: {
            priceScore,
            deliveryScore,
            qualityScore,
            reliabilityScore,
            returnScore,
            deliveryDetails,
            qualityDetails,
            priceDetails: [],
            returnDetails,
            reliabilityDetails
        }
    };
  },
};
