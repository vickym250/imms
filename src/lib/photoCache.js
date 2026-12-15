
import { localDB } from "./localDB";

const activeDownloads = new Map();

// =====================================
// GET STUDENT PHOTO DETAILS
// =====================================

function getStudentInfo(student) {
  const studentId = student?.docId || student?.id;

  const photoURL =
    student?.photoURL ||
    student?.photoUrl ||
    student?.photo ||
    student?.image ||
    student?.imageUrl;

  if (!studentId || !photoURL) return null;

  return {
    studentId: String(studentId),
    photoURL: String(photoURL),
  };
}

// =====================================
// CACHE SINGLE STUDENT PHOTO
// =====================================

export async function cacheStudentPhoto(student) {
  const info = getStudentInfo(student);

  if (!info) return false;

  const { studentId, photoURL } = info;

  if (activeDownloads.has(studentId)) {
    return activeDownloads.get(studentId);
  }

  const task = (async () => {
    try {
      const existing = await localDB.photos.get(studentId);

      // Same photo already cached
      if (
        existing?.photoURL === photoURL &&
        existing?.blob
      ) {
        return true;
      }

      // Download only when not cached or URL changed
      const response = await fetch(photoURL);

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const blob = await response.blob();

      if (!blob.type.startsWith("image/")) {
        throw new Error("Invalid image format");
      }

      // Save image in IndexedDB
      await localDB.photos.put({
        studentId,
        photoURL,
        blob,
        updatedAt: Date.now(),
      });

      return true;
    } catch (error) {
      console.error(
        "Student photo download failed:",
        studentId,
        error
      );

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

// =====================================
// CACHE ALL STUDENT PHOTOS
// =====================================

export async function cacheAllStudentPhotos(
  students = [],
  onProgress
) {
  if (!Array.isArray(students)) {
    throw new Error("Students must be an array");
  }

  // Remove duplicate student IDs
  const uniqueStudents = new Map();

  for (const student of students) {
    const info = getStudentInfo(student);

    if (info) {
      uniqueStudents.set(info.studentId, student);
    }
  }

  const list = [...uniqueStudents.values()];

  let completed = 0;
  let failed = 0;

  const reportProgress = () => {
    const total = list.length;
    const processed = completed + failed;

    onProgress?.({
      total,
      completed,
      failed,
      remaining: total - processed,
      percentage: total
        ? Math.round((processed / total) * 100)
        : 100,
      loading: processed < total,
    });
  };

  reportProgress();

  // Download 5 photos simultaneously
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

    reportProgress();
  }

  return {
    total: list.length,
    completed,
    failed,
    remaining: 0,
    percentage: 100,
    loading: false,
  };
}

// =====================================
// GET STUDENT PHOTO BLOB
// =====================================

export async function getStudentPhotoBlob(studentId) {
  if (!studentId) return null;

  const photo = await localDB.photos.get(String(studentId));

  return photo?.blob || null;
}

// =====================================
// GET STUDENT PHOTO LOCAL URL
// =====================================

export async function getStudentPhotoURL(studentId) {
  const blob = await getStudentPhotoBlob(studentId);

  if (!blob) return null;

  return URL.createObjectURL(blob);
}

// =====================================
// DELETE STUDENT PHOTO
// =====================================

export async function deleteStudentPhotoCache(studentId) {
  if (!studentId) return;

  await localDB.photos.delete(String(studentId));
}

// =====================================
// PHOTO CACHE STATISTICS
// =====================================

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
