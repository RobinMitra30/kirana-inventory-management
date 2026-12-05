import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/lib/auth-context';
import {
  StructuredSupplierCandidate,
  SupplierResearchTrace,
  Supplier,
  Product,
  SupplierProductMapping,
  SupplierMappingApprovalPayload,
  SupplierVerificationCategory
} from '@/types';
import {
  SupplierIntelligenceService,
  generateIdempotencyKey
} from '@/services/supplierIntelligenceService';
import {
  SupplierService,
  SupplierMappingService,
  ProductService
} from '@/services/store';
import { isAuthorizedMappingManager, isSupplierActive } from '@/services/reorderEngine';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Search,
  Sparkles,
  Globe,
  ExternalLink,
  ShieldCheck,
  AlertTriangle,
  Info,
  CheckCircle2,
  Clock,
  Truck,
  Phone,
  Mail,
  MapPin,
  Check,
  X,
  RefreshCw,
  Building2,
  FileText,
  Copy,
  ChevronDown,
  ChevronUp,
  FileCode,
  UserCheck,
  Lock,
  Layers,
  ArrowRight
} from 'lucide-react';
import { toast } from 'sonner';

interface SupplierIntelligenceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preselectedProduct?: Product | null;
  onMappingCreated?: (mappingId: string, supplierId: string) => void;
}

