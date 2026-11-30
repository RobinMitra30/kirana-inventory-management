import { useState, useEffect, useMemo } from "react";
import { MDMService } from "@/services/store";
import { MDMCategory, MDMSubcategory, MDMMaterialType, MDMUOM, MDMSize } from "@/types";

// Constant Retail Grocery Defaults
export const DEFAULT_CATEGORIES = [
  { id: "Grocery", name: "Grocery" },
  { id: "Dairy Products", name: "Dairy Products" },
  { id: "Beverages", name: "Beverages" },
  { id: "Snacks and Packaged Foods", name: "Snacks and Packaged Foods" },
  { id: "Personal Care", name: "Personal Care" },
  { id: "Household Essentials", name: "Household Essentials" },
  { id: "Frozen Foods", name: "Frozen Foods" },
  { id: "Fruits and Vegetables", name: "Fruits and Vegetables" },
  { id: "Bakery Products", name: "Bakery Products" },
  { id: "Spices and Masalas", name: "Spices and Masalas" }
];

export const DEFAULT_SUBCATEGORIES = [
  // Grocery
  { id: "Atta & Flour", name: "Atta & Flour", categoryId: "Grocery", categoryName: "Grocery" },
  { id: "Rice & Grains", name: "Rice & Grains", categoryId: "Grocery", categoryName: "Grocery" },
  { id: "Dals & Pulses", name: "Dals & Pulses", categoryId: "Grocery", categoryName: "Grocery" },
  { id: "Sugar & Jaggery", name: "Sugar & Jaggery", categoryId: "Grocery", categoryName: "Grocery" },
  { id: "Salt", name: "Salt", categoryId: "Grocery", categoryName: "Grocery" },
  { id: "Edible Oils", name: "Edible Oils", categoryId: "Grocery", categoryName: "Grocery" },
  { id: "Ghee", name: "Ghee", categoryId: "Grocery", categoryName: "Grocery" },
  
  // Dairy Products
  { id: "Milk", name: "Milk", categoryId: "Dairy Products", categoryName: "Dairy Products" },
  { id: "Butter & Cheese", name: "Butter & Cheese", categoryId: "Dairy Products", categoryName: "Dairy Products" },
  { id: "Curd & Paneer", name: "Curd & Paneer", categoryId: "Dairy Products", categoryName: "Dairy Products" },
  
  // Beverages
  { id: "Tea", name: "Tea", categoryId: "Beverages", categoryName: "Beverages" },
  { id: "Coffee", name: "Coffee", categoryId: "Beverages", categoryName: "Beverages" },
  { id: "Juices & Drinks", name: "Juices & Drinks", categoryId: "Beverages", categoryName: "Beverages" },
  { id: "Soft Drinks", name: "Soft Drinks", categoryId: "Beverages", categoryName: "Beverages" },
  
  // Snacks and Packaged Foods
  { id: "Biscuits & Cookies", name: "Biscuits & Cookies", categoryId: "Snacks and Packaged Foods", categoryName: "Snacks and Packaged Foods" },
  { id: "Chips & Namkeen", name: "Chips & Namkeen", categoryId: "Snacks and Packaged Foods", categoryName: "Snacks and Packaged Foods" },
  { id: "Chocolates & Sweets", name: "Chocolates & Sweets", categoryId: "Snacks and Packaged Foods", categoryName: "Snacks and Packaged Foods" },
  { id: "Noodles & Pasta", name: "Noodles & Pasta", categoryId: "Snacks and Packaged Foods", categoryName: "Snacks and Packaged Foods" },
  
  // Personal Care
  { id: "Soaps & Body Wash", name: "Soaps & Body Wash", categoryId: "Personal Care", categoryName: "Personal Care" },
  { id: "Shampoos & Hair Care", name: "Shampoos & Hair Care", categoryId: "Personal Care", categoryName: "Personal Care" },
  { id: "Toothpaste & Oral Care", name: "Toothpaste & Oral Care", categoryId: "Personal Care", categoryName: "Personal Care" },
  { id: "Skin Care", name: "Skin Care", categoryId: "Personal Care", categoryName: "Personal Care" },
  
  // Household Essentials
  { id: "Detergent Powders & Liquids", name: "Detergent Powders & Liquids", categoryId: "Household Essentials", categoryName: "Household Essentials" },
  { id: "Dishwashing", name: "Dishwashing", categoryId: "Household Essentials", categoryName: "Household Essentials" },
  { id: "Floor Cleaners", name: "Floor Cleaners", categoryId: "Household Essentials", categoryName: "Household Essentials" },
  { id: "Insect Repellents", name: "Insect Repellents", categoryId: "Household Essentials", categoryName: "Household Essentials" },
  
  // Frozen Foods
  { id: "Ice Creams", name: "Ice Creams", categoryId: "Frozen Foods", categoryName: "Frozen Foods" },
  { id: "Frozen Veggies & Snacks", name: "Frozen Veggies & Snacks", categoryId: "Frozen Foods", categoryName: "Frozen Foods" },
  
  // Fruits and Vegetables
  { id: "Fresh Fruits", name: "Fresh Fruits", categoryId: "Fruits and Vegetables", categoryName: "Fruits and Vegetables" },
  { id: "Fresh Vegetables", name: "Fresh Vegetables", categoryId: "Fruits and Vegetables", categoryName: "Fruits and Vegetables" },
  
  // Bakery Products
  { id: "Bread & Buns", name: "Bread & Buns", categoryId: "Bakery Products", categoryName: "Bakery Products" },
  { id: "Cakes & Rusks", name: "Cakes & Rusks", categoryId: "Bakery Products", categoryName: "Bakery Products" },
  
  // Spices and Masalas
  { id: "Powdered Spices", name: "Powdered Spices", categoryId: "Spices and Masalas", categoryName: "Spices and Masalas" },
  { id: "Whole Spices", name: "Whole Spices", categoryId: "Spices and Masalas", categoryName: "Spices and Masalas" },
  { id: "Blended Masalas", name: "Blended Masalas", categoryId: "Spices and Masalas", categoryName: "Spices and Masalas" }
];

