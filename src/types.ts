export type PaymentMode = 'Advance' | 'Credit';
export type PaymentMethod = 'Bank Transfer' | 'UPI' | 'Cheque' | 'Cash' | 'Other';
export type PaymentStatus = 'Pending' | 'Pending Advance' | 'Partially Paid' | 'Paid' | 'Overdue';

export interface PaymentRecord {
  id: string;
  amount: number;
  paymentDate: string;
  paymentMethod: PaymentMethod;
  referenceNumber?: string;
  remarks?: string;
  recordedByUserId: string;
  recordedByName: string;
  recordedAt: string;
  isReversed?: boolean;
  reversalReason?: string;
  reversedByUserId?: string;
  reversedByName?: string;
  reversedAt?: string;
}

export const MAIN_WAREHOUSE_PROJECT_ID = 'MAIN_WAREHOUSE';

export function isWarehouseProject(project: { id: string; name?: string } | null | undefined): boolean {
  if (!project) return false;
  if (project.id === MAIN_WAREHOUSE_PROJECT_ID) return true;
  const name = project.name?.toLowerCase() || '';
  const id = project.id?.toLowerCase() || '';
  return (
    name.includes('warehouse') ||
    name.includes('store-01') ||
    id.includes('warehouse') ||
    id.includes('store-01')
  );
}

export enum UserRole {
  ADMIN = 'ADMIN',
  MANAGER = 'MANAGER',
  SUPERVISOR = 'SUPERVISOR',
  PROJECT_MANAGER = 'PROJECT_MANAGER',
  PURCHASE_MANAGER = 'PURCHASE_MANAGER',
  PROCUREMENT_MANAGER = 'PROCUREMENT_MANAGER',
  SITE_SUPERVISOR = 'SITE_SUPERVISOR',
  QUALITY_ENGINEER = 'QUALITY_ENGINEER',
  STORE_KEEPER = 'STORE_KEEPER',
  ACCOUNTANT = 'ACCOUNTANT',
  SAFETY_OFFICER = 'SAFETY_OFFICER',
  ESTIMATOR = 'ESTIMATOR',
  OWNER = 'OWNER',
  STAFF = 'STAFF',
  DEMO = 'DEMO'
}

export enum ShopRole {
  OWNER = 'OWNER',
  MANAGER = 'MANAGER',
  STAFF = 'STAFF',
  DEMO = 'DEMO'
}

