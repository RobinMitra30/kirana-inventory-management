import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, User, signInWithEmailAndPassword, signOut, GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { doc, getDoc, setDoc, writeBatch } from 'firebase/firestore';
import { auth, db } from './firebase';
import { UserProfile, Shop, ShopRole } from '../types';

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  shop: Shop | null;
  loading: boolean;
  needsOnboarding: boolean;
  login: (username: string, password: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  createShop: (shopData: { shopName: string; phone: string; address?: string }) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [shop, setShop] = useState<Shop | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    return onAuthStateChanged(auth, async (authUser) => {
      try {
        setUser(authUser);
        if (authUser) {
          const userRef = doc(db, 'users', authUser.uid);
          try {
            const userDoc = await getDoc(userRef);
            if (userDoc.exists()) {
              const currentProfile = userDoc.data() as UserProfile;
              setProfile(currentProfile);

              if (currentProfile.shopId) {
                try {
                  const shopRef = doc(db, 'shops', currentProfile.shopId);
                  const shopDoc = await getDoc(shopRef);
                  if (shopDoc.exists()) {
                    setShop(shopDoc.data() as Shop);
                  } else {
                    setShop(null);
                  }
                } catch (shopErr) {
                  setShop(null);
                }
              } else {
                setShop(null);
              }
            } else {
              setProfile(null);
              setShop(null);
            }
          } catch (profileErr) {
            console.log("User profile not found or pending onboarding:", profileErr);
            setProfile(null);
            setShop(null);
          }
        } else {
          setProfile(null);
          setShop(null);
        }
      } catch (err) {
        console.error("Auth context error:", err);
      } finally {
        setLoading(false);
      }
    });
  }, []);

  const createShop = async (shopData: { shopName: string; phone: string; address?: string }) => {
    if (!user) throw new Error("No authenticated user");

    const shopId = 'shop_' + Math.random().toString(36).substring(2, 11) + '_' + Date.now();
    const membershipId = `${shopId}_${user.uid}`;
    const now = new Date().toISOString();

    const shopPayload: Shop = {
      shopId,
      shopName: shopData.shopName.trim(),
      ownerUid: user.uid,
      phone: shopData.phone.trim(),
      address: shopData.address?.trim() || '',
      createdAt: now,
      updatedAt: now,
      status: 'ACTIVE'
    };

    const profilePayload: UserProfile = {
      uid: user.uid,
      email: user.email || '',
      name: user.displayName || user.email?.split('@')[0] || 'Shop Owner',
      shopId,
      role: ShopRole.OWNER,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now
    };

    const membershipPayload = {
      shopId,
      uid: user.uid,
      role: ShopRole.OWNER,
      status: 'ACTIVE',
      createdAt: now
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'shops', shopId), shopPayload);
    batch.set(doc(db, 'users', user.uid), profilePayload);
    batch.set(doc(db, 'shopMemberships', membershipId), membershipPayload);

    await batch.commit();

    setShop(shopPayload);
    setProfile(profilePayload);
  };

  const login = async (username: string, password: string) => {
    const trimmed = username.trim();
    if (!trimmed) {
      throw new Error("Invalid username or email");
    }
    let email: string;
    if (trimmed.includes('@')) {
      email = trimmed.toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error("Invalid email address");
      }
    } else {
      const sanitizedUsername = trimmed.toLowerCase().replace(/[^a-z0-9_]/g, '');
      if (!sanitizedUsername) {
        throw new Error("Invalid username");
      }
      email = `${sanitizedUsername}@system.local`;
    }
    await signInWithEmailAndPassword(auth, email, password);
  };

  const loginWithGoogle = async () => {
    const provider = new GoogleAuthProvider();
    await signInWithPopup(auth, provider);
  };

  const logout = () => signOut(auth);

  const needsOnboarding = Boolean(user && (!profile?.shopId || !shop));

  return (
    <AuthContext.Provider value={{ user, profile, shop, loading, needsOnboarding, login, loginWithGoogle, logout, createShop }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
