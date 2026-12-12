
import React, { useEffect, useState } from "react";
import { localDB } from "../lib/localDB";
import { cacheStudentPhoto } from "../lib/photoCache";

export default function StudentPhoto({
  student,
  collectionName = "students",
  className = "w-10 h-10 object-cover rounded-full",
  fallbackText
}) {
  const [src, setSrc] = useState(null);
  const [failed, setFailed] = useState(false);

  const docId = student?.docId || student?.id;
  const photoURL =
    student?.photoURL ||
    student?.photo ||
    student?.imageUrl ||
    student?.image ||
    "";

  // Students ki existing cache keys same rahengi.
  const cacheKey =
    collectionName === "students"
      ? docId
      : `${collectionName}_${docId}`;

  const initial =
    fallbackText ||
    student?.name?.trim()?.charAt(0)?.toUpperCase() ||
    "?";

  useEffect(() => {
    let active = true;
    let objectURL = null;

    async function loadPhoto() {
      setSrc(null);
      setFailed(false);

      if (!docId || !photoURL) {
        setFailed(true);
        return;
      }

      try {
        let cached = await localDB.photos.get(cacheKey);

        if (!active) return;

        // 1. IndexedDB cache check
        if (cached?.blob && cached.photoURL === photoURL) {
          objectURL = URL.createObjectURL(cached.blob);
          setSrc(objectURL);
          return;
        }

        // 2. Download and save photo
        await cacheStudentPhoto({
          ...student,
          id: cacheKey,
          docId: cacheKey,
          photoURL
        });

        if (!active) return;

        // 3. Updated cache read
        cached = await localDB.photos.get(cacheKey);

        if (!active) return;

        if (cached?.blob && cached.photoURL === photoURL) {
          objectURL = URL.createObjectURL(cached.blob);
          setSrc(objectURL);
        } else {
          setFailed(true);
        }

      } catch (error) {
        console.error(
          `${collectionName} photo error:`,
          docId,
          error
        );

        // 4. Offline fallback
        try {
          const oldPhoto = await localDB.photos.get(cacheKey);

          if (!active) return;

          if (oldPhoto?.blob) {
            objectURL = URL.createObjectURL(oldPhoto.blob);
            setSrc(objectURL);
          } else {
            setFailed(true);
          }
        } catch (localError) {
          console.error("Local photo error:", localError);
          if (active) setFailed(true);
        }
      }
    }

    loadPhoto();

    return () => {
      active = false;
      if (objectURL) URL.revokeObjectURL(objectURL);
    };
  }, [docId, photoURL, cacheKey, collectionName]);

  if (!src || failed) {
    return (
      <div
        className={`${className} flex items-center justify-center bg-indigo-50 text-indigo-600 font-bold`}
        title={student?.name || "Profile"}
      >
        {initial}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={student?.name || "Profile"}
      className={className}
      loading="lazy"
      decoding="async"
      onError={() => {
        setSrc(null);
        setFailed(true);
      }}
    />
  );
}
