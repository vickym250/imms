import React, { useEffect, useState } from "react";
import { db } from "../firebase";
import {
  collection,
  doc,
  onSnapshot,
  setDoc,
  serverTimestamp
} from "firebase/firestore";
import {
  Trash2,
  Plus,
  Save,
  BookOpen,
  CheckCircle2,
  Loader2
} from "lucide-react";

const DEFAULT_SUBJECTS = [
  "Hindi",
  "English",
  "Mathematics",
  "EVS",
  "Science",
  "Social Science",
  "Sanskrit",
  "Computer",
  "G.K."
];

const getMappingDocId = (sessionId) => encodeURIComponent(String(sessionId || "").trim());

const normalizeSection = (section) =>
  String(section ?? "").replace(/^section\s+/i, "").trim();

const getBaseClassLabel = (classDoc, documentId) => {
  const data = classDoc || {};

  if (data.baseName) return String(data.baseName).trim();

  const fullName = String(data.name || data.className || documentId || "").trim();
  if (!fullName) return "";

  // Fallback for class records named "Class 4-A", "Class 4 B", etc.
  const match = fullName.match(/^(.*?)[-\s]+([A-Za-z])$/);
  return match ? match[1].trim() : fullName;
};

const SubjectMappingFirebase = () => {
  const [classes, setClasses] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [selectedSession, setSelectedSession] = useState("");
  const [selectedClass, setSelectedClass] = useState("");
  const [mapping, setMapping] = useState({});
  const [allSubjects, setAllSubjects] = useState(DEFAULT_SUBJECTS);
  const [newSubjectName, setNewSubjectName] = useState("");
  const [loading, setLoading] = useState(false);
  const [initialFetch, setInitialFetch] = useState(true);

  // 1. Listen to academic sessions.
  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "sessions"),
      (snapshot) => {
        const sessionList = snapshot.docs.map((sessionDoc) => {
          const data = sessionDoc.data();
          return {
            id: sessionDoc.id,
            ...data,
            name:
              data.name ||
              data.sessionName ||
              data.title ||
              sessionDoc.id
          };
        });

        setSessions(sessionList);

        setSelectedSession((previous) => {
          if (sessionList.some((session) => session.id === previous)) {
            return previous;
          }

          const activeSession =
            sessionList.find((session) => session.isActive === true) ||
            sessionList.find((session) => session.active === true) ||
            sessionList[0];

          return activeSession?.id || "";
        });

        setInitialFetch(false);
      },
      (error) => {
        console.error("Sessions load error:", error);
        setInitialFetch(false);
      }
    );

    return () => unsubscribe();
  }, []);

  // 2. Listen to classes. Supports name/className and baseName + section.
  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "classes"),
      (snapshot) => {
        // Group sections under one base class: Class 4-A and Class 4-B
        // both appear as a single selectable "Class 4".
        const classNames = snapshot.docs
          .map((classDoc) => getBaseClassLabel(classDoc.data(), classDoc.id))
          .filter(Boolean);

        const uniqueClasses = [...new Set(classNames)].sort((a, b) =>
          a.localeCompare(b, undefined, {
            numeric: true,
            sensitivity: "base"
          })
        );

        setClasses(uniqueClasses);

        setSelectedClass((previous) => {
          if (previous && uniqueClasses.includes(previous)) return previous;
          return uniqueClasses[0] || "";
        });
      },
      (error) => {
        console.error("Classes load error:", error);
      }
    );

    return () => unsubscribe();
  }, []);

  // 3. Listen to master subject list (custom subjects).
  useEffect(() => {
    const unsubscribe = onSnapshot(
      doc(db, "school_config", "master_data"),
      (snapshot) => {
        const customSubjects = snapshot.exists()
          ? snapshot.data()?.allSubjects || []
          : [];

        const safeCustomSubjects = Array.isArray(customSubjects)
          ? customSubjects.filter((subject) => typeof subject === "string" && subject.trim())
          : [];

        setAllSubjects([
          ...new Set([...DEFAULT_SUBJECTS, ...safeCustomSubjects])
        ]);
      },
      (error) => {
        console.error("Master subjects load error:", error);
      }
    );

    return () => unsubscribe();
  }, []);

  // 4. Listen to selected session's mapping.
  // Firestore path: subject_mappings/{sessionId}
  // Document field: mapping -> "Class 4" -> ["Hindi", "English", ...]
  // A base-class key applies to every section (A, B, C...).
  useEffect(() => {
    if (!selectedSession) {
      setMapping({});
      return undefined;
    }

    // Clear previous session's mapping while the new session loads.
    setMapping({});

    const mappingDocId = getMappingDocId(selectedSession);
    const unsubscribe = onSnapshot(
      doc(db, "subject_mappings", mappingDocId),
      (snapshot) => {
        if (!snapshot.exists()) {
          setMapping({});
          return;
        }

        const savedMapping = snapshot.data()?.mapping || {};
        setMapping(
          savedMapping && typeof savedMapping === "object" && !Array.isArray(savedMapping)
            ? savedMapping
            : {}
        );
      },
      (error) => {
        console.error("Subject mapping load error:", error);
      }
    );

    return () => unsubscribe();
  }, [selectedSession]);

  const selectedSessionName =
    sessions.find((session) => session.id === selectedSession)?.name || "";

  // 5. Add a custom subject locally. It is written to Firestore when Save is clicked.
  const addNewSubjectToMaster = () => {
    const subjectName = newSubjectName.trim();

    if (!subjectName) {
      alert("Subject name enter karein!");
      return;
    }

    const alreadyExists = allSubjects.some(
      (subject) => subject.toLowerCase() === subjectName.toLowerCase()
    );

    if (alreadyExists) {
      alert("Subject already exists!");
      return;
    }

    setAllSubjects((previous) => [...previous, subjectName]);
    setNewSubjectName("");
  };

  // 6. Remove custom subject from master list and current session mapping.
  const removeSubjectFromMaster = (subjectToRemove) => {
    if (DEFAULT_SUBJECTS.includes(subjectToRemove)) {
      alert("Default subjects delete nahi kiye ja sakte!");
      return;
    }

    const confirmed = window.confirm(
      `Kya aap "${subjectToRemove}" ko master list se hatana chahte hain?`
    );

    if (!confirmed) return;

    setAllSubjects((previous) =>
      previous.filter((subject) => subject !== subjectToRemove)
    );

    setMapping((previous) => {
      const updated = { ...previous };

      Object.keys(updated).forEach((className) => {
        updated[className] = (updated[className] || []).filter(
          (subject) => subject !== subjectToRemove
        );
      });

      return updated;
    });
  };

  // 7. Assign/unassign subjects for the base class (e.g. Class 4).
  // This single mapping will be used by every section of that class.
  const toggleSubject = (subject) => {
    if (!selectedSession) {
      alert("Pahle session select karein!");
      return;
    }

    if (!selectedClass) {
      alert("Pahle class select karein!");
      return;
    }

    setMapping((previous) => {
      const currentSubjects = Array.isArray(previous[selectedClass])
        ? previous[selectedClass]
        : [];

      const alreadySelected = currentSubjects.includes(subject);

      return {
        ...previous,
        [selectedClass]: alreadySelected
          ? currentSubjects.filter((item) => item !== subject)
          : [...currentSubjects, subject]
      };
    });
  };

  // 8. Save custom subjects and mapping for the selected session.
  const saveToFirebase = async () => {
    if (!selectedSession) {
      alert("Pahle session select karein!");
      return;
    }

    setLoading(true);

    try {
      const customSubjects = allSubjects.filter(
        (subject) => !DEFAULT_SUBJECTS.includes(subject)
      );

      await setDoc(
        doc(db, "school_config", "master_data"),
        {
          allSubjects: customSubjects,
          updatedAt: serverTimestamp()
        },
        { merge: true }
      );

      const mappingDocId = getMappingDocId(selectedSession);

      await setDoc(
        doc(db, "subject_mappings", mappingDocId),
        {
          sessionId: selectedSession,
          sessionName: selectedSessionName,
          mapping,
          updatedAt: serverTimestamp()
        },
        { merge: true }
      );

      alert(
        `Subject Mapping Saved Successfully!\nSession: ${selectedSessionName || selectedSession}`
      );
    } catch (error) {
      console.error("Subject mapping save error:", error);
      alert(`Error saving subject mapping: ${error.message || "Unknown error"}`);
    } finally {
      setLoading(false);
    }
  };

  if (initialFetch) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <Loader2 className="animate-spin text-indigo-600" size={48} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8fafc] p-4 md:p-8 font-sans text-slate-900">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm flex flex-col md:flex-row justify-between items-center gap-4">
          <div className="flex items-center gap-4">
            <div className="bg-indigo-600 p-3 rounded-2xl shadow-lg shadow-indigo-100">
              <BookOpen className="text-white" size={24} />
            </div>

            <div>
              <h1 className="text-2xl font-black tracking-tight uppercase italic text-slate-800">
                Subject Mapping
              </h1>
              <p className="text-slate-400 text-sm font-bold uppercase tracking-wider">
                Session Wise Subject Configuration
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={saveToFirebase}
            disabled={loading || !selectedSession}
            className="w-full md:w-auto bg-indigo-600 hover:bg-indigo-700 text-white font-black py-4 px-10 rounded-2xl shadow-xl shadow-indigo-200 transition-all active:scale-95 flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="animate-spin" size={20} />
            ) : (
              <Save size={20} />
            )}
            SAVE CONFIGURATION
          </button>
        </div>

        {/* Session selector */}
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
          <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-3 block">
            Select Academic Session
          </label>

          <select
            value={selectedSession}
            onChange={(event) => setSelectedSession(event.target.value)}
            className="w-full md:w-80 bg-slate-900 text-white border-2 border-slate-900 p-4 rounded-xl font-black outline-none"
          >
            <option value="">-- SELECT SESSION --</option>
            {sessions.map((session) => (
              <option key={session.id} value={session.id}>
                {session.name}
                {session.isActive || session.active ? " (Active)" : ""}
              </option>
            ))}
          </select>

          {selectedSession && (
            <p className="text-xs font-bold text-indigo-600 mt-3">
              Current Session: {selectedSessionName || selectedSession}
            </p>
          )}
        </div>

        {!selectedSession && (
          <div className="bg-amber-50 text-amber-700 p-4 rounded-2xl font-bold">
            Pahle Firebase sessions collection mein session add karein.
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left panel */}
          <div className="lg:col-span-4 space-y-6">
            {/* Add subject */}
            <div className="bg-white p-6 rounded-[2rem] border border-slate-200 shadow-sm">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-4 block">
                New Subject
              </label>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={newSubjectName}
                  onChange={(event) => setNewSubjectName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") addNewSubjectToMaster();
                  }}
                  placeholder="e.g. Robotics"
                  className="flex-1 min-w-0 bg-slate-50 border-2 border-slate-100 rounded-xl px-4 py-3 outline-none focus:border-indigo-500 font-bold transition-all text-sm"
                />

                <button
                  type="button"
                  onClick={addNewSubjectToMaster}
                  className="bg-slate-900 text-white p-3 rounded-xl hover:bg-black transition-all"
                  title="Add subject"
                >
                  <Plus size={24} />
                </button>
              </div>
            </div>

            {/* Classes */}
            <div className="bg-white p-6 rounded-[2rem] border border-slate-200 shadow-sm">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-4 block">
                Select Class (All Sections)
              </label>

              <div className="grid grid-cols-2 gap-2 max-h-[400px] overflow-y-auto pr-2">
                {classes.map((className) => (
                  <button
                    type="button"
                    key={className}
                    onClick={() => setSelectedClass(className)}
                    disabled={!selectedSession}
                    className={`p-4 rounded-2xl text-xs font-black border-2 transition-all ${
                      selectedClass === className
                        ? "border-indigo-600 bg-indigo-50 text-indigo-700 shadow-inner"
                        : "border-slate-50 bg-slate-50 text-slate-500 hover:border-slate-200"
                    } disabled:opacity-50`}
                  >
                    {className}
                  </button>
                ))}

                {classes.length === 0 && (
                  <p className="col-span-2 text-center text-slate-400 text-sm font-bold py-5">
                    No classes found in classes collection.
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Right panel */}
          <div className="lg:col-span-8 bg-white p-6 md:p-8 rounded-[2rem] border border-slate-200 shadow-sm min-h-[500px]">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8 pb-4 border-b border-slate-50">
              <div>
                <h2 className="text-xl font-black uppercase italic text-slate-800">
                  Subjects for All Sections of{" "}
                  <span className="text-indigo-600 underline decoration-indigo-200 decoration-4 underline-offset-8">
                    {selectedClass || "Select Class"}
                  </span>
                </h2>

                <p className="text-[10px] text-slate-400 font-bold mt-3 uppercase">
                  Session: {selectedSessionName || "Not Selected"}
                </p>
                <p className="text-xs text-indigo-600 font-semibold mt-2">
                  Ek baar subjects select karein; ye is class ke sabhi sections (A, B, C...) par apply honge.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <div className="bg-emerald-500 text-white text-[10px] font-black px-3 py-1 rounded-full uppercase tracking-widest">
                  {Array.isArray(mapping[selectedClass])
                    ? mapping[selectedClass].length
                    : 0}{" "}
                  Assigned
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              {allSubjects.map((subject) => {
                const selectedSubjects = Array.isArray(mapping[selectedClass])
                  ? mapping[selectedClass]
                  : [];

                const isSelected = selectedSubjects.includes(subject);
                const isDefault = DEFAULT_SUBJECTS.includes(subject);

                return (
                  <div key={subject} className="relative group">
                    <button
                      type="button"
                      onClick={() => toggleSubject(subject)}
                      disabled={!selectedClass || !selectedSession}
                      className={`w-full p-5 rounded-3xl border-2 transition-all text-left relative overflow-hidden active:scale-95 disabled:opacity-50 ${
                        isSelected
                          ? "border-indigo-600 bg-indigo-50/50 ring-4 ring-indigo-50/20 shadow-sm"
                          : "border-slate-100 hover:border-indigo-200 bg-slate-50/30"
                      }`}
                    >
                      <div className="flex justify-between items-center">
                        <span
                          className={`text-[13px] font-black uppercase tracking-tight ${
                            isSelected ? "text-indigo-700" : "text-slate-500"
                          }`}
                        >
                          {subject}
                        </span>

                        {isSelected && (
                          <CheckCircle2 className="text-indigo-600" size={18} />
                        )}
                      </div>
                    </button>

                    {!isDefault && (
                      <button
                        type="button"
                        onClick={() => removeSubjectFromMaster(subject)}
                        className="absolute -top-1 -right-1 bg-white text-red-400 p-1.5 rounded-full shadow-lg border border-red-50 opacity-0 group-hover:opacity-100 transition-all hover:bg-red-500 hover:text-white z-10"
                        title="Remove subject from master list"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {!selectedClass && (
              <div className="text-center text-slate-400 font-bold mt-10">
                Please select a class first.
              </div>
            )}

            {selectedClass && !selectedSession && (
              <div className="text-center text-amber-600 font-bold mt-10">
                Please select an academic session first.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default SubjectMappingFirebase;