export function SupplierIntelligenceModal({
  open,
  onOpenChange,
  preselectedProduct,
  onMappingCreated
}: SupplierIntelligenceModalProps) {
  const { profile, shop } = useAuth();
  const shopId = profile?.shopId || shop?.shopId || (shop as any)?.id || '';
  const canManage = isAuthorizedMappingManager(profile, shopId);

  // Shop suppliers & products for linking
  const [existingSuppliers, setExistingSuppliers] = useState<Supplier[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<Product[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(preselectedProduct || null);

  // Target search fields
  const [productQuery, setProductQuery] = useState(preselectedProduct?.name || '');
  const [brandQuery, setBrandQuery] = useState('');
  const [locationQuery, setLocationQuery] = useState(
    (shop as any)?.city || (shop as any)?.address || 'Bengaluru, Karnataka'
  );
  const [packSizeQuery, setPackSizeQuery] = useState<string>('1');

  // Search execution state
  const [isSearching, setIsSearching] = useState(false);
  const [researchResult, setResearchResult] = useState<StructuredSupplierCandidate[]>([]);
  const [activeTrace, setActiveTrace] = useState<SupplierResearchTrace | null>(null);
  const [serverStatus, setServerStatus] = useState<{
    isConfigured: boolean;
    service: string;
    unreachable?: boolean;
    statusCode?: number;
  } | null>(null);
  const [activeTab, setActiveTab] = useState<'CANDIDATES' | 'TRACE'>('CANDIDATES');

  // Filter candidates
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | SupplierVerificationCategory>('ALL');

  // Scraped source inspection modal
  const [inspectingSource, setInspectingSource] = useState<{ url: string; title?: string } | null>(null);
  const [scrapedContent, setScrapedContent] = useState<{ title: string; markdown: string } | null>(null);
  const [isScraping, setIsScraping] = useState(false);

  // Human Review & Approval Gate Modal/Panel
  const [approvingCandidate, setApprovingCandidate] = useState<StructuredSupplierCandidate | null>(null);
  const [mappingMode, setMappingMode] = useState<'EXISTING_SUPPLIER' | 'NEW_SUPPLIER'>('NEW_SUPPLIER');
  const [chosenSupplierId, setChosenSupplierId] = useState<string>('');
  
  // Editable Mapping Form for Human Verification
  const [formSupplierName, setFormSupplierName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formCity, setFormCity] = useState('');
  const [formPurchasePrice, setFormPurchasePrice] = useState<string>('');
  const [formPackSize, setFormPackSize] = useState<string>('1');
  const [formMoq, setFormMoq] = useState<string>('');
  const [formLeadTime, setFormLeadTime] = useState<string>('');
  const [formIsPreferred, setFormIsPreferred] = useState<boolean>(false);
  const [formApprovalNotes, setFormApprovalNotes] = useState<string>('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>('');
  const [isSubmittingApproval, setIsSubmittingApproval] = useState(false);
  const [showPayloadPreview, setShowPayloadPreview] = useState(false);

  // Observability & traces history
  const [recentTraces, setRecentTraces] = useState<SupplierResearchTrace[]>([]);

  // Load subscriptions & initial status
  useEffect(() => {
    if (!shopId || !open) return;

    SupplierIntelligenceService.getStatus().then(setServerStatus);
    const unsubSup = SupplierService.subscribe(shopId, setExistingSuppliers);
    const unsubProd = ProductService.subscribe(setCatalogProducts, { shopId });
    SupplierIntelligenceService.getRecentTraces(shopId).then(setRecentTraces);

    return () => {
      unsubSup();
      unsubProd();
    };
  }, [shopId, open]);

  // Keep preselected product in sync
  useEffect(() => {
    if (preselectedProduct) {
      setSelectedProduct(preselectedProduct);
      setProductQuery(preselectedProduct.name);
      setBrandQuery(preselectedProduct.brand || '');
      setPackSizeQuery(String((preselectedProduct as any).packSize || 1));
    }
  }, [preselectedProduct]);

  // Run live research
  const handleExecuteResearch = async (forceFresh = false) => {
    if (!productQuery.trim()) {
      toast.error('Please enter a product name to research suppliers.');
      return;
    }
    if (!shopId) {
      toast.error('Shop context missing.');
      return;
    }

    setIsSearching(true);
    setApprovingCandidate(null);
    try {
      const res = await SupplierIntelligenceService.researchSuppliers({
        shopId,
        productId: selectedProduct?.id || preselectedProduct?.id || undefined,
        productName: productQuery.trim(),
        brand: brandQuery.trim() || undefined,
        location: locationQuery.trim() || undefined,
        packSize: parseInt(packSizeQuery, 10) || 1,
        forceFresh
      });

      setResearchResult(res.candidates || []);
      setActiveTrace(res.trace || null);
      if (res.trace) {
        setRecentTraces(prev => [res.trace, ...prev.filter(t => t.id !== res.trace.id)]);
      }

      const status = res.trace?.status;
      if (res.candidates && res.candidates.length > 0) {
        toast.success(`Candidates extracted successfully: ${res.candidates.length} supplier(s) found.`);
      } else if (status === 'API_KEY_MISSING') {
        toast.error('API key missing: OLOSTEP_API_KEY is not configured on the server.');
      } else if (status === 'AUTH_FAILURE') {
        toast.error('Authentication failure: Olostep rejected the configured API key.');
      } else if (status === 'QUOTA_EXHAUSTED') {
        toast.error('Credit or quota exhaustion: Olostep rate limit or credit limit reached.');
      } else if (status === 'PROVIDER_TIMEOUT') {
        toast.error('Provider timeout: Olostep did not respond within the timeout window.');
      } else if (status === 'ZERO_SEARCH_RESULTS') {
        toast.info('Provider returned zero search results for this query.');
      } else if (status === 'NO_RELEVANT_RESULTS') {
        toast.info('Search results found, but none were relevant supplier pages.');
      } else if (status === 'EXTRACTION_FAILED') {
        toast.error('Extraction failed: Unable to extract structured supplier details from search results.');
      } else {
        toast.info(res.message || 'No supplier candidates found for this query.');
      }
    } catch (err: any) {
      console.error('Olostep research error:', err);
      toast.error(err?.message || 'Failed to complete supplier research.');
    } finally {
      setIsSearching(false);
    }
  };

  // Inspect source page
  const handleInspectSource = async (url: string, title?: string) => {
    setInspectingSource({ url, title });
    setScrapedContent(null);
    setIsScraping(true);
    try {
      const res = await SupplierIntelligenceService.scrapeSource(url, shopId);
      if (res.success && res.data) {
        setScrapedContent(res.data);
      } else {
        toast.error(res.error || 'Failed to inspect source page.');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to inspect source content.');
    } finally {
      setIsScraping(false);
    }
  };

  // Start approval workflow for a candidate
  const handleStartApproval = (candidate: StructuredSupplierCandidate) => {
    setApprovingCandidate(candidate);
    setIdempotencyKey(generateIdempotencyKey());

    // Pre-fill editable verification fields
    setFormSupplierName(candidate.supplierName);
    setFormPhone(candidate.contactPhone || '');
    setFormEmail(candidate.contactEmail || '');
    setFormAddress(candidate.businessAddress || '');
    setFormCity(locationQuery.split(',')[0]?.trim() || '');
    setFormPurchasePrice(candidate.listedPrice ? String(candidate.listedPrice) : '');
    setFormPackSize(candidate.packSize ? String(candidate.packSize) : (packSizeQuery || '1'));
    setFormMoq(candidate.minimumOrderQuantity ? String(candidate.minimumOrderQuantity) : '');
    
    // Parse lead time days if format like "2 days"
    const leadMatch = candidate.publishedLeadTime?.match(/\d+/);
    setFormLeadTime(leadMatch ? leadMatch[0] : '');

    // Default to NOT preferred, preserving existing preferred supplier
    setFormIsPreferred(false);
    setFormApprovalNotes(`Verified from ${candidate.sourceUrls.map(s => s.domain || s.title).join(', ')}.`);

    // Check if supplier name or phone matches existing supplier in directory
    const match = existingSuppliers.find(s => 
      s.supplierName.toLowerCase() === candidate.supplierName.toLowerCase() ||
      (candidate.contactPhone && s.phone.replace(/\D/g, '').includes(candidate.contactPhone.replace(/\D/g, '').slice(-10)))
    );

    if (match) {
      setMappingMode('EXISTING_SUPPLIER');
      setChosenSupplierId(match.supplierId);
    } else {
      setMappingMode('NEW_SUPPLIER');
      setChosenSupplierId('');
    }
  };

  // Computed exact mapping payload preview
  const currentMappingPayload: SupplierMappingApprovalPayload = useMemo(() => {
    const targetProductId = selectedProduct?.id || preselectedProduct?.id || '';
    return {
      candidateId: approvingCandidate?.candidateId || '',
      shopId,
      productId: targetProductId,
      supplierId: mappingMode === 'EXISTING_SUPPLIER' ? chosenSupplierId : undefined,
      supplierData: mappingMode === 'NEW_SUPPLIER' ? {
        supplierName: formSupplierName.trim(),
        phone: formPhone.trim(),
        email: formEmail.trim() || undefined,
        address: formAddress.trim() || undefined,
        city: formCity.trim() || undefined
      } : undefined,
      mappingData: {
        purchasePrice: formPurchasePrice ? parseFloat(formPurchasePrice) : null,
        packSize: parseInt(formPackSize, 10) || 1,
        minimumOrderQuantity: formMoq ? parseInt(formMoq, 10) : null,
        leadTimeDays: formLeadTime ? parseInt(formLeadTime, 10) : null,
        isPreferred: formIsPreferred
      },
      approvalNotes: formApprovalNotes.trim() || undefined,
      idempotencyKey
    };
  }, [
    approvingCandidate,
    shopId,
    selectedProduct,
    preselectedProduct,
    mappingMode,
    chosenSupplierId,
    formSupplierName,
    formPhone,
    formEmail,
    formAddress,
    formCity,
    formPurchasePrice,
    formPackSize,
    formMoq,
    formLeadTime,
    formIsPreferred,
    formApprovalNotes,
    idempotencyKey
  ]);

  // Execute Human Approval
  const handleConfirmApproval = async () => {
    if (!canManage) {
      toast.error('Only Shop Owners and Managers are authorized to approve supplier mappings.');
      return;
    }
    if (!selectedProduct?.id && !preselectedProduct?.id) {
      toast.error('Please select a catalog product to map to this supplier.');
      return;
    }
    if (mappingMode === 'EXISTING_SUPPLIER' && !chosenSupplierId) {
      toast.error('Please select an existing supplier from your directory.');
      return;
    }
    if (mappingMode === 'NEW_SUPPLIER') {
      if (!formSupplierName.trim()) {
        toast.error('Supplier name is mandatory.');
        return;
      }
      if (!formPhone.trim()) {
        toast.error('Supplier contact phone is mandatory.');
        return;
      }
    }

    setIsSubmittingApproval(true);
    try {
      const res = await SupplierIntelligenceService.approveMapping(currentMappingPayload);
      if (res.success) {
        if (res.isIdempotentReplay) {
          toast.info(res.message);
        } else {
          toast.success(res.message);
        }
        if (onMappingCreated) {
          onMappingCreated(res.mappingId, res.supplierId);
        }
        setApprovingCandidate(null);
        // Refresh traces
        SupplierIntelligenceService.getRecentTraces(shopId).then(setRecentTraces);
      }
    } catch (err: any) {
      console.error('Mapping approval error:', err);
      toast.error(err?.message || 'Failed to approve supplier mapping.');
    } finally {
      setIsSubmittingApproval(false);
    }
  };

  // Filtered candidate list
  const filteredCandidates = useMemo(() => {
    if (categoryFilter === 'ALL') return researchResult;
    return researchResult.filter(c => c.verificationCategory === categoryFilter);
  }, [researchResult, categoryFilter]);

  // Human-readable failure transparency banner when activeTrace is non-success
  const outcomeDiagnosis = useMemo(() => {
    if (!activeTrace) return null;
    switch (activeTrace.status) {
      case 'API_KEY_MISSING':
        return {
          title: 'API Key Missing',
          detail: activeTrace.finalOutcome || 'OLOSTEP_API_KEY is not configured on the server.',
          tone: 'amber'
        };
      case 'AUTH_FAILURE':
        return {
          title: 'Authentication Failure',
          detail: activeTrace.finalOutcome || 'Olostep API returned HTTP 401/403. Verify OLOSTEP_API_KEY.',
          tone: 'red'
        };
      case 'QUOTA_EXHAUSTED':
        return {
          title: 'Credit / Quota Exhaustion',
          detail: activeTrace.finalOutcome || 'Olostep API credits or shop rate limit exhausted.',
          tone: 'red'
        };
      case 'PROVIDER_TIMEOUT':
        return {
          title: 'Provider Timeout',
          detail: activeTrace.finalOutcome || 'Olostep API timed out before returning results.',
          tone: 'amber'
        };
      case 'ZERO_SEARCH_RESULTS':
        return {
          title: 'Provider Returned Zero Search Results',
          detail: activeTrace.finalOutcome || 'Olostep search completed (HTTP 200) with 0 links for this query.',
          tone: 'slate'
        };
      case 'NO_RELEVANT_RESULTS':
        return {
          title: 'Search Results Found But None Relevant',
          detail: activeTrace.finalOutcome || 'Search links were returned, but none matched commercial supplier pages.',
          tone: 'amber'
        };
      case 'EXTRACTION_FAILED':
        return {
          title: 'Extraction Failed',
          detail: activeTrace.finalOutcome || 'Search results were inspected, but structured supplier extraction failed.',
          tone: 'red'
        };
      case 'SUCCESS':
        return {
          title: 'Candidates Extracted Successfully',
          detail:
            activeTrace.finalOutcome ||
            `Extracted ${activeTrace.extractedCandidatesCount} candidate(s) from ${activeTrace.searchResultsCount ?? activeTrace.sourcesDiscovered} search link(s).`,
          tone: 'emerald'
        };
      default:
        return {
          title: 'Research Request Failed',
          detail: activeTrace.finalOutcome || 'An unexpected error occurred during supplier research.',
          tone: 'red'
        };
    }
  }, [activeTrace]);

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-5xl bg-white rounded-[2rem] p-0 shadow-2xl border border-slate-100 max-h-[92vh] flex flex-col overflow-hidden">
          {/* Top Header */}
          <div className="p-6 border-b border-slate-100 bg-slate-50/60 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="p-2 rounded-xl bg-teal-600 text-white shadow-sm shadow-teal-700/20">
                  <Sparkles className="w-5 h-5" />
                </span>
                <div>
                  <DialogTitle className="text-xl font-bold text-slate-900 tracking-tight">
                    Live Supplier Intelligence
                  </DialogTitle>
                  <DialogDescription className="text-xs text-slate-500 font-medium">
                    Powered by Olostep Web Data API · Live public supplier discovery & evidence validation
                  </DialogDescription>
                </div>
              </div>
            </div>

            {/* Status & Navigation Tabs */}
            <div className="flex items-center gap-3">
              {serverStatus === null ? (
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-600 text-xs font-semibold">
                  <Clock className="w-3.5 h-3.5 text-slate-500" />
                  Checking API Status...
                </div>
              ) : serverStatus.isConfigured ? (
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 text-xs font-semibold">
                  <span className="w-2 h-2 rounded-full bg-teal-600" />
                  API Key Configured
                </div>
              ) : serverStatus.unreachable ? (
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                  Supplier API Unreachable
                </div>
              ) : (
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                  API Key Missing
                </div>
              )}

              <div className="flex items-center p-1 bg-slate-200/60 rounded-xl">
                <button
                  type="button"
                  onClick={() => setActiveTab('CANDIDATES')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                    activeTab === 'CANDIDATES'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Candidates ({researchResult.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('TRACE')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                    activeTab === 'TRACE'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Observability & Trace
                </button>
              </div>
            </div>
          </div>

          {/* Research Parameters Bar */}
          <div className="p-6 bg-white border-b border-slate-100 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="space-y-1 md:col-span-2">
                <Label className="text-xs font-bold text-slate-700">Catalog Product</Label>
                <div className="flex gap-2">
                  <Input
                    placeholder="e.g. Amul Gold Milk 1L"
                    value={productQuery}
                    onChange={e => setProductQuery(e.target.value)}
                    className="h-10 text-sm font-medium rounded-xl"
                  />
                  {catalogProducts.length > 0 && (
                    <select
                      className="h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 max-w-[140px]"
                      onChange={e => {
                        const prod = catalogProducts.find(p => p.id === e.target.value);
                        if (prod) {
                          setSelectedProduct(prod);
                          setProductQuery(prod.name);
                          setBrandQuery(prod.brand || '');
                          setPackSizeQuery(String((prod as any).packSize || 1));
                        }
                      }}
                      value={selectedProduct?.id || ''}
                    >
                      <option value="">Catalog Select</option>
                      {catalogProducts.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-bold text-slate-700">Brand / Manufacturer</Label>
                <Input
                  placeholder="e.g. Amul"
                  value={brandQuery}
                  onChange={e => setBrandQuery(e.target.value)}
                  className="h-10 text-sm font-medium rounded-xl"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-bold text-slate-700">Store City / Region</Label>
                <Input
                  placeholder="e.g. Pune, Maharashtra, India"
                  value={locationQuery}
                  onChange={e => setLocationQuery(e.target.value)}
                  className="h-10 text-sm font-medium rounded-xl"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span>Pack Size: {packSizeQuery} unit(s)</span>
                <span>·</span>
                <span>Search → Scrape → Evidence Gate</span>
                <span>·</span>
                <span>Zero customer data transmitted</span>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  onClick={() => handleExecuteResearch(false)}
                  disabled={isSearching}
                  className="h-10 px-5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs shadow-md shadow-teal-700/20"
                >
                  {isSearching ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 mr-2 animate-spin" />
                      Researching Live Sources...
                    </>
                  ) : (
                    <>
                      <Search className="w-3.5 h-3.5 mr-2" />
                      Research Suppliers
                    </>
                  )}
                </Button>
                {activeTrace && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleExecuteResearch(true)}
                    disabled={isSearching}
                    className="h-10 px-3 rounded-xl text-xs font-semibold"
                    title="Force fresh query bypassing cache"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-slate-500" />
                  </Button>
                )}
              </div>
            </div>
          </div>

          {/* Body Content */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* Explicit Outcome / Failure Transparency Banner */}
            {outcomeDiagnosis && !isSearching && (
              <div
                className={`p-3.5 rounded-xl border text-xs flex flex-col md:flex-row md:items-center justify-between gap-2 ${
                  outcomeDiagnosis.tone === 'emerald'
                    ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                    : outcomeDiagnosis.tone === 'red'
                      ? 'bg-red-50 border-red-200 text-red-900'
                      : outcomeDiagnosis.tone === 'amber'
                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                        : 'bg-slate-50 border-slate-200 text-slate-800'
                }`}
              >
                <div className="space-y-0.5">
                  <p className="font-bold">
                    {outcomeDiagnosis.title}
                    {activeTrace?.httpStatus ? ` (HTTP ${activeTrace.httpStatus})` : ''}
                    {typeof activeTrace?.durationMs === 'number' ? ` · ${activeTrace.durationMs}ms` : ''}
                  </p>
                  <p className="text-[11px] opacity-90">{outcomeDiagnosis.detail}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('TRACE')}
                  className="text-[11px] font-bold underline shrink-0 self-start md:self-center"
                >
                  View Full Trace →
                </button>
              </div>
            )}

            {activeTab === 'CANDIDATES' ? (
              <>
                {/* Category Filters */}
                {researchResult.length > 0 && (
                  <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                    <div className="flex items-center gap-2 text-xs text-slate-600">
                      <span className="font-bold text-slate-800">Filter Evidence:</span>
                      <button
                        type="button"
                        onClick={() => setCategoryFilter('ALL')}
                        className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                          categoryFilter === 'ALL'
                            ? 'bg-slate-900 text-white'
                            : 'hover:bg-slate-100 text-slate-600'
                        }`}
                      >
                        All ({researchResult.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setCategoryFilter('VERIFIED_INFORMATION')}
                        className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                          categoryFilter === 'VERIFIED_INFORMATION'
                            ? 'bg-emerald-700 text-white'
                            : 'hover:bg-emerald-50 text-emerald-800'
                        }`}
                      >
                        Verified ({researchResult.filter(c => c.verificationCategory === 'VERIFIED_INFORMATION').length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setCategoryFilter('PARTIALLY_VERIFIED')}
                        className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                          categoryFilter === 'PARTIALLY_VERIFIED'
                            ? 'bg-amber-700 text-white'
                            : 'hover:bg-amber-50 text-amber-800'
                        }`}
                      >
                        Partially Verified ({researchResult.filter(c => c.verificationCategory === 'PARTIALLY_VERIFIED').length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setCategoryFilter('INSUFFICIENT_EVIDENCE')}
                        className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                          categoryFilter === 'INSUFFICIENT_EVIDENCE'
                            ? 'bg-slate-700 text-white'
                            : 'hover:bg-slate-100 text-slate-600'
                        }`}
                      >
                        Insufficient Evidence ({researchResult.filter(c => c.verificationCategory === 'INSUFFICIENT_EVIDENCE').length})
                      </button>
                    </div>

                    <div className="text-xs text-slate-500 font-medium">
                      Deterministic verification · No hallucinated commercial data
                    </div>
                  </div>
                )}

                {/* Candidate Cards List */}
                {isSearching ? (
                  <div className="py-16 text-center space-y-4">
                    <div className="w-12 h-12 rounded-2xl bg-teal-50 border border-teal-200 flex items-center justify-center mx-auto text-teal-600 animate-bounce">
                      <Globe className="w-6 h-6" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-base font-bold text-slate-800">Querying Olostep Live Web Data...</p>
                      <p className="text-xs text-slate-500 max-w-md mx-auto">
                        Searching Indian FMCG directories, official distributor portals, and wholesale listings for {productQuery}.
                      </p>
                    </div>
                  </div>
                ) : filteredCandidates.length === 0 ? (
                  <div className="py-16 text-center space-y-3 bg-slate-50/50 rounded-2xl border border-dashed border-slate-200">
                    <Building2 className="w-10 h-10 text-slate-400 mx-auto" />
                    <p className="text-sm font-bold text-slate-700">
                      {outcomeDiagnosis ? outcomeDiagnosis.title : 'No Supplier Candidates Displayed'}
                    </p>
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                      {outcomeDiagnosis
                        ? outcomeDiagnosis.detail
                        : 'Click "Research Suppliers" above to query live web data for distributors of this product.'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {filteredCandidates.map(candidate => {
                      const isVerified = candidate.verificationCategory === 'VERIFIED_INFORMATION';
                      const isPartial = candidate.verificationCategory === 'PARTIALLY_VERIFIED';

                      return (
                        <div
                          key={candidate.candidateId}
                          className="p-5 rounded-2xl border border-slate-200 bg-white shadow-sm hover:border-slate-300 transition-all space-y-4"
                        >
                          {/* Candidate Top Header */}
                          <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <h3 className="text-base font-bold text-slate-900 tracking-tight">
                                  {candidate.supplierName}
                                </h3>
                                {candidate.officialWebsite && (
                                  <a
                                    href={candidate.officialWebsite}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-xs text-teal-600 hover:underline flex items-center gap-1 font-medium"
                                  >
                                    <Globe className="w-3.5 h-3.5" />
                                    Website
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </div>
                              <p className="text-xs text-slate-600 leading-relaxed max-w-3xl">
                                {candidate.productMatchDescription}
                              </p>
                            </div>

                            {/* Verification Category Badge */}
                            <div className="shrink-0 flex items-center gap-2">
                              {isVerified ? (
                                <div className="flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
                                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                                  VERIFIED INFORMATION
                                </div>
                              ) : isPartial ? (
                                <div className="flex items-center gap-1 px-3 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold">
                                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                                  PARTIALLY VERIFIED
                                </div>
                              ) : (
                                <div className="flex items-center gap-1 px-3 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold">
                                  <Info className="w-4 h-4 text-slate-500" />
                                  INSUFFICIENT EVIDENCE
                                </div>
                              )}

                              <Button
                                size="sm"
                                onClick={() => handleStartApproval(candidate)}
                                className="h-8 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs shadow-sm"
                              >
                                Review & Map
                                <ArrowRight className="w-3.5 h-3.5 ml-1.5" />
                              </Button>
                            </div>
                          </div>

                          {/* Commercial Conditions Grid */}
                          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs">
                            <div>
                              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Listed Price</p>
                              {candidate.listedPrice ? (
                                <p className="font-extrabold text-slate-900 mt-0.5">
                                  ₹{candidate.listedPrice.toFixed(2)}{' '}
                                  <span className="text-[10px] font-medium text-slate-500">
                                    ({candidate.priceType === 'PUBLIC_LISTED' ? 'Public Listed' : 'Est. Wholesale'})
                                  </span>
                                </p>
                              ) : (
                                <p className="font-bold text-slate-400 italic mt-0.5">NOT_FOUND</p>
                              )}
                            </div>

                            <div>
                              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Pack Size</p>
                              <p className="font-bold text-slate-900 mt-0.5">
                                {candidate.packSize ? `${candidate.packSize} units` : 'NOT_FOUND'}
                              </p>
                            </div>

                            <div>
                              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Min Order (MOQ)</p>
                              <p className="font-bold text-slate-900 mt-0.5">
                                {candidate.minimumOrderQuantity ? `${candidate.minimumOrderQuantity} units` : 'NOT_FOUND'}
                              </p>
                            </div>

                            <div>
                              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Lead Time</p>
                              <p className="font-bold text-slate-900 mt-0.5">
                                {candidate.publishedLeadTime || 'NOT_FOUND'}
                              </p>
                            </div>

                            <div>
                              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Delivery Area</p>
                              <p className="font-bold text-slate-900 mt-0.5 truncate" title={candidate.publishedDeliveryArea || ''}>
                                {candidate.publishedDeliveryArea || 'NOT_FOUND'}
                              </p>
                            </div>
                          </div>

                          {/* Contact Details & Supporting Sources */}
                          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1 text-xs">
                            <div className="flex flex-wrap items-center gap-4 text-slate-600">
                              {candidate.contactPhone && (
                                <span className="flex items-center gap-1 font-medium">
                                  <Phone className="w-3.5 h-3.5 text-teal-600" />
                                  {candidate.contactPhone}
                                </span>
                              )}
                              {candidate.contactEmail && (
                                <span className="flex items-center gap-1 font-medium">
                                  <Mail className="w-3.5 h-3.5 text-teal-600" />
                                  {candidate.contactEmail}
                                </span>
                              )}
                              {candidate.businessAddress && (
                                <span className="flex items-center gap-1 font-medium truncate max-w-xs">
                                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                                  {candidate.businessAddress}
                                </span>
                              )}
                            </div>

                            {/* Source Links with Inspection Action */}
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] font-bold text-slate-400 uppercase">Sources:</span>
                              {candidate.sourceUrls.map((s, idx) => (
                                <div key={idx} className="flex items-center gap-1">
                                  <a
                                    href={s.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium flex items-center gap-1"
                                    title={s.title || s.url}
                                  >
                                    {s.domain || `Source ${idx + 1}`}
                                    <ExternalLink className="w-2.5 h-2.5" />
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() => handleInspectSource(s.url, s.title)}
                                    className="text-[10px] text-teal-700 hover:underline font-semibold"
                                  >
                                    Inspect
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>

                          {/* Deterministic Validation Reasons */}
                          {candidate.validationReasons && candidate.validationReasons.length > 0 && (
                            <details className="group pt-2 border-t border-slate-100">
                              <summary className="text-[11px] font-bold text-slate-500 cursor-pointer hover:text-slate-800 list-none flex items-center justify-between">
                                <span>Evidence Verification Reasons ({candidate.validationReasons.length})</span>
                                <span className="text-slate-400 group-open:rotate-180 transition-transform">▼</span>
                              </summary>
                              <ul className="mt-2 space-y-1 text-[11px] text-slate-600 bg-slate-50/60 p-3 rounded-xl border border-slate-100">
                                {candidate.validationReasons.map((r, i) => (
                                  <li key={i} className="flex items-start gap-1.5">
                                    <span className="text-teal-600 font-bold">•</span>
                                    <span>{r}</span>
                                  </li>
                                ))}
                              </ul>
                            </details>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              /* Observability & Trace View (Section 7) */
              <div className="space-y-6">
                <div className="p-4 rounded-2xl bg-slate-900 text-white space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold flex items-center gap-2">
                      <FileCode className="w-4 h-4 text-teal-400" />
                      Live Observability & Activity Trace
                    </h3>
                    <span className="text-xs text-slate-400">
                      Secrets redacted · Request-response pipeline telemetry
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Every web research request logs the generated search query, endpoints called, HTTP status, request duration, provider request ID, search results count, scraped URLs, extracted/rejected counts, and human approval trail.
                  </p>
                </div>

                {activeTrace && (
                  <div className="p-5 rounded-2xl border border-teal-200 bg-teal-50/40 space-y-4 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-teal-900">Most Recent Research Trace ({activeTrace.id})</span>
                      <span className="text-[11px] text-slate-500 font-mono">{activeTrace.timestamp}</span>
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 bg-white p-3 rounded-xl border border-teal-100">
                      <div>
                        <p className="text-[10px] text-slate-400 font-bold uppercase">Endpoints Called</p>
                        <p className="font-mono font-bold text-slate-800 mt-0.5">
                          {activeTrace.endpointsCalled && activeTrace.endpointsCalled.length > 0
                            ? activeTrace.endpointsCalled.join(', ')
                            : activeTrace.toolUsed}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-400 font-bold uppercase">HTTP Status / Duration</p>
                        <p className="font-mono font-bold text-slate-800 mt-0.5">
                          HTTP {activeTrace.httpStatus ?? 'N/A'} · {activeTrace.durationMs ?? 0}ms
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-400 font-bold uppercase">Provider Request ID</p>
                        <p className="font-mono font-bold text-slate-800 mt-0.5 truncate" title={activeTrace.providerRequestId || 'N/A'}>
                          {activeTrace.providerRequestId || 'Not returned'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-400 font-bold uppercase">Credits Consumed</p>
                        <p className="font-mono font-bold text-slate-800 mt-0.5">
                          {typeof activeTrace.creditsConsumed === 'number'
                            ? activeTrace.creditsConsumed
                            : 'Not reported'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-400 font-bold uppercase">Search Results Count</p>
                        <p className="font-bold text-slate-800 mt-0.5">
                          {activeTrace.searchResultsCount ?? activeTrace.sourcesDiscovered}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-400 font-bold uppercase">URLs Scraped</p>
                        <p className="font-bold text-slate-800 mt-0.5">
                          {activeTrace.urlsScraped ? activeTrace.urlsScraped.length : 0}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-400 font-bold uppercase">Extracted / Rejected</p>
                        <p className="font-bold text-slate-800 mt-0.5">
                          {activeTrace.extractedCandidatesCount} extracted · {activeTrace.rejectedCandidatesCount ?? 0} rejected
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-400 font-bold uppercase">Final Outcome Status</p>
                        <p className="font-bold text-teal-800 mt-0.5">{activeTrace.status}</p>
                      </div>
                    </div>

                    <div>
                      <p className="text-[10px] text-slate-400 font-bold uppercase">Generated Search Query</p>
                      <p className="font-mono text-slate-700 bg-white p-2 rounded-lg border border-teal-100 mt-1 break-all">
                        {activeTrace.query}
                      </p>
                    </div>

                    {activeTrace.finalOutcome && (
                      <div>
                        <p className="text-[10px] text-slate-400 font-bold uppercase">Final Outcome Summary</p>
                        <p className="text-slate-700 bg-white p-2 rounded-lg border border-teal-100 mt-1">
                          {activeTrace.finalOutcome}
                        </p>
                      </div>
                    )}

                    {activeTrace.urlsScraped && activeTrace.urlsScraped.length > 0 && (
                      <div>
                        <p className="text-[10px] text-slate-400 font-bold uppercase">URLs Scraped ({activeTrace.urlsScraped.length})</p>
                        <ul className="mt-1 space-y-1 font-mono text-[11px] text-slate-600 bg-white p-2.5 rounded-lg border border-teal-100">
                          {activeTrace.urlsScraped.map((u, i) => (
                            <li key={i} className="truncate">{u}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {activeTrace.rejectionReasons && activeTrace.rejectionReasons.length > 0 && (
                      <div>
                        <p className="text-[10px] text-slate-400 font-bold uppercase">
                          Diagnostics & Rejection Reasons ({activeTrace.rejectionReasons.length})
                        </p>
                        <ul className="mt-1 space-y-1 text-[11px] text-slate-600 bg-white p-2.5 rounded-lg border border-teal-100">
                          {activeTrace.rejectionReasons.map((reason, idx) => (
                            <li key={idx}>• {reason}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {activeTrace.humanApprovalIdentity && (
                      <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 space-y-1">
                        <p className="font-bold flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          Human Approval Recorded
                        </p>
                        <p className="text-xs">
                          Approved by <strong>{activeTrace.humanApprovalIdentity}</strong> at {activeTrace.humanApprovalTimestamp}
                        </p>
                        <p className="text-[11px] text-emerald-700 font-mono">
                          {activeTrace.mappingActionOutcome}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* Historical Traces */}
                <div className="space-y-3">
                  <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Recent Traces History ({recentTraces.length})
                  </h4>

                  {recentTraces.length === 0 ? (
                    <p className="text-xs text-slate-400 italic">No historical traces logged yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {recentTraces.map(t => (
                        <div key={t.id} className="p-3 rounded-xl border border-slate-200 bg-white text-xs flex items-center justify-between">
                          <div className="space-y-0.5">
                            <p className="font-bold text-slate-900">{t.productContext.productName}</p>
                            <p className="text-[11px] text-slate-500 font-mono">
                              Query: &ldquo;{t.query}&rdquo; · HTTP {t.httpStatus ?? 200} · {t.durationMs ?? 0}ms · Search Results: {t.searchResultsCount ?? t.sourcesDiscovered} · Extracted: {t.extractedCandidatesCount}
                            </p>
                          </div>
                          <div className="text-right">
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">
                              {t.status}
                            </span>
                            <p className="text-[10px] text-slate-400 mt-1">{new Date(t.timestamp).toLocaleTimeString()}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="p-4 border-t border-slate-100 bg-slate-50/60 flex items-center justify-between text-xs text-slate-500">
            <span>Tenant Isolated (Shop ID: {shopId})</span>
            <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)} className="rounded-xl font-bold">
              Close
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Human Review & Approval Modal (Deterministic Step 5) */}
      {approvingCandidate && (
        <Dialog open={Boolean(approvingCandidate)} onOpenChange={() => setApprovingCandidate(null)}>
          <DialogContent className="max-w-2xl bg-white rounded-[2rem] p-6 shadow-2xl border border-slate-100 max-h-[90vh] overflow-y-auto space-y-6">
            <DialogHeader className="pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <span className="p-2 rounded-xl bg-slate-900 text-white">
                  <UserCheck className="w-5 h-5" />
                </span>
                <div>
                  <DialogTitle className="text-xl font-bold text-slate-900">
                    Human Review & Supplier Mapping Approval
                  </DialogTitle>
                  <DialogDescription className="text-xs text-slate-500">
                    Verify commercial conditions, correct missing fields, and approve exact mapping payload.
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            {/* Target Catalog Product Summary */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Target Catalog Product</p>
              <p className="font-extrabold text-slate-900 text-sm">{productQuery}</p>
              <p className="text-slate-500">
                Product ID: {selectedProduct?.id || preselectedProduct?.id || 'Catalog item'} · UOM: {selectedProduct?.uom || 'pack'}
              </p>
            </div>

            {/* Supplier Selection Mode */}
            <div className="space-y-3">
              <Label className="text-xs font-bold text-slate-700">Supplier Directory Option</Label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setMappingMode('NEW_SUPPLIER')}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    mappingMode === 'NEW_SUPPLIER'
                      ? 'border-teal-600 bg-teal-50/50 text-teal-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                  }`}
                >
                  <p className="font-bold text-xs">Create New Supplier</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">Add to shop directory from verified listing</p>
                </button>

                <button
                  type="button"
                  onClick={() => setMappingMode('EXISTING_SUPPLIER')}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    mappingMode === 'EXISTING_SUPPLIER'
                      ? 'border-teal-600 bg-teal-50/50 text-teal-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                  }`}
                >
                  <p className="font-bold text-xs">Link Existing Supplier</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">Map to already registered shop supplier</p>
                </button>
              </div>

              {mappingMode === 'EXISTING_SUPPLIER' ? (
                <div className="space-y-1 pt-2">
                  <Label className="text-xs font-semibold text-slate-600">Choose from Directory</Label>
                  <select
                    className="w-full h-10 px-3 bg-white border border-slate-200 rounded-xl text-xs font-medium"
                    value={chosenSupplierId}
                    onChange={e => setChosenSupplierId(e.target.value)}
                  >
                    <option value="">Select an active supplier</option>
                    {existingSuppliers.filter(isSupplierActive).map(s => (
                      <option key={s.supplierId} value={s.supplierId}>
                        {s.supplierName} ({s.phone})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold text-slate-600">Supplier Name *</Label>
                    <Input
                      value={formSupplierName}
                      onChange={e => setFormSupplierName(e.target.value)}
                      className="h-9 text-xs rounded-lg"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold text-slate-600">Contact Phone *</Label>
                    <Input
                      value={formPhone}
                      onChange={e => setFormPhone(e.target.value)}
                      className="h-9 text-xs rounded-lg"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold text-slate-600">Contact Email</Label>
                    <Input
                      value={formEmail}
                      onChange={e => setFormEmail(e.target.value)}
                      className="h-9 text-xs rounded-lg"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold text-slate-600">City / District</Label>
                    <Input
                      value={formCity}
                      onChange={e => setFormCity(e.target.value)}
                      className="h-9 text-xs rounded-lg"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Commercial Conditions Review */}
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <Label className="text-xs font-bold text-slate-700">Commercial Procurement Conditions</Label>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-600">Purchase Price (₹)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    placeholder="e.g. 280.00"
                    value={formPurchasePrice}
                    onChange={e => setFormPurchasePrice(e.target.value)}
                    className="h-9 text-xs rounded-lg font-bold"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-600">Pack Size</Label>
                  <Input
                    type="number"
                    step="1"
                    value={formPackSize}
                    onChange={e => setFormPackSize(e.target.value)}
                    className="h-9 text-xs rounded-lg font-bold"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-600">Min Order (MOQ)</Label>
                  <Input
                    type="number"
                    step="1"
                    placeholder="Optional"
                    value={formMoq}
                    onChange={e => setFormMoq(e.target.value)}
                    className="h-9 text-xs rounded-lg"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-600">Lead Time (Days)</Label>
                  <Input
                    type="number"
                    step="1"
                    placeholder="e.g. 2"
                    value={formLeadTime}
                    onChange={e => setFormLeadTime(e.target.value)}
                    className="h-9 text-xs rounded-lg"
                  />
                </div>
              </div>

              {/* Preferred Supplier Checkbox */}
              <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200/80 flex items-start gap-2 text-xs">
                <input
                  type="checkbox"
                  id="markAsPreferred"
                  checked={formIsPreferred}
                  onChange={e => setFormIsPreferred(e.target.checked)}
                  className="mt-0.5 rounded text-teal-600 focus:ring-teal-500"
                />
                <label htmlFor="markAsPreferred" className="cursor-pointer">
                  <span className="font-bold text-slate-900">Mark as Preferred Supplier for this product</span>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    If checked, automatic PO groupings will route purchase orders to this supplier. Unchecked preserves any existing preferred supplier.
                  </p>
                </label>
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-slate-600">Approval Justification & Notes</Label>
                <Input
                  value={formApprovalNotes}
                  onChange={e => setFormApprovalNotes(e.target.value)}
                  placeholder="e.g. Verified distributor price from Udaan catalog"
                  className="h-9 text-xs rounded-lg"
                />
              </div>
            </div>

            {/* Exact Payload Preview Toggle */}
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowPayloadPreview(!showPayloadPreview)}
                className="text-xs text-teal-700 hover:underline font-bold flex items-center gap-1"
              >
                <FileCode className="w-3.5 h-3.5" />
                {showPayloadPreview ? 'Hide Exact Payload Preview' : 'Review Exact Mapping Document Payload'}
              </button>

              {showPayloadPreview && (
                <pre className="p-3 rounded-xl bg-slate-900 text-teal-300 font-mono text-[11px] overflow-x-auto max-h-48 border border-slate-800">
                  {JSON.stringify(currentMappingPayload, null, 2)}
                </pre>
              )}
            </div>

            {/* Action Buttons */}
            <div className="flex items-center justify-between pt-4 border-t border-slate-100">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <Lock className="w-3.5 h-3.5 text-slate-400" />
                Idempotency Key: <span className="font-mono text-slate-700">{idempotencyKey.slice(0, 14)}...</span>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setApprovingCandidate(null)}
                  disabled={isSubmittingApproval}
                  className="rounded-xl font-bold text-xs"
                >
                  Cancel
                </Button>

                <Button
                  size="sm"
                  onClick={handleConfirmApproval}
                  disabled={isSubmittingApproval}
                  className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs shadow-md shadow-teal-700/20"
                >
                  {isSubmittingApproval ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 mr-2 animate-spin" />
                      Saving Mapping...
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5 mr-1.5" />
                      Approve & Save Mapping
                    </>
                  )}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Source Page Scrape Inspection Modal */}
      {inspectingSource && (
        <Dialog open={Boolean(inspectingSource)} onOpenChange={() => setInspectingSource(null)}>
          <DialogContent className="max-w-2xl bg-white rounded-2xl p-6 shadow-2xl border border-slate-100 max-h-[85vh] overflow-y-auto space-y-4">
            <DialogHeader className="pb-3 border-b border-slate-100">
              <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Globe className="w-4 h-4 text-teal-600" />
                Inspect Original Web Source
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500 truncate" title={inspectingSource.url}>
                {inspectingSource.url}
              </DialogDescription>
            </DialogHeader>

            {isScraping ? (
              <div className="py-12 text-center space-y-2">
                <RefreshCw className="w-8 h-8 text-teal-600 animate-spin mx-auto" />
                <p className="text-xs font-semibold text-slate-600">Extracting source content via Olostep Scrape...</p>
              </div>
            ) : scrapedContent ? (
              <div className="space-y-3">
                <p className="text-xs font-bold text-slate-800">{scrapedContent.title}</p>
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono text-slate-700 max-h-96 overflow-y-auto whitespace-pre-wrap leading-relaxed">
                  {scrapedContent.markdown}
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500 py-6 text-center">No content extracted from source.</p>
            )}

            <div className="flex justify-between items-center pt-2 border-t border-slate-100 text-xs">
              <a
                href={inspectingSource.url}
                target="_blank"
                rel="noreferrer"
                className="text-teal-600 hover:underline font-semibold flex items-center gap-1"
              >
                Open in new browser tab
                <ExternalLink className="w-3 h-3" />
              </a>
              <Button variant="ghost" size="sm" onClick={() => setInspectingSource(null)} className="rounded-lg text-xs font-bold">
                Close
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
