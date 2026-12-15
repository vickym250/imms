
import { collection, onSnapshot } from "firebase/firestore";
import { db, projectId, storage } from "../firebase";

import { localDB } from "./localDB";

import {
  cacheAllStudentPhotos,
} from "./photoCache";

import {
  cacheFirebaseFolder,
} from "./localDB";

// =====================================
// FIREBASE COLLECTIONS
// =====================================

export const COLLECTIONS = [
  "bus_fees",
  "classes",
  "fee_master",
  "fee_plans",
  "fee_settings",
  "parents",
  "school_config",
  "sessions",
  "settings",
  "students",
  "subject_mappings",
  "teachers",
  "timetablePeriods",
  "users",
  "feesManage",
];

// =====================================
// START ALL SYNC
// =====================================

export function startAllSync(
  onUpdate,
  onError,
  onReady,
  onPhotoProgress,
  onCollectionProgress,
  onAssetProgress
) {
  let stopped = false;
  let readyCalled = false;
  let photoSyncStarted = false;
  let assetSyncStarted = false;

  const unsubscribers = [];
  const completed = new Set();
  const failed = new Set();
  const queues = new Map();

  // =====================================
  // PROGRESS
  // =====================================

  const notifyProgress = () => {
    if (stopped) return;

    const loaded = completed.size;
    const total = COLLECTIONS.length;
    const processed = loaded + failed.size;

    onCollectionProgress?.({
      loaded,
      processed,
      total,
      failed: [...failed],
      completedNames: [...completed],
      percentage: total
        ? Math.round((processed / total) * 100)
        : 100,
    });
  };

  // =====================================
  // READY
  // =====================================

  const notifyReady = () => {
    if (stopped || readyCalled) return;

    if (completed.size + failed.size !== COLLECTIONS.length) {
      return;
    }

    readyCalled = true;

    onReady?.({
      completed: [...completed],
      failed: [...failed],
    });

    startPhotos();
    startSchoolAssets();
  };

  const markCompleted = (name) => {
    if (stopped || completed.has(name) || failed.has(name)) return;

    completed.add(name);

    notifyProgress();
    notifyReady();
  };

  const markFailed = (name, error) => {
    if (stopped || completed.has(name) || failed.has(name)) return;

    failed.add(name);

    console.error(`Collection sync failed: ${name}`, error);

    onError?.(name, error);

    notifyProgress();
    notifyReady();
  };

  // =====================================
  // PUBLISH COLLECTION DATA
  // =====================================

  const publishCollection = async (name) => {
    if (stopped) return;

    const records = await localDB.records
      .where("collection")
      .equals(name)
      .toArray();

    if (!stopped) {
      onUpdate?.(name, records);
    }
  };

  // =====================================
  // INITIAL FULL SYNC
  // =====================================

  const initialSync = async (name, snapshot) => {
    await localDB.transaction(
      "rw",
      localDB.records,
      async () => {
        await localDB.records
          .where("collection")
          .equals(name)
          .delete();

        const records = snapshot.docs.map((item) => ({
          ...item.data(),
          key: `${name}__${item.id}`,
          collection: name,
          docId: item.id,
        }));

        if (records.length > 0) {
          await localDB.records.bulkPut(records);
        }
      }
    );

    if (!stopped) {
      await publishCollection(name);
    }
  };

  // =====================================
  // LIVE CHANGES
  // =====================================

  const liveSync = async (name, snapshot) => {
    await localDB.transaction(
      "rw",
      localDB.records,
      async () => {
        for (const change of snapshot.docChanges()) {
          if (stopped) return;

          const docId = change.doc.id;
          const key = `${name}__${docId}`;

          if (change.type === "removed") {
            await localDB.records.delete(key);

            console.log("LOCAL DELETE:", name, docId);
          } else {
            await localDB.records.put({
              ...change.doc.data(),
              key,
              collection: name,
              docId,
            });

            console.log(
              "LOCAL SAVE:",
              change.type,
              name,
              docId
            );
          }
        }
      }
    );

    if (!stopped) {
      await publishCollection(name);

      // New or updated student photo URLs
      if (name === "students") {
        startPhotos();
      }
    }
  };

  // =====================================
  // QUEUE SNAPSHOT PROCESSING
  // =====================================

  const enqueue = (name, task) => {
    const previous = queues.get(name) || Promise.resolve();

    const next = previous
      .catch((error) => {
        console.error("Previous sync queue error:", name, error);
      })
      .then(async () => {
        if (!stopped) {
          await task();
        }
      });

    queues.set(name, next);

    return next;
  };

  // =====================================
  // COLLECTION LISTENER
  // =====================================

  const startCollection = (name) => {
    let firstSnapshot = true;

    const unsubscribe = onSnapshot(
      collection(db, name),

      (snapshot) => {
        if (stopped) return;

        const initial = firstSnapshot;
        firstSnapshot = false;

        enqueue(name, async () => {
          if (initial) {
            await initialSync(name, snapshot);
            markCompleted(name);
          } else {
            await liveSync(name, snapshot);
          }
        }).catch((error) => {
          if (initial) {
            markFailed(name, error);
          } else if (!stopped) {
            onError?.(name, error);
          }
        });
      },

      (error) => {
        markFailed(name, error);
      }
    );

    unsubscribers.push(unsubscribe);
  };

  // =====================================
  // STUDENT PHOTO SYNC
  // =====================================

  let photoSyncRunning = false;
  let photoSyncPending = false;

  const startPhotos = async () => {
    if (stopped) return;

    if (photoSyncRunning) {
      photoSyncPending = true;
      return;
    }

    photoSyncRunning = true;
    photoSyncStarted = true;

    try {
      do {
        photoSyncPending = false;

        const students = await localDB.records
          .where("collection")
          .equals("students")
          .toArray();

        if (stopped) return;

        const photoStudents = students.filter((student) => {
          const url =
            student.photoURL ||
            student.photoUrl ||
            student.photo ||
            student.image ||
            student.imageUrl;

          return Boolean(url);
        });

        if (!photoStudents.length) {
          onPhotoProgress?.({
            total: 0,
            completed: 0,
            failed: 0,
            remaining: 0,
            percentage: 100,
            loading: false,
          });

          continue;
        }

        onPhotoProgress?.({
          total: photoStudents.length,
          completed: 0,
          failed: 0,
          remaining: photoStudents.length,
          percentage: 0,
          loading: true,
        });

        await cacheAllStudentPhotos(
          photoStudents,
          (progress) => {
            if (stopped) return;

            onPhotoProgress?.({
              ...progress,
              loading: progress.remaining > 0,
            });
          }
        );
      } while (photoSyncPending && !stopped);
    } catch (error) {
      console.error("Student photo sync error:", error);
      onError?.("student_photos", error);
    } finally {
      photoSyncRunning = false;
    }
  };

  // =====================================
  // SCHOOL ASSETS SYNC
  // =====================================

  const startSchoolAssets = async (forceRefresh = false) => {
    if (stopped || assetSyncStarted) return;

    assetSyncStarted = true;

    try {
      onAssetProgress?.({
        folder: "school_assets",
        loading: true,
        completed: 0,
        total: 0,
        downloaded: 0,
        skipped: 0,
        failed: 0,
      });

      const result = await cacheFirebaseFolder(
        storage,
        "school_assets",
        (progress) => {
          if (stopped) return;

          onAssetProgress?.({
            ...progress,
            loading: progress.completed < progress.total,
          });
        },
        forceRefresh
      );

      if (!stopped) {
        onAssetProgress?.({
          ...result,
          loading: false,
          completed: result.total,
          percentage: 100,
        });

        console.log("School assets cached:", result);
      }
    } catch (error) {
      console.error("School assets sync error:", error);

      onAssetProgress?.({
        folder: "school_assets",
        loading: false,
        error: error.message,
      });

      onError?.("school_assets", error);
    }
  };

  // =====================================
  // MANUAL ASSET REFRESH
  // =====================================

  const refreshSchoolAssets = async () => {
    if (stopped) return;

    assetSyncStarted = false;

    await startSchoolAssets(true);
  };

  // =====================================
  // START LISTENERS
  // =====================================

  console.log("Firebase sync started:", projectId);

  notifyProgress();

  COLLECTIONS.forEach((name) => {
    if (!stopped) {
      startCollection(name);
    }
  });

  // =====================================
  // STOP LISTENERS
  // =====================================

  const stopSync = () => {
    stopped = true;

    unsubscribers.forEach((unsubscribe) => {
      unsubscribe();
    });

    console.log("Firebase sync stopped");
  };

  // Optional manual refresh function
  stopSync.refreshSchoolAssets = refreshSchoolAssets;

  return stopSync;
}
