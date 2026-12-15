
import Dexie from "dexie";
import { projectId } from "../firebase";
import {
  ref,
  listAll,
  getBlob,
} from "firebase/storage";

// =====================================
// DATABASE
// =====================================

export const localDB = new Dexie(`VTechPro_${projectId}`);

localDB.version(1).stores({
  records: "key, collection, docId",
});

localDB.version(2).stores({
  records: "key, collection, docId",
  photos: "studentId, photoURL, updatedAt",
});

localDB.version(3).stores({
  records: "key, collection, docId",
  photos: "studentId, photoURL, updatedAt",
  assets: "&path, folder, name, updatedAt",
});

// =====================================
// GET LOCAL DOCUMENT
// =====================================

export async function getLocalDoc(collectionName, documentId) {
  if (!collectionName || !documentId) return null;

  return (
    (await localDB.records.get(
      `${collectionName}__${documentId}`
    )) || null
  );
}

// =====================================
// GET LOCAL COLLECTION
// =====================================

export async function getLocalCollection(collectionName) {
  if (!collectionName) return [];

  return localDB.records
    .where("collection")
    .equals(collectionName)
    .toArray();
}

// =====================================
// GET ALL LOCAL DATA
// =====================================

export async function getAllLocalData(collections = []) {
  const result = {};

  for (const name of collections) {
    result[name] = await getLocalCollection(name);
  }

  return result;
}

// =====================================
// SAVE / UPDATE DOCUMENT
// =====================================

export async function saveLocalDoc(collectionName, documentId, data) {
  if (!collectionName || !documentId) {
    throw new Error("Collection and document ID required");
  }

  const key = `${collectionName}__${documentId}`;

  await localDB.records.put({
    ...data,
    key,
    collection: collectionName,
    docId: String(documentId),
  });
}

// =====================================
// DELETE DOCUMENT
// =====================================

export async function deleteLocalDoc(collectionName, documentId) {
  if (!collectionName || !documentId) return;

  const key = `${collectionName}__${documentId}`;

  await localDB.records.delete(key);
}

// =====================================
// DELETE COLLECTION
// =====================================

export async function deleteLocalCollection(collectionName) {
  if (!collectionName) return;

  await localDB.records
    .where("collection")
    .equals(collectionName)
    .delete();
}

// =====================================
// STUDENT PHOTO CACHE
// =====================================

export async function getLocalStudentPhoto(studentId) {
  if (!studentId) return null;

  const photo = await localDB.photos.get(String(studentId));

  return photo?.blob || null;
}

export async function saveLocalStudentPhoto(
  studentId,
  photoURL,
  blob
) {
  if (!studentId || !photoURL || !blob) {
    throw new Error("Student ID, photo URL and blob required");
  }

  await localDB.photos.put({
    studentId: String(studentId),
    photoURL,
    blob,
    updatedAt: Date.now(),
  });
}

export async function deleteLocalStudentPhoto(studentId) {
  if (!studentId) return;

  await localDB.photos.delete(String(studentId));
}

// =====================================
// GENERIC ASSET CACHE
// =====================================

export async function getLocalAsset(path) {
  if (!path) return null;

  const asset = await localDB.assets.get(path);

  return asset?.blob || null;
}

export async function saveLocalAsset(path, blob, folder = "") {
  if (!path || !blob) {
    throw new Error("Asset path and blob required");
  }

  await localDB.assets.put({
    path,
    folder,
    name: path.split("/").pop(),
    blob,
    contentType: blob.type || "application/octet-stream",
    updatedAt: Date.now(),
  });
}

export async function deleteLocalAsset(path) {
  if (!path) return;

  await localDB.assets.delete(path);
}

// =====================================
// CACHE ONE FIREBASE STORAGE FOLDER
// =====================================

export async function cacheFirebaseFolder(
  storage,
  folderPath,
  onProgress,
  forceRefresh = false
) {
  if (!storage || !folderPath) {
    throw new Error("Storage and folder path required");
  }

  let downloaded = 0;
  let skipped = 0;
  let failed = 0;
  let total = 0;

  async function processFolder(path) {
    const folderRef = ref(storage, path);
    const result = await listAll(folderRef);

    total += result.items.length;

    // Download files
    for (const itemRef of result.items) {
      try {
        const existing = await localDB.assets.get(itemRef.fullPath);

        if (existing?.blob && !forceRefresh) {
          skipped++;
        } else {
          const blob = await getBlob(itemRef);

          await saveLocalAsset(
            itemRef.fullPath,
            blob,
            folderPath
          );

          downloaded++;
        }
      } catch (error) {
        failed++;

        console.error(
          "Firebase asset cache failed:",
          itemRef.fullPath,
          error
        );
      }

      onProgress?.({
        folder: folderPath,
        total,
        downloaded,
        skipped,
        failed,
        completed: downloaded + skipped + failed,
      });
    }

    // Process subfolders
    for (const subFolder of result.prefixes) {
      await processFolder(subFolder.fullPath);
    }
  }

  await processFolder(folderPath);

  return {
    folder: folderPath,
    total,
    downloaded,
    skipped,
    failed,
  };
}

// =====================================
// CACHE BOTH SCHOOL FOLDERS
// =====================================

export async function cacheAllSchoolAssets(
  storage,
  onProgress,
  forceRefresh = false
) {
  const folders = [
    "students",
    "school_assets",
  ];

  const results = [];

  for (const folder of folders) {
    const result = await cacheFirebaseFolder(
      storage,
      folder,
      onProgress,
      forceRefresh
    );

    results.push(result);
  }

  return results;
}

// =====================================
// GET LOCAL ASSET IMAGE URL
// =====================================

export async function getLocalAssetURL(path) {
  const blob = await getLocalAsset(path);

  if (!blob) return null;

  return URL.createObjectURL(blob);
}

// =====================================
// CLEAR RECORDS ONLY
// =====================================

export async function clearLocalRecords() {
  await localDB.records.clear();

  console.log("Local records cleared");
}

// =====================================
// CLEAR ALL LOCAL DATABASE
// =====================================

export async function clearLocalDatabase() {
  await localDB.transaction(
    "rw",
    localDB.records,
    localDB.photos,
    localDB.assets,
    async () => {
      await localDB.records.clear();
      await localDB.photos.clear();
      await localDB.assets.clear();
    }
  );

  console.log("Complete local database cleared");
}

// =====================================
// DATABASE STATISTICS
// =====================================

export async function getLocalDatabaseStats() {
  const records = await localDB.records.count();
  const photos = await localDB.photos.count();
  const assets = await localDB.assets.count();

  const photoData = await localDB.photos.toArray();
  const assetData = await localDB.assets.toArray();

  const photoSize = photoData.reduce(
    (sum, item) => sum + (item.blob?.size || 0),
    0
  );

  const assetSize = assetData.reduce(
    (sum, item) => sum + (item.blob?.size || 0),
    0
  );

  return {
    records,
    photos,
    assets,
    photoSize,
    assetSize,
    totalSize: photoSize + assetSize,
  };
}

// =====================================
// PHOTO CACHE STATISTICS
// =====================================

export async function getPhotoCacheStats() {
  const photos = await localDB.photos.toArray();

  return {
    total: photos.length,
    size: photos.reduce(
      (sum, item) => sum + (item.blob?.size || 0),
      0
    ),
  };
}

// =====================================
// ASSET CACHE STATISTICS
// =====================================

export async function getAssetCacheStats() {
  const assets = await localDB.assets.toArray();

  return {
    total: assets.length,
    size: assets.reduce(
      (sum, item) => sum + (item.blob?.size || 0),
      0
    ),
  };
}
