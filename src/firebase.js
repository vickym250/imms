
import { initializeApp } from "firebase/app";

import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager
} from "firebase/firestore";

import { getStorage } from "firebase/storage";
import { getAuth } from "firebase/auth";

// Firebase Configuration
const firebaseConfig = {
   apiKey: "AIzaSyBK4jPgTSPj1zG8X5qpdnB0WtMa8RX_-ag",
  authDomain: "immanuel-mission-school.firebaseapp.com",
  projectId: "immanuel-mission-school",
  storageBucket: "immanuel-mission-school.firebasestorage.app",
  messagingSenderId: "327856469942",
  appId: "1:327856469942:web:3c32c7151c1f7af2227317",
  measurementId: "G-SJXWGQHXKV"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Export Project ID (localDB.js के लिए)
export const projectId = firebaseConfig.projectId;

// Firestore Offline Persistence
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({
    tabManager: persistentMultipleTabManager()
  })
});

// Firebase Storage
export const storage = getStorage(app);

// Firebase Authentication
export const auth = getAuth(app);
