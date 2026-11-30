import { db } from '@/lib/firebase';
import { collection, getDocs, doc, writeBatch } from 'firebase/firestore';
import { PurchaseOrder } from '@/types';

export const migratePurchaseOrdersGST = async () => {
  const poRef = collection(db, 'purchaseOrders');
  const snapshot = await getDocs(poRef);
  
  if (snapshot.empty) return { success: true, count: 0, message: "No POs found." };

  const batch = writeBatch(db);
  let migratedCount = 0;

  snapshot.forEach((docSnap) => {
    const data = docSnap.data() as PurchaseOrder;
    
    // Calculate values strictly according to:
    // Base PO Amount = Material Subtotal - Discount + Freight + Other Charges
    // GST Amount = Calculated separately, only when GST is explicitly applicable.
    // Do not automatically add GST to every Purchase Order.
    let subtotal = 0;
    const freight = data.freightAmount ?? data.items?.reduce((s, i) => s + (Number(i.freightCharge) || 0), 0) ?? 0;
    const other = data.otherCharges ?? data.items?.reduce((s, i) => s + (Number(i.otherCharges) || 0), 0) ?? 0;
    const discount = data.discountAmount ?? data.items?.reduce((s, i) => s + (Number(i.discountAmount) || 0), 0) ?? 0;
    
    const items = data.items?.map(i => {
      const q = Number(i.quantityOrdered) || 0;
      const u = Number(i.unitPrice) || 0;
      subtotal += (q * u);
      
      return {
        ...i,
        gstPercent: 0,
        gstAmount: 0
      };
    }) || [];

    const basePoAmount = Math.max(0, subtotal - discount + freight + other);
    
    // Only apply GST if explicitly flagged as applicable on the PO
    const isExplicitlyApplicable = data.gstApplicable === true && Number(data.gstAmount) > 0;
    const poGstAmount = isExplicitlyApplicable ? Number(data.gstAmount) : 0;
    const poGstPercent = isExplicitlyApplicable ? Number(data.gstPercent || 0) : 0;
    
    const grandTotal = basePoAmount + poGstAmount;
    const amountPaid = Number(data.amountPaid) || (data.paymentStatus === 'Paid' ? grandTotal : 0);
    const outstandingAmount = Math.max(0, grandTotal - amountPaid);
    
    batch.update(docSnap.ref, {
      items,
      subtotal,
      discountAmount: discount,
      freightAmount: freight,
      otherCharges: other,
      basePoAmount,
      gstApplicable: isExplicitlyApplicable,
      gstPercent: poGstPercent,
      gstAmount: poGstAmount,
      totalAmount: grandTotal,
      grandTotal: grandTotal,
      amountPaid,
      outstandingAmount,
      updatedAt: new Date().toISOString()
    });
    migratedCount++;
  });

  if (migratedCount > 0) {
    await batch.commit();
  }

  return { success: true, count: migratedCount, message: `Migrated and separated GST for ${migratedCount} PO records.` };
};