export interface Shop {
  shopId: string;
  shopName: string;
  ownerUid: string;
  phone: string;
  address?: string;
  createdAt: string;
  updatedAt: string;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface ShopMembership {
  shopId: string;
  uid: string;
  role: ShopRole;
  status: 'ACTIVE' | 'INACTIVE';
  createdAt: string;
}

export interface EnterpriseAuditLog {
  id?: string;
  timestamp: any;
  userId: string;
  userName: string;
  userRole: string;
  action: string;
  recordType: string;
  recordId: string;
  projectId?: string;
  beforeState?: any;
  afterState?: any;
  reason?: string;
  details?: string;
}

export interface UserProfile {
  uid: string;
  email: string;
  name: string;
  shopId?: string;
  role: ShopRole | UserRole;
  status?: 'ACTIVE' | 'INACTIVE';
  assignedProjects?: string[];
  createdAt: string;
  updatedAt?: string;
}

export interface Project {
  id: string;
  name: string;
  location: string;
  status: 'ACTIVE' | 'ON_HOLD' | 'COMPLETED';
  budget: number;
  managerId: string;
  startDate?: string;
  endDate?: string;
  progress?: number;
  isDemo?: boolean;
  createdAt: string;
  estimatedCost?: number;
  costPerSqft?: number;
  builtupArea?: number;
  budgetStatus?: 'Estimated' | 'Approved';
  currentBoqId?: string;
  latestBoqVersion?: string;
  lastBoqUpdatedDate?: any;
}

export interface Vendor {
  id: string;
  shopId?: string;
  name: string;
  contactPerson: string;
  email: string;
  phone: string;
  address: string;
  gstNumber?: string;
  categories: string[];
  rating: number;
  status: 'ACTIVE' | 'INACTIVE';
  isActive?: boolean;
  code?: string;
  type?: string;
  defaultPaymentMode?: PaymentMode;
  alternatePhone?: string;
  panNumber?: string;
  city?: string;
  state?: string;
  country?: string;
  pincode?: string;
  paymentTerms?: string;
  creditLimit?: number;
  leadTime?: number;
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
  upiId?: string;
  notes?: string;
  documents?: {
    gstCertificate?: string;
    panCard?: string;
    cancelledCheque?: string;
    vendorAgreement?: string;
    others?: Array<{ name: string; url: string; uploadedAt: string }>;
  };
}

export interface VendorKPI {
  vendorId: string;
  totalPurchaseOrders: number;
  totalPurchaseValue: number;
  totalMaterialsSupplied: number;
  onTimeDeliveries: number;
  lateDeliveries: number;
  totalDeliveries: number;
  qcPassed: number;
  totalGRNs: number;
  returnedQty: number;
  purchasedQty: number;
  priceVariations: number[];
  projectsServed: string[];
  lastPurchaseDate: string;
  // Computed
  score: number;
  rating: number;
  status: 'Excellent' | 'Good' | 'Average' | 'Poor' | 'Blacklisted';
  breakdown: KPIBreakdown;
}

export interface KPIBreakdown {
  priceScore: number;
  deliveryScore: number;
  qualityScore: number;
  reliabilityScore: number;
  returnScore: number;
  deliveryDetails: { poId: string; poNumber: string; expectedDate: string; actualDate: string; delayDays: number }[];
  qualityDetails: { grnId: string; grnNumber: string; qcStatus: string; rejectedQty: number }[];
  priceDetails: { productId: string; productName: string; unitPrice: number; marketPrice: number; variance: number }[];
  returnDetails: { rtvId: string; rtvNumber: string; productId: string; qty: number; reason: string }[];
  reliabilityDetails: { poId: string; poNumber: string; status: string; }[];
}

export interface Product {
  id: string;
  shopId?: string;
  sku: string;
  name: string;
  brand?: string;
  size?: string;
  category: string;
  subcategory: string;
  uom: string;
  minStockLevel: number;
  reorderLevel?: number;
  description: string;
  unitPrice: number;
  purchasePrice?: number;
  sellingPrice?: number;
  gstPercent?: number;
  openingStock?: number;
  supplierName?: string;
  supplierId?: string;
  preferredSupplierId?: string;
  status?: string;
  isActive?: boolean;
  isDeleted?: boolean;
  createdAt?: string;
  updatedAt?: string;
  barcode?: string;
  hsnCode?: string;
  materialType?: string;
  isBatchControlled?: boolean;
  isSerialControlled?: boolean;
  isBatchTracked?: boolean;
  isSerialTracked?: boolean;
  batchControlled?: boolean;
  serialControlled?: boolean;
}

export interface MDMCategory {
  id: string;
  name: string;
}

export interface MDMSubcategory {
  id: string;
  name: string;
  categoryId: string;
  categoryName: string;
}

export interface MDMMaterialType {
  id: string;
  name: string;
  subcategoryId: string;
  subcategoryName: string;
}

export interface MDMUOM {
  id: string;
  name: string;
}

export interface MDMSize {
  id: string;
  name: string;
  subcategoryId: string;
  subcategoryName: string;
}

export interface Stock {
  id: string;
  productId: string;
  projectId: string;
  warehouseId?: string;
  physicalStock: number;
  quantity?: number;
  reservedStock: number;
  availableStock: number; // Computed: physicalStock - reservedStock
  unitCost?: number;
  inventoryValue?: number;
  lastUpdated: string;
  uom?: string;
}

export interface Reservation {
  id: string;
  projectId: string;
  projectName: string;
  clientName?: string;
  boqId?: string;
  mrId: string;
  mrNumber?: string;
  materialId: string;
  materialName: string;
  category: string;
  unit: string;
  requestedQty: number;
  reservedQty: number;
  availableQty: number;
  shortageQty: number;
  warehouseId: string;
  binLocation?: string;
  expectedDelivery?: string;
  userId: string;
  userName?: string;
  status: 'Pending' | 'Reserved' | 'Partially Reserved' | 'Waiting Procurement' | 'Issued' | 'Released' | 'Cancelled' | 'Expired';
  reservedAt: string;
  expiresAt?: string;
  notes?: string;
}

export interface LineItem {
  productId: string;
  productName?: string;
  quantity: number;
  quantityReceived?: number;
  receivedQuantity?: number;
  quantityRequested?: number;
  uom?: string;
  warehouseStock?: number;
  shortage?: number;
  warehouseFulfillmentQuantity?: number;
  procurementQuantity?: number;
  issueCompleted?: boolean;
  warehouseIssuedQty?: number;
  reservedQty?: number;
  status?: string;
  issuedAt?: string;
  issuedBy?: string;
  issuedQty?: number;
  deliveredQty?: number;
  pendingQty?: number;
}



export interface POLineItem {
  productId: string;
  productName?: string;
  name?: string;
  brand?: string;
  sku?: string;
  quantityOrdered: number;
  quantityReceived: number;
  uom?: string;
  unitPrice: number;
  currency?: string;
  gstPercent?: number;
  gstAmount?: number;
  discountPercent?: number;
  discountAmount?: number;
  freightCharge?: number;
  otherCharges?: number;
  lineTotal?: number;
  previousPrice?: number;
  priceVariance?: number;
  priceStatus?: 'lower' | 'similar' | 'higher';
}

export interface POApprovalEvent {
  stage: string;
  approverName: string;
  approverUserId: string;
  date: string;
  action: string;
  remarks?: string;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  prId?: string;
  linkedMrNumber?: string;
  vendorId: string;
  vendorName?: string;
  projectId: string;
  shopId?: string;
  status: 'DRAFT' | 'PENDING' | 'PRICE_VERIFICATION_REQUIRED' | 'APPROVED' | 'SHIPPED' | 'PARTIAL_RECEIVED' | 'PARTIALLY_RECEIVED' | 'FULLY_RECEIVED' | 'RECEIVED' | 'CLOSED' | 'REJECTED' | 'CANCELLED' | 'VOIDED';
  items: POLineItem[];
  taxPercent: number;
  discountAmount: number;
  freightAmount?: number;
  otherCharges?: number;
  totalAmount: number;
  createdAt: string;
  poDate?: string;
  // Payment tracking
  paymentMode?: PaymentMode;
  paymentDueDate?: string;
  payments?: PaymentRecord[];
  paymentStatus?: PaymentStatus;
  amountPaid?: number;
  outstandingAmount?: number;
  // Approval accountability
  approvedByUserId?: string;
  approvedByName?: string;
  approvedAt?: string;
  approvalHistory?: POApprovalEvent[];
  priceVerification?: {
    highestPercentageIncrease: number;
    reason?: string;
    approvedBy?: string;
    approvedByName?: string;
    approvalTime?: string;
    flaggedItems?: {
      productId: string;
      productName: string;
      currentPrice: number;
      previousPrice: number;
      percentageIncrease: number;
    }[];
  };
  // Added fields for enterprise pricing
  unitPrice?: number;
  subtotal?: number;
  
