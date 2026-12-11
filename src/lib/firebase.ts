"use client";
import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, type Firestore } from "firebase/firestore";

export type FirebaseConfig = { apiKey: string; authDomain: string; projectId: string; storageBucket?: string; messagingSenderId?: string; appId: string };

/**
 * Reads the web-app config that Firebase shows under Project settings → Your apps.
 * Accepts the pasted snippet as JSON or as the JavaScript object Firebase displays
 * (`const firebaseConfig = { apiKey: "...", ... };`).
 */
export function parseFirebaseConfig(raw: string | undefined | null): FirebaseConfig | null {
  if (!raw || !raw.trim()) return null;
  const get = (k: string) => new RegExp(`["']?${k}["']?\\s*:\\s*["']([^"']+)["']`).exec(raw)?.[1];
  const cfg = { apiKey: get("apiKey"), authDomain: get("authDomain"), projectId: get("projectId"), storageBucket: get("storageBucket"), messagingSenderId: get("messagingSenderId"), appId: get("appId") };
  if (!cfg.apiKey || !cfg.projectId || !cfg.appId || !cfg.authDomain) return null;
  return cfg as FirebaseConfig;
}

export const FIREBASE_CONFIG = parseFirebaseConfig(process.env.NEXT_PUBLIC_FIREBASE_CONFIG);
export const DEMO_MODE = process.env.NEXT_PUBLIC_DEMO === "1";

let cached: { app: FirebaseApp; auth: Auth; db: Firestore } | null = null;

export function firebase() {
  if (cached) return cached;
  if (!FIREBASE_CONFIG) throw new Error("Firebase is not configured");
  const app = getApps()[0] ?? initializeApp(FIREBASE_CONFIG);
  const auth = getAuth(app);
  let db: Firestore;
  try {
    db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }), ignoreUndefinedProperties: true });
  } catch {
    // Private browsing / unsupported IndexedDB: fall back to memory cache.
    db = initializeFirestore(app, { ignoreUndefinedProperties: true });
  }
  cached = { app, auth, db };
  return cached;
}
