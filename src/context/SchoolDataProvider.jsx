
import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import { onAuthStateChanged } from "firebase/auth";
import { auth } from "../firebase";

import {
  COLLECTIONS,
  startAllSync,
} from "../lib/syncService";

import {
  getAllLocalData,
  clearLocalRecords,
} from "../lib/localDB";

const SchoolDataContext = createContext(null);

const initialSyncProgress = {
  loaded: 0,
  processed: 0,
  total: COLLECTIONS.length,
  failed: [],
  completedNames: [],
  percentage: 0,
};

const initialPhotoProgress = {
  total: 0,
  completed: 0,
  failed: 0,
  remaining: 0,
  percentage: 0,
  loading: false,
};

export function SchoolDataProvider({ children }) {
  const [data, setData] = useState({});
  const [loading, setLoading] = useState(true);

  const [syncStatus, setSyncStatus] = useState("connecting");

  const [initialSyncComplete, setInitialSyncComplete] =
    useState(false);

  const [syncProgress, setSyncProgress] = useState(
    initialSyncProgress
  );

  const [photoProgress, setPhotoProgress] = useState(
    initialPhotoProgress
  );

  const generationRef = useRef(0);
  const stopSyncRef = useRef(null);

  useEffect(() => {
    let active = true;

    const unsubscribeAuth = onAuthStateChanged(
      auth,
      async (user) => {
        const currentGeneration = ++generationRef.current;

        // Previous Firebase listeners stop.
        if (stopSyncRef.current) {
          stopSyncRef.current();
          stopSyncRef.current = null;
        }

        if (!active) return;

        setInitialSyncComplete(false);
        setSyncProgress(initialSyncProgress);
        setPhotoProgress(initialPhotoProgress);

        if (!user) {
          setLoading(false);
          setData({});
          setSyncStatus("disconnected");

          try {
            await clearLocalRecords();
          } catch (error) {
            console.error("Local data clear failed:", error);
          }

          return;
        }

        setLoading(true);
        setSyncStatus("connecting");

        try {
          // Pehle local IndexedDB data load karo.
          const localData = await getAllLocalData(COLLECTIONS);

          if (
            !active ||
            currentGeneration !== generationRef.current
          ) {
            return;
          }

          setData(localData);
          setLoading(false);
          setSyncStatus("syncing");

          console.log("Local data loaded");

          // Firebase live sync start.
          const stop = startAllSync(
            // 1. Collection update callback
            (collectionName, updatedData) => {
              if (
                !active ||
                currentGeneration !== generationRef.current
              ) {
                return;
              }

              setData((previous) => ({
                ...previous,
                [collectionName]: updatedData,
              }));
            },

            // 2. Error callback
            (collectionName, error) => {
              if (
                !active ||
                currentGeneration !== generationRef.current
              ) {
                return;
              }

              console.error(
                "Collection sync error:",
                collectionName,
                error
              );

              setSyncStatus("error");
            },

            // 3. All initial collections completed
            (result) => {
              if (
                !active ||
                currentGeneration !== generationRef.current
              ) {
                return;
              }

              const completed = result?.completed || [];
              const failed = result?.failed || [];

              setSyncProgress((previous) => ({
                ...previous,
                loaded: completed.length,
                processed: completed.length + failed.length,
                total: COLLECTIONS.length,
                failed,
                completedNames: completed,
                percentage: 100,
              }));

              setInitialSyncComplete(true);

              setSyncStatus(
                failed.length === 0 ? "connected" : "error"
              );
            },

            // 4. Student photo progress
            (progress) => {
              if (
                !active ||
                currentGeneration !== generationRef.current
              ) {
                return;
              }

              setPhotoProgress({
                total: progress.total ?? 0,
                completed: progress.completed ?? 0,
                failed: progress.failed ?? 0,
                remaining: progress.remaining ?? 0,
                percentage: progress.percentage ?? 0,
                loading: progress.loading ?? false,
              });
            },

            // 5. Live collection progress
            (progress) => {
              if (
                !active ||
                currentGeneration !== generationRef.current
              ) {
                return;
              }

              setSyncProgress({
                loaded: progress.loaded ?? 0,
                processed: progress.processed ?? 0,
                total: progress.total ?? COLLECTIONS.length,
                failed: progress.failed ?? [],
                completedNames: progress.completedNames ?? [],
                percentage: progress.percentage ?? 0,
              });

              console.log(
                "School Data Progress:",
                progress.processed,
                "/",
                progress.total
              );
            }
          );

          if (
            active &&
            currentGeneration === generationRef.current
          ) {
            stopSyncRef.current = stop;
          } else {
            stop();
          }
        } catch (error) {
          console.error("School data initialization error:", error);

          if (
            active &&
            currentGeneration === generationRef.current
          ) {
            setSyncStatus("error");
            setLoading(false);
          }
        }
      }
    );

    return () => {
      active = false;
      generationRef.current++;

      unsubscribeAuth();

      if (stopSyncRef.current) {
        stopSyncRef.current();
        stopSyncRef.current = null;
      }
    };
  }, []);

  const value = {
    data,
    loading,
    syncStatus,
    initialSyncComplete,
    syncProgress,
    photoProgress,
  };

  return (
    <SchoolDataContext.Provider value={value}>
      {children}
    </SchoolDataContext.Provider>
  );
}

export function useSchoolData() {
  const context = useContext(SchoolDataContext);

  if (!context) {
    throw new Error(
      "useSchoolData must be used inside SchoolDataProvider"
    );
  }

  return context;
}

export default SchoolDataProvider;
