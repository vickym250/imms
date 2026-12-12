
import { collection, onSnapshot } from "firebase/firestore";
import { db, projectId } from "../firebase";
import { localDB } from "./localDB";
import { cacheAllStudentPhotos } from "./photoCache";

export const COLLECTIONS = [
  "students",
  "teachers",
  "classes",
  "sections",
  "subjects",
  "attendance",
  "fees",
  "fee_master",
  "feesManage",
  "fee_plans",
  "timetable",
  "Timetables",
  "settings",
  "allschooladmin",
];

export function startAllSync(
  onUpdate,
  onError,
  onReady,
  onPhotoProgress,
  onCollectionProgress
) {
  let stopped = false;
  let readyCalled = false;

  const unsubscribers = [];
  const completed = new Set();
  const failed = new Set();

  let photoSyncStarted = false;

  const notifyCollectionProgress = () => {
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
        : 0,
    });
  };

  const notifyReady = () => {
    if (stopped || readyCalled) return;

    const processed = completed.size + failed.size;

    if (processed !== COLLECTIONS.length) return;

    readyCalled = true;

    const result = {
      completed: [...completed],
      failed: [...failed],
    };

    console.log("INITIAL SYNC FINISHED", result);

    onReady?.(result);

    // Photo sync sirf ek baar start hoga.
    if (!photoSyncStarted) {
      photoSyncStarted = true;
      startPhotos();
    }
  };

  const markCompleted = (name) => {
    if (stopped || completed.has(name) || failed.has(name)) return;

    completed.add(name);

    console.log(
      `Initial Collection Sync: ${completed.size}/${COLLECTIONS.length}`,
      name
    );

    notifyCollectionProgress();
    notifyReady();
  };

  const markFailed = (name, error) => {
    if (stopped || completed.has(name) || failed.has(name)) return;

    failed.add(name);

    console.error(`Sync failed: ${name}`, error);

    onError?.(name, error);

    notifyCollectionProgress();
    notifyReady();
  };

  // Firestore document changes ko IndexedDB me save karna.
  const saveSnapshot = async (name, snapshot) => {
    if (stopped) return;

    const changes = snapshot.docChanges();

    await localDB.transaction("rw", localDB.records, async () => {
      for (const change of changes) {
        if (stopped) return;

        const docId = change.doc.id;
        const key = `${name}_${docId}`;

        if (change.type === "removed") {
          await localDB.records.delete(key);
          continue;
        }

        await localDB.records.put({
          key,
          collection: name,
          docId,
          ...change.doc.data(),
        });
      }
    });

    if (stopped) return;

    // Latest complete collection data UI ko dena.
    const localData = await localDB.records
      .where("collection")
      .equals(name)
      .toArray();

    if (stopped) return;

    onUpdate?.(name, localData);
  };

  // Har collection ka listener.
  const startCollectionSync = (name) => {
    let firstSnapshot = true;
    let writeQueue = Promise.resolve();

    console.log("Listening:", name);

    const unsubscribe = onSnapshot(
      collection(db, name),
      (snapshot) => {
        if (stopped) return;

        const isInitialSnapshot = firstSnapshot;
        firstSnapshot = false;

        writeQueue = writeQueue
          .then(async () => {
            if (stopped) return;

            await saveSnapshot(name, snapshot);

            if (stopped) return;

            if (isInitialSnapshot) {
              markCompleted(name);
            }
          })
          .catch((error) => {
            if (isInitialSnapshot) {
              markFailed(name, error);
            } else {
              console.error(
                `Realtime update failed: ${name}`,
                error
              );
            }
          });
      },
      (error) => {
        markFailed(name, error);
      }
    );

    unsubscribers.push(unsubscribe);
  };

  // Initial collection listeners start.
  const start = () => {
    console.log("Firebase Sync Started");
    console.log("Firebase Project:", projectId);

    notifyCollectionProgress();

    COLLECTIONS.forEach((name) => {
      if (stopped) return;

      startCollectionSync(name);
    });
  };

  // Student photos cache.
  const startPhotos = async () => {
    if (stopped) return;

    try {
      const students = await localDB.records
        .where("collection")
        .equals("students")
        .toArray();

      if (stopped) return;

      const photoStudents = students.filter((student) => {
        const photoURL =
          student.photoURL ||
          student.photoUrl ||
          student.photo ||
          student.image ||
          student.imageUrl;

        return Boolean(photoURL);
      });

      if (photoStudents.length === 0) {
        onPhotoProgress?.({
          total: 0,
          completed: 0,
          failed: 0,
          remaining: 0,
          percentage: 100,
          loading: false,
        });

        return;
      }

      await cacheAllStudentPhotos(
        photoStudents,
        (progress) => {
          if (stopped) return;

          onPhotoProgress?.({
            total: progress.total ?? 0,
            completed: progress.completed ?? 0,
            failed: progress.failed ?? 0,
            remaining: progress.remaining ?? 0,
            percentage: progress.percentage ?? 0,
            loading: progress.loading ?? true,
          });
        }
      );
    } catch (error) {
      console.error("Photo sync failed:", error);

      onPhotoProgress?.({
        total: 0,
        completed: 0,
        failed: 0,
        remaining: 0,
        percentage: 100,
        loading: false,
      });
    }
  };

  start();

  // Cleanup function.
  return () => {
    stopped = true;

    unsubscribers.forEach((unsubscribe) => {
      try {
        unsubscribe();
      } catch (error) {
        console.error("Unsubscribe error:", error);
      }
    });

    console.log("Firebase Sync Stopped");
  };
}
