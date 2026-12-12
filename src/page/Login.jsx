
import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  signInWithEmailAndPassword,
  onAuthStateChanged,
} from "firebase/auth";

import { auth } from "../firebase";
import { useSchoolData } from "../context/SchoolDataProvider";

export default function Login() {
  const navigate = useNavigate();

  const {
    initialSyncComplete,
    syncProgress,
    syncStatus,
    photoProgress,
  } = useSchoolData();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authUser, setAuthUser] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const alertShown = useRef(false);
  const navigationStarted = useRef(false);

  // AUTH LISTENER
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);

      if (!user) {
        alertShown.current = false;
        navigationStarted.current = false;
      }
    });

    return () => unsubscribe();
  }, []);

  // COLLECTION PROGRESS
  const totalCollections = Number(syncProgress?.total || 0);
  const loadedCollections = Number(syncProgress?.loaded || 0);

  const processedCollections = Number(
    syncProgress?.processed ?? loadedCollections
  );

  const failedCollections = Array.isArray(syncProgress?.failed)
    ? syncProgress.failed
    : [];

  const collectionPercent = totalCollections > 0
    ? Math.min(
        100,
        Math.round((processedCollections / totalCollections) * 100)
      )
    : 0;

  // PHOTO PROGRESS
  const photoTotal = Number(photoProgress?.total || 0);
  const photoCompleted = Number(photoProgress?.completed || 0);
  const photoFailed = Number(photoProgress?.failed || 0);

  const photosComplete =
    photoProgress != null &&
    photoProgress.loading === false;

  const photoProcessed = photoCompleted + photoFailed;

  const photoPercent = photoTotal > 0
    ? Math.min(
        100,
        Math.round((photoProcessed / photoTotal) * 100)
      )
    : photosComplete
      ? 100
      : 0;

  const photoRemaining = Math.max(
    0,
    photoTotal - photoProcessed
  );

  // FINAL SYNC AND NAVIGATION
  useEffect(() => {
    if (!authUser) return;
    if (!initialSyncComplete) return;
    if (!photosComplete) return;
    if (navigationStarted.current) return;

    navigationStarted.current = true;

    const hasFailures =
      failedCollections.length > 0 || photoFailed > 0;

    if (hasFailures && !alertShown.current) {
      alertShown.current = true;

      const collectionDetails = failedCollections.length
        ? failedCollections.join(", ")
        : "None";

      window.alert(
        `SYNC COMPLETED WITH WARNINGS\n\n` +
        `School Data:\n` +
        `Loaded: ${loadedCollections}/${totalCollections}\n` +
        `Failed Collections: ${collectionDetails}\n\n` +
        `Student Photos:\n` +
        `Loaded: ${photoCompleted}/${photoTotal}\n` +
        `Failed Photos: ${photoFailed}\n\n` +
        `Available data local database mein save ho gaya hai.\n\n` +
        `Dashboard open ho raha hai.`
      );
    }

    navigate("/dash", { replace: true });

  }, [
    authUser,
    initialSyncComplete,
    photosComplete,
    failedCollections,
    photoFailed,
    loadedCollections,
    totalCollections,
    photoCompleted,
    photoTotal,
    navigate,
  ]);

  // LOGIN
  const handleLogin = async (e) => {
    e.preventDefault();

    if (loading) return;

    setLoading(true);
    setError("");

    try {
      alertShown.current = false;
      navigationStarted.current = false;

      await signInWithEmailAndPassword(
        auth,
        email.trim(),
        password
      );

      localStorage.setItem("loginTime", String(Date.now()));

    } catch (err) {
      console.error("Login error:", err);
      localStorage.removeItem("loginTime");

      if (
        err.code === "auth/invalid-credential" ||
        err.code === "auth/wrong-password" ||
        err.code === "auth/user-not-found"
      ) {
        setError("Invalid email or password.");
      } else if (err.code === "auth/too-many-requests") {
        setError("Too many attempts. Please try again later.");
      } else if (err.code === "auth/network-request-failed") {
        setError("Please check your internet connection.");
      } else {
        setError(err.message || "Login failed. Please try again.");
      }

      setLoading(false);
    }
  };

  // LOADING SCREEN - SAME DARK DESIGN
  if (authUser && (!initialSyncComplete || !photosComplete)) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4 py-8 bg-[#080e1d] text-white">

        <div className="w-full max-w-[425px] rounded-[36px] border border-white/[0.06] bg-[#151d31] px-8 py-9 shadow-2xl">

          <div className="text-center mb-8">

            <div className="mx-auto mb-6 h-[76px] w-[76px] rounded-[24px] bg-gradient-to-br from-violet-500 to-purple-700 flex items-center justify-center text-white text-4xl font-black shadow-lg shadow-purple-900/40">
              V
            </div>

            <h2 className="text-3xl font-extrabold text-slate-100">
              Edu-Tech
            </h2>

            <p className="text-violet-400 font-bold tracking-[4px] mt-1 text-sm">
              COMPANY VTECH250
            </p>

            <p className="text-slate-400 text-xs mt-4">
              Preparing your school dashboard
            </p>

          </div>

          {/* SCHOOL DATA */}

          <div className="mb-7">

            <div className="flex justify-between mb-3 text-sm">
              <span className="text-slate-200 font-semibold">
                School Data
              </span>

              <span className="text-violet-400 font-bold">
                {collectionPercent}%
              </span>
            </div>

            <div className="w-full h-3 rounded-full bg-[#0c1427] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-violet-600 to-purple-400 transition-all duration-500"
                style={{ width: `${collectionPercent}%` }}
              />
            </div>

            <div className="flex justify-between text-xs text-slate-400 mt-2">
              <span>
                {loadedCollections}/{totalCollections} Collections
              </span>

              <span>
                {failedCollections.length} Failed
              </span>
            </div>

            {syncProgress?.completedNames?.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2">
                {syncProgress.completedNames.map((name) => (
                  <span
                    key={name}
                    className="text-[10px] rounded-md bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 px-2 py-1"
                  >
                    ✓ {name}
                  </span>
                ))}
              </div>
            )}

          </div>

          {/* PHOTO DATA */}

          <div className="mb-7">

            <div className="flex justify-between mb-3 text-sm">
              <span className="text-slate-200 font-semibold">
                Student Photos
              </span>

              <span className="text-violet-400 font-bold">
                {photoPercent}%
              </span>
            </div>

            <div className="w-full h-3 rounded-full bg-[#0c1427] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-blue-500 to-cyan-400 transition-all duration-500"
                style={{ width: `${photoPercent}%` }}
              />
            </div>

            <div className="flex justify-between text-xs text-slate-400 mt-2">
              <span>
                {photoCompleted}/{photoTotal} Photos Saved
              </span>

              <span>
                {photoRemaining} Remaining
              </span>
            </div>

            {photoFailed > 0 && (
              <p className="text-xs text-amber-400 mt-2">
                {photoFailed} photos failed
              </p>
            )}

          </div>

          {/* STATUS */}

          <div className="rounded-xl border border-violet-500/20 bg-violet-500/10 p-4 text-center">

            <div className="flex justify-center items-center gap-3 text-sm text-violet-300 font-semibold">

              <span className="h-4 w-4 rounded-full border-2 border-violet-400 border-t-transparent animate-spin" />

              {!initialSyncComplete
                ? "Saving school data locally..."
                : "Saving student photos locally..."}

            </div>

            <p className="text-xs text-slate-400 mt-2">
              Please wait while synchronization completes.
            </p>

          </div>

          <p className="text-center text-[9px] tracking-[2px] text-slate-500 font-bold mt-8">
            MANAGED BY SCHOOL ADMIN PANEL V2.0
          </p>

        </div>
      </div>
    );
  }

  // ORIGINAL LOGIN DESIGN
  return (
    <div className="min-h-screen flex items-center justify-center px-4 bg-[#080e1d]">

      <div className="w-full max-w-[425px] rounded-[36px] border border-white/[0.06] bg-[#151d31] px-9 py-8 shadow-2xl">

        {/* LOGO */}

        <div className="text-center mb-9">

          <div className="mx-auto mb-6 h-[80px] w-[80px] rounded-[25px] bg-gradient-to-br from-violet-500 to-purple-700 flex items-center justify-center text-white text-4xl font-black shadow-lg shadow-purple-900/40">
            B
          </div>

          <h1 className="text-3xl font-extrabold text-slate-100">
            Edu-Tech
          </h1>

          <p className="text-violet-400 font-bold tracking-[4px] mt-1 text-lg">
            COMPANY VTECH250
          </p>

          <p className="text-slate-400 text-xs mt-4">
            Enter admin credentials to continue
          </p>

        </div>

        {/* FORM */}

        <form onSubmit={handleLogin} className="space-y-3">

          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email address"
            required
            autoComplete="username"
            className="w-full h-[53px] rounded-2xl border border-white/[0.04] bg-[#10182b] px-5 text-sm text-white placeholder:text-slate-500 outline-none focus:border-violet-500 transition"
          />

          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
            required
            autoComplete="current-password"
            className="w-full h-[53px] rounded-2xl border border-white/[0.04] bg-[#10182b] px-5 text-sm text-white placeholder:text-slate-500 outline-none focus:border-violet-500 transition"
          />

          {error && (
            <div className="rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-400">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full h-[57px] mt-4 rounded-2xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white font-bold text-base shadow-lg shadow-violet-900/30 hover:brightness-110 active:scale-[0.99] transition disabled:opacity-60"
          >
            {loading ? "Signing In..." : "Sign In"}
          </button>

        </form>

        <p className="text-center text-[9px] tracking-[2px] text-slate-500 font-bold mt-10">
          MANAGED BY SCHOOL ADMIN PANEL V2.0
        </p>

      </div>
    </div>
  );
}
