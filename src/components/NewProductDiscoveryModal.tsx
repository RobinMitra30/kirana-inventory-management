import React, { useEffect, useMemo, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { MDMSelect } from '@/components/MDMSelect';
import { useMDM } from '@/hooks/useMDM';
import { Product } from '@/types';
import {
  DiscoveredProductCandidate,
  generateCandidateSku,
  validateDiscoveredProductDraft
} from '@/utils/salesProductDiscovery';
import { AlertTriangle, Check, Link2, RefreshCw, Sparkles } from 'lucide-react';

interface NewProductDiscoveryModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  candidate: DiscoveredProductCandidate | null;
  existingProducts: Product[];
  shopId: string;
  isSubmitting?: boolean;
  onSaveDraftOnly: (updated: DiscoveredProductCandidate) => void;
  onCreateImmediately: (updated: DiscoveredProductCandidate) => Promise<void>;
  onLinkToExisting: (groupKey: string, existingProduct: Product) => void;
}

export function NewProductDiscoveryModal({
  open,
  onOpenChange,
  candidate,
  existingProducts,
  shopId,
  isSubmitting = false,
  onSaveDraftOnly,
  onCreateImmediately,
  onLinkToExisting
}: NewProductDiscoveryModalProps) {
  const { categories, subcategories, uoms, addCategory, addSubcategory, addUOM } = useMDM();

  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [subcategory, setSubcategory] = useState('');
  const [unit, setUnit] = useState('');
  const [barcode, setBarcode] = useState('');
  const [purchasePriceInput, setPurchasePriceInput] = useState('');
  const [sellingPriceInput, setSellingPriceInput] = useState('');
  const [openingStockInput, setOpeningStockInput] = useState('0');
  const [minStockInput, setMinStockInput] = useState('5');
  const [description, setDescription] = useState('');
  const [allowSimilarCreateConfirmed, setAllowSimilarCreateConfirmed] = useState(false);

  useEffect(() => {
    if (!candidate) return;
    setSku(candidate.sku || '');
    setName(candidate.name || '');
    setCategory(candidate.category || '');
    setSubcategory(candidate.subcategory || '');
    setUnit(candidate.unit || '');
    setBarcode(candidate.barcode || '');
    setPurchasePriceInput(
      candidate.purchasePrice !== null && candidate.purchasePrice !== undefined
        ? String(candidate.purchasePrice)
        : ''
    );
    setSellingPriceInput(
      candidate.sellingPrice !== null && candidate.sellingPrice !== undefined
        ? String(candidate.sellingPrice)
        : ''
    );
    setOpeningStockInput(String(candidate.openingStock ?? 0));
    setMinStockInput(String(candidate.minStockLevel ?? 5));
    setDescription(candidate.description || '');
    setAllowSimilarCreateConfirmed(Boolean(candidate.allowSimilarCreateConfirmed));
  }, [candidate, open]);

  const filteredSubcategories = useMemo(() => {
    if (!category) return [];
    return subcategories.filter(
      (s) => (s.categoryId || '').toLowerCase() === category.toLowerCase()
    );
  }, [subcategories, category]);

  const currentDraft: DiscoveredProductCandidate | null = useMemo(() => {
    if (!candidate) return null;
    const parsedPurchase =
      purchasePriceInput.trim() === '' ? null : Number(purchasePriceInput.trim());
    const parsedSelling =
      sellingPriceInput.trim() === '' ? null : Number(sellingPriceInput.trim());
    const parsedOpening =
      openingStockInput.trim() === '' ? 0 : Number(openingStockInput.trim());
    const parsedMinStock =
      minStockInput.trim() === '' ? 0 : Number(minStockInput.trim());

    return {
      ...candidate,
      sku: sku.trim(),
      name: name.trim(),
      category: category.trim(),
      subcategory: subcategory.trim(),
      unit: unit.trim(),
      barcode: barcode.trim(),
      purchasePrice:
        parsedPurchase !== null && Number.isFinite(parsedPurchase) ? parsedPurchase : null,
      sellingPrice:
        parsedSelling !== null && Number.isFinite(parsedSelling) ? parsedSelling : null,
      openingStock: Number.isFinite(parsedOpening) ? parsedOpening : -1,
      minStockLevel: Number.isFinite(parsedMinStock) ? parsedMinStock : -1,
      description: description.trim(),
      allowSimilarCreateConfirmed
    };
  }, [
    candidate,
    sku,
    name,
    category,
    subcategory,
    unit,
    barcode,
    purchasePriceInput,
    sellingPriceInput,
    openingStockInput,
    minStockInput,
    description,
    allowSimilarCreateConfirmed
  ]);

  const validation = useMemo(() => {
    if (!currentDraft) return null;
    return validateDiscoveredProductDraft(currentDraft, existingProducts, shopId);
  }, [currentDraft, existingProducts, shopId]);

  if (!candidate || !currentDraft || !validation) return null;

  const canCreateNow = validation.isValid && !isSubmitting;

  const handleSaveDetails = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveDraftOnly(currentDraft);
    onOpenChange(false);
  };

  const handleCreateClick = async () => {
    if (!canCreateNow) return;
    await onCreateImmediately(currentDraft);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[640px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold tracking-tight text-slate-900">
            Complete New Product Details
          </DialogTitle>
          <p className="text-xs text-slate-500">
            Linked to {candidate.salesRecordCount} sales{' '}
            {candidate.salesRecordCount === 1 ? 'record' : 'records'} ·{' '}
            <span className="tabular-nums font-medium">{candidate.totalQuantitySold}</span> units sold
            (sales quantity will not be added to stock)
          </p>
        </DialogHeader>

        <form onSubmit={handleSaveDetails} className="space-y-4 pt-2">
          {validation.duplicateMatches.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 space-y-2.5">
              <div className="flex items-start gap-2 text-xs text-amber-900 font-semibold">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p>
                    {validation.hasHardDuplicate
                      ? 'Duplicate product detected in your catalog'
                      : 'Possible duplicate product detected in your catalog'}
                  </p>
                  <p className="font-normal text-amber-800 mt-0.5">
                    Link these sales rows to the existing catalog item instead of creating a duplicate.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                {validation.duplicateMatches.slice(0, 3).map((dup) => (
                  <div
                    key={dup.product.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        {dup.product.name}
                      </p>
                      <p className="text-[11px] text-slate-500 font-mono truncate">
                        SKU: {dup.product.sku} · {dup.product.category} · {dup.product.uom} · ₹
                        {Number(dup.product.sellingPrice ?? dup.product.unitPrice ?? 0).toFixed(2)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        onLinkToExisting(candidate.groupKey, dup.product);
                        onOpenChange(false);
                      }}
                      className="h-8 text-xs font-semibold border-teal-300 text-teal-700 hover:bg-teal-50 whitespace-nowrap shrink-0 gap-1.5"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      Link to Existing
                    </Button>
                  </div>
                ))}
              </div>

              {!validation.hasHardDuplicate && (
                <label className="flex items-center gap-2 text-xs text-amber-900 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={allowSimilarCreateConfirmed}
                    onChange={(e) => setAllowSimilarCreateConfirmed(e.target.checked)}
                    className="rounded border-amber-400 text-teal-600 focus:ring-teal-500"
                  />
                  <span>This is a distinct product variant — allow creating a new catalog entry</span>
                </label>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold text-slate-700">SKU Code *</Label>
                {!candidate.sourceSkuPreserved && (
                  <button
                    type="button"
                    onClick={() => setSku(generateCandidateSku(name))}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:text-teal-800"
                  >
                    <Sparkles className="w-3 h-3" />
                    Suggest SKU
                  </button>
                )}
              </div>
              <Input
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="e.g. KIR-OATS-073"
                className="h-10 font-mono text-sm"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Product Name *</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Maggi Oats Noodles 73g"
                className="h-10 text-sm"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Category *</Label>
              <MDMSelect
                value={category}
                onValueChange={(val) => {
                  setCategory(val);
                  setSubcategory('');
                }}
                options={categories}
                placeholder="Select category"
                searchPlaceholder="Search category..."
                allowAdd={true}
                onAdd={addCategory}
                addLabel="Add Category"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Sub-category</Label>
              <MDMSelect
                value={subcategory}
                onValueChange={(val) => setSubcategory(val)}
                options={filteredSubcategories}
                placeholder={category ? 'Optional sub-category' : 'Select category first'}
                searchPlaceholder="Search sub-category..."
                disabled={!category}
                allowAdd={true}
                onAdd={(val) => addSubcategory(val, category, category)}
                addLabel="Add Sub-category"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Unit / UOM *</Label>
              <MDMSelect
                value={unit}
                onValueChange={(val) => setUnit(val)}
                options={uoms}
                placeholder="Select unit"
                searchPlaceholder="Search unit..."
                allowAdd={true}
                onAdd={addUOM}
                addLabel="Add Unit"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Purchase Price (₹) *</Label>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={purchasePriceInput}
                onChange={(e) => setPurchasePriceInput(e.target.value)}
                placeholder="Enter cost price"
                className="h-10 tabular-nums text-sm"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Selling Price (₹) *</Label>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                value={sellingPriceInput}
                onChange={(e) => setSellingPriceInput(e.target.value)}
                placeholder="Enter selling price"
                className="h-10 tabular-nums text-sm"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Opening Stock</Label>
              <Input
                type="number"
                step="any"
                min="0"
                value={openingStockInput}
                onChange={(e) => setOpeningStockInput(e.target.value)}
                className="h-10 tabular-nums text-sm"
              />
              <p className="text-[11px] text-slate-500">
                Defaults to 0. Only enter physical stock currently on shelf.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Min Stock Alert</Label>
              <Input
                type="number"
                step="any"
                min="0"
                value={minStockInput}
                onChange={(e) => setMinStockInput(e.target.value)}
                className="h-10 tabular-nums text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Barcode (Optional)</Label>
              <Input
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder="EAN / UPC"
                className="h-10 font-mono text-sm"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-700">Description (Optional)</Label>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional product notes"
              className="h-10 text-sm"
            />
          </div>

          {validation.missingFields.length > 0 && (
            <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
              Required before creating:{' '}
              <span className="font-semibold text-slate-900">
                {validation.missingFields.join(', ')}
              </span>
            </p>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2 pt-3 border-t border-slate-200">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="h-10 whitespace-nowrap shrink-0"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="outline"
              disabled={isSubmitting}
              className="h-10 whitespace-nowrap shrink-0"
            >
              Save Details
            </Button>
            <Button
              type="button"
              disabled={!canCreateNow}
              onClick={handleCreateClick}
              className="h-10 bg-teal-600 hover:bg-teal-700 text-white whitespace-nowrap shrink-0 gap-1.5"
            >
              {isSubmitting ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4" />
              )}
              Create Product
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