  // GST fields
  gstApplicable?: boolean;
  gstPercent?: number;
  gstAmount?: number;
  basePoAmount?: number;
  discountPercent?: number;
  freightCharge?: number;
  grandTotal?: number;
  priceComparison?: string;
  previousPrice?: number;
  priceVariance?: number;
  priceStatus?: 'lower' | 'similar' | 'higher';
  // Accountability & Deletion
  isDeleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  deletedByName?: string;
  deleteReason?: string;
  isVoided?: boolean;
  voidedAt?: string;
  voidedBy?: string;
  voidedByName?: string;
  voidReason?: string;
  // Invoice Document & Amount Verification
  invoiceAttachment?: POInvoiceAttachment;
}

export interface POInvoiceAttachment {
  fileData: string; // Base64 data URL
  fileName: string;
  fileType: string; // 'application/pdf' or image mime type
  fileSize?: number;
  uploadedAt: string;
  uploadedBy?: string;
  uploadedByName?: string;
  invoiceNumber?: string;
  invoiceAmount?: number;
  notes?: string;
}

export interface PODeletionAudit {
  id: string;
  poId: string;
  poNumber: string;
  vendorId: string;
  projectId: string;
  totalAmount: number;
  status: string;
  deletedBy: string;
  deletedByName: string;
  deletedAt: string;
  reason: string;
  action: 'VOIDED' | 'DELETED';
  dependencies: {
    grnCount: number;
    dcCount: number;
    smCount: number;
  };
}

export enum ReceiptType {
  VENDOR_TO_WAREHOUSE = 'VENDOR_TO_WAREHOUSE',
  WAREHOUSE_TRANSFER = 'WAREHOUSE_TRANSFER',
  DIRECT_SITE_DELIVERY = 'DIRECT_SITE_DELIVERY',
  MAIN_WAREHOUSE_TO_SITE = 'MAIN_WAREHOUSE_TO_SITE',
  SITE_TO_SITE_TRANSFER = 'SITE_TO_SITE_TRANSFER',
  SITE_RETURN_TO_WAREHOUSE = 'SITE_RETURN_TO_WAREHOUSE',
  PURCHASE_ORDER = 'PURCHASE_ORDER',
  DIRECT_PURCHASE = 'DIRECT_PURCHASE',
  LOCAL_PURCHASE = 'LOCAL_PURCHASE',
  VENDOR_DELIVERY = 'VENDOR_DELIVERY'
}

export interface GRNLineItem {
  productId: string;
  name?: string;
  productName?: string;
  brand?: string;
  sku?: string;
  orderedQuantity: number;
  dispatchQuantity?: number;
  receivedQuantity: number;
  rejectedQuantity: number;
  remainingQuantity?: number;
  previouslyReceivedQuantity?: number;
  deliveredQuantity?: number;
  uom?: string;
  batch?: string;
  unitCost?: number;
  qcStatus: 'PASSED' | 'FAILED';
  varianceType?: 'NONE' | 'SHORT_SUPPLY' | 'TRANSIT_DAMAGE' | 'EXCESS_QUANTITY';
  remarks?: string;
}

export interface VendorDeliveryDocument {
  id?: string;
  poId: string;
  poNumber: string;
  vendorId: string;
  vendorName?: string;
  projectId: string;
  projectName?: string;
  vendorDcNumber: string;
  vendorDcDate: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  transporter?: string;
  vehicleNumber?: string;
  lrNumber?: string;
  attachments?: Array<{ name: string; url: string }>;
  remarks?: string;
  status?: 'RECEIVED' | 'LINKED_TO_GRN';
  grnId?: string;
  grnNumber?: string;
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
}

export interface GRN {
  id: string;
  grnNumber: string;
  poId: string;
  prId?: string;
  dcId?: string;
  dcNumber?: string;
  projectId: string;
  vendorId: string;
  challanNumber: string;
  challanUrl?: string;
  vendorDcNumber?: string;
  vendorDcDate?: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  transporter?: string;
  vehicleNumber?: string;
  lrNumber?: string;
  attachments?: Array<{ name: string; url: string }>;
  receiptType: ReceiptType;
  items: GRNLineItem[];
  qcStatus: 'PENDING' | 'PASSED' | 'FAILED' | 'PARTIAL';
  qcRemarks?: string;
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
  receivedBy: string;
  approvedBy?: string;
  siteLocation: string;
  createdAt: string;
  deliveryDate?: string;
  virtualReceiptId?: string;
  inventoryFlow?: {
    grnStage?: { status: string; quantity: number; uom?: string; date: string; user: string; referenceId: string };
    virtualReceiptStage?: { status: string; quantity: number; uom?: string; date: string; user: string; referenceId: string };
    warehouseIssueStage?: { status: string; quantity: number; uom?: string; date?: string; user?: string; referenceId: string };
    siteInventoryStage?: { status: string; quantity: number; uom?: string; date?: string; user?: string; referenceId: string };
  };
  isSiteGRN?: boolean;
  discrepanciesDetected?: string[];
  remarks?: string;
}

export interface VirtualWarehouseReceipt {
  id: string;
  receiptType: 'VIRTUAL' | 'PHYSICAL';
  sourceType: 'GRN' | 'PO';
  sourceId: string; // GRN ID
  grnNumber: string;
  poId: string;
  poNumber?: string;
  projectId: string;
  projectName?: string;
  siteId?: string;
  siteName?: string;
  productId: string;
  productName?: string;
  sku?: string;
  quantity: number;
  uom: string;
  unitCost: number;
  totalValue: number;
  receivedBy: string;
  receivedAt: string;
  deliveryDate?: string;
  vendorId?: string;
  vendorName?: string;
  status: 'RECEIVED' | 'PENDING' | 'ISSUED' | 'CANCELLED';
  issueReferenceId?: string;
  createdAt: string;
}

export enum MovementType {
  STOCK_IN = 'STOCK_IN',
  STOCK_OUT = 'STOCK_OUT',
  PURCHASE_ENTRY = 'PURCHASE_ENTRY',
  GRN_ENTRY = 'GRN_ENTRY',
  MATERIAL_ISSUE = 'MATERIAL_ISSUE',
  SITE_TRANSFER = 'SITE_TRANSFER',
  RETURN_TO_STORE = 'RETURN_TO_STORE',
  RETURN_TO_VENDOR = 'RETURN_TO_VENDOR',
  DAMAGE_ENTRY = 'DAMAGE_ENTRY',
  SCRAP_ENTRY = 'SCRAP_ENTRY',
  ADJUSTMENT_ENTRY = 'ADJUSTMENT_ENTRY',
  CONSUMPTION_ENTRY = 'CONSUMPTION_ENTRY',
  CONSUMPTION = 'CONSUMPTION',
  STOCK_RESERVED = 'STOCK_RESERVED',
  PURCHASE_RECEIPT = 'PURCHASE_RECEIPT',
  VIRTUAL_WAREHOUSE_RECEIPT = 'VIRTUAL_WAREHOUSE_RECEIPT',
  ISSUE_TO_SITE = 'ISSUE_TO_SITE',
  WAREHOUSE_TO_SITE = 'WAREHOUSE_TO_SITE',
  SITE_RECEIPT = 'SITE_RECEIPT',
  RETURN_REQUEST = 'RETURN_REQUEST',
  RETURN_APPROVED = 'RETURN_APPROVED',
  RETURN_TO_WAREHOUSE = 'RETURN_TO_WAREHOUSE',
  RETURN_FROM_SITE = 'RETURN_FROM_SITE',
  DAMAGED_RETURN = 'DAMAGED_RETURN',
  EXCESS_RETURN = 'EXCESS_RETURN',
  MATERIAL_REQUEST = 'MATERIAL_REQUEST',
  MR_APPROVED = 'MR_APPROVED',
  MR_REJECTED = 'MR_REJECTED',
  PR_CREATED = 'PR_CREATED',
  PR_APPROVED = 'PR_APPROVED',
  PR_REJECTED = 'PR_REJECTED',
  PO_CREATED = 'PO_CREATED',
  INCOMING_STOCK = 'INCOMING_STOCK',
  DIRECT_SITE_DELIVERY = 'DIRECT_SITE_DELIVERY',
  DIRECT_SITE_DELIVERY_VIRTUAL = 'DIRECT_SITE_DELIVERY_VIRTUAL',
  WAREHOUSE_RECEIPT = 'WAREHOUSE_RECEIPT',
  EMERGENCY_PROCUREMENT = 'EMERGENCY_PROCUREMENT',
  WAREHOUSE_FULFILLMENT = 'WAREHOUSE_FULFILLMENT',
  DIRECT_WAREHOUSE_ISSUE = 'DIRECT_WAREHOUSE_ISSUE',
  OPENING_STOCK = 'OPENING_STOCK',
  MANUAL_ADDITION = 'MANUAL_ADDITION',
  STOCK_ADJUSTMENT = 'STOCK_ADJUSTMENT',
  STOCK_CORRECTION = 'STOCK_CORRECTION',
  VENDOR_DIRECT_ENTRY = 'VENDOR_DIRECT_ENTRY',
  EMERGENCY_PURCHASE = 'EMERGENCY_PURCHASE',
  LOCAL_PURCHASE = 'LOCAL_PURCHASE',
  PHYSICAL_VERIFICATION = 'PHYSICAL_VERIFICATION',
  WAREHOUSE_TRANSFER = 'WAREHOUSE_TRANSFER',
  CLIENT_SUPPLIED_MATERIAL = 'CLIENT_SUPPLIED_MATERIAL',
  RETURNED_MATERIAL = 'RETURNED_MATERIAL',
  IN = 'IN', // Legacy
  OUT = 'OUT', // Legacy
  ADJUSTMENT = 'ADJUSTMENT', // Legacy
  SALE_OUT = 'SALE_OUT',
  RETURN_IN = 'RETURN_IN'
}

export interface StockMovement {
  id: string;
  productId: string;
  productName: string;
  size?: string;
  sku: string;
  projectId: string;
  projectName: string;
  type: MovementType;
  quantity: number; // Positive for IN, Negative for OUT
  currentStock: number; // Balance after movement
  uom?: string;
  location?: string;
  department?: string;
  userName: string;
  userId: string;
  referenceId?: string;
  referenceType?: string;
  referenceNumber?: string;
  unitCost?: number;
  vendor?: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  sourceProjectId?: string;
  sourceProjectName?: string;
  destinationProjectId?: string;
  destinationProjectName?: string;
  remarks?: string;
  createdAt: string;
}

export interface ReturnToStore {
  id: string;
  returnNumber: string;
  productId: string;
  productName: string;
  size?: string;
  quantity: number;
  projectId: string;
  projectName: string;
  department: string;
  employeeName: string;
  condition: 'GOOD' | 'DAMAGED' | 'UNUSABLE';
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  approvedBy?: string;
  imageUrls?: string[];
  createdAt: string;
}

export type PurchaseReturnReasonCategory =
  | 'Damaged Goods'
  | 'Expired Products'
  | 'Wrong Product Received'
  | 'Excess Quantity'
  | 'Quality Issue'
  | 'Other';

export interface PurchaseReturnLineItem {
  productId: string;
  productName: string;
  sku?: string;
  uom?: string;
  receivedQty: number;
  previouslyReturnedQty: number;
  availableReturnQty: number;
  returnQty: number;
  purchasePrice: number;
  lineTotal: number;
}

export interface ReturnToVendor {
  id: string;
  shopId?: string;
  rtvNumber: string;
  returnNumber?: string;
  vendorId: string;
  vendorName: string;
  supplierId?: string;
  supplierName?: string;
  productId: string;
  productName: string;
  sku?: string;
  size?: string;
  quantity: number;
  projectId: string;
  projectName: string;
  reason: string;
  reasonCategory?: PurchaseReturnReasonCategory;
  remarks?: string;
  damageStatus: boolean;
  sourceType?: 'PO' | 'GRN' | 'MANUAL';
  poId?: string;
  poNumber?: string;
  grnId?: string;
  grnNumber?: string;
  poRef?: string;
  grnRef?: string;
  returnDate?: string;
  items?: PurchaseReturnLineItem[];
  totalQuantity?: number;
  totalReturnValue?: number;
  status: 'PENDING' | 'APPROVED' | 'COMPLETED' | 'REJECTED';
  approvedBy?: string;
  approvedByName?: string;
  createdBy?: string;
  createdByName?: string;
  idempotencyKey?: string;
  imageUrls?: string[];
  createdAt: string;
  completedAt?: string;
}

export interface ProjectReturn {
  id: string;
  returnNumber: string;
  projectId: string;
  projectName: string;
  productId: string;
  productName: string;
  size?: string;
  uom?: string;
  issuedQuantity: number;
  currentSiteStock: number;
  returnQuantity: number;
  returnType: 'UNUSED_MATERIAL' | 'EXCESS_MATERIAL' | 'DAMAGED_MATERIAL' | 'WRONG_MATERIAL';
  condition: string;
  remarks: string;
  photoUrls: string[];
  status: 'DRAFT' | 'SUBMITTED' | 'WAREHOUSE_REVIEW' | 'APPROVED' | 'RETURNED' | 'REJECTED' | 'CANCELLED';
  requesterId: string;
  requesterName: string;
  reviewerId?: string;
  reviewerName?: string;
  reviewRemarks?: string;
  approvedQuantity?: number;
  createdAt: string;
  updatedAt: string;
  history: Array<{
    status: string;
    userId: string;
    userName: string;
    timestamp: string;
    notes?: string;
  }>;
}

export interface StockDetail {
  productId: string;
  receivedQuantity: number;
  usedQuantity: number;
  remainingBalance: number;
}

export interface WorkDetail {
  workType: string;
  totalWork: number;
  unitOfWork: string;
  todayWork: number;
  balanceWork: number;
  progressPercent: number;
  drawingReceived: boolean;
}

export interface WorkTimeline {
  workType: string;
  startDate: string;
  endDate: string;
  completionDay?: string;
  remark?: string;
}

export interface WorkerDetail {
  workType: string;
  contractorName: string;
  skilledWorkers: number;
  nonSkilledWorkers: number;
  requiredWorkers: number;
}

export interface DailyReport {
  id: string;
  projectId: string;
  projectName?: string;
  siteInchargeName?: string;
  date: string;
  supervisorId: string;
  supervisorName?: string;
  stockDetails: StockDetail[];
  workDetails: WorkDetail[];
  workTimelines: WorkTimeline[];
  workerDetails: WorkerDetail[];
  issues: string;
  photoUrls: string[];
  signature: string;
  status: 'DRAFT' | 'SUBMITTED' | 'REVIEWED' | 'APPROVED';
  createdAt: string;
  updatedAt?: string;
  pdfUrl?: string;
}

export interface SiteTask {
  id: string;
  projectId: string;
  title: string;
  description: string;
  assignedTo: string;
  dueDate: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  status: 'TODO' | 'IN_PROGRESS' | 'COMPLETED' | 'ON_HOLD';
  createdBy: string;
  createdAt: string;
  comments?: Array<{
    id: string;
    text: string;
    createdBy: string;
    createdAt: string;
  }>;
}

export interface ProjectIssue {
  id: string;
  projectId: string;
  title: string;
  description: string;
  category: 'MATERIAL' | 'LABOR' | 'WEATHER' | 'MACHINERY' | 'SAFETY' | 'OTHER';
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status: 'OPEN' | 'RESOLVED';
  reportedBy: string;
  assignedTo?: string;
  resolutionNotes?: string;
  createdAt: string;
  resolvedAt?: string;
}

export interface MaterialPriceHistoryRecord {
  id: string;
  materialId: string;
  materialName: string;
  size?: string;
  sku: string;
  vendorId: string;
  vendorName: string;
  projectId: string;
  projectName: string;
  poNumber: string;
  poId: string;
  grnNumber: string;
  grnId: string;
  purchaseDate: string;
  unitPrice: number;
  quantity: number;
  totalAmount: number;
  currency: string;
  createdBy: string;
  createdAt: string;
}

export interface MRLineItem {
  productId: string;
  productName: string;
  size?: string;
  quantityRequested: number;
  quantityAvailable?: number;
  shortage?: number;
  warehouseStock?: number;
  warehouseFulfillmentQuantity?: number;
  procurementQuantity?: number;
  fulfillmentType?: 'FULL_WAREHOUSE' | 'PARTIAL_PROCUREMENT' | 'FULL_PROCUREMENT';
}

export interface MaterialRequirement {
  id: string;
  mrNumber: string;
  projectId: string;
  projectName: string;
  requesterId: string;
  requesterName: string;
  status: 'DRAFT' | 'PENDING' | 'APPROVED' | 'ISSUED' | 'REJECTED';
  fulfillmentStatus?: 'FULFILLABLE' | 'SHORTAGE' | 'PARTIAL';
  approvalRemarks?: string;
  approvedBy?: string;
  approvedAt?: string;
  issuedBy?: string;
  issuedAt?: string;
  urgency?: 'LOW' | 'MEDIUM' | 'HIGH' | 'EMERGENCY';
  site?: string;
  requiredDate?: string;
  items: MRLineItem[];
  remarks?: string;
  createdAt: string;
  updatedAt?: string;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export enum DCType {
  INTERNAL = 'Warehouse to Site',
  TRANSFER = 'Site to Site Transfer',
  RETURN = 'Site to Warehouse Return',
  // Legacy support
  VENDOR = 'Vendor Delivery Challan',
  VENDOR_RETURN = 'Vendor Return'
}

export enum DCStatus {
  PENDING_DISPATCH = 'Pending Dispatch',
  IN_TRANSIT = 'In Transit',
  DELIVERED = 'Delivered',
  WAITING_GRN = 'Waiting GRN',
  CLOSED = 'Closed',
  // Legacy status support
  DRAFT = 'Draft',
  APPROVED = 'Approved',
  DISPATCHED = 'Dispatched'
}

export interface DeliveryChallan {
  id?: string;
  dcId: string;
  dcNumber: string;
  dcType: DCType;
  status: DCStatus;
  projectId: string;
  projectName: string;
  source: string;
  destination: string;
  warehouseId: string;
  vendorId: string;
  dispatchDate: string;
  expectedDeliveryDate: string;
  vehicleNumber: string;
  driverName: string;
  driverMobile: string;
  transporter: string;
  remarks: string;
  createdBy: string;
  approvedBy: string;
  dispatchedBy?: string;
  receivedBy?: string;
  grnUser?: string;
  grnNumber?: string;
  grnDate?: string;
  createdAt: string;
  updatedAt: string;
  prId?: string;
  prNumber?: string;
  mrId?: string;
  mrNumber?: string;
  poId?: string;
  poNumber?: string;
  rtvId?: string;
  rtvNumber?: string;
  returnReason?: string;
  lrNumber?: string;
  deliveryInstructions?: string;
  vendorName?: string;
  items?: Array<{
    productId: string;
    productName?: string;
    materialCode?: string;
    category?: string;
    uom?: string;
    orderedQuantity?: number;
    approvedQuantity?: number;
    availableQuantity?: number;
    quantity: number; // Dispatch Quantity
    dispatchQuantity?: number;
    previouslyDispatchedQuantity?: number;
    remainingQuantity?: number;
    unitRate?: number;
    totalValue?: number;
    batchNumber?: string;
    serialNumber?: string;
    remarks?: string;
    weight?: number;
    volume?: number;
  }>;
  statusHistory?: Array<{
    status: string;
    updatedBy: string;
    timestamp: string;
    remarks?: string;
  }>;
}

export interface DCAuditRecord {
  id?: string;
  dcId: string;
  dcNumber: string;
  action: string;
  createdBy?: string;
  approvedBy?: string;
  dispatchedBy?: string;
  receivedBy?: string;
  grnUser?: string;
  timestamp: string;
  previousStatus?: string;
  newStatus: string;
  remarks?: string;
  details?: string;
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
  }
}

// ==========================================
// DATA BACKUP & RECOVERY FOUNDATION TYPES
// ==========================================

export type BackupType =
  | 'Manual Backup'
  | 'Pre-Restore Backup'
  | 'Pre-Full-Restore Backup'
  | 'Pre-Migration Backup'
  | 'Daily Google Drive Backup';

export type BackupStatus = 'SUCCESS' | 'FAILED' | 'INVALID' | 'RESTORED' | 'COMPLETED' | 'IN_PROGRESS';

export interface BackupMetadata {
  id: string;
  backupType?: BackupType;
  backupVersion: string;
  applicationVersion: string;
  createdAt: string;
  createdBy: {
    uid: string;
    email: string;
    name: string;
    role?: string;
  };
  databaseSource: "Firestore";
  totalCollections: number;
  totalDocuments: number;
  collectionsSummary: Array<{
    name: string;
    count: number;
    sizeBytesEstimated?: number;
  }>;
  status: BackupStatus;
  location?: string;
  failureReason?: string;
  fileSizeBytes?: number;
  formattedSize?: string;
  notes?: string;
  restoredAt?: string;
  restoredBy?: {
    uid: string;
    email: string;
    name: string;
  };
}

export interface BackupDocumentRecord {
  id: string;
  data: Record<string, any>;
}

export interface BackupCollectionRecord {
  name: string;
  count: number;
  documents: BackupDocumentRecord[];
}

export interface DatabaseBackupPayload {
  metadata: BackupMetadata;
  collections: Record<string, BackupCollectionRecord>;
}

export interface BackupProgressState {
  isBackingUp: boolean;
  currentCollection: string;
  currentIndex: number;
  totalCollections: number;
  processedDocuments: number;
  percent: number;
  error?: string;
}

export interface BackupValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
  metadata: BackupMetadata | null;
  counts: {
    backupDate: string;
    backupVersion: string;
    totalCollections: number;
    totalDocuments: number;
    poCount: number;
    grnCount: number;
    productCount: number;
    materialCount: number;
    vendorCount: number;
    projectCount: number;
    paymentCount: number;
    inventoryCount: number;
  };
  relationships: {
    poGrn: { valid: boolean; summary: string };
    poPayment: { valid: boolean; summary: string };
    materialInventory: { valid: boolean; summary: string };
    projectChain: { valid: boolean; summary: string };
  };
}