export const DEFAULT_MATERIAL_TYPES = [
  { id: "Packaged Goods", name: "Packaged Goods", subcategoryId: "Biscuits & Cookies", subcategoryName: "Biscuits & Cookies" },
  { id: "Staples", name: "Staples", subcategoryId: "Atta & Flour", subcategoryName: "Atta & Flour" },
  { id: "Dairy", name: "Dairy", subcategoryId: "Milk", subcategoryName: "Milk" },
  { id: "Beverage", name: "Beverage", subcategoryId: "Tea", subcategoryName: "Tea" }
];

export const DEFAULT_UOMS = [
  { id: "Piece", name: "Piece" },
  { id: "Packet", name: "Packet" },
  { id: "Box", name: "Box" },
  { id: "Bottle", name: "Bottle" },
  { id: "Kg", name: "Kg" },
  { id: "Gram", name: "Gram (g)" },
  { id: "Litre", name: "Litre (L)" },
  { id: "Millilitre", name: "Millilitre (ml)" },
  { id: "Dozen", name: "Dozen" },
  { id: "Pack", name: "Pack" },
  { id: "Each", name: "Each" }
];

export const DEFAULT_SIZES = [
  { id: "100 g", name: "100 g", subcategoryId: "Powdered Spices", subcategoryName: "Powdered Spices" },
  { id: "200 g", name: "200 g", subcategoryId: "Powdered Spices", subcategoryName: "Powdered Spices" },
  { id: "500 g", name: "500 g", subcategoryId: "Atta & Flour", subcategoryName: "Atta & Flour" },
  { id: "1 kg", name: "1 kg", subcategoryId: "Atta & Flour", subcategoryName: "Atta & Flour" },
  { id: "5 kg", name: "5 kg", subcategoryId: "Atta & Flour", subcategoryName: "Atta & Flour" },
  { id: "500 ml", name: "500 ml", subcategoryId: "Milk", subcategoryName: "Milk" },
  { id: "1 litre", name: "1 Litre", subcategoryId: "Edible Oils", subcategoryName: "Edible Oils" },
  { id: "6 Pack", name: "6 Pack", subcategoryId: "Soft Drinks", subcategoryName: "Soft Drinks" },
  { id: "12 Pack", name: "12 Pack", subcategoryId: "Biscuits & Cookies", subcategoryName: "Biscuits & Cookies" }
];

