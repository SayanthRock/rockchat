import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, GithubAuthProvider, type Auth } from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";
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
  auth = getAuth(app); db = getFirestore(app); storage = getStorage(app);
}
export { app, auth, db, storage };
export const googleProvider = new GoogleAuthProvider();
export const githubProvider = new GithubAuthProvider();