export type RestoreMode = 'SAFE_MERGE' | 'FULL_RESTORE';

export type RestoreStage = 'PREPARING' | 'VALIDATING' | 'RESTORING' | 'VERIFYING' | 'COMPLETED' | 'ERROR';

export interface RestoreProgressState {
  isRestoring: boolean;
  mode?: RestoreMode;
  stage: RestoreStage;
  stageName: string;
  currentCollection: string;
  currentIndex: number;
  totalCollections: number;
  processedDocuments: number;
  totalDocumentsToRestore: number;
  documentsRestored: number;
  documentsUpdated: number;
  documentsDeletedReplaced?: number;
  documentsSkipped: number;
  documentsFailed?: number;
  percent: number;
  safetyBackupId?: string;
  error?: string;
}

export interface RestoreExecutionSummary {
  mode: RestoreMode;
  success: boolean;
  safetyBackupId: string;
  documentsRestored: number;
  documentsUpdated: number;
  documentsDeletedReplaced: number;
  documentsSkipped: number;
  documentsFailed: number;
  errors: string[];
  verifiedCollections: Array<{
    name: string;
    expectedCount: number;
    liveCount: number;
    status: 'VERIFIED' | 'UPDATED' | 'MISMATCH' | 'ERROR' | 'PASS';
  }>;
  postVerification: {
    poGrn: { valid: boolean; summary: string };
    poPayment: { valid: boolean; summary: string };
    materialInventory: { valid: boolean; summary: string };
    projectPrPo: { valid: boolean; summary: string };
  };
  executionTimeMs: number;
}

