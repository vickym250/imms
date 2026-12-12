
import { localDB } from "./localDB";

const activeDownloads = new Map();

export async function cacheStudentPhoto(student) {
  const studentId = student.docId || student.id;
  const photoURL = student.photoURL;

  if (!studentId || !photoURL) return false;

  if (activeDownloads.has(studentId)) {
    return activeDownloads.get(studentId);
  }

  const task = (async () => {
    try {
      const existing = await localDB.photos.get(studentId);

      // Same URL and existing blob: no need to download again
      if (
        existing?.photoURL === photoURL &&
        existing?.blob
      ) {
        return true;
      }

      const response = await fetch(photoURL);

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const blob = await response.blob();

      if (!blob.type.startsWith("image/")) {
        throw new Error("Invalid image format");
      }

      await localDB.photos.put({
        studentId,
        photoURL,
        blob,
        updatedAt: Date.now(),
      });

      return true;
    } catch (error) {
      console.error("Photo download failed:", studentId, error);
      return false;
    }
  })();

  activeDownloads.set(studentId, task);

  try {
    return await task;
  } finally {
    activeDownloads.delete(studentId);
  }
}

export async function cacheAllStudentPhotos(students, onProgress) {
  const list = students.filter(
    (student) =>
      student.photoURL && (student.docId || student.id)
  );

  let completed = 0;
  let failed = 0;

  // Send initial progress immediately
  onProgress?.({
    total: list.length,
    completed,
    failed,
    remaining: list.length,
    percentage: list.length === 0 ? 100 : 0,
  });

  for (let i = 0; i < list.length; i += 5) {
    const batch = list.slice(i, i + 5);

    const results = await Promise.all(
      batch.map((student) => cacheStudentPhoto(student))
    );

    results.forEach((success) => {
      if (success) {
        completed++;
      } else {
        failed++;
      }
    });

    onProgress?.({
      total: list.length,
      completed,
      failed,
      remaining: list.length - completed - failed,
      percentage: list.length
        ? Math.round(((completed + failed) / list.length) * 100)
        : 100,
    });
  }

  const result = {
    total: list.length,
    completed,
    failed,
    remaining: 0,
    percentage: 100,
  };

  console.log("Photo Cache Complete:", result);

  return result;
}

export async function getStudentPhotoBlob(studentId) {
  const photo = await localDB.photos.get(studentId);
  return photo?.blob || null;
}

export async function getPhotoCacheStats() {
  const photos = await localDB.photos.toArray();

  return {
    total: photos.length,
    size: photos.reduce(
      (sum, photo) => sum + (photo.blob?.size || 0),
      0
    ),
  };
}
