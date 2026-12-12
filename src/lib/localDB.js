
import Dexie from "dexie";
import { projectId } from "../firebase";

export const localDB = new Dexie(`VTechPro_${projectId}`);

// Version 1: Existing school records
localDB.version(1).stores({
  records: "key, collection, docId",
});

// Version 2: Student photo cache
localDB.version(2).stores({
  records: "key, collection, docId",
  photos: "studentId, photoURL, updatedAt",
});

// Get all records of a collection
export async function getLocalCollection(name) {
  return localDB.records
    .where("collection")
    .equals(name)
    .toArray();
}

// Get all local school data
export async function getAllLocalData(collections) {
  const result = {};

  for (const name of collections) {
    result[name] = await getLocalCollection(name);
  }

  return result;
}

// Get cached student photo
export async function getLocalStudentPhoto(studentId) {
  if (!studentId) return null;

  const photo = await localDB.photos.get(studentId);

  return photo?.blob || null;
}

// Save student photo
export async function saveLocalStudentPhoto(
  studentId,
  photoURL,
  blob
) {
  if (!studentId || !photoURL || !blob) {
    throw new Error("Student ID, photo URL and blob are required");
  }

  await localDB.photos.put({
    studentId,
    photoURL,
    blob,
    updatedAt: Date.now(),
  });
}

// Clear only school records.
// Student photos will remain saved.
export async function clearLocalRecords() {
  await localDB.transaction(
    "rw",
    localDB.records,
    async () => {
      await localDB.records.clear();
    }
  );

  console.log("School records cleared. Photos preserved.");
}

// Clear everything, including student photos.
// Use this only when you intentionally want a full reset.
export async function clearLocalDatabase() {
  await localDB.transaction(
    "rw",
    localDB.records,
    localDB.photos,
    async () => {
      await localDB.records.clear();
      await localDB.photos.clear();
    }
  );

  console.log("Complete local database cleared.");
}

// Get photo cache statistics
export async function getPhotoCacheStats() {
  const total = await localDB.photos.count();

  return {
    total,
  };
}