export interface Supplier {
  supplierId: string;
  docId?: string;
  shopId: string;
  supplierName: string;
  contactPerson?: string;
  phone: string;
  alternatePhone?: string;
  email?: string;
  address?: string;
  city?: string;
  gstNumber?: string;
  notes?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
  updatedBy?: string;
}

export interface SupplierProductMapping {
  mappingId: string;
  shopId: string;
  supplierId: string;
  productId: string;
  supplierProductCode?: string;
  purchasePrice?: number | null;
  packSize: number;
  minimumOrderQuantity?: number | null;
  leadTimeDays?: number | null;
  isPreferred: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
  createdByName?: string;
  updatedBy?: string;
  updatedByName?: string;
}

export interface SalesImport {
  importId: string;
  shopId: string;
  fileName: string;
  fileHash: string;
  fileType: string;
  periodStart: string;
  periodEnd: string;
  totalRows: number;
  validRows: number;
  invalidRows: number;
  failedRows?: number;
  skippedRows?: number;
  unmatchedRows: number;
  duplicateRows: number;
  status: 'PREVIEW' | 'PROCESSING' | 'APPLIED' | 'FAILED';
  rowErrors?: ImportRowError[];
  createdBy: string;
  createdAt: string;
  appliedAt?: string;
}

export interface SalesRecord {
  salesRecordId: string;
  shopId: string;
  importId: string;
  productId: string;
  productName: string;
  sku?: string;
  barcode?: string;
  quantitySold: number;
  unit: string;
  unitSellingPrice?: number;
  totalSalesAmount?: number;
  saleDate: string;
  sourceRowNumber: number;
  createdAt: string;
  createdBy: string;
}