export function useMDM() {
  const [dbCategories, setDbCategories] = useState<MDMCategory[]>([]);
  const [dbSubcategories, setDbSubcategories] = useState<MDMSubcategory[]>([]);
  const [dbMaterialTypes, setDbMaterialTypes] = useState<MDMMaterialType[]>([]);
  const [dbUOMs, setDbUOMs] = useState<MDMUOM[]>([]);
  const [dbSizes, setDbSizes] = useState<MDMSize[]>([]);

  // Subscriptions
  useEffect(() => {
    const unsub1 = MDMService.subscribeCategories(setDbCategories);
    const unsub2 = MDMService.subscribeSubcategories(setDbSubcategories);
    const unsub3 = MDMService.subscribeMaterialTypes(setDbMaterialTypes);
    const unsub4 = MDMService.subscribeUOMs(setDbUOMs);
    const unsub5 = MDMService.subscribeSizes(setDbSizes);

    return () => {
      unsub1();
      unsub2();
      unsub3();
      unsub4();
      unsub5();
    };
  }, []);

  // Union with default categories
  const categories = useMemo(() => {
    const result = [...DEFAULT_CATEGORIES];
    dbCategories.forEach(dbC => {
      if (!result.some(r => r.name.toLowerCase() === dbC.name.toLowerCase())) {
        result.push(dbC);
      }
    });
    return result;
  }, [dbCategories]);

  // Union with default subcategories
  const subcategories = useMemo(() => {
    const result = [...DEFAULT_SUBCATEGORIES];
    dbSubcategories.forEach(dbS => {
      if (!result.some(r => r.name.toLowerCase() === dbS.name.toLowerCase() && r.categoryId.toLowerCase() === dbS.categoryId.toLowerCase())) {
        result.push(dbS);
      }
    });
    return result;
  }, [dbSubcategories]);

  // Union with default material types
  const materialTypes = useMemo(() => {
    const result = [...DEFAULT_MATERIAL_TYPES];
    dbMaterialTypes.forEach(dbT => {
      if (!result.some(r => r.name.toLowerCase() === dbT.name.toLowerCase() && r.subcategoryId.toLowerCase() === dbT.subcategoryId.toLowerCase())) {
        result.push(dbT);
      }
    });
    return result;
  }, [dbMaterialTypes]);

  // Union with default UOMs
  const uoms = useMemo(() => {
    const result = [...DEFAULT_UOMS];
    dbUOMs.forEach(dbU => {
      if (!result.some(r => r.name.toLowerCase() === dbU.name.toLowerCase())) {
        result.push(dbU);
      }
    });
    return result;
  }, [dbUOMs]);

  // Union with default sizes
  const sizes = useMemo(() => {
    const result = [...DEFAULT_SIZES];
    dbSizes.forEach(dbS => {
      if (!result.some(r => r.name.toLowerCase() === dbS.name.toLowerCase() && r.subcategoryId.toLowerCase() === dbS.subcategoryId.toLowerCase())) {
        result.push(dbS);
      }
    });
    return result;
  }, [dbSizes]);

  // Addition methods
  const addCategory = async (name: string) => {
    const trimmed = name.trim();
    return await MDMService.addCategory(trimmed);
  };

  const addSubcategory = async (name: string, categoryId: string, categoryName: string) => {
    const trimmed = name.trim();
    return await MDMService.addSubcategory(trimmed, categoryId, categoryName);
  };

  const addMaterialType = async (name: string, subcategoryId: string, subcategoryName: string) => {
    const trimmed = name.trim();
    return await MDMService.addMaterialType(trimmed, subcategoryId, subcategoryName);
  };

  const addUOM = async (name: string) => {
    const trimmed = name.trim();
    return await MDMService.addUOM(trimmed);
  };

  const addSize = async (name: string, subcategoryId: string, subcategoryName: string) => {
    const trimmed = name.trim();
    return await MDMService.addSize(trimmed, subcategoryId, subcategoryName);
  };

  return {
    categories,
    subcategories,
    materialTypes,
    uoms,
    sizes,
    addCategory,
    addSubcategory,
    addMaterialType,
    addUOM,
    addSize
  };
}
