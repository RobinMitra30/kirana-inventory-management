import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { POService, ProjectService, VendorService, SupplierService, ProductService, MaterialPriceHistoryService, GoodsReceiptService } from '@/services/store';
import { backupService } from '@/services/backupService';
import { PurchaseOrder, Project, Vendor, Supplier, Product, POLineItem, UserRole, DatabaseBackupPayload, POInvoiceAttachment, GoodsReceipt, MAIN_WAREHOUSE_PROJECT_ID } from '@/types';
import { calculatePOPaymentDetails } from '@/utils/paymentUtils';
import { resolveProductIdentity, filterTenantScoped } from '@/utils/inventory';
import { mergeVendorsAndSuppliers, resolveVendorOrSupplier } from '@/utils/displayHelpers';
import { useAuth } from '@/lib/auth-context';
import { db } from '@/lib/firebase';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { WorkflowProgress } from '@/components/WorkflowProgress';
import { RecordPaymentModal } from '@/components/RecordPaymentModal';
import { cn } from '@/lib/utils';
import { ProductSelector } from '@/components/ProductSelector';
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from '@/components/ui/table';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogTrigger 
} from '@/components/ui/dialog';
import { 
  Popover, 
  PopoverContent, 
  PopoverTrigger 
} from '@/components/ui/popover';
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ShoppingCart, FilePlus, Filter, Plus, Trash2, Store, AlertCircle, Download, FileText, CheckCircle2, TrendingDown, TrendingUp, HelpCircle, Square, CheckSquare, Clock, ShieldCheck, CheckCircle, Search, ChevronDown, Check, X, CreditCard, RotateCcw, RefreshCw, Upload, Eye, FileCheck, Image as ImageIcon } from 'lucide-react';
import { generatePoPDF, PdfLayout } from '@/utils/poPdfExport';
import { toast } from 'sonner';
import { VendorSelector } from '@/components/VendorSelector';
import { POInvoiceVerificationModal } from '@/components/POInvoiceVerificationModal';
import { formatDateIndian } from "@/utils/dateFormatter";

// Helper to optimize and convert uploaded invoice files (PDF or images) to base64 Data URLs
function processUploadedFile(file: File): Promise<{ dataUrl: string; name: string; type: string; size: number }> {
  return new Promise((resolve, reject) => {
    if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let width = img.width;
          let height = img.height;
          const maxDim = 1600;
          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            const compressed = canvas.toDataURL('image/jpeg', 0.82);
            resolve({
              dataUrl: compressed,
              name: file.name,
              type: 'image/jpeg',
              size: Math.round((compressed.length * 3) / 4)
            });
            return;
          }
          resolve({
            dataUrl: e.target?.result as string,
            name: file.name,
            type: file.type,
            size: file.size
          });
        };
        img.onerror = () => {
          resolve({
            dataUrl: e.target?.result as string,
            name: file.name,
            type: file.type,
            size: file.size
          });
        };
        img.src = e.target?.result as string;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    } else {
      // PDF or other documents
      if (file.size > 8 * 1024 * 1024) {
        reject(new Error('PDF file size exceeds 8MB. Please upload a smaller document.'));
        return;
      }
      const reader = new FileReader();
      reader.onload = (e) => {
        resolve({
          dataUrl: e.target?.result as string,
          name: file.name,
          type: file.type || 'application/pdf',
          size: file.size
        });
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    }
  });
}