export interface ImportRowError {
  rowNumber: number;
  sourceData: any;
  errorType: string;
  errorMessage: string;
  resolutionStatus: string;
}

export interface ReorderApprovalRecord {
  approvalId: string;
  shopId: string;
  productId: string;
  productName: string;
  supplierId: string;
  supplierName: string;
  recommendedQty: number;
  purchasePrice: number;
  estimatedCost: number;
  status: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'ORDER_CREATED';
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: string;
  rejectedReason?: string;
  poId?: string;
  poNumber?: string;
  createdAt: string;
  createdBy: string;
}

export interface GoodsReceiptLineItem {
  productId: string;
  productName: string;
  orderedQty: number;
  previouslyReceivedQty: number;
  newlyReceivedQty: number;
  rejectedQty: number;
  unitPrice: number;
  lineTotal: number;
  uom?: string;
}

export interface GoodsReceipt {
  receiptId: string;
  shopId: string;
  poId: string;
  poNumber: string;
  supplierId: string;
  items: GoodsReceiptLineItem[];
  receivingNotes?: string;
  receivedByUid: string;
  receivedByName: string;
  receivedAt: string;
  createdAt: string;
}

export interface AuditLogEvent {
  eventId: string;
  shopId: string;
  eventType: 
    | 'SHOP_CREATED' 
    | 'PRODUCT_CREATED' 
    | 'PRODUCT_UPDATED' 
    | 'PRODUCT_DEACTIVATED' 
    | 'STOCK_ADJUSTED' 
    | 'STOCK_RECEIVED' 
    | 'SALES_IMPORTED' 
    | 'SALES_IMPORT_FAILED' 
    | 'SUPPLIER_CREATED' 
    | 'SUPPLIER_UPDATED' 
    | 'SUPPLIER_DEACTIVATED' 
    | 'SUPPLIER_MAPPING_CREATED'
    | 'SUPPLIER_MAPPING_UPDATED'
    | 'SUPPLIER_MAPPING_DEACTIVATED'
    | 'PREFERRED_SUPPLIER_UPDATED'
    | 'REORDER_GENERATED' 
    | 'REORDER_APPROVED' 
    | 'REORDER_REJECTED' 
    | 'PURCHASE_ORDER_CREATED' 
    | 'PURCHASE_ORDER_CANCELLED' 
    | 'GOODS_RECEIVED' 
    | 'PARTIAL_DELIVERY' 
    | 'FULL_DELIVERY'
    | string;
  entityType: string;
  entityId: string;
  description: string;
  performedBy: string;
  performedByName: string;
  timestamp: string;
  metadata?: any;
}

