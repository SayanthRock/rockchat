import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, type Auth } from "firebase/auth";
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from "firebase/firestore";
import { getStorage, type FirebaseStorage } from "firebase/storage";
export const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};
export const vapidKey = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY || "";
export const missingConfig = Object.entries(firebaseConfig).filter(([, v]) => !v).map(([k]) => k);
export const firebaseConfigured = missingConfig.length === 0;
let app: FirebaseApp | null = null, auth: Auth | null = null, db: Firestore | null = null, storage: FirebaseStorage | null = null;
if (firebaseConfigured) {
  app = getApps()[0] ?? initializeApp(firebaseConfig as Record<string, string>);
  auth = getAuth(app);
  // Offline-first chat cache: already-loaded chats stay readable offline and
  // writes queue until reconnect. Browser-only; server rendering keeps the
  // plain client so no IndexedDB is touched during SSR.
  if (typeof window !== "undefined") {
    try {
      db = initializeFirestore(app, {
        localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
      });
    } catch {
      db = getFirestore(app);
    }
    // App Check is opt-in: it only starts when the owner has registered the
    // web app in Firebase Console and set the (public) site key in Vercel
    // env. Enforcement stays OFF in Console until metrics look clean, so
    // this can never lock real users out by itself.
    const appCheckSiteKey = process.env.NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY || "";
    if (appCheckSiteKey) {
      import("firebase/app-check")
        .then(({ initializeAppCheck, ReCaptchaV3Provider }) => {
          initializeAppCheck(app as FirebaseApp, {
            provider: new ReCaptchaV3Provider(appCheckSiteKey),
            isTokenAutoRefreshEnabled: true,
          });
        })
        .catch(() => {});
    }
  } else {
    db = getFirestore(app);
  }
  storage = getStorage(app);
}
export { app, auth, db, storage };
export const googleProvider = new GoogleAuthProvider();