const PO_STATUS_OPTIONS = [
  { value: 'ALL', label: 'All Statuses' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'PENDING', label: 'Pending Approval' },
  { value: 'PRICE_VERIFICATION_REQUIRED', label: 'Price Verification Required' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'SHIPPED', label: 'Ordered' },
  { value: 'PARTIAL_RECEIVED', label: 'Partially Received' },
  { value: 'RECEIVED', label: 'Received' },
  { value: 'CLOSED', label: 'Completed' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

export default function OrdersPage() {
  const { id: projectIdParam } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const targetPoId = searchParams.get('poId');

  const { profile, user, shop } = useAuth();
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectsLoaded, setProjectsLoaded] = useState(true);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState<number>(25);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [deletionReason, setDeletionReason] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [selectedPo, setSelectedPo] = useState<PurchaseOrder | null>(null);
  const [goodsReceipts, setGoodsReceipts] = useState<GoodsReceipt[]>([]);
  const [isReceiveOpen, setIsReceiveOpen] = useState(false);
  const [receiveQtys, setReceiveQtys] = useState<Record<string, number>>({});
  const [rejectQtys, setRejectQtys] = useState<Record<string, number>>({});
  const [receivingNotes, setReceivingNotes] = useState('');
  const [isReceivingGoods, setIsReceivingGoods] = useState(false);
  const [receiveIdempotencyKey, setReceiveIdempotencyKey] = useState('');
  
  // Edit mode tracking
  const [editingPoId, setEditingPoId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState(() => searchParams.get('q') || '');
  const [filterStatus, setFilterStatus] = useState<string>(() => searchParams.get('status') || 'ALL');
  const [filterVendor, setFilterVendor] = useState<string>(() => searchParams.get('vendor') || 'ALL');
  const [filterPaymentMode, setFilterPaymentMode] = useState<string>(() => searchParams.get('paymentMode') || 'ALL');
  const [filterPaymentStatus, setFilterPaymentStatus] = useState<string>(() => searchParams.get('paymentStatus') || 'ALL');
  const [sortOption, setSortOption] = useState<string>(() => searchParams.get('sort') || 'CREATED_DESC');
  const [poDateInput, setPoDateInput] = useState<string>('');

  // Supplier filter popover state
  const [isVendorFilterOpen, setIsVendorFilterOpen] = useState(false);
  const [vendorSearchQuery, setVendorSearchQuery] = useState('');

  // Synchronize filter states to URL search parameters so filters survive refresh
  useEffect(() => {
    const params = new URLSearchParams(searchParams);
    if (searchTerm.trim()) params.set('q', searchTerm.trim()); else params.delete('q');
    if (filterStatus !== 'ALL') params.set('status', filterStatus); else params.delete('status');
    if (filterVendor !== 'ALL') params.set('vendor', filterVendor); else params.delete('vendor');
    params.delete('project');
    if (filterPaymentMode !== 'ALL') params.set('paymentMode', filterPaymentMode); else params.delete('paymentMode');
    if (filterPaymentStatus !== 'ALL') params.set('paymentStatus', filterPaymentStatus); else params.delete('paymentStatus');
    if (sortOption !== 'CREATED_DESC') params.set('sort', sortOption); else params.delete('sort');
    
    if (params.toString() !== searchParams.toString()) {
      setSearchParams(params, { replace: true });
    }
  }, [searchTerm, filterStatus, filterVendor, filterPaymentMode, filterPaymentStatus, sortOption]);

  const allVendors = useMemo(() => mergeVendorsAndSuppliers(vendors, suppliers), [vendors, suppliers]);

  const filteredVendorOptions = useMemo(() => {
    if (!vendorSearchQuery.trim()) return allVendors;
    const q = vendorSearchQuery.toLowerCase();
    return allVendors.filter(v => 
      v.name?.toLowerCase().includes(q) || 
      v.contactPerson?.toLowerCase().includes(q) || 
      v.phone?.toLowerCase().includes(q) ||
      v.code?.toLowerCase().includes(q)
    );
  }, [allVendors, vendorSearchQuery]);

  const formatDisplayDateTime = (isoString?: string) => {
    return formatDateIndian(isoString, true);
  };

  const getApprovedByDisplay = (po: PurchaseOrder) => {
    const isApproved = ['APPROVED', 'SHIPPED', 'PARTIAL_RECEIVED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'FULLY_RECEIVED', 'CLOSED'].includes(po.status);
    if (isApproved) {
      if (po.approvedByName && po.approvedByName.trim()) {
        return po.approvedByName;
      }
      const lastApproval = po.approvalHistory?.slice().reverse().find(e => e.action.toLowerCase().includes('approved'));
      if (lastApproval?.approverName && lastApproval.approverName.trim()) {
        return lastApproval.approverName;
      }
      if (po.priceVerification?.approvedByName && po.priceVerification.approvedByName.trim()) {
        return po.priceVerification.approvedByName;
      }
      return 'Approval history unavailable';
    }
    if (po.status === 'REJECTED') {
      return 'Not Approved';
    }
    if (po.status === 'CANCELLED') {
      return 'Cancelled';
    }
    return 'Pending';
  };


  const getProjectDisplayName = (projectId?: string | null, proj?: Project): string => {
    if (!projectId || typeof projectId !== 'string') {
      return proj?.name || 'Main Store';
    }
    const foundProj = (projects && projects.find(p => p.id === projectId)) || proj;
    if (foundProj?.name && foundProj.name.trim() && foundProj.name !== projectId && !/^[a-zA-Z0-9_-]{5,30}$/.test(foundProj.name)) {
      return foundProj.name;
    }
    const defaultMappings: Record<string, string> = {
      'pMUUAjtOuJ8BjHiHoBgY': 'Grand Horizon Mall',
      'demo-project': 'Grand Horizon Mall',
      'MAIN_WAREHOUSE': 'Main Store',
      'main-warehouse': 'Main Store'
    };
    if (defaultMappings[projectId]) return defaultMappings[projectId];
    if (foundProj?.name && foundProj.name.trim()) {
      return foundProj.name;
    }
    return proj?.name || projectId || 'Main Store';
  };

  // Form State
  const [projectId, setProjectId] = useState('');
  const [vendorId, setVendorId] = useState('');
  const [paymentMode, setPaymentMode] = useState<'Advance' | 'Credit'>('Credit');
  const [paymentDueDate, setPaymentDueDate] = useState<string>('');
  
  // Line items state
  const [items, setItems] = useState<{
    productId: string;
    brand: string;
    quantityOrdered: number;
    unitPrice: number;
    currency: string;
    gstPercent: number;
    discountPercent: number;
    freightCharge: number;
    otherCharges: number;
  }[]>([]);

  // PO Level GST State
  const [poGstApplicable, setPoGstApplicable] = useState<boolean>(false);
  const [poGstPercent, setPoGstPercent] = useState<number>(0);

  // Invoice Upload & Amount Matching State
  const [invoiceAttachment, setInvoiceAttachment] = useState<POInvoiceAttachment | null>(null);
  const [invoiceNumberInput, setInvoiceNumberInput] = useState<string>('');
  const [invoiceAmountInput, setInvoiceAmountInput] = useState<string>('');
  const [invoiceNotesInput, setInvoiceNotesInput] = useState<string>('');
  const [isUploadingInvoice, setIsUploadingInvoice] = useState<boolean>(false);

  // Invoice Verification Viewer Modal State
  const [isVerificationModalOpen, setIsVerificationModalOpen] = useState<boolean>(false);
  const [verificationModalPo, setVerificationModalPo] = useState<PurchaseOrder | null>(null);
  const [verificationModalInvoice, setVerificationModalInvoice] = useState<POInvoiceAttachment | null>(null);
  const [verificationDraftPo, setVerificationDraftPo] = useState<any | null>(null);

  // Multi-PO Export State
  const [selectedPoIds, setSelectedPoIds] = useState<string[]>([]);
  const [isExportDialogOpen, setIsExportDialogOpen] = useState(false);
  const [exportLayout, setExportLayout] = useState<PdfLayout>('1');
  const [exportSort, setExportSort] = useState<'DATE' | 'PO_NUMBER' | 'VENDOR' | 'STATUS'>('DATE');

  const currentShopId = profile?.shopId || shop?.shopId || '';

  useEffect(() => {
    if (!currentShopId) {
      setPos([]);
      setSuppliers([]);
      setProducts([]);
      setGoodsReceipts([]);
      return;
    }

    let isActive = true;
    const unsubPo = POService.subscribe((items) => { if (isActive) setPos(items); }, { shopId: currentShopId });
    const unsubProject = ProjectService.subscribeRoleAware(profile, (data) => {
      if (isActive) {
        setProjects(data);
        setProjectsLoaded(true);
      }
    });
    const unsubVendor = VendorService.subscribe((items) => { if (isActive) setVendors(items); });
    const unsubSupplier = SupplierService.subscribe(currentShopId, (items) => { if (isActive) setSuppliers(items); });
    const unsubProduct = ProductService.subscribe((items) => { if (isActive) setProducts(items); }, { shopId: currentShopId });
    const unsubReceipts = GoodsReceiptService.subscribe(currentShopId, (items) => { if (isActive) setGoodsReceipts(items); });
    return () => {
      isActive = false;
      unsubPo();
      unsubProject();
      unsubVendor();
      unsubSupplier();
      unsubProduct();
      unsubReceipts();
    };
  }, [currentShopId, profile]);

  const handleReceiveGoodsSubmit = async () => {
    if (!activePo || isReceivingGoods) return;
    setIsReceivingGoods(true);
    try {
      const itemsToReceive = activePo.items.map(item => ({
        productId: item.productId,
        newlyReceivedQty: Number(receiveQtys[item.productId]) || 0,
        rejectedQty: Number(rejectQtys[item.productId]) || 0
      })).filter(i => i.newlyReceivedQty > 0 || i.rejectedQty > 0);

      if (itemsToReceive.length === 0) {
        toast.error('Please enter newly received quantities to submit.');
        return;
      }

      const idemKey =
        receiveIdempotencyKey ||
        `GRN-${activePo.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      await GoodsReceiptService.receiveGoods(
        currentShopId,
        activePo.id,
        itemsToReceive,
        receivingNotes,
        profile,
        idemKey
      );
      toast.success('Goods received and physical stock updated successfully!');
      setIsReceiveOpen(false);
      setReceiveQtys({});
      setRejectQtys({});
      setReceivingNotes('');
      setReceiveIdempotencyKey('');
      setIsDetailOpen(false);
    } catch (err: any) {
      toast.error(err.message || 'Failed to receive goods.');
    } finally {
      setIsReceivingGoods(false);
    }
  };

  useEffect(() => {
    if (targetPoId && pos.length > 0) {
      const foundPo = pos.find(p => p.id === targetPoId);
      if (foundPo) {
        setSelectedPo(foundPo);
        setIsDetailOpen(true);
      }
    }
  }, [targetPoId, pos]);

  useEffect(() => {
    let isMounted = true;
    if (projectIdParam) {
      if (isMounted) setProjectId(projectIdParam);
    }
    return () => { isMounted = false; };
  }, [projectIdParam]);

  // Reset pagination when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterStatus, filterVendor, filterPaymentMode, filterPaymentStatus, sortOption]);

  const userRoleStr = (profile?.role || '').toUpperCase();
  const isManagerOrAdmin = !profile || 
    profile?.role === UserRole.ADMIN || 
    profile?.role === UserRole.OWNER || 
    userRoleStr.includes('ADMIN') || 
    userRoleStr.includes('OWNER') || 
    userRoleStr.includes('MANAGER');

  const isAuthorizedForPayment = true;

  // Enrich POs with calculated payment details
  const enrichedPos = pos.map(po => ({
    ...po,
    ...calculatePOPaymentDetails(po)
  }));
  
  const activePo = selectedPo ? enrichedPos.find(p => p.id === selectedPo.id) || { ...selectedPo, ...calculatePOPaymentDetails(selectedPo) } : null;

  // TENANT ISOLATION:
  // Include POs belonging to the user's shop or legacy unassigned records.
  // Strictly isolate against other shops' POs.
  const baseFilteredPos = filterTenantScoped(enrichedPos as any[], currentShopId) as typeof enrichedPos;

  let filteredPos = baseFilteredPos;

  if (searchTerm.trim()) {
    const q = searchTerm.toLowerCase();
    filteredPos = filteredPos.filter(po => {
      const vName = resolveVendorOrSupplier(po.vendorId, allVendors, suppliers, po.vendorName)?.name?.toLowerCase() || '';
      const poNum = (po.poNumber || po.id).toLowerCase();
      const productNames = po.items.map(i => {
        return resolveProductIdentity(i.productId, products, i).productName.toLowerCase();
      }).join(' ');
      return poNum.includes(q) || vName.includes(q) || productNames.includes(q);
    });
  }

  if (filterStatus !== 'ALL') {
    filteredPos = filteredPos.filter(po => {
      if (filterStatus === 'PENDING') {
        return po.status === 'PENDING' || (po.status as any) === 'PENDING_APPROVAL';
      }
      if (filterStatus === 'SHIPPED') {
        return po.status === 'SHIPPED' || (po.status as any) === 'ORDERED';
      }
      if (filterStatus === 'PARTIAL_RECEIVED' || filterStatus === 'PARTIALLY_RECEIVED') {
        return po.status === 'PARTIAL_RECEIVED' || po.status === 'PARTIALLY_RECEIVED';
      }
      if (filterStatus === 'RECEIVED' || filterStatus === 'FULLY_RECEIVED') {
        return po.status === 'RECEIVED' || po.status === 'FULLY_RECEIVED';
      }
      if (filterStatus === 'CLOSED') {
        return po.status === 'CLOSED' || (po.status as any) === 'COMPLETED';
      }
      return po.status === filterStatus;
    });
  }
  if (filterVendor !== 'ALL') {
    filteredPos = filteredPos.filter(po => po.vendorId === filterVendor);
  }
  if (filterPaymentMode !== 'ALL') {
    filteredPos = filteredPos.filter(po => (po.paymentMode || 'Credit') === filterPaymentMode);
  }
  if (filterPaymentStatus !== 'ALL') {
    filteredPos = filteredPos.filter(po => po.paymentStatus === filterPaymentStatus);
  }

  filteredPos.sort((a, b) => {
    const cA = new Date(a.createdAt).getTime();
    const cB = new Date(b.createdAt).getTime();
    const pA = a.poDate ? new Date(a.poDate).getTime() : cA;
    const pB = b.poDate ? new Date(b.poDate).getTime() : cB;
    const poNumA = (a.poNumber || a.id).toLowerCase();
    const poNumB = (b.poNumber || b.id).toLowerCase();

    switch (sortOption) {
      case 'CREATED_DESC': return cB - cA;
      case 'CREATED_ASC': return cA - cB;
      case 'PO_DATE_DESC': return pB - pA;
      case 'PO_DATE_ASC': return pA - pB;
      case 'PO_NUM_ASC': return poNumA.localeCompare(poNumB);
      case 'PO_NUM_DESC': return poNumB.localeCompare(poNumA);
      default: return cB - cA;
    }
  });



  const totalPages = Math.ceil(filteredPos.length / itemsPerPage);
  
  const displayPos = filteredPos.map(po => ({
    ...po,
    project: projects.find(p => p.id === po.projectId),
    vendor: resolveVendorOrSupplier(po.vendorId, allVendors, suppliers, po.vendorName)
  }));

  const paginatedEnrichedPos = displayPos.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  const getPageNumbers = () => {
    const pages = [];
    const maxVisible = 5;
    if (totalPages <= maxVisible) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (currentPage > 3) {
        pages.push('ellipsis1');
      }
      const start = Math.max(2, currentPage - 1);
      const end = Math.min(totalPages - 1, currentPage + 1);
      for (let i = start; i <= end; i++) {
        if (!pages.includes(i)) pages.push(i);
      }
      if (currentPage < totalPages - 2) {
        pages.push('ellipsis2');
      }
      if (!pages.includes(totalPages)) pages.push(totalPages);
    }
    return pages;
  };

  const addItem = () => {
    setItems([...items, { 
      productId: '', 
      brand: '',
      quantityOrdered: 1, 
      unitPrice: 0, 
      currency: 'INR', 
      gstPercent: 18, 
      discountPercent: 0, 
      freightCharge: 0, 
      otherCharges: 0 
    }]);
  };

  const removeItem = (index: number) => {
    setItems(items.filter((_, i) => i !== index));
  };

  const updateItem = (index: number, field: string, value: any) => {
    const newItems = [...items];
    newItems[index] = { ...newItems[index], [field]: value };
    setItems(newItems);
  };

  // Enterprise calculation functions
  const calculateLineTotal = (item: any) => {
    const qty = parseFloat(item.quantityOrdered) || 0;
    const rate = parseFloat(item.unitPrice) || 0;
    return qty * rate;
  };

  const calculateLineGst = (item: any) => {
    const total = calculateLineTotal(item);
    const gstPct = parseFloat(item.gstPercent) || 0;
    return total * (gstPct / 100);
  };

  const calculateLineDiscount = (item: any) => {
    const total = calculateLineTotal(item);
    const discPct = parseFloat(item.discountPercent) || 0;
    return total * (discPct / 100);
  };

  const calculateSubtotal = () => {
    return items.reduce((acc, curr) => acc + calculateLineTotal(curr), 0);
  };

  const calculateTotalTaxes = () => {
    // Old per-item logic replaced, but keep function for backwards compatibility if needed
    // However, if we are moving to PO-level GST, we should calculate it based on base PO amount
    const baseAmount = calculateBasePoAmount();
    if (poGstApplicable) {
      return baseAmount * ((parseFloat(poGstPercent.toString()) || 0) / 100);
    }
    return 0;
  };

  const calculateTotalDiscount = () => {
    return items.reduce((acc, curr) => acc + calculateLineDiscount(curr), 0);
  };

  const calculateTotalFreight = () => {
    return items.reduce((acc, curr) => acc + (parseFloat(curr.freightCharge.toString()) || 0), 0);
  };

  const calculateTotalOtherCharges = () => {
    return items.reduce((acc, curr) => acc + (parseFloat(curr.otherCharges.toString()) || 0), 0);
  };

  const calculateBasePoAmount = () => {
    const subtotal = calculateSubtotal();
    const discounts = calculateTotalDiscount();
    const freight = calculateTotalFreight();
    const other = calculateTotalOtherCharges();
    return Math.max(0, subtotal - discounts + freight + other);
  };

  const calculateTotal = () => {
    const baseAmount = calculateBasePoAmount();
    const taxes = calculateTotalTaxes();
    return Math.max(0, baseAmount + taxes);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedProjectId = projectId || MAIN_WAREHOUSE_PROJECT_ID || projects[0]?.id || 'main-warehouse';
    if (!vendorId || items.length === 0) {
      toast.error('Please select a supplier and add at least one product');
      return;
    }

    if (items.some(i => !i.productId || i.quantityOrdered <= 0 || i.unitPrice < 0)) {
      toast.error('Materials, quantities (>0), and unit prices must be defined correctly');
      return;
    }

    try {
      let needsVerification = false;
      let highestIncrease = 0;
      const flaggedItems = [];
      let hasWarning = false;

      // Pricing Verification check
      for (const item of items) {
        const stats = await MaterialPriceHistoryService.getMaterialStats(item.productId);
        if (stats && stats.lastPrice > 0) {
          const percentIncrease = ((item.unitPrice - stats.lastPrice) / stats.lastPrice) * 100;
          if (percentIncrease > 15) {
            needsVerification = true;
            if (percentIncrease > highestIncrease) {
              highestIncrease = percentIncrease;
            }
            const product = products.find(p => p.id === item.productId);
            flaggedItems.push({
              productId: item.productId,
              productName: product?.name || 'Unknown',
              currentPrice: item.unitPrice,
              previousPrice: stats.lastPrice,
              percentageIncrease: percentIncrease
            });
          } else if (percentIncrease > 10) {
            hasWarning = true;
          }
        }
      }

      let poStatus: PurchaseOrder['status'] = 'DRAFT';
      let priceVerification;

      if (needsVerification) {
        poStatus = 'PRICE_VERIFICATION_REQUIRED';
        priceVerification = {
          highestPercentageIncrease: highestIncrease,
          flaggedItems
        };
        toast.error('Price Verification Required: Purchase price exceeds history by >15%');
      } else if (hasWarning) {
        toast.warning('⚠ Warning: Manager Approval Recommended (Price increased >10%)', { duration: 6000 });
      }

      // Prepare line items enriched with calculated properties
      const processedItems = await Promise.all(items.map(async (i) => {
        const stats = await MaterialPriceHistoryService.getMaterialStats(i.productId);
        let previousPrice = 0;
        let priceVariance = 0;
        let priceStatus: 'lower' | 'similar' | 'higher' = 'similar';
        if (stats && stats.lastPrice > 0) {
          previousPrice = stats.lastPrice;
          priceVariance = ((i.unitPrice - stats.lastPrice) / stats.lastPrice) * 100;
          priceStatus = priceVariance < -1 ? 'lower' : (priceVariance > 1 ? 'higher' : 'similar');
        }

        const qOrdered = Number(i.quantityOrdered) || 0;
        const uPrice = Number(i.unitPrice) || 0;
        const discPct = Number(i.discountPercent) || 0;
        const frChg = Number(i.freightCharge) || 0;
        const oChg = Number(i.otherCharges) || 0;

        const lTotal = qOrdered * uPrice;
        const identity = resolveProductIdentity(i.productId, products, { unitPrice: uPrice });
        return {
          productId: i.productId,
          productName: identity.productName,
          sku: identity.sku || '',
          brand: i.brand || '',
          quantityOrdered: qOrdered,
          quantityReceived: 0,
          uom: identity.uom || 'unit',
          unitPrice: uPrice,
          currency: i.currency,
          gstPercent: 0, // Reset item level GST
          gstAmount: 0,  // Reset item level GST
          discountPercent: discPct,
          discountAmount: lTotal * (discPct / 100),
          freightCharge: frChg,
          otherCharges: oChg,
          lineTotal: lTotal,
          previousPrice,
          priceVariance,
          priceStatus
        };
      }));

      const finalSubtotal = processedItems.reduce((acc, curr) => acc + (Number(curr.lineTotal) || 0), 0);
      const finalDiscount = processedItems.reduce((acc, curr) => acc + (Number(curr.discountAmount) || 0), 0);
      const finalFreight = processedItems.reduce((acc, curr) => acc + (Number(curr.freightCharge) || 0), 0);
      const finalOther = processedItems.reduce((acc, curr) => acc + (Number(curr.otherCharges) || 0), 0);
      
      const finalBasePoAmount = Math.max(0, finalSubtotal - finalDiscount + finalFreight + finalOther);
      let finalGst = 0;
      let finalGstPercent = 0;
      if (poGstApplicable) {
        finalGstPercent = Number(poGstPercent) || 0;
        finalGst = finalBasePoAmount * (finalGstPercent / 100);
      }
      const finalGrandTotal = finalBasePoAmount + finalGst;

      const firstItem = processedItems[0] || {};

      const finalInvoiceAttachment: POInvoiceAttachment | null = invoiceAttachment ? {
        ...invoiceAttachment,
        invoiceNumber: invoiceNumberInput.trim() || invoiceAttachment.invoiceNumber,
        invoiceAmount: invoiceAmountInput ? Number(invoiceAmountInput) : invoiceAttachment.invoiceAmount,
        notes: invoiceNotesInput.trim() || invoiceAttachment.notes,
        uploadedAt: invoiceAttachment.uploadedAt || new Date().toISOString(),
        uploadedBy: profile?.uid || 'user',
        uploadedByName: profile?.name || 'Manager'
      } : null;

      if (editingPoId) {
        // Edit mode
        const existingPo = pos.find(p => p.id === editingPoId);
        const amountPaid = existingPo?.amountPaid || 0;
        const newOutstanding = Math.max(0, finalGrandTotal - amountPaid);

        const currentShopId = profile?.shopId || shop?.shopId || '';
        await POService.update(editingPoId, {
          shopId: activePo?.shopId || currentShopId,
          projectId: resolvedProjectId,
          vendorId,
          status: poStatus,
          paymentMode,
          paymentDueDate: (paymentMode === 'Credit' && paymentDueDate ? paymentDueDate : null) as any,
          items: processedItems,
          taxPercent: finalGstPercent, // Store overall tax percent here too for compatibility
          discountAmount: finalDiscount,
          freightAmount: finalFreight,
          otherCharges: finalOther,
          totalAmount: finalGrandTotal,
          outstandingAmount: newOutstanding,
          // Enterprise fields
          poDate: (poDateInput ? new Date(poDateInput).toISOString() : null) as any,
          unitPrice: firstItem.unitPrice || 0,
          subtotal: finalSubtotal,
          gstApplicable: poGstApplicable,
          gstPercent: finalGstPercent,
          gstAmount: finalGst,
          basePoAmount: finalBasePoAmount,
          discountPercent: firstItem.discountPercent || 0,
          freightCharge: finalFreight,
          grandTotal: finalGrandTotal,
          previousPrice: firstItem.previousPrice || 0,
          priceVariance: firstItem.priceVariance || 0,
          priceStatus: firstItem.priceStatus || 'similar',
          priceComparison: firstItem.priceStatus === 'lower' ? '🟢 Lower' : (firstItem.priceStatus === 'higher' ? '🔴 Higher' : '🟡 Similar'),
          invoiceAttachment: finalInvoiceAttachment as any,
          ...(priceVerification ? { priceVerification } : {})
        });
        toast.success('Purchase Order edited successfully');
      } else {
        // Create mode
        const year = new Date().getFullYear();
        const random = Math.floor(100 + Math.random() * 900);
        const poNumber = `PO-${year}-${random}`;
        const currentShopId = profile?.shopId || shop?.shopId || '';

        await POService.add({
          poNumber,
          shopId: currentShopId,
          projectId: resolvedProjectId,
          vendorId,
          status: poStatus,
          paymentMode,
          paymentDueDate: (paymentMode === 'Credit' && paymentDueDate ? paymentDueDate : null) as any,
          items: processedItems,
          taxPercent: finalGstPercent, // Store overall tax percent here too for compatibility
          discountAmount: finalDiscount,
          freightAmount: finalFreight,
          otherCharges: finalOther,
          totalAmount: finalGrandTotal,
          outstandingAmount: finalGrandTotal,
          amountPaid: 0,
          // Enterprise fields
          unitPrice: firstItem.unitPrice || 0,
          subtotal: finalSubtotal,
          gstApplicable: poGstApplicable,
          gstPercent: finalGstPercent,
          gstAmount: finalGst,
          basePoAmount: finalBasePoAmount,
          discountPercent: firstItem.discountPercent || 0,
          freightCharge: finalFreight,
          grandTotal: finalGrandTotal,
          previousPrice: firstItem.previousPrice || 0,
          priceVariance: firstItem.priceVariance || 0,
          priceStatus: firstItem.priceStatus || 'similar',
          priceComparison: firstItem.priceStatus === 'lower' ? '🟢 Lower' : (firstItem.priceStatus === 'higher' ? '🔴 Higher' : '🟡 Similar'),
          createdAt: new Date().toISOString(),
          poDate: (poDateInput ? new Date(poDateInput).toISOString() : null) as any,
          invoiceAttachment: finalInvoiceAttachment as any,
          ...(priceVerification ? { priceVerification } : {})
        });
        if (!needsVerification) {
          toast.success(`Purchase Order ${poNumber} created successfully`);
        }
      }

      setIsAddOpen(false);
      setEditingPoId(null);
      setItems([]);
      setProjectId(projectIdParam || '');
      setVendorId('');
      setInvoiceAttachment(null);
      setInvoiceNumberInput('');
      setInvoiceAmountInput('');
      setInvoiceNotesInput('');
    } catch (err) {
      console.error(err);
      toast.error('Failed to submit Purchase Order');
    }
  };

  const handleUpdateStatus = async (status: PurchaseOrder['status'], remarks?: string) => {
    if (!selectedPo) return;
    if (status === 'APPROVED') {
      if (!profile?.uid && !user?.uid) {
        toast.error('You must be signed in to authorize a Purchase Order.');
        return;
      }
    }
    try {
      const approverInfo = (profile || user) ? {
        userId: profile?.uid || user?.uid || '',
        userName: profile?.name || user?.displayName || profile?.email || 'Authorized Approver',
        remarks,
        stage: selectedPo.status === 'PRICE_VERIFICATION_REQUIRED' ? 'Price Verification Approval' : 'Purchase Order Approval',
        action: status === 'APPROVED' ? 'Approved' : (status === 'REJECTED' ? 'Rejected' : status)
      } : undefined;

      await POService.updateStatus(selectedPo, status, {}, approverInfo);
      toast.success(`PO status updated to ${status}`);
      setIsDetailOpen(false);
    } catch (err: any) {
      console.error(err);
      toast.error(err?.message || 'Failed to update status');
    }
  };

  const handleDeletePO = async () => {
    if (!selectedPo || !deletionReason.trim() || !profile) return;
    
    setIsDeleting(true);
    try {
      await POService.deletePO(selectedPo.id!, deletionReason, {
        uid: profile.uid,
        name: profile.name || profile.email || 'Admin',
        role: profile.role
      });
      toast.success('Purchase Order updated successfully');
      setIsDeleteDialogOpen(false);
      setIsDetailOpen(false);
      setDeletionReason('');
    } catch (err: any) {
      toast.error(err.message || 'Failed to process deletion');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleOpenEdit = () => {
    if (!selectedPo) return;
    setEditingPoId(selectedPo.id);
    setProjectId(selectedPo.projectId);
    setVendorId(selectedPo.vendorId);
    setPaymentMode(selectedPo.paymentMode || 'Credit');
    setPaymentDueDate(selectedPo.paymentDueDate || '');
    setPoGstApplicable(selectedPo.gstApplicable ?? false);
    setPoGstPercent(selectedPo.gstPercent ?? 0);
    if (selectedPo.invoiceAttachment) {
      setInvoiceAttachment(selectedPo.invoiceAttachment);
      setInvoiceNumberInput(selectedPo.invoiceAttachment.invoiceNumber || '');
      setInvoiceAmountInput(selectedPo.invoiceAttachment.invoiceAmount ? String(selectedPo.invoiceAttachment.invoiceAmount) : '');
      setInvoiceNotesInput(selectedPo.invoiceAttachment.notes || '');
    } else {
      setInvoiceAttachment(null);
      setInvoiceNumberInput('');
      setInvoiceAmountInput('');
      setInvoiceNotesInput('');
    }
    setItems(selectedPo.items.map(i => ({
      productId: i.productId,
      brand: i.brand || '',
      quantityOrdered: i.quantityOrdered,
      unitPrice: i.unitPrice,
      currency: i.currency || 'INR',
      gstPercent: 0, // Reset since we moved to PO level
      discountPercent: i.discountPercent ?? 0,
      freightCharge: i.freightCharge ?? 0,
      otherCharges: i.otherCharges ?? 0
    })));
    setIsDetailOpen(false);
    setIsAddOpen(true);
  };

  // Professional PDF Export using jsPDF & autoTable
  const exportPoPDF = async (po: PurchaseOrder) => {
    generatePoPDF({ pos: [po], projects, vendors: allVendors, products, layout: '1' });
    toast.success('Professional PDF generated successfully');
  };



  return (
    <div className="space-y-6">
      <WorkflowProgress currentStep="PO" />
      <div className="flex justify-between items-end">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 font-serif italic">Purchase Orders</h1>
          <p className="text-slate-500 text-sm">Track official orders and vendor performance.</p>
        </div>

        <div className="flex items-center gap-2">


          <Button variant="outline" className="h-10 gap-2 border-slate-200" onClick={() => setIsExportDialogOpen(true)}>
            <Download className="w-4 h-4 text-slate-600" /> 
            <span className="hidden sm:inline">Export PDF</span>
          </Button>

          <Dialog open={isAddOpen} onOpenChange={(val) => {
          setIsAddOpen(val);
          if (!val) {
            setEditingPoId(null);
            setItems([]);
            setProjectId(projectIdParam || '');
            setVendorId('');
            setPoGstApplicable(false);
            setPoGstPercent(0);
            setInvoiceAttachment(null);
            setInvoiceNumberInput('');
            setInvoiceAmountInput('');
            setInvoiceNotesInput('');
          }
        }}>
          <DialogTrigger render={
            <Button className="bg-orange-600 hover:bg-orange-700 h-10 gap-2">
              <FilePlus className="w-4 h-4" /> Create PO
            </Button>
          } />
          <DialogContent className="sm:max-w-[850px] max-h-[90vh] overflow-y-auto rounded-xl p-6">
            <DialogHeader>
              <DialogTitle className="text-xl font-serif italic">
                {editingPoId ? 'Edit Purchase Order' : 'New Purchase Order'}
              </DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-6 py-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

                <div className="space-y-2">
                  <Label className="text-xs font-bold uppercase text-slate-500">PO Date (Optional)</Label>
                  <Input type="date" value={poDateInput} onChange={e => setPoDateInput(e.target.value)} className="h-10" />
                </div>

                <div className="space-y-2">
                  <Label className="text-xs font-bold uppercase text-slate-500">Supplier</Label>
                  <VendorSelector 
                    vendors={allVendors}
                    selectedVendorId={vendorId}
                    onSelect={(vid) => {
                      setVendorId(vid);
                      const vendor = allVendors.find(v => v.id === vid);
                      if (vendor && vendor.defaultPaymentMode) {
                        setPaymentMode(vendor.defaultPaymentMode);
                      }
                    }}
                  />
                </div>
              </div>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-4 p-4 border border-slate-100 rounded-xl bg-slate-50">
                <div className="space-y-2">
                  <Label className="text-xs font-bold uppercase text-slate-500">Payment Mode</Label>
                  <Select value={paymentMode} onValueChange={(val: any) => setPaymentMode(val)}>
                    <SelectTrigger className="h-10 bg-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Credit">Credit</SelectItem>
                      <SelectItem value="Advance">Advance</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {paymentMode === 'Credit' && (
                  <div className="space-y-2">
                    <Label className="text-xs font-bold uppercase text-slate-500">Payment Due Date</Label>
                    <Input 
                      type="date" 
                      value={paymentDueDate} 
                      onChange={(e) => setPaymentDueDate(e.target.value)} 
                      className="h-10 bg-white"
                      required
                    />
                  </div>
                )}
              </div>

              <div className="space-y-4 mt-6">
                 <div className="flex justify-between items-center bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                    <h3 className="text-xs font-bold uppercase tracking-widest text-slate-700">ORDER PRODUCTS</h3>
                    <Button type="button" variant="outline" size="sm" onClick={addItem} className="h-8 text-xs gap-1.5 bg-white">
                       <Plus className="w-3.5 h-3.5 text-orange-600" /> Add Product
                    </Button>
                 </div>

                 {items.map((item, idx) => (
                    <div key={idx} className="p-4 border border-slate-100 rounded-xl space-y-3.5 bg-white shadow-xs">
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-end">
                          <div className="col-span-1 md:col-span-4 space-y-1.5">
                             <Label className="text-[10px] uppercase font-mono flex items-center justify-between text-slate-500">
                               <span>Product Selection</span>
                             </Label>
                             <ProductSelector 
                                products={products}
                                selectedProductId={item.productId || ""}
                                onSelect={(val) => {
                                  updateItem(idx, 'productId', val);
                                }}
                                placeholder="Search grocery product by name or SKU..."
                             />
                          </div>
                          
                          <div className="col-span-1 md:col-span-2 space-y-1.5">
                            <Label className="text-[10px] uppercase font-mono text-slate-500">Brand</Label>
                            <Input 
                              type="text" 
                              placeholder="Enter brand name"
                              className="h-9" 
                              value={item.brand || ''} 
                              onChange={(e) => updateItem(idx, 'brand', e.target.value)} 
                            />
                          </div>
                          
                          <div className="col-span-1 md:col-span-2 space-y-1.5">
                             <Label className="text-[10px] uppercase font-mono text-slate-500">Quantity</Label>
                             <div className="flex items-center gap-2">
                                <Input 
                                   type="number" 
                                   className="h-9 font-mono flex-1" 
                                   min="0"
                                   step="any"
                                   value={isNaN(item.quantityOrdered) ? '' : item.quantityOrdered} 
                                   onChange={(e) => updateItem(idx, 'quantityOrdered', e.target.value)} 
                                />
                                {item.productId && (
                                  <span className={cn(
                                    "text-[9px] font-bold px-1.5 py-2.5 rounded border whitespace-nowrap min-w-[50px] text-center",
                                    !(products.find(p => p.id === item.productId)?.uom || (products.find(p => p.id === item.productId) as any)?.unit)
                                      ? "text-red-600 bg-red-50 border-red-200"
                                      : "text-slate-500 bg-slate-100 border-slate-200"
                                  )}>
                                    {products.find(p => p.id === item.productId)?.uom || (products.find(p => p.id === item.productId) as any)?.unit || 'No Unit'}
                                  </span>
                                )}
                             </div>
                          </div>

                          <div className="col-span-1 md:col-span-3 space-y-1.5">
                             <Label className="text-[10px] uppercase font-mono text-slate-500 flex items-center gap-1">
                               <span>Unit Rate</span>
                             </Label>
                             <div className="relative">
                               <span className="absolute left-2.5 top-2.5 text-xs text-slate-400 font-bold">₹</span>
                               <Input 
                                  type="number" 
                                  className="h-9 pl-6 font-mono font-bold" 
                                  min="0"
                                  step="any"
                                  placeholder="0.00"
                                  value={isNaN(item.unitPrice) ? '' : item.unitPrice} 
                                  onChange={(e) => updateItem(idx, 'unitPrice', e.target.value)} 
                               />
                             </div>
                          </div>

                          <button 
                            type="button" 
                            className="h-9 w-9 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg flex items-center justify-center shrink-0 border border-transparent hover:border-red-100 md:col-span-1 self-end bg-slate-50/50" 
                            onClick={() => removeItem(idx)}
                          >
                             <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        {/* Additional line item inputs for procurement charges */}
                        {item.productId && (
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-dashed border-slate-100 items-end">
                            <div className="space-y-1">
                              <Label className="text-[9px] uppercase font-bold text-slate-500">Currency</Label>
                              <Select value={item.currency || "INR"} onValueChange={(val) => updateItem(idx, 'currency', val)}>
                                <SelectTrigger className="h-8 py-0">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="INR">₹ INR</SelectItem>
                                  <SelectItem value="USD">$ USD</SelectItem>
                                  <SelectItem value="EUR">€ EUR</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                            <div className="space-y-1">
                              <Label className="text-[9px] uppercase font-bold text-slate-500">Discount (%)</Label>
                              <Input 
                                type="number" 
                                className="h-8 font-mono" 
                                step="any"
                                value={item.discountPercent} 
                                onChange={e => updateItem(idx, 'discountPercent', e.target.value)} 
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-[9px] uppercase font-bold text-slate-500">Freight Charge</Label>
                              <Input 
                                type="number" 
                                className="h-8 font-mono" 
                                step="any"
                                value={item.freightCharge} 
                                onChange={e => updateItem(idx, 'freightCharge', e.target.value)} 
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-[9px] uppercase font-bold text-slate-500">Other Charges</Label>
                              <Input 
                                type="number" 
                                className="h-8 font-mono" 
                                step="any"
                                placeholder="Optional"
                                value={item.otherCharges} 
                                onChange={e => updateItem(idx, 'otherCharges', e.target.value)} 
                              />
                            </div>
                          </div>
                        )}

                        {/* Real-time calculated feedback for this line item */}
                        {item.productId && (
                          <div className="flex justify-between items-center text-[10.5px] font-bold text-slate-500 px-2 py-1.5 bg-slate-50/80 rounded-md border border-slate-100">
                             <span>Line Material Subtotal (incl. Charges - Discounts):</span>
                             <span className="text-slate-900 uppercase font-mono font-bold">Total: ₹{(calculateLineTotal(item) + (item.freightCharge || 0) + (item.otherCharges || 0) - calculateLineDiscount(item)).toLocaleString()}</span>
                          </div>
                        )}


                    </div>
                 ))}
              </div>

              {/* Bottom calculations summary */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 pt-4 border-t border-slate-100">
                <div className="md:col-span-5 space-y-4">
                  <div className="space-y-4 border rounded-xl p-4 bg-slate-50/10 border-slate-150/80">
                    <div>
                      <p className="text-[10px] uppercase font-bold tracking-wider text-slate-400 mb-2">Purchase Order Tax (GST) Configuration</p>
                      <div className="flex flex-col gap-3">
                        <div className="flex items-center justify-between">
                          <Label className="text-xs font-bold text-slate-700">GST Applicable on PO?</Label>
                          <select 
                            className="h-8 border border-slate-200 rounded-md text-xs px-2 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                            value={poGstApplicable ? 'Yes' : 'No'}
                            onChange={(e) => {
                              const applicable = e.target.value === 'Yes';
                              setPoGstApplicable(applicable);
                              if (!applicable) setPoGstPercent(0);
                            }}
                          >
                            <option value="No">No (Exempt/Inclusive)</option>
                            <option value="Yes">Yes (Calculate GST)</option>
                          </select>
                        </div>
                        {poGstApplicable && (
                          <div className="space-y-1">
                            <Label className="text-[10px] uppercase font-bold text-slate-500">GST Percentage (%)</Label>
                            <Input 
                              type="number" 
                              className="h-8 font-mono text-sm" 
                              step="any"
                              value={poGstPercent} 
                              onChange={(e) => setPoGstPercent(Number(e.target.value) || 0)} 
                              placeholder="e.g. 18"
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 border rounded-xl p-4 bg-slate-50/10 border-slate-150/80">
                    <p className="text-[10px] uppercase font-bold tracking-wider text-slate-400">Financial Breakdown Preview</p>
                    <div className="space-y-2.5 text-xs font-semibold text-slate-600">
                      <div className="flex justify-between items-center">
                        <span>Material Subtotal:</span>
                        <span className="font-mono text-slate-900">₹{calculateSubtotal().toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span>Aggregate Discounts:</span>
                        <span className="font-mono text-slate-900 text-rose-600">- ₹{calculateTotalDiscount().toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span>Aggregate Freight:</span>
                        <span className="font-mono text-slate-900">+ ₹{calculateTotalFreight().toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between items-center border-b border-slate-200 pb-2">
                        <span>Other Raw Charges:</span>
                        <span className="font-mono text-slate-900">+ ₹{calculateTotalOtherCharges().toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between items-center font-bold text-slate-800">
                        <span>Base PO Amount:</span>
                        <span className="font-mono text-slate-900">₹{calculateBasePoAmount().toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span>GST Amount {poGstApplicable ? `(${poGstPercent}%)` : ''}:</span>
                        <span className="font-mono text-slate-900">+ ₹{calculateTotalTaxes().toLocaleString()}</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="md:col-span-7 space-y-4 flex flex-col justify-between">
                  {/* Vendor Invoice Document & Amount Matching Card */}
                  <div className="rounded-xl border border-slate-200/90 bg-slate-50/50 p-4 space-y-3.5 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-lg bg-orange-100/70 text-orange-600 flex items-center justify-center font-bold">
                          <FileText className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="text-xs font-bold text-slate-900">Vendor Invoice Document</h4>
                            <span className="text-[10px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200/60">
                              Amount Match
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500">
                            Upload invoice (PDF or Image) to cross-check line items and match PO total.
                          </p>
                        </div>
                      </div>

                      {invoiceAttachment && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setVerificationModalInvoice({
                              ...invoiceAttachment,
                              invoiceNumber: invoiceNumberInput.trim() || invoiceAttachment.invoiceNumber,
                              invoiceAmount: invoiceAmountInput ? Number(invoiceAmountInput) : invoiceAttachment.invoiceAmount,
                              notes: invoiceNotesInput.trim() || invoiceAttachment.notes
                            });
                            setVerificationModalPo(null);
                            setVerificationDraftPo({
                              poNumber: editingPoId ? (pos.find(p => p.id === editingPoId)?.poNumber || 'PO-EDIT') : 'PO-DRAFT',
                              projectId,
                              vendorId,
                              items: items.map(i => ({
                                productId: i.productId,
                                brand: i.brand,
                                quantityOrdered: i.quantityOrdered,
                                unitPrice: i.unitPrice,
                                lineTotal: (Number(i.quantityOrdered) || 0) * (Number(i.unitPrice) || 0)
                              })),
                              subtotal: calculateSubtotal(),
                              discountAmount: calculateTotalDiscount(),
                              freightAmount: calculateTotalFreight(),
                              otherCharges: calculateTotalOtherCharges(),
                              basePoAmount: calculateBasePoAmount(),
                              gstPercent: poGstApplicable ? poGstPercent : 0,
                              gstAmount: calculateTotalTaxes(),
                              grandTotal: calculateTotal(),
                              paymentMode
                            });
                            setIsVerificationModalOpen(true);
                          }}
                          className="h-8 text-xs font-bold gap-1.5 border-orange-200 text-orange-700 bg-orange-50/60 hover:bg-orange-100 hover:text-orange-800"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Open & Match</span>
                        </Button>
                      )}
                    </div>

                    {!invoiceAttachment ? (
                      isManagerOrAdmin ? (
                        <div className="relative border-2 border-dashed border-slate-300 hover:border-orange-400 bg-white rounded-xl p-4 text-center transition-colors">
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp,application/pdf"
                            disabled={isUploadingInvoice}
                            onChange={async (e) => {
                              if (!e.target.files?.[0]) return;
                              const file = e.target.files[0];
                              setIsUploadingInvoice(true);
                              try {
                                const processed = await processUploadedFile(file);
                                const attachment: POInvoiceAttachment = {
                                  fileData: processed.dataUrl,
                                  fileName: processed.name,
                                  fileType: processed.type.includes('pdf') ? 'pdf' : 'image',
                                  fileSize: processed.size,
                                  uploadedAt: new Date().toISOString(),
                                  uploadedBy: profile?.uid,
                                  uploadedByName: profile?.name || profile?.email || 'Manager'
                                };
                                setInvoiceAttachment(attachment);
                                toast.success(`Invoice "${processed.name}" attached successfully!`);
                              } catch (err: any) {
                                toast.error(err?.message || 'Failed to upload invoice');
                              } finally {
                                setIsUploadingInvoice(false);
                                e.target.value = '';
                              }
                            }}
                            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
                            id="po-invoice-upload-input"
                          />
                          <div className="flex flex-col items-center justify-center gap-1.5 pointer-events-none">
                            <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-500">
                              {isUploadingInvoice ? (
                                <div className="w-5 h-5 border-2 border-orange-600 border-t-transparent rounded-full animate-spin" />
                              ) : (
                                <Upload className="w-5 h-5 text-orange-600" />
                              )}
                            </div>
                            <span className="text-xs font-bold text-slate-800">
                              {isUploadingInvoice ? 'Processing invoice file...' : 'Click or Drag & Drop invoice here'}
                            </span>
                            <span className="text-[10px] text-slate-400 font-medium">
                              Supports PDF, PNG, JPG, WEBP (Max 8MB)
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="bg-amber-50/60 border border-amber-200/60 rounded-lg p-3 text-xs text-amber-800 flex items-center gap-2">
                          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                          <span>Only Managers or Administrators can attach invoices to this Purchase Order.</span>
                        </div>
                      )
                    ) : (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between p-2.5 rounded-lg bg-white border border-slate-200">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center text-slate-600 shrink-0">
                              {invoiceAttachment.fileType === 'pdf' ? (
                                <FileText className="w-5 h-5 text-red-500" />
                              ) : (
                                <ImageIcon className="w-5 h-5 text-blue-500" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-800 truncate">{invoiceAttachment.fileName}</p>
                              <p className="text-[10px] text-slate-400 font-mono">
                                {(invoiceAttachment.fileSize / 1024).toFixed(1)} KB • {invoiceAttachment.fileType.toUpperCase()}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {isManagerOrAdmin && (
                              <>
                                <label
                                  htmlFor="po-invoice-replace-input"
                                  className="h-7 px-2 text-xs font-semibold rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer flex items-center gap-1 transition-colors"
                                >
                                  <Upload className="w-3 h-3 text-slate-500" />
                                  <span>Replace</span>
                                  <input
                                    id="po-invoice-replace-input"
                                    type="file"
                                    accept="image/png,image/jpeg,image/webp,application/pdf"
                                    className="hidden"
                                    onChange={async (e) => {
                                      if (!e.target.files?.[0]) return;
                                      const file = e.target.files[0];
                                      setIsUploadingInvoice(true);
                                      try {
                                        const processed = await processUploadedFile(file);
                                        const attachment: POInvoiceAttachment = {
                                          ...invoiceAttachment,
                                          fileData: processed.dataUrl,
                                          fileName: processed.name,
                                          fileType: processed.type.includes('pdf') ? 'pdf' : 'image',
                                          fileSize: processed.size,
                                          uploadedAt: new Date().toISOString()
                                        };
                                        setInvoiceAttachment(attachment);
                                        toast.success(`Replaced with "${processed.name}"`);
                                      } catch (err: any) {
                                        toast.error(err?.message || 'Failed to replace invoice');
                                      } finally {
                                        setIsUploadingInvoice(false);
                                        e.target.value = '';
                                      }
                                    }}
                                  />
                                </label>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => {
                                    setInvoiceAttachment(null);
                                    setInvoiceNumberInput('');
                                    setInvoiceAmountInput('');
                                    setInvoiceNotesInput('');
                                    toast.info('Invoice removed from draft.');
                                  }}
                                  className="h-7 px-2 text-xs text-red-500 hover:text-red-700 hover:bg-red-50"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </Button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Invoice Number & Invoiced Amount Matching inputs */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div className="space-y-1">
                            <Label className="text-[10px] uppercase font-bold text-slate-500">Vendor Invoice #</Label>
                            <Input
                              placeholder="e.g. INV-2025-089"
                              value={invoiceNumberInput}
                              onChange={(e) => setInvoiceNumberInput(e.target.value)}
                              className="h-8 text-xs font-mono bg-white"
                            />
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center justify-between">
                              <Label className="text-[10px] uppercase font-bold text-slate-500">Invoice Amount (₹)</Label>
                              {invoiceAmountInput && Number(invoiceAmountInput) > 0 && (
                                <span className={cn(
                                  "text-[9px] font-bold px-1 rounded",
                                  Math.abs(Number(invoiceAmountInput) - calculateTotal()) < 0.01
                                    ? "text-emerald-700 bg-emerald-100"
                                    : "text-amber-700 bg-amber-100"
                                )}>
                                  {Math.abs(Number(invoiceAmountInput) - calculateTotal()) < 0.01
                                    ? 'MATCHED'
                                    : `Diff: ₹${Math.abs(Number(invoiceAmountInput) - calculateTotal()).toLocaleString()}`}
                                </span>
                              )}
                            </div>
                            <Input
                              type="number"
                              step="any"
                              placeholder={`PO total: ₹${calculateTotal().toLocaleString()}`}
                              value={invoiceAmountInput}
                              onChange={(e) => setInvoiceAmountInput(e.target.value)}
                              className="h-8 text-xs font-mono font-bold bg-white"
                            />
                          </div>
                        </div>

                        {/* Quick Match Status Alert */}
                        {invoiceAmountInput && Number(invoiceAmountInput) > 0 && (
                          <div className={cn(
                            "p-2 rounded-lg text-xs flex items-center justify-between border",
                            Math.abs(Number(invoiceAmountInput) - calculateTotal()) < 0.01
                              ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                              : "bg-amber-50 text-amber-800 border-amber-200"
                          )}>
                            <div className="flex items-center gap-1.5">
                              {Math.abs(Number(invoiceAmountInput) - calculateTotal()) < 0.01 ? (
                                <>
                                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                  <span className="font-semibold">Invoice amount matches PO grand total exactly!</span>
                                </>
                              ) : (
                                <>
                                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                                  <span>
                                    Invoice amount (₹{Number(invoiceAmountInput).toLocaleString()}) differs from PO (₹{calculateTotal().toLocaleString()}).
                                  </span>
                                </>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setVerificationModalInvoice({
                                  ...invoiceAttachment,
                                  invoiceNumber: invoiceNumberInput.trim() || invoiceAttachment.invoiceNumber,
                                  invoiceAmount: invoiceAmountInput ? Number(invoiceAmountInput) : invoiceAttachment.invoiceAmount,
                                  notes: invoiceNotesInput.trim() || invoiceAttachment.notes
                                });
                                setVerificationModalPo(null);
                                setVerificationDraftPo({
                                  poNumber: editingPoId ? (pos.find(p => p.id === editingPoId)?.poNumber || 'PO-EDIT') : 'PO-DRAFT',
                                  projectId,
                                  vendorId,
                                  items: items.map(i => ({
                                    productId: i.productId,
                                    brand: i.brand,
                                    quantityOrdered: i.quantityOrdered,
                                    unitPrice: i.unitPrice,
                                    lineTotal: (Number(i.quantityOrdered) || 0) * (Number(i.unitPrice) || 0)
                                  })),
                                  subtotal: calculateSubtotal(),
                                  discountAmount: calculateTotalDiscount(),
                                  freightAmount: calculateTotalFreight(),
                                  otherCharges: calculateTotalOtherCharges(),
                                  basePoAmount: calculateBasePoAmount(),
                                  gstPercent: poGstApplicable ? poGstPercent : 0,
                                  gstAmount: calculateTotalTaxes(),
                                  grandTotal: calculateTotal(),
                                  paymentMode
                                });
                                setIsVerificationModalOpen(true);
                              }}
                              className="text-[11px] underline font-bold shrink-0 hover:opacity-80"
                            >
                              Verify Side-by-Side
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="bg-slate-900 text-white p-4 rounded-xl flex justify-between items-center shadow-md">
                    <div className="flex flex-col">
                      <span className="text-[10px] uppercase font-mono tracking-widest text-slate-400 font-bold">Total PO Value</span>
                      <span className="text-xs text-slate-500">Calculated Grand Total</span>
                    </div>
                    <span className="text-2xl font-black font-mono tracking-tight text-white">
                      ₹{calculateTotal().toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex gap-3 pt-4 border-t border-slate-200">
                <Button type="button" variant="ghost" className="flex-1" onClick={() => {
                  setIsAddOpen(false);
                  setEditingPoId(null);
                  setItems([]);
                }}>Cancel</Button>
                <Button 
                  type="submit" 
                  disabled={items.some(i => {
                    const p = products.find(prod => prod.id === i.productId);
                    return i.productId && !(p?.uom || (p as any)?.unit);
                  })}
                  className={cn(
                    "flex-1 h-11 transition-all font-bold",
                    items.some(i => {
                      const p = products.find(prod => prod.id === i.productId);
                      return i.productId && !(p?.uom || (p as any)?.unit);
                    }) ? "bg-slate-200 text-slate-400 cursor-not-allowed" : "bg-orange-600 hover:bg-orange-700"
                  )}
                >
                  {editingPoId ? 'Commit Changes & Re-Verify PO' : 'Review & Confirm PO'}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
        </div>
      </div>

      <div className="bg-white border-none rounded-[2rem] shadow-xl shadow-slate-200/50 overflow-hidden">
        {/* Table Header Filter Toolbar */}
        <div className="p-5 sm:p-6 border-b border-slate-100 bg-white flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto flex-1">
            {/* Search Input */}
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
              <Input
                placeholder="Search PO #, Supplier, Products..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="pl-9 pr-8 h-10 rounded-xl bg-slate-50/70 border-slate-200 focus:bg-white text-xs sm:text-sm"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-2.5 w-5 h-5 rounded-full bg-slate-200 hover:bg-slate-300 flex items-center justify-center text-slate-600 text-xs transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {/* All Statuses Filter Dropdown */}
            <Select value={filterStatus} onValueChange={setFilterStatus}>
              <SelectTrigger 
                className={cn(
                  "h-10 rounded-xl border px-3.5 gap-2 text-xs font-semibold transition-all min-w-[150px] w-auto",
                  filterStatus !== 'ALL'
                    ? "border-orange-300 bg-orange-50/90 text-orange-950 shadow-xs ring-1 ring-orange-200"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                )}
              >
                <Filter className={cn("w-3.5 h-3.5 shrink-0", filterStatus !== 'ALL' ? "text-orange-600" : "text-slate-400")} />
                <SelectValue placeholder="All Statuses">
                  {PO_STATUS_OPTIONS.find(o => o.value === filterStatus)?.label || 'All Statuses'}
                </SelectValue>
              </SelectTrigger>
              <SelectContent className="rounded-xl shadow-lg border-slate-200 max-h-[340px]">
                {PO_STATUS_OPTIONS.map(opt => (
                  <SelectItem key={opt.value} value={opt.value} className="text-xs font-medium py-2 cursor-pointer">
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* All Suppliers Filter Dropdown (Searchable) */}
            <Popover open={isVendorFilterOpen} onOpenChange={setIsVendorFilterOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className={cn(
                    "h-10 rounded-xl border px-3.5 gap-2 text-xs font-semibold transition-all min-w-[150px] justify-between",
                    filterVendor !== 'ALL'
                      ? "border-orange-300 bg-orange-50/90 text-orange-950 shadow-xs ring-1 ring-orange-200"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  )}
                >
                  <div className="flex items-center gap-2 truncate max-w-[180px]">
                    <Store className={cn("w-3.5 h-3.5 shrink-0", filterVendor !== 'ALL' ? "text-orange-600" : "text-slate-400")} />
                    <span className="truncate">
                      {filterVendor === 'ALL' ? 'All Suppliers' : (allVendors.find(v => v.id === filterVendor)?.name || 'Selected Supplier')}
                    </span>
                  </div>
                  <ChevronDown className="w-3.5 h-3.5 shrink-0 text-slate-400 ml-1" />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-72 p-2 rounded-xl shadow-xl border-slate-200 bg-white">
                <div className="space-y-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" />
                    <Input
                      placeholder="Search suppliers..."
                      value={vendorSearchQuery}
                      onChange={e => setVendorSearchQuery(e.target.value)}
                      className="h-8 pl-8 pr-7 text-xs rounded-lg bg-slate-50 border-slate-200"
                      autoFocus
                    />
                    {vendorSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setVendorSearchQuery('')}
                        className="absolute right-2 top-2 text-slate-400 hover:text-slate-600 text-xs"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                  <div className="max-h-56 overflow-y-auto space-y-0.5 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setFilterVendor('ALL');
                        setIsVendorFilterOpen(false);
                        setVendorSearchQuery('');
                      }}
                      className={cn(
                        "w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between transition-colors",
                        filterVendor === 'ALL' 
                          ? "bg-orange-50 text-orange-900 font-bold" 
                          : "hover:bg-slate-100 text-slate-700"
                      )}
                    >
                      <span>All Suppliers</span>
                      {filterVendor === 'ALL' && <Check className="w-3.5 h-3.5 text-orange-600 shrink-0" />}
                    </button>
                    {filteredVendorOptions.map(v => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => {
                          setFilterVendor(v.id);
                          setIsVendorFilterOpen(false);
                          setVendorSearchQuery('');
                        }}
                        className={cn(
                          "w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between transition-colors",
                          filterVendor === v.id 
                            ? "bg-orange-50 text-orange-900 font-bold" 
                            : "hover:bg-slate-100 text-slate-700"
                        )}
                      >
                        <div className="truncate pr-2">
                          <div className="font-semibold truncate">{v.name}</div>
                          {v.contactPerson && <div className="text-[10px] text-slate-400 truncate">{v.contactPerson}</div>}
                        </div>
                        {filterVendor === v.id && <Check className="w-3.5 h-3.5 text-orange-600 shrink-0" />}
                      </button>
                    ))}
                    {filteredVendorOptions.length === 0 && (
                      <div className="text-center py-4 text-xs text-slate-400 italic">No suppliers found</div>
                    )}
                  </div>
                </div>
              </PopoverContent>
            </Popover>

            {/* Payment Mode Filter */}
            <Select value={filterPaymentMode} onValueChange={setFilterPaymentMode}>
              <SelectTrigger className={cn(
                "h-10 rounded-xl border px-3.5 gap-2 text-xs font-semibold transition-all min-w-[140px] w-auto",
                filterPaymentMode !== 'ALL'
                  ? "border-orange-300 bg-orange-50/90 text-orange-950 shadow-xs ring-1 ring-orange-200"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              )}>
                <SelectValue placeholder="All Payment Modes">
                  {filterPaymentMode === 'ALL' ? 'All Pay Modes' : filterPaymentMode}
                </SelectValue>
              </SelectTrigger>
              <SelectContent className="rounded-xl shadow-lg border-slate-200">
                <SelectItem value="ALL" className="text-xs font-medium">All Pay Modes</SelectItem>
                <SelectItem value="Advance" className="text-xs font-medium">Advance</SelectItem>
                <SelectItem value="Credit" className="text-xs font-medium">Credit</SelectItem>
              </SelectContent>
            </Select>

            {/* Payment Status Filter */}
            <Select value={filterPaymentStatus} onValueChange={setFilterPaymentStatus}>
              <SelectTrigger className={cn(
                "h-10 rounded-xl border px-3.5 gap-2 text-xs font-semibold transition-all min-w-[140px] w-auto",
                filterPaymentStatus !== 'ALL'
                  ? "border-orange-300 bg-orange-50/90 text-orange-950 shadow-xs ring-1 ring-orange-200"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              )}>
                <SelectValue placeholder="All Pay Statuses">
                  {filterPaymentStatus === 'ALL' ? 'All Pay Statuses' : filterPaymentStatus}
                </SelectValue>
              </SelectTrigger>
              <SelectContent className="rounded-xl shadow-lg border-slate-200">
                <SelectItem value="ALL" className="text-xs font-medium">All Pay Statuses</SelectItem>
                <SelectItem value="Pending" className="text-xs font-medium">Pending</SelectItem>
                <SelectItem value="Partially Paid" className="text-xs font-medium">Partially Paid</SelectItem>
                <SelectItem value="Paid" className="text-xs font-medium">Paid</SelectItem>
                <SelectItem value="Overdue" className="text-xs font-medium">Overdue</SelectItem>
              </SelectContent>
            </Select>

            {/* Sort Dropdown */}
            <Select value={sortOption} onValueChange={setSortOption}>
              <SelectTrigger className="h-10 rounded-xl border-slate-200 bg-white text-slate-700 px-3.5 gap-2 text-xs font-semibold hover:bg-slate-50 w-auto min-w-[150px]">
                <SelectValue placeholder="Sort By" />
              </SelectTrigger>
              <SelectContent className="rounded-xl shadow-lg border-slate-200">
                <SelectItem value="CREATED_DESC" className="text-xs">Newest Created</SelectItem>
                <SelectItem value="CREATED_ASC" className="text-xs">Oldest Created</SelectItem>
                <SelectItem value="PO_DATE_DESC" className="text-xs">PO Date — Newest</SelectItem>
                <SelectItem value="PO_DATE_ASC" className="text-xs">PO Date — Oldest</SelectItem>
                <SelectItem value="PO_NUM_ASC" className="text-xs">PO Number — A to Z</SelectItem>
                <SelectItem value="PO_NUM_DESC" className="text-xs">PO Number — Z to A</SelectItem>
              </SelectContent>
            </Select>

            {/* Reset Filters button when active */}
            {(searchTerm || filterStatus !== 'ALL' || filterVendor !== 'ALL' || filterPaymentMode !== 'ALL' || filterPaymentStatus !== 'ALL' || sortOption !== 'CREATED_DESC') && (
              <Button 
                variant="ghost" 
                onClick={() => { 
                  setSearchTerm(''); 
                  setFilterStatus('ALL'); 
                  setFilterVendor('ALL'); 
                  setFilterPaymentMode('ALL');
                  setFilterPaymentStatus('ALL');
                  setSortOption('CREATED_DESC'); 
                }} 
                className="h-10 px-3 text-red-500 hover:text-red-600 hover:bg-red-50 rounded-xl text-xs font-bold whitespace-nowrap"
              >
                Clear Filters
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2 self-end lg:self-auto text-xs text-slate-500 font-medium">
            <span className="font-bold text-slate-900 font-mono">{filteredPos.length}</span>
            <span>PO(s) found</span>
          </div>
        </div>
        <div className="overflow-x-auto w-full">
          <div className="hidden md:block min-w-full">
          <Table compact>
            <TableHeader className="bg-slate-50/50">
              <TableRow className="border-slate-100">
                <TableHead className="py-4 pl-6 w-10 text-center">
                  <button 
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (selectedPoIds.length === paginatedEnrichedPos.length && paginatedEnrichedPos.length > 0) {
                        setSelectedPoIds([]);
                      } else {
                        setSelectedPoIds(paginatedEnrichedPos.map(p => p.id));
                      }
                    }}
                    className="text-slate-400 hover:text-slate-600 focus:outline-none"
                  >
                    {selectedPoIds.length === paginatedEnrichedPos.length && paginatedEnrichedPos.length > 0 ? (
                      <CheckSquare className="w-4 h-4 text-slate-800" />
                    ) : selectedPoIds.length > 0 ? (
                      <div className="w-4 h-4 rounded border-2 border-slate-400 flex items-center justify-center bg-slate-100 text-slate-800"><div className="w-2 h-0.5 bg-slate-800" /></div>
                    ) : (
                      <Square className="w-4 h-4" />
                    )}
                  </button>
                </TableHead>
                <TableHead className="py-4 font-bold text-slate-900">PO Number</TableHead>
                <TableHead className="font-bold text-slate-900">Supplier</TableHead>
                <TableHead className="font-bold text-slate-900">Products</TableHead>
                <TableHead className="text-right font-bold text-slate-900">Subtotal</TableHead>
                <TableHead className="text-right font-bold text-slate-900">Grand Total</TableHead>
                <TableHead className="font-bold text-slate-900">Payment Status</TableHead>
                <TableHead className="font-bold text-slate-900">PO Status</TableHead>
                <TableHead className="font-bold text-slate-900">Approved By</TableHead>
                <TableHead className="text-right pr-8 font-bold text-slate-900">Date</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedEnrichedPos.map((po) => (
                <TableRow 
                  key={po.id} 
                  className="border-slate-50 hover:bg-slate-50/50 transition-colors cursor-pointer group"
                  onClick={() => {
                    setSelectedPo(po);
                    setIsDetailOpen(true);
                  }}
                >
                  <TableCell className="py-4 pl-6 text-center" onClick={(e) => {
                    e.stopPropagation();
                    if (selectedPoIds.includes(po.id)) {
                      setSelectedPoIds(prev => prev.filter(id => id !== po.id));
                    } else {
                      setSelectedPoIds(prev => [...prev, po.id]);
                    }
                  }}>
                    <button type="button" className="text-slate-400 hover:text-slate-600 focus:outline-none">
                      {selectedPoIds.includes(po.id) ? (
                        <CheckSquare className="w-4 h-4 text-orange-600" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  </TableCell>
                  <TableCell className="py-4">
                    
                    <span className="font-mono text-xs font-bold text-blue-600 group-hover:underline block">
                      {po.poNumber || `#${po.id.slice(-6)}`}
                      {new Date().getTime() - new Date(po.createdAt).getTime() < 24 * 60 * 60 * 1000 && (
                        <Badge variant="secondary" className="ml-2 bg-blue-50 text-blue-600 hover:bg-blue-50 text-[9px] px-1.5 py-0">NEW</Badge>
                      )}
                    </span>

                    {po.linkedMrNumber && <span className="font-mono text-[9px] text-orange-600 mt-1 block tracking-wider">MR: {po.linkedMrNumber}</span>}

                    {po.invoiceAttachment && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setVerificationModalPo(po);
                          setVerificationModalInvoice(po.invoiceAttachment || null);
                          setVerificationDraftPo(null);
                          setIsVerificationModalOpen(true);
                        }}
                        className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 hover:border-emerald-300 transition-colors shadow-2xs"
                        title="Click to inspect invoice and match PO amount"
                      >
                        <FileCheck className="w-3 h-3 text-emerald-600" />
                        <span>Invoice Attached</span>
                      </button>
                    )}
                  </TableCell>
                  <TableCell className="text-slate-700 font-semibold">{po.vendor?.name || po.vendorName || 'Unknown Supplier'}</TableCell>
                  <TableCell className="text-slate-600 font-semibold">{po.items.length} {po.items.length === 1 ? 'product' : 'products'}</TableCell>
                  <TableCell className="text-right font-mono text-slate-500 text-xs">₹{(po.subtotal ?? po.items.reduce((acc,curr)=>acc+((Number(curr.quantityOrdered)||0)*(Number(curr.unitPrice)||0)),0)).toLocaleString()}</TableCell>
                  <TableCell className="text-right font-mono text-slate-900 font-bold">₹{(po.totalAmount || 0).toLocaleString()}</TableCell>
                  
                  <TableCell>
                    <div className="flex flex-col gap-1 items-start">
                      <Badge variant="outline" className={cn(
                        "rounded-full font-bold text-[10px] uppercase px-2 py-0.5 whitespace-nowrap",
                        po.paymentStatus === 'Paid' ? "bg-emerald-50 text-emerald-700 border-emerald-200" :
                        po.paymentStatus === 'Overdue' ? "bg-rose-50 text-rose-700 border-rose-200" :
                        po.paymentStatus === 'Partially Paid' ? "bg-amber-50 text-amber-700 border-amber-200" :
                        po.paymentStatus === 'Pending Advance' ? "bg-indigo-50 text-indigo-700 border-indigo-200" :
                        "bg-slate-50 text-slate-600 border-slate-200"
                      )}>
                        {po.paymentStatus || 'Pending'}
                      </Badge>
                      <span className="text-[9px] font-bold text-slate-400 tracking-wider uppercase">{po.paymentMode || 'Credit'}</span>
                      {po.paymentStatus !== 'Paid' && (
                        <span className="text-[10px] text-slate-500 font-mono">
                          Bal: ₹{(po.outstandingAmount ?? po.totalAmount ?? 0).toLocaleString()}
                        </span>
                      )}
                    </div>
                  </TableCell>

                  <TableCell>
                    <Badge variant="outline" className="rounded-full border-slate-200 font-bold text-[10px] uppercase px-2 py-0.5">{po.status}</Badge>
                  </TableCell>

                  <TableCell className="text-slate-700 font-medium whitespace-nowrap">
                    {(() => {
                      const isApproved = ['APPROVED', 'SHIPPED', 'PARTIAL_RECEIVED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'FULLY_RECEIVED', 'CLOSED'].includes(po.status);
                      if (isApproved) {
                        const approverName = po.approvedByName || po.priceVerification?.approvedByName;
                        if (approverName) {
                          return (
                            <span className="font-semibold text-slate-800 text-xs">
                              {approverName}
                            </span>
                          );
                        }
                        return <span className="text-slate-400 italic text-xs">Approval history unavailable</span>;
                      }
                      if (po.status === 'REJECTED' || po.status === 'CANCELLED') {
                        return <span className="text-slate-400 text-xs font-normal">Not Approved</span>;
                      }
                      return (
                        <span className="text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full text-[11px] font-semibold border border-amber-200/60">
                          Pending
                        </span>
                      );
                    })()}
                  </TableCell>
                  
                  <TableCell className="text-right pr-8 text-xs text-slate-500 font-medium whitespace-nowrap">
                    <div>{formatDateIndian(new Date(po.poDate || po.createdAt))}</div>
                    {po.poDate && <div className="text-[9px] text-slate-400">Created: {formatDateIndian(new Date(po.createdAt))}</div>}
                  </TableCell>

                </TableRow>
              ))}
              {paginatedEnrichedPos.length === 0 && (
                <TableRow>
                   <TableCell colSpan={10} className="h-64 text-center">
                      <div className="flex flex-col items-center justify-center p-8 text-center">
                        <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mb-3">
                          <Filter className="w-6 h-6" />
                        </div>
                        <p className="text-base font-bold text-slate-700">No Purchase Orders Found</p>
                        <p className="text-xs text-slate-400 mt-1 max-w-sm">
                          {filterStatus !== 'ALL' || filterVendor !== 'ALL' || searchTerm || filterPaymentMode !== 'ALL' || filterPaymentStatus !== 'ALL'
                            ? 'No purchase orders match your active filter criteria. Try adjusting or clearing your filters.'
                            : 'No purchase orders have been created yet.'}
                        </p>
                        {(filterStatus !== 'ALL' || filterVendor !== 'ALL' || searchTerm || filterPaymentMode !== 'ALL' || filterPaymentStatus !== 'ALL') && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setSearchTerm('');
                              setFilterStatus('ALL');
                              setFilterVendor('ALL');
                              setFilterPaymentMode('ALL');
                              setFilterPaymentStatus('ALL');
                              setSortOption('CREATED_DESC');
                            }}
                            className="mt-4 text-xs font-semibold rounded-xl border-slate-200 hover:bg-slate-50 text-slate-700"
                          >
                            Reset All Filters
                          </Button>
                        )}
                      </div>
                   </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
          </div>
          
          {/* Mobile View */}
          <div className="md:hidden flex flex-col divide-y divide-slate-100">
            {paginatedEnrichedPos.length === 0 ? (
               <div className="p-8 text-center flex flex-col items-center justify-center">
                 <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mb-2">
                   <Filter className="w-5 h-5" />
                 </div>
                 <p className="text-sm font-bold text-slate-700">No Purchase Orders Found</p>
                 <p className="text-xs text-slate-400 mt-0.5">No orders match the selected filters.</p>
                 {(filterStatus !== 'ALL' || filterVendor !== 'ALL' || searchTerm || filterPaymentMode !== 'ALL' || filterPaymentStatus !== 'ALL') && (
                   <Button
                     variant="outline"
                     size="sm"
                     onClick={() => {
                       setSearchTerm('');
                       setFilterStatus('ALL');
                       setFilterVendor('ALL');
                       setFilterPaymentMode('ALL');
                       setFilterPaymentStatus('ALL');
                       setSortOption('CREATED_DESC');
                     }}
                     className="mt-3 text-xs font-semibold rounded-xl"
                   >
                     Reset Filters
                   </Button>
                 )}
               </div>
            ) : paginatedEnrichedPos.map((po) => (
               <div 
                  key={po.id} 
                  className="p-4 flex flex-col gap-3 cursor-pointer group hover:bg-slate-50/50 transition-colors"
                  onClick={() => {
                    setSelectedPo(po);
                    setIsDetailOpen(true);
                  }}
               >
                  <div className="flex justify-between items-start">
                     <div className="flex flex-col">
                        
                        <span className="font-mono text-sm font-bold text-blue-600 group-hover:underline block">
                          {po.poNumber || `#${po.id.slice(-6)}`}
                          {new Date().getTime() - new Date(po.createdAt).getTime() < 24 * 60 * 60 * 1000 && (
                            <Badge variant="secondary" className="ml-2 bg-blue-50 text-blue-600 hover:bg-blue-50 text-[9px] px-1.5 py-0">NEW</Badge>
                          )}
                        </span>

                        {po.linkedMrNumber && <span className="font-mono text-[10px] text-orange-600 mt-0.5 block tracking-wider">MR: {po.linkedMrNumber}</span>}

                        {po.invoiceAttachment && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setVerificationModalPo(po);
                              setVerificationModalInvoice(po.invoiceAttachment || null);
                              setVerificationDraftPo(null);
                              setIsVerificationModalOpen(true);
                            }}
                            className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 w-fit"
                          >
                            <FileCheck className="w-3 h-3 text-emerald-600" />
                            <span>Invoice Attached</span>
                          </button>
                        )}
                     </div>
                     <Badge variant="outline" className="rounded-full border-slate-200 font-bold text-[10px] uppercase">{po.status}</Badge>
                  </div>
                  
                  <div className="grid grid-cols-2 gap-2">
                     <div className="flex flex-col">
                        <span className="text-[10px] uppercase text-slate-400 font-bold tracking-widest mb-0.5">Supplier</span>
                        <span className="text-xs font-bold text-slate-900 bg-slate-50 px-1.5 py-0.5 rounded border border-slate-100 w-fit truncate max-w-[150px]">{po.vendor?.name || po.vendorName || 'Unknown Supplier'}</span>
                     </div>
                     <div className="flex flex-col text-right">
                        <span className="text-[10px] uppercase text-slate-400 font-bold tracking-widest mb-0.5">Total Amount</span>
                        <span className="text-sm font-mono text-slate-900 font-black leading-none font-bold">₹{(po.totalAmount || 0).toLocaleString()}</span>
                     </div>
                  </div>

                  <div className="flex items-center justify-between text-xs bg-slate-50/80 px-2.5 py-1.5 rounded-lg border border-slate-100">
                     <span className="text-[10px] uppercase text-slate-500 font-bold tracking-wider">Payment:</span>
                     <div className="flex items-center gap-2">
                       <span className="text-[10px] uppercase font-bold text-slate-400">{po.paymentMode || 'Credit'}</span>
                       <Badge variant="outline" className={cn(
                        "rounded-full font-bold text-[10px] uppercase px-2 py-0.5",
                        po.paymentStatus === 'Paid' ? "bg-emerald-50 text-emerald-700 border-emerald-200" :
                        po.paymentStatus === 'Overdue' ? "bg-rose-50 text-rose-700 border-rose-200" :
                        po.paymentStatus === 'Partially Paid' ? "bg-amber-50 text-amber-700 border-amber-200" :
                        po.paymentStatus === 'Pending Advance' ? "bg-indigo-50 text-indigo-700 border-indigo-200" :
                        "bg-slate-50 text-slate-600 border-slate-200"
                      )}>
                        {po.paymentStatus || 'Pending'}
                      </Badge>
                     </div>
                  </div>

                  <div className="flex items-center justify-between text-xs bg-slate-50/80 px-2.5 py-1.5 rounded-lg border border-slate-100">
                     <span className="text-[10px] uppercase text-slate-500 font-bold tracking-wider">Approved By:</span>
                     <span className="text-xs font-semibold text-slate-800">
                       {getApprovedByDisplay(po)}
                     </span>
                  </div>
                  
                  <div className="flex justify-between items-center text-xs mt-1 border-t border-slate-100 pt-2">
                     <div className="flex items-center gap-1.5 text-slate-500 font-mono text-[11px]">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        {formatDateIndian(new Date(po.poDate || po.createdAt))}
                     </div>
                     <div className="flex flex-col items-end">
                       <span className="text-slate-500 font-medium">{po.items.length} {po.items.length === 1 ? 'product' : 'products'}</span>
                     </div>
                  </div>
               </div>
            ))}
          </div>
        </div>
        <div className="p-4 sm:p-6 border-t border-slate-100 flex items-center justify-between flex-wrap gap-4 bg-slate-50/50">
          <div className="flex items-center gap-4 flex-wrap">
            <p className="text-xs font-bold text-slate-500 uppercase tracking-widest leading-none">
              {filteredPos.length > 0 ? (
                <>Showing {Math.min((currentPage - 1) * itemsPerPage + 1, filteredPos.length)}–{Math.min(currentPage * itemsPerPage, filteredPos.length)} of {filteredPos.length} PO(s)</>
              ) : (
                <>0 PO(s)</>
              )}
            </p>
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500 font-medium">Rows:</span>
              <Select value={String(itemsPerPage)} onValueChange={(val) => { setItemsPerPage(Number(val)); setCurrentPage(1); }}>
                <SelectTrigger className="h-8 w-20 bg-white text-xs border-slate-200">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="10">10</SelectItem>
                  <SelectItem value="25">25</SelectItem>
                  <SelectItem value="50">50</SelectItem>
                  <SelectItem value="100">100</SelectItem>
                  <SelectItem value="9999">All</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-9 rounded-xl px-3 text-xs font-bold border-slate-200 bg-white hover:bg-slate-50"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
              >
                Previous
              </Button>
              
              <div className="flex items-center gap-1">
                {getPageNumbers().map((page, index) => {
                  if (typeof page === 'string') {
                    return <span key={`ellipse-${index}`} className="text-slate-400 px-1 text-xs">...</span>;
                  }
                  return (
                    <Button
                      key={page}
                      variant={currentPage === page ? 'default' : 'outline'}
                      size="sm"
                      className={`h-9 w-9 p-0 rounded-xl text-xs font-bold transition-all ${
                        currentPage === page ? "bg-primary shadow-sm text-white" : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                      }`}
                      onClick={() => setCurrentPage(page)}
                    >
                      {page}
                    </Button>
                  );
                })}
              </div>

              <Button
                variant="outline"
                size="sm"
                className="h-9 rounded-xl px-3 text-xs font-bold border-slate-200 bg-white hover:bg-slate-50"
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
              >
                Next
              </Button>
            </div>
          )}
        </div>
      </div>

      <Dialog open={isDetailOpen} onOpenChange={setIsDetailOpen}>
        <DialogContent className="sm:max-w-[780px] max-h-[90vh] overflow-y-auto rounded-2xl p-6">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between pr-8 border-b border-slate-100 pb-3">
              <span className="font-serif italic text-2xl text-slate-800">Purchase Order Detail</span>
              <Badge variant="outline" className="uppercase font-mono font-bold tracking-wider px-2.5 py-0.5">{activePo?.status}</Badge>
            </DialogTitle>
          </DialogHeader>
          
          {activePo && (
            <div className="space-y-6 py-2">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm bg-slate-50/50 p-4 rounded-xl border border-slate-100">
                <div className="space-y-1 bg-white p-3.5 rounded-lg border border-slate-100 shadow-xs">
                  <p className="text-[10px] uppercase font-bold tracking-wide text-slate-400">Vendor Information</p>
                  <p className="font-bold text-slate-800">{resolveVendorOrSupplier(activePo.vendorId, allVendors, suppliers, activePo.vendorName)?.name || activePo.vendorName || 'Unknown Supplier'}</p>
                  <p className="text-slate-500 text-xs font-medium">{resolveVendorOrSupplier(activePo.vendorId, allVendors, suppliers, activePo.vendorName)?.phone}</p>
                  <p className="text-slate-400 text-xs font-mono">{resolveVendorOrSupplier(activePo.vendorId, allVendors, suppliers, activePo.vendorName)?.gstNumber ? `GSTIN: ${resolveVendorOrSupplier(activePo.vendorId, allVendors, suppliers, activePo.vendorName)?.gstNumber}` : ''}</p>
                </div>
                <div className="space-y-1 bg-white p-3.5 rounded-lg border border-slate-100 shadow-xs">
                  <p className="text-[10px] uppercase font-bold tracking-wide text-slate-400">Order Particulars</p>
                  <p className="font-black text-slate-800">{activePo.poNumber || `PO #${activePo.id.slice(-6).toUpperCase()}`}</p>
                  {activePo.linkedMrNumber && <p className="text-[10px] text-orange-600 font-mono tracking-wider font-semibold">MR Ref: {activePo.linkedMrNumber}</p>}
                  <p className="text-slate-700 text-xs mt-1 font-medium">PO Date: {formatDateIndian(new Date(activePo.poDate || activePo.createdAt))}</p>
                  <p className="text-slate-400 text-[10px]">Created: {new Date(activePo.createdAt).toLocaleString()}</p>
                  <Button size="sm" variant="outline" onClick={() => exportPoPDF(activePo)} className="h-7 text-xs font-bold gap-1 mt-2 bg-slate-50 border-slate-200 hover:bg-slate-100">
                    <Download className="w-3.5 h-3.5 text-orange-600" /> PDF Document
                  </Button>
                </div>
                <div className="space-y-2 bg-white p-3.5 rounded-lg border border-slate-100 shadow-xs">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] uppercase font-bold tracking-wide text-slate-400">Approval Accountability</p>
                    {['APPROVED', 'SHIPPED', 'PARTIAL_RECEIVED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'FULLY_RECEIVED', 'CLOSED'].includes(activePo.status) && (
                      <CheckCircle className="w-4 h-4 text-emerald-600" />
                    )}
                  </div>

                  {['APPROVED', 'SHIPPED', 'PARTIAL_RECEIVED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'FULLY_RECEIVED', 'CLOSED'].includes(activePo.status) ? (
                    <div className="space-y-1.5 pt-0.5">
                      <div>
                        <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">PO APPROVED BY</span>
                        <span className="text-sm font-bold text-slate-900 block">
                          {activePo.approvedByName || (activePo.priceVerification?.approvedByName ? activePo.priceVerification.approvedByName : 'Approval history unavailable')}
                        </span>
                      </div>
                      <div className="border-t border-slate-100 pt-1.5">
                        <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">APPROVED ON</span>
                        <span className="text-xs font-mono font-medium text-slate-700 block">
                          {activePo.approvedAt 
                            ? formatDisplayDateTime(activePo.approvedAt) 
                            : (activePo.priceVerification?.approvalTime 
                                ? formatDisplayDateTime(activePo.priceVerification.approvalTime) 
                                : (activePo.approvedByName ? formatDisplayDateTime(activePo.createdAt) : 'Approval history unavailable'))}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1.5 pt-1">
                      <div>
                        <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">APPROVAL STATUS</span>
                        <span className="inline-flex items-center gap-1.5 mt-1 px-2 py-0.5 rounded-md text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
                          <Clock className="w-3.5 h-3.5 text-amber-600" />
                          {activePo.status === 'PRICE_VERIFICATION_REQUIRED' 
                            ? 'Price Verification Req.' 
                            : (activePo.status === 'REJECTED' 
                                ? 'PO Rejected' 
                                : (activePo.status === 'CANCELLED' ? 'PO Cancelled' : 'Pending Authorization'))}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 italic mt-0.5">
                        {activePo.status === 'PRICE_VERIFICATION_REQUIRED'
                          ? 'Requires manager price variance override.'
                          : 'Order is not authorized until signed off.'}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Approval Audit Timeline */}
              <div className="p-4 rounded-xl border border-slate-200/80 bg-white space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-indigo-600" />
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-700">Approval Audit & History</span>
                  </div>
                  <span className="text-[11px] text-slate-400 font-mono">
                    {activePo.approvalHistory?.length || (activePo.approvedByName ? 1 : 0)} record(s)
                  </span>
                </div>

                {activePo.approvalHistory && activePo.approvalHistory.length > 0 ? (
                  <div className="space-y-2.5">
                    {activePo.approvalHistory.map((event, idx) => (
                      <div key={idx} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-100 text-xs">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900">{event.stage || 'Purchase Order Approval'}</span>
                            <Badge 
                              variant="outline" 
                              className={`text-[10px] px-1.5 py-0 font-bold ${
                                event.action.toLowerCase().includes('approved') || event.action.toLowerCase().includes('override')
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-rose-50 text-rose-700 border-rose-200'
                              }`}
                            >
                              {event.action}
                            </Badge>
                          </div>
                          <div className="text-slate-600">
                            <span className="font-semibold text-slate-800">Approved By:</span> {event.approverName}
                          </div>
                          {event.remarks && (
                            <div className="text-slate-500 italic text-[11px]">
                              <span className="font-semibold not-italic text-slate-600">Remarks:</span> &ldquo;{event.remarks}&rdquo;
                            </div>
                          )}
                        </div>
                        <div className="text-right text-[11px] font-mono text-slate-500 whitespace-nowrap">
                          {formatDisplayDateTime(event.date)}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : activePo.approvedByName ? (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-100 text-xs">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">Purchase Order Approval</span>
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-bold bg-emerald-50 text-emerald-700 border-emerald-200">
                          Approved
                        </Badge>
                      </div>
                      <div className="text-slate-600">
                        <span className="font-semibold text-slate-800">Approved By:</span> {activePo.approvedByName}
                      </div>
                    </div>
                    <div className="text-right text-[11px] font-mono text-slate-500 whitespace-nowrap">
                      {activePo.approvedAt ? formatDisplayDateTime(activePo.approvedAt) : formatDisplayDateTime(activePo.createdAt)}
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-3 text-xs text-slate-400 italic">
                    {['APPROVED', 'SHIPPED', 'PARTIAL_RECEIVED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'FULLY_RECEIVED', 'CLOSED'].includes(activePo.status)
                      ? 'Approval history unavailable'
                      : 'No approval actions have been recorded yet. The PO is currently awaiting authorization.'}
                  </div>
                )}
              </div>
              
              {/* Payment Status & Details */}
              <div className="p-4 rounded-xl border border-slate-200/80 bg-white space-y-3 mt-4 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-700">Payment Details</span>
                    <Badge variant="outline" className={cn(
                        "rounded-full font-bold text-[10px] uppercase px-2.5 py-0.5",
                        activePo.paymentStatus === 'Paid' ? "bg-emerald-50 text-emerald-700 border-emerald-200" :
                        activePo.paymentStatus === 'Overdue' ? "bg-rose-50 text-rose-700 border-rose-200" :
                        activePo.paymentStatus === 'Partially Paid' ? "bg-amber-50 text-amber-700 border-amber-200" :
                        activePo.paymentStatus === 'Pending Advance' ? "bg-indigo-50 text-indigo-700 border-indigo-200" :
                        "bg-slate-50 text-slate-600 border-slate-200"
                      )}>
                        {activePo.paymentStatus || 'Pending'}
                      </Badge>
                  </div>
                  
                  {isAuthorizedForPayment && (
                    (activePo.outstandingAmount ?? activePo.totalAmount ?? 0) > 0 && activePo.paymentStatus !== 'Paid' ? (
                      <Button 
                        size="sm" 
                        onClick={() => setIsPaymentModalOpen(true)} 
                        className="h-8 text-xs font-bold px-3.5 bg-orange-600 hover:bg-orange-700 text-white shadow-xs flex items-center gap-1.5 rounded-lg transition-all"
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        Record Payment
                      </Button>
                    ) : (
                      <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-md border border-emerald-200 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        Paid in Full
                      </span>
                    )
                  )}
                </div>
                
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm mt-2">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[10px] uppercase font-bold text-slate-400">Payment Mode</span>
                    <span className="font-semibold text-slate-800">{activePo.paymentMode || 'Credit'}</span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[10px] uppercase font-bold text-slate-400">PO Total</span>
                    <span className="font-mono font-bold text-slate-800">₹{(activePo.totalAmount || 0).toLocaleString()}</span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[10px] uppercase font-bold text-slate-400">Amount Paid</span>
                    <span className="font-mono font-bold text-emerald-600">₹{(activePo.amountPaid || 0).toLocaleString()}</span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[10px] uppercase font-bold text-slate-400">Outstanding</span>
                    <span className="font-mono font-bold text-rose-600">₹{(activePo.outstandingAmount ?? activePo.totalAmount ?? 0).toLocaleString()}</span>
                  </div>
                  {activePo.paymentMode === 'Credit' && activePo.paymentDueDate && (
                    <div className="flex flex-col gap-0.5 col-span-2">
                      <span className="text-[10px] uppercase font-bold text-slate-400">Payment Due Date</span>
                      <span className="font-mono font-medium text-slate-800">{formatDateIndian(new Date(activePo.paymentDueDate))}</span>
                    </div>
                  )}
                </div>

                {/* Payment History Section */}
                {((activePo.payments && activePo.payments.length > 0) || (activePo.paymentHistory && activePo.paymentHistory.length > 0)) && (
                  <div className="mt-4 pt-3 border-t border-slate-100 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                        Payment History ({(activePo.payments || activePo.paymentHistory || []).length})
                      </span>
                    </div>
                    <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                      {(activePo.payments || activePo.paymentHistory || []).map((payment, idx) => (
                        <div key={payment.id || idx} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-100 text-xs">
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-slate-900 text-sm">₹{payment.amount.toLocaleString()}</span>
                              <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-bold bg-white text-slate-700 border-slate-200">
                                {payment.paymentMethod}
                              </Badge>
                              {payment.isReversed && (
                                <Badge variant="outline" className="text-[9px] px-1 py-0 font-bold bg-rose-50 text-rose-600 border-rose-200">
                                  Reversed
                                </Badge>
                              )}
                            </div>
                            <div className="text-slate-600 text-[11px] flex flex-wrap items-center gap-x-3 gap-y-0.5">
                              {payment.referenceNumber && (
                                <span><span className="font-semibold text-slate-700">Ref / Txn:</span> <span className="font-mono">{payment.referenceNumber}</span></span>
                              )}
                              {payment.recordedByName && (
                                <span><span className="font-semibold text-slate-700">Recorded By:</span> {payment.recordedByName}</span>
                              )}
                            </div>
                            {payment.remarks && (
                              <div className="text-slate-500 italic text-[11px] mt-0.5">
                                &ldquo;{payment.remarks}&rdquo;
                              </div>
                            )}
                          </div>
                          <div className="text-right text-[11px] font-mono text-slate-500 whitespace-nowrap">
                            {payment.paymentDate ? formatDisplayDateTime(payment.paymentDate) : formatDisplayDateTime(payment.recordedAt)}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="border border-slate-150/80 rounded-xl overflow-hidden">
                <Table compact>
                  <TableHeader className="bg-slate-50 text-[10px] uppercase font-bold text-slate-700 font-mono italic">
                    <TableRow>
                      <TableHead>Material</TableHead>
                      <TableHead>Brand</TableHead>
                      <TableHead className="text-right">Qty</TableHead>
                      <TableHead className="text-right">Unit Rate</TableHead>
                      <TableHead className="text-right font-black">Line Subtotal</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="bg-white">
                    {activePo.items.map((item, idx) => {
                      const product = products.find(p => p.id === item.productId);
                      const identity = resolveProductIdentity(item.productId, products, item);
                      const lTotal = item.quantityOrdered * item.unitPrice;
                      const itemTotal = lTotal + (item.freightCharge || 0) + (item.otherCharges || 0) - (item.discountAmount || 0);
                      
                      return (
                        <TableRow key={idx} className="text-xs border-slate-100">
                          <TableCell className="font-semibold text-slate-800">
                            <div>
                              {identity.productName}
                              {product?.size && <span className="text-slate-500 ml-1 font-normal">({product.size})</span>}
                            </div>
                            
                          </TableCell>
                          <TableCell className="text-slate-600">
                            {item.brand || '—'}
                          </TableCell>
                          <TableCell className="text-right font-medium text-slate-600">
                            {item.quantityOrdered} {identity.uom}
                          </TableCell>
                          <TableCell className="text-right whitespace-nowrap">
                             <span className="font-bold">₹{(item.unitPrice ?? 0).toLocaleString()}</span>
                             
                          </TableCell>
                          <TableCell className="text-right font-black font-mono text-slate-900 bg-slate-50/30">
                            ₹{(itemTotal ?? 0).toLocaleString()}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              <div className="flex justify-end bg-slate-50/20 p-4 border border-slate-100 rounded-xl">
                 <div className="w-72 space-y-2.5 text-xs text-slate-600 font-semibold direct-payables">
                    <div className="flex justify-between">
                       <span>Material Subtotal:</span>
                       <span className="font-mono text-slate-900">₹{(activePo.subtotal ?? activePo.items.reduce((sum,i)=>sum+((Number(i.quantityOrdered)||0)*(Number(i.unitPrice)||0)),0)).toLocaleString()}</span>
                    </div>
                    {(activePo.discountAmount > 0) && (
                      <div className="flex justify-between text-rose-600">
                         <span>Discounts & Rebates:</span>
                         <span className="font-mono font-bold">-₹{(activePo.discountAmount ?? 0).toLocaleString()}</span>
                      </div>
                    )}
                    {(activePo.freightAmount > 0) && (
                      <div className="flex justify-between">
                         <span>Freight & Delivery:</span>
                         <span className="font-mono font-bold">+₹{(activePo.freightAmount ?? 0).toLocaleString()}</span>
                      </div>
                    )}
                    {(activePo.otherCharges > 0) && (
                      <div className="flex justify-between">
                         <span>Other Raw Charges:</span>
                         <span className="font-mono font-bold">+₹{(activePo.otherCharges ?? 0).toLocaleString()}</span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-slate-200 pt-2 text-slate-800">
                       <span>Base PO Amount:</span>
                       <span className="font-mono font-black">₹{(activePo.basePoAmount ?? ((activePo.subtotal ?? 0) - (activePo.discountAmount ?? 0) + (activePo.freightAmount ?? 0) + (activePo.otherCharges ?? 0))).toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between">
                       <span>Taxes (GST/Cess) {activePo.gstApplicable ? `(${activePo.gstPercent || 0}%)` : ''}:</span>
                       <span className="font-mono text-slate-900">₹{(activePo.gstApplicable ? (activePo.gstAmount || 0) : 0).toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between text-base font-black border-t border-slate-200 pt-2.5 text-slate-900">
                       <span>Total Payable Value:</span>
                       <span className="font-mono text-orange-600 bg-orange-50 px-2 py-0.5 rounded border border-orange-100">₹{(activePo.totalAmount || 0).toLocaleString()}</span>
                    </div>
                 </div>
              </div>

              {/* Attached Vendor Invoice Document & Amount Verification */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5 shadow-2xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-lg bg-orange-100 text-orange-600 flex items-center justify-center font-bold">
                      <FileText className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="text-sm font-bold text-slate-900">Vendor Invoice Document</h4>
                        {activePo.invoiceAttachment ? (
                          <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] font-bold">
                            Attached
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="bg-slate-100 text-slate-500 border-slate-200 text-[10px] font-bold">
                            No Invoice
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-slate-500">
                        Compare billed document items side-by-side with PO grand total (₹{(activePo.totalAmount || 0).toLocaleString()}).
                      </p>
                    </div>
                  </div>

                  {activePo.invoiceAttachment && (
                    <Button
                      size="sm"
                      onClick={() => {
                        setVerificationModalPo(activePo);
                        setVerificationModalInvoice(activePo.invoiceAttachment || null);
                        setVerificationDraftPo(null);
                        setIsVerificationModalOpen(true);
                      }}
                      className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold h-8 text-xs gap-1.5 shadow-xs"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Open Invoice & Match Amount</span>
                    </Button>
                  )}
                </div>

                {activePo.invoiceAttachment ? (
                  <div className="bg-white rounded-lg p-3 border border-slate-200 space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center text-slate-600">
                          {activePo.invoiceAttachment.fileType === 'pdf' ? (
                            <FileText className="w-4 h-4 text-red-500" />
                          ) : (
                            <ImageIcon className="w-4 h-4 text-blue-500" />
                          )}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-800">{activePo.invoiceAttachment.fileName}</span>
                            <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold">
                              {activePo.invoiceAttachment.fileType.toUpperCase()}
                            </span>
                            <span className="text-[10px] text-slate-400 font-mono">
                              {(activePo.invoiceAttachment.fileSize / 1024).toFixed(1)} KB
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                            {activePo.invoiceAttachment.invoiceNumber && (
                              <span><strong className="text-slate-700">Inv #:</strong> {activePo.invoiceAttachment.invoiceNumber}</span>
                            )}
                            {activePo.invoiceAttachment.invoiceAmount != null && (
                              <span><strong className="text-slate-700">Billed:</strong> ₹{activePo.invoiceAttachment.invoiceAmount.toLocaleString()}</span>
                            )}
                            {activePo.invoiceAttachment.uploadedAt && (
                              <span>• Uploaded: {formatDateIndian(new Date(activePo.invoiceAttachment.uploadedAt))}</span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Discrepancy / Match feedback pill */}
                      {activePo.invoiceAttachment.invoiceAmount != null && (
                        <div className="flex items-center gap-2">
                          {Math.abs(Number(activePo.invoiceAttachment.invoiceAmount) - (activePo.totalAmount || 0)) < 0.01 ? (
                            <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-200 text-xs font-bold px-2 py-0.5">
                              <CheckCircle2 className="w-3.5 h-3.5 mr-1 text-emerald-600" /> Exact Match
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-200 text-xs font-bold px-2 py-0.5">
                              <AlertCircle className="w-3.5 h-3.5 mr-1 text-amber-600" />
                              Diff: ₹{Math.abs(Number(activePo.invoiceAttachment.invoiceAmount) - (activePo.totalAmount || 0)).toLocaleString()}
                            </Badge>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Manager / Admin Replace or Remove action */}
                    {isManagerOrAdmin && (
                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                        <span className="text-slate-400 text-[11px]">Manager actions:</span>
                        <div className="flex items-center gap-2">
                          <label className="text-blue-600 hover:text-blue-700 font-semibold cursor-pointer inline-flex items-center gap-1">
                            <Upload className="w-3 h-3" />
                            <span>Replace Invoice</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp,application/pdf"
                              className="hidden"
                              onChange={async (e) => {
                                if (!e.target.files?.[0]) return;
                                const file = e.target.files[0];
                                try {
                                  const processed = await processUploadedFile(file);
                                  const updatedAttachment: POInvoiceAttachment = {
                                    fileData: processed.dataUrl,
                                    fileName: processed.name,
                                    fileType: processed.type.includes('pdf') ? 'pdf' : 'image',
                                    fileSize: processed.size,
                                    uploadedAt: new Date().toISOString(),
                                    uploadedBy: profile?.uid,
                                    uploadedByName: profile?.name || profile?.email || 'Manager',
                                    invoiceNumber: activePo.invoiceAttachment?.invoiceNumber,
                                    invoiceAmount: activePo.invoiceAttachment?.invoiceAmount
                                  };
                                  await POService.update(activePo.id, {
                                    invoiceAttachment: updatedAttachment as any
                                  });
                                  setSelectedPo(prev => prev ? { ...prev, invoiceAttachment: updatedAttachment } : null);
                                  toast.success(`Invoice replaced with "${processed.name}"`);
                                } catch (err: any) {
                                  toast.error(err?.message || 'Failed to replace invoice');
                                } finally {
                                  e.target.value = '';
                                }
                              }}
                            />
                          </label>
                          <span className="text-slate-300">•</span>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await POService.update(activePo.id, {
                                  invoiceAttachment: null as any
                                });
                                setSelectedPo(prev => prev ? { ...prev, invoiceAttachment: undefined } : null);
                                toast.info('Invoice removed from PO.');
                              } catch (err: any) {
                                toast.error('Failed to remove invoice');
                              }
                            }}
                            className="text-red-500 hover:text-red-700 font-semibold inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Remove</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="bg-white rounded-lg p-3.5 border border-dashed border-slate-200 text-center">
                    <p className="text-xs text-slate-500 mb-2">
                      No invoice has been attached to this Purchase Order yet.
                    </p>
                    {isManagerOrAdmin ? (
                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-orange-50 text-orange-700 border border-orange-200 hover:bg-orange-100 cursor-pointer transition-colors">
                        <Upload className="w-3.5 h-3.5 text-orange-600" />
                        <span>Upload Invoice Document (PDF or Image)</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,application/pdf"
                          className="hidden"
                          onChange={async (e) => {
                            if (!e.target.files?.[0]) return;
                            const file = e.target.files[0];
                            try {
                              const processed = await processUploadedFile(file);
                              const newAttachment: POInvoiceAttachment = {
                                fileData: processed.dataUrl,
                                fileName: processed.name,
                                fileType: processed.type.includes('pdf') ? 'pdf' : 'image',
                                fileSize: processed.size,
                                uploadedAt: new Date().toISOString(),
                                uploadedBy: profile?.uid,
                                uploadedByName: profile?.name || profile?.email || 'Manager'
                              };
                              await POService.update(activePo.id, {
                                invoiceAttachment: newAttachment as any
                              });
                              setSelectedPo(prev => prev ? { ...prev, invoiceAttachment: newAttachment } : null);
                              toast.success(`Invoice "${processed.name}" attached successfully!`);
                            } catch (err: any) {
                              toast.error(err?.message || 'Failed to attach invoice');
                            } finally {
                              e.target.value = '';
                            }
                          }}
                        />
                      </label>
                    ) : (
                      <span className="text-[11px] text-slate-400 italic">
                        Managers and Administrators can upload the vendor invoice for amount clarification.
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="pt-6 border-t border-slate-100">
                <p className="text-[10px] uppercase font-bold tracking-wider text-slate-400 mb-3.5">PROCURMENT WORKFLOW CONTROLS</p>
                
                {activePo.status === 'PRICE_VERIFICATION_REQUIRED' && activePo.priceVerification && (
                  <div className="mb-4 p-4 border border-red-200 bg-red-50 rounded-xl space-y-4 shadow-sm animate-in zoom-in-95">
                    <div className="flex items-center gap-2 text-red-800 font-bold text-sm">
                       <AlertCircle className="w-5 h-5 text-rose-500 animate-bounce" />
                       High Price Variance Flagged
                    </div>
                    <p className="text-xs text-red-700 font-medium">This Purchase Order contains materials priced &gt;15% above their last purchase rate. Manager validation is required.</p>
                    <div className="space-y-2">
                       {activePo.priceVerification.flaggedItems?.map((fi, i) => (
                         <div key={i} className="text-xs bg-white p-3 rounded-lg border border-red-100 flex justify-between items-center shadow-xs">
                           <div>
                             <span className="font-bold text-slate-800 text-xs">{fi.productName}</span><br />
                             <span className="text-[10px] text-slate-400">Prev Rate: ₹{(fi.previousPrice ?? 0).toLocaleString()}  |  PO Rate: ₹{(fi.currentPrice ?? 0).toLocaleString()}</span>
                           </div>
                           <div className="text-rose-600 font-black text-xs">
                             +15% Deviation (+₹{((fi.currentPrice || 0) - (fi.previousPrice || 0)).toLocaleString()} | {fi.percentageIncrease.toFixed(1)}%)
                           </div>
                         </div>
                       ))}
                    </div>
                    
                    {['ADMIN', 'PROJECT_MANAGER'].includes(profile?.role || '') ? (
                      <div className="space-y-2 pt-2 border-t border-red-200">
                        <Label className="text-xs font-bold text-red-800">Procurement Officer Justification (Required)</Label>
                        <Textarea 
                          placeholder="Provide structural rationale for purchasing above market price bounds..."
                          className="bg-white border-red-250 text-sm focus:ring-rose-500"
                          id="verificationReason"
                        />
                        <div className="flex gap-2 pt-2">
                          <Button 
                             className="flex-1 bg-rose-600 hover:bg-rose-700 font-bold"
                             onClick={() => {
                               const reason = (document.getElementById('verificationReason') as HTMLTextAreaElement).value;
                               if (!reason.trim()) {
                                 toast.error('Justification rationale is mandatory for price override');
                                 return;
                               }
                               const approverUserId = profile?.uid || user?.uid || '';
                               const approverName = profile?.name || user?.displayName || profile?.email || 'Authorized Approver';
                               
                               const approverInfo = {
                                 userId: approverUserId,
                                 userName: approverName,
                                 remarks: reason,
                                 stage: 'Price Verification Approval',
                                 action: 'Price Override & Approved'
                               };
                               const verificationUpdates = {
                                 priceVerification: {
                                   ...activePo.priceVerification,
                                   reason: reason,
                                   approvedBy: approverUserId,
                                   approvedByName: approverName,
                                   approvalTime: new Date().toISOString()
                                 }
                               };
                               POService.updateStatus(activePo, 'APPROVED', verificationUpdates, approverInfo).then(() => {
                                  toast.success('Price override accepted and PO approved');
                                  
                                  // Record to central log audits
                                  addDoc(collection(db, 'auditLogs'), {
                                      shopId: activePo.shopId || profile?.shopId || '',
                                      action: 'PRICE_VERIFICATION_APPROVED',
                                      poId: activePo.id,
                                      poNumber: activePo.poNumber,
                                      userId: approverUserId,
                                      userEmail: profile?.email || user?.email,
                                      userName: approverName,
                                      reason: reason,
                                      timestamp: serverTimestamp(),
                                      flaggedItems: activePo.priceVerification?.flaggedItems,
                                      highestPercentageIncrease: activePo.priceVerification?.highestPercentageIncrease
                                  });
                                  
                                  setIsDetailOpen(false);
                               }).catch((err: any) => {
                                  toast.error(err?.message || 'Failed to approve PO');
                               });
                             }}
                          >
                             Approve Override & Issue PO
                          </Button>
                          <Button 
                             className="flex-1 bg-white text-rose-600 hover:bg-rose-100 border border-rose-200"
                             onClick={() => handleUpdateStatus('REJECTED')}
                          >
                             Reject high variance PO
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="text-[11px] text-red-600 italic bg-red-100/50 p-2.5 rounded-lg border border-red-200">
                        Only administrators or project managers can override material cost limits.
                      </div>
                    )}
                  </div>
                )}

                <div className="flex gap-2 flex-wrap sm:flex-nowrap">
                  {(activePo.status === 'DRAFT' || activePo.status === 'PENDING') && (
                    <>
                      <Button 
                        className="flex-1 bg-indigo-600 hover:bg-indigo-700 h-10 text-xs font-bold"
                        onClick={handleOpenEdit}
                      >
                        Edit Purchase Order
                      </Button>
                      <Button 
                        className="flex-1 bg-green-600 hover:bg-green-700 h-10 text-xs font-bold"
                        onClick={() => handleUpdateStatus('APPROVED')}
                      >
                        Approve Order
                      </Button>
                      <Button 
                        variant="outline" 
                        className="flex-1 text-red-600 hover:bg-red-50 border-red-100 h-10 text-xs font-bold"
                        onClick={() => handleUpdateStatus('REJECTED')}
                      >
                        Reject PO
                      </Button>
                    </>
                  )}
                  {activePo.status === 'APPROVED' && (
                    <Button 
                      className="flex-1 bg-blue-600 hover:bg-blue-700 h-10 text-xs font-bold"
                      onClick={() => handleUpdateStatus('SHIPPED')}
                    >
                      Dispatch & Mark Shipped
                    </Button>
                  )}
                  {['APPROVED', 'SENT', 'PARTIAL_RECEIVED', 'PARTIALLY_RECEIVED', 'SHIPPED'].includes(activePo.status) && (
                    <Button 
                      className="flex-1 bg-teal-600 hover:bg-teal-700 h-10 text-xs font-bold"
                      onClick={() => {
                        setReceiveIdempotencyKey(`GRN-${activePo.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
                        setIsReceiveOpen(true);
                      }}
                    >
                      Receive Goods (Stock-In)
                    </Button>
                  )}
                  {(activePo.status === 'RECEIVED' || activePo.status === 'FULLY_RECEIVED' || activePo.status === 'PARTIAL_RECEIVED' || activePo.status === 'PARTIALLY_RECEIVED') && (
                    <Button 
                      className="flex-1 bg-slate-900 hover:bg-slate-800 h-10 text-xs font-bold"
                      onClick={() => handleUpdateStatus('CLOSED')}
                    >
                      Close Procurement Order
                    </Button>
                  )}
                  <Button variant="ghost" className="flex-1 h-10 text-xs font-bold" onClick={() => setIsDetailOpen(false)}>Close Window</Button>
                </div>

                {/* ADMIN ONLY DELETION */}
                {profile?.role === UserRole.ADMIN && (
                  <div className="mt-6 pt-6 border-t border-red-100 flex justify-center">
                    <Button 
                      variant="ghost" 
                      className="text-red-600 hover:bg-red-50 hover:text-red-700 font-bold text-xs gap-2 py-6 px-8 border border-dashed border-red-200 rounded-xl w-full flex-col h-auto"
                      onClick={() => setIsDeleteDialogOpen(true)}
                    >
                      <Trash2 className="w-5 h-5" />
                      <div>
                        <p className="text-sm">Delete Purchase Order</p>
                        <p className="text-[10px] font-medium opacity-70 mt-0.5">Admin-only sensitive action • Audit trail will be recorded</p>
                      </div>
                    </Button>
                  </div>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* DELETE PO CONFIRMATION DIALOG */}
      <Dialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <DialogContent className="sm:max-w-[500px] rounded-2xl p-6">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-600 font-serif italic text-xl">
              <AlertCircle className="w-6 h-6" />
              Confirm PO Deletion
            </DialogTitle>
          </DialogHeader>
          
          <div className="space-y-6 py-4">
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 space-y-3">
              <div className="grid grid-cols-2 gap-4 text-xs">
                <div>
                  <p className="text-[10px] uppercase font-bold text-slate-400">PO Number</p>
                  <p className="font-mono font-bold text-slate-800">{activePo?.poNumber || activePo?.id}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase font-bold text-slate-400">Current Status</p>
                  <Badge variant="outline" className="mt-1 font-bold bg-white text-[10px] px-1.5 py-0">{activePo?.status}</Badge>
                </div>
                <div className="col-span-2">
                  <p className="text-[10px] uppercase font-bold text-slate-400">Vendor</p>
                  <p className="font-bold text-slate-800">{resolveVendorOrSupplier(activePo?.vendorId, allVendors, suppliers, activePo?.vendorName)?.name || activePo?.vendorName}</p>
                </div>
                <div className="col-span-2">
                  <p className="text-[10px] uppercase font-bold text-slate-400">PO Total</p>
                  <p className="text-sm font-black text-slate-900">₹{(activePo?.totalAmount || 0).toLocaleString()}</p>
                </div>
              </div>
            </div>

            <div className="bg-amber-50 p-4 rounded-xl border border-amber-100 flex gap-3">
              <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
              <div className="text-xs text-amber-800 leading-relaxed">
                <p className="font-bold mb-1 uppercase tracking-tight">Security Warning</p>
                This action is sensitive. If dependencies (GRNs, Payments, Movements) exist, the PO will be <span className="font-bold underline">VOIDED</span>. If no dependencies exist, it will be <span className="font-bold underline">DELETED</span>.
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-bold uppercase text-slate-600 flex items-center justify-between">
                <span>Deletion Reason / Comment</span>
                <span className="text-[10px] text-rose-500 font-bold">MANDATORY</span>
              </Label>
              <Textarea 
                placeholder="Example: Duplicate PO created, Incorrect vendor selected, Wrong quantity entered..."
                className="min-h-[100px] border-slate-200 text-sm focus:ring-rose-500"
                value={deletionReason}
                onChange={(e) => setDeletionReason(e.target.value)}
              />
            </div>

            <div className="flex gap-3 pt-2">
              <Button 
                variant="outline" 
                className="flex-1 h-12 font-bold text-slate-600"
                onClick={() => setIsDeleteDialogOpen(false)}
                disabled={isDeleting}
              >
                Cancel
              </Button>
              <Button 
                className="flex-1 h-12 bg-rose-600 hover:bg-rose-700 text-white font-bold gap-2"
                disabled={!deletionReason.trim() || isDeleting}
                onClick={handleDeletePO}
              >
                {isDeleting ? (
                  <div className="w-4 h-4 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                ) : <Trash2 className="w-4 h-4" />}
                Confirm Deletion
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* PDF Export Dialog */}
      <Dialog open={isExportDialogOpen} onOpenChange={setIsExportDialogOpen}>
        <DialogContent className="sm:max-w-[450px]">
          <DialogHeader>
            <DialogTitle className="font-serif italic text-xl">Export Purchase Orders</DialogTitle>
          </DialogHeader>
          <div className="space-y-6 py-4">
            <div className="space-y-3">
              <Label className="text-slate-700 font-semibold text-sm">PDF Density / Layout</Label>
              <Select value={exportLayout} onValueChange={(val) => setExportLayout(val as PdfLayout)}>
                <SelectTrigger className="h-12 bg-white">
                  <SelectValue placeholder="Select layout" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">
                    <div className="flex flex-col">
                      <span className="font-bold text-slate-800">Detailed (1 PO per page)</span>
                      <span className="text-xs text-slate-500">Full complete PO document.</span>
                    </div>
                  </SelectItem>
                  <SelectItem value="2">
                    <div className="flex flex-col">
                      <span className="font-bold text-slate-800">Compact (2 POs per page)</span>
                      <span className="text-xs text-slate-500">Medium-detail summary.</span>
                    </div>
                  </SelectItem>
                  <SelectItem value="4">
                    <div className="flex flex-col">
                      <span className="font-bold text-slate-800">Summary (4 POs per page)</span>
                      <span className="text-xs text-slate-500">Compact 2 × 2 PO cards.</span>
                    </div>
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            
            <div className="space-y-3">
              <Label className="text-slate-700 font-semibold text-sm">Sort Order</Label>
              <Select value={exportSort} onValueChange={(val) => setExportSort(val as any)}>
                <SelectTrigger className="h-12 bg-white">
                  <SelectValue placeholder="Select sort order" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="DATE">PO Date (Newest First)</SelectItem>
                  <SelectItem value="PO_NUMBER">PO Number</SelectItem>
                  <SelectItem value="VENDOR">Supplier Name</SelectItem>
                  <SelectItem value="STATUS">PO Status</SelectItem>
                </SelectContent>
              </Select>
            </div>
            
            <div className="space-y-3">
              <Label className="text-slate-700 font-semibold text-sm">Target POs</Label>
              <div className="p-4 border border-slate-200 rounded-lg bg-slate-50 text-sm text-slate-600">
                {selectedPoIds.length > 0 
                  ? `You have selected ${selectedPoIds.length} Purchase Order(s).` 
                  : `Exporting all ${filteredPos.length} Purchase Orders matching current filters.`}
              </div>
            </div>
            
            <Button 
              className="w-full h-12 bg-orange-600 hover:bg-orange-700 font-bold gap-2 text-md"
              onClick={() => {
                let posToExport = selectedPoIds.length > 0 
                  ? filteredPos.filter(p => selectedPoIds.includes(p.id)) 
                  : [...filteredPos];
                
                posToExport.sort((a, b) => {
                  if (exportSort === 'DATE') return (b.poDate ? new Date(b.poDate).getTime() : new Date(b.createdAt).getTime()) - (a.poDate ? new Date(a.poDate).getTime() : new Date(a.createdAt).getTime());
                  if (exportSort === 'PO_NUMBER') return (a.poNumber || a.id).localeCompare(b.poNumber || b.id);
                  if (exportSort === 'STATUS') return a.status.localeCompare(b.status);
                  if (exportSort === 'VENDOR') {
                    const vA = resolveVendorOrSupplier(a.vendorId, allVendors, suppliers, a.vendorName)?.name || '';
                    const vB = resolveVendorOrSupplier(b.vendorId, allVendors, suppliers, b.vendorName)?.name || '';
                    return vA.localeCompare(vB);
                  }
                  return 0;
                });
                
                generatePoPDF({
                  pos: posToExport,
                  projects,
                  vendors: allVendors,
                  products,
                  layout: exportLayout
                });
                
                toast.success(`Exported ${posToExport.length} POs to PDF.`);
                setIsExportDialogOpen(false);
                setSelectedPoIds([]);
              }}
            >
              <Download className="w-5 h-5" /> Generate PDF Export
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      
      {activePo && (
        <RecordPaymentModal 
          po={activePo}
          vendorName={resolveVendorOrSupplier(activePo.vendorId, allVendors, suppliers, activePo.vendorName)?.name || activePo.vendorName}
          open={isPaymentModalOpen}
          onOpenChange={setIsPaymentModalOpen}
          onSuccess={() => {
            setIsPaymentModalOpen(false);
            const refetched = pos.find(p => p.id === activePo.id);
            if (refetched) setSelectedPo(refetched); 
            toast.success('Payment recorded successfully!');
          }}
        />
      )}

      <POInvoiceVerificationModal
        isOpen={isVerificationModalOpen}
        onClose={() => {
          setIsVerificationModalOpen(false);
          setVerificationModalPo(null);
          setVerificationModalInvoice(null);
          setVerificationDraftPo(null);
        }}
        po={verificationModalPo}
        invoice={verificationModalInvoice}
        temporaryPoData={verificationDraftPo}
        projects={projects}
        vendors={allVendors}
        products={products}
      />

      {/* Receive Goods Dialog */}
      <Dialog open={isReceiveOpen} onOpenChange={setIsReceiveOpen}>
        <DialogContent className="max-w-2xl bg-white/95 backdrop-blur-2xl rounded-[2.5rem] p-8 shadow-2xl border-white/80 max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-2xl font-extrabold text-slate-900">
              Receive Goods against PO: {activePo?.poNumber}
            </DialogTitle>
            <p className="text-xs text-slate-500 font-semibold">Record delivered quantities, inspected rejected items, and update physical stock.</p>
          </DialogHeader>

          <div className="space-y-6 pt-4">
            <div className="space-y-3">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <TableHead className="font-bold text-slate-700 text-xs">Product</TableHead>
                    <TableHead className="font-bold text-slate-700 text-xs">Ordered</TableHead>
                    <TableHead className="font-bold text-slate-700 text-xs">Previously Received</TableHead>
                    <TableHead className="font-bold text-slate-700 text-xs">Outstanding</TableHead>
                    <TableHead className="font-bold text-slate-700 text-xs">Receive Now</TableHead>
                    <TableHead className="font-bold text-slate-700 text-xs">Damaged/Rejected</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {activePo?.items.map(item => {
                    const ordered = Number(item.quantityOrdered) || 0;
                    const prevRec = Number(item.quantityReceived) || 0;
                    const outstanding = Math.max(0, ordered - prevRec);
                    const identity = resolveProductIdentity(item.productId, products, item);

                    return (
                      <TableRow key={item.productId}>
                        <TableCell className="font-bold text-slate-900 text-xs">
                          <div>{identity.productName}</div>
                          {(identity.sku || identity.uom) && (
                            <div className="text-[10px] font-mono font-normal text-slate-400">
                              {[identity.sku, identity.uom].filter(Boolean).join(' • ')}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-slate-700">{ordered}</TableCell>
                        <TableCell className="font-mono text-xs text-slate-700">{prevRec}</TableCell>
                        <TableCell className="font-mono font-bold text-xs text-teal-700">{outstanding}</TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            min="0"
                            max={outstanding}
                            value={receiveQtys[item.productId] ?? ''}
                            onChange={e => setReceiveQtys({ ...receiveQtys, [item.productId]: parseFloat(e.target.value) || 0 })}
                            className="w-20 h-9 font-mono text-xs font-bold"
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            min="0"
                            value={rejectQtys[item.productId] ?? ''}
                            onChange={e => setRejectQtys({ ...rejectQtys, [item.productId]: parseFloat(e.target.value) || 0 })}
                            className="w-20 h-9 font-mono text-xs font-bold text-red-600"
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-slate-700">Receiving Notes / Delivery Challan Ref</Label>
              <Input
                placeholder="e.g. Delivered via transport vehicle, checked by store keeper"
                value={receivingNotes}
                onChange={e => setReceivingNotes(e.target.value)}
                className="h-11 bg-white border-slate-200 rounded-xl font-semibold"
              />
            </div>

            <div className="pt-4 flex items-center justify-end gap-3">
              <Button
                type="button"
                variant="outline"
                disabled={isReceivingGoods}
                onClick={() => setIsReceiveOpen(false)}
                className="rounded-xl h-11 font-bold"
              >
                Cancel
              </Button>
              <Button
                disabled={isReceivingGoods}
                onClick={handleReceiveGoodsSubmit}
                className="bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-xl h-11 px-6 shadow-md shadow-teal-600/20"
              >
                {isReceivingGoods ? 'Posting Stock-In...' : 'Confirm Goods Receipt & Stock-In'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