export interface ShopNotification {
  notificationId: string;
  shopId: string;
  userId: string;
  title: string;
  message: string;
  type: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';
  entityType?: string;
  entityId?: string;
  read: boolean;
  createdAt: string;
}

export interface SalesInvoiceLineItem {
  productId: string;
  productName: string;
  sku: string;
  barcode?: string;
  uom: string;
  quantity: number;
  unitSellingPrice: number;
  discountPercent: number;
  discountAmount: number;
  gstPercent: number;
  taxableAmount: number;
  taxAmount: number;
  lineTotal: number;
  stockBefore?: number;
  stockAfter?: number;
  movementId?: string;
}

export interface SalesInvoice {
  id: string;
  shopId: string;
  invoiceNumber: string;
  invoiceDate: string;
  customerName?: string;
  customerMobile?: string;
  customerAddress?: string;
  cashierId?: string;
  cashierName?: string;
  paymentMode: 'Cash' | 'UPI' | 'Card' | 'Bank Transfer' | 'Credit';
  paymentStatus: 'PAID' | 'PARTIALLY_PAID' | 'UNPAID' | string;
  invoiceStatus: 'FINALIZED' | 'CANCELLED' | 'RETURNED';
  lineItems: SalesInvoiceLineItem[];
  subtotal: number;
  totalDiscount: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTax: number;
  additionalCharges: number;
  roundOff: number;
  grandTotal: number;
  amountPaid: number;
  balanceDue: number;
  idempotencyKey?: string;
  createdAt: string;
  finalizedAt: string;
  notes?: string;
}

