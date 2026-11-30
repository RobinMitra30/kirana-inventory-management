import { PurchaseOrder, PaymentStatus } from '@/types';

export const isActivePOForCredit = (po: PurchaseOrder) => {
  if (!po) return false;
  if (po.isDeleted || po.isVoided) return false;
  
  const status = po.status as any;
  return (
    status !== 'VOIDED' &&
    status !== 'CANCELLED' &&
    status !== 'DELETED' &&
    status !== 'REJECTED' &&
    status !== 'DRAFT'
  );
};

export function roundMoney(value: number): number {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

export const calculatePOPaymentDetails = (po: PurchaseOrder) => {
  const totalPoAmount = roundMoney(po.grandTotal || po.totalAmount || 0);
  const validPayments = (po.payments || []).filter(p => !p.isReversed);
  const amountPaid = roundMoney(validPayments.reduce((sum, p) => sum + roundMoney(p.amount), 0));
  const outstandingAmount = roundMoney(Math.max(0, totalPoAmount - amountPaid));
  
  let paymentStatus: PaymentStatus = 'Pending';
  
  if (po.paymentMode === 'Advance') {
    paymentStatus = 'Pending Advance';
  }
  
  if (totalPoAmount > 0) {
    if (amountPaid >= totalPoAmount) {
      paymentStatus = 'Paid';
    } else if (amountPaid > 0) {
      paymentStatus = 'Partially Paid';
    }

    if (paymentStatus !== 'Paid' && po.paymentMode === 'Credit' && po.paymentDueDate) {
      const dueDate = new Date(po.paymentDueDate);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      if (dueDate < today) {
        paymentStatus = 'Overdue';
      }
    }
  }

  const lastPaymentDate = validPayments.length > 0 
    ? [...validPayments].sort((a, b) => new Date(b.paymentDate).getTime() - new Date(a.paymentDate).getTime())[0].paymentDate
    : undefined;

  return { amountPaid, outstandingAmount, paymentStatus, totalPoAmount, lastPaymentDate };
};

export const getMaterialOutstandings = (po: PurchaseOrder) => {
  const details = calculatePOPaymentDetails(po);
  const totalPoAmount = details.totalPoAmount;
  let remainingPaid = details.amountPaid;

  const totalItemBase = (po.items || []).reduce((sum, item) => {
    return sum + (item.quantityOrdered || 0) * (item.unitPrice || 0) - (item.discountAmount || 0);
  }, 0);

  const poExtras = (po.freightAmount || po.freightCharge || 0) + (po.otherCharges || 0) + (po.gstApplicable ? (po.gstAmount || 0) : 0);

  return (po.items || []).map((item, index) => {
    const lineBaseAmount = (item.quantityOrdered || 0) * (item.unitPrice || 0) - (item.discountAmount || 0);
    const proportion = totalItemBase > 0 ? (lineBaseAmount / totalItemBase) : 0;
    
    // Allocate PO-level extra charges to the line item based on its proportion of the base amount
    // Fallback to old item-level gstAmount if it exists (for non-migrated data)
    const allocatedExtras = (poExtras * proportion) + (item.gstAmount || 0) + (item.freightCharge || 0) + (item.otherCharges || 0);
    
    const linePayable = lineBaseAmount + allocatedExtras;

    let linePaidAmount = 0;
    if (index === po.items.length - 1) {
      linePaidAmount = Math.max(0, remainingPaid);
    } else {
      if (totalPoAmount > 0) {
        linePaidAmount = (linePayable / totalPoAmount) * details.amountPaid;
      }
      linePaidAmount = Math.min(linePaidAmount, linePayable, remainingPaid);
      remainingPaid -= linePaidAmount;
    }

    const lineOutstanding = Math.max(0, linePayable - linePaidAmount);
    let paymentStatus = 'Pending';
    if (linePaidAmount >= linePayable && linePayable > 0) {
      paymentStatus = 'Paid';
    } else if (linePaidAmount > 0) {
      paymentStatus = 'Partially Paid';
    }

    if (po.paymentMode === 'Advance' && paymentStatus === 'Pending') {
      paymentStatus = 'Pending Advance';
    }
    
    const pendingQty = Math.max(0, (item.quantityOrdered || 0) - (item.quantityReceived || 0));

    return {
      ...item,
      materialName: item.name || item.productName || item.productId || 'Unknown Material',
      linePayable,
      linePaidAmount,
      lineOutstanding,
      paymentStatus,
      pendingQty
    };
  });
};