export interface SalesReturnLineItem {
  productId: string;
  productName: string;
  sku?: string;
  uom?: string;
  soldQuantity?: number;
  previouslyReturnedQuantity?: number;
  availableReturnQuantity?: number;
  quantity: number;
  unitPrice: number;
  refundAmount: number;
  condition: 'RESELLABLE' | 'DAMAGED' | 'OTHER';
}

export interface SalesReturn {
  id: string;
  shopId: string;
  returnNumber?: string;
  sourceType?: 'INVOICE' | 'MANUAL';
  invoiceId: string;
  invoiceNumber: string;
  customerName?: string;
  customerMobile?: string;
  returnDate: string;
  reason: string;
  reasonCategory?: string;
  remarks?: string;
  condition: 'RESELLABLE' | 'DAMAGED' | 'OTHER';
  returnedItems: SalesReturnLineItem[];
  totalRefundAmount: number;
  status?: 'COMPLETED' | 'APPROVED' | 'PENDING' | 'REJECTED' | 'CANCELLED';
  refundStatus?: 'REFUNDED' | 'CREDIT_NOTE' | 'ADJUSTED' | 'PENDING';
  refundMode?: 'Cash' | 'UPI' | 'Card' | 'Bank Transfer' | 'Credit Note' | 'None';
  idempotencyKey?: string;
  processedBy: string;
  processedByUid?: string;
  createdAt: string;
}

// ==========================================
// LIVE SUPPLIER INTELLIGENCE (OLOSTEP-POWERED)
// ==========================================

export type FieldVerificationStatus = 'VERIFIED' | 'UNVERIFIED' | 'NOT_FOUND';

export type SupplierVerificationCategory = 
  | 'VERIFIED_INFORMATION' 
  | 'PARTIALLY_VERIFIED' 
  | 'INSUFFICIENT_EVIDENCE';

export interface SupplierResearchSource {
  title: string;
  url: string;
  snippet?: string;
  domain?: string;
}

export interface StructuredSupplierCandidate {
  candidateId: string;
  supplierName: string;
  officialWebsite?: string | null;
  productPageUrl?: string | null;
  productMatchDescription: string;
  listedPrice: number | null;
  currency: string;
  priceType: 'PUBLIC_LISTED' | 'ESTIMATED_WHOLESALE' | 'NOT_FOUND';
  packSize: number | null;
  minimumOrderQuantity: number | null;
  publishedLeadTime: string | null;
  publishedDeliveryArea: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  businessAddress: string | null;
  sourceUrls: SupplierResearchSource[];
  researchTimestamp: string;
  fieldVerification: {
    supplierName: FieldVerificationStatus;
    productMatch: FieldVerificationStatus;
    listedPrice: FieldVerificationStatus;
    packSize: FieldVerificationStatus;
    moq: FieldVerificationStatus;
    leadTime: FieldVerificationStatus;
    deliveryArea: FieldVerificationStatus;
    contactInfo: FieldVerificationStatus;
    sourceValidity: FieldVerificationStatus;
  };
  verificationCategory: SupplierVerificationCategory;
  validationReasons: string[];
  isExistingSupplier?: boolean;
  existingSupplierId?: string;
}

export type SupplierResearchOutcomeStatus =
  | 'SUCCESS'
  | 'API_KEY_MISSING'
  | 'AUTH_FAILURE'
  | 'QUOTA_EXHAUSTED'
  | 'PROVIDER_TIMEOUT'
  | 'ZERO_SEARCH_RESULTS'
  | 'NO_RELEVANT_RESULTS'
  | 'EXTRACTION_FAILED'
  | 'NO_RESULTS'
  | 'FAILED';

export interface SupplierResearchTrace {
  id: string;
  shopId: string;
  query: string;
  toolUsed: 'answers' | 'searches' | 'scrapes' | 'searches+scrapes' | 'searches+answers';
  endpointsCalled?: string[];
  httpStatus?: number;
  durationMs?: number;
  providerRequestId?: string | null;
  searchResultsCount?: number;
  urlsScraped?: string[];
  sourcesDiscovered: number;
  extractedCandidatesCount: number;
  rejectedCandidatesCount?: number;
  creditsConsumed?: number | null;
  sourceUrls: string[];
  timestamp: string;
  status: SupplierResearchOutcomeStatus;
  finalOutcome?: string;
  productContext: {
    productId?: string;
    productName: string;
    brand?: string;
    sku?: string;
    category?: string;
    uom?: string;
    packSize?: number;
    location?: string;
  };
  rejectionReasons?: string[];
  humanApprovalIdentity?: string;
  humanApprovalTimestamp?: string;
  mappingActionOutcome?: string;
}

export interface SupplierMappingApprovalPayload {
  candidateId: string;
  shopId: string;
  productId: string;
  supplierId?: string;
  supplierData?: {
    supplierName: string;
    phone: string;
    email?: string;
    address?: string;
    city?: string;
    gstNumber?: string;
  };
  mappingData: {
    supplierProductCode?: string;
    purchasePrice?: number | null;
    packSize: number;
    minimumOrderQuantity?: number | null;
    leadTimeDays?: number | null;
    isPreferred: boolean;
  };
  approvalNotes?: string;
  idempotencyKey: string;
}

