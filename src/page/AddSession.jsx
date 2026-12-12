
import { useEffect, useState } from "react";

import {
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  writeBatch
} from "firebase/firestore";

import { db } from "../firebase";

import {
  Plus,
  CalendarDays,
  Edit,
  Trash2,
  CheckCircle,
  XCircle,
  Loader2,
  BookOpen
} from "lucide-react";

export default function AddSession() {

  // Direct Firebase Collection
  const sessionRef = collection(db, "sessions");

  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [editingId, setEditingId] = useState(null);

  const [form, setForm] = useState({
    name: "",
    startDate: "",
    endDate: ""
  });

  // Load Sessions
  const fetchSessions = async () => {
    try {
      setLoading(true);

      const snapshot = await getDocs(sessionRef);

      const data = snapshot.docs.map(item => ({
        id: item.id,
        ...item.data()
      }));

      data.sort((a, b) =>
        (b.startDate || "").localeCompare(a.startDate || "")
      );

      setSessions(data);

    } catch (error) {
      console.error(error);
      alert("Unable to load sessions");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSessions();
  }, []);

  // Form Input
  const handleChange = (e) => {
    setForm({
      ...form,
      [e.target.name]: e.target.value
    });
  };

  // Reset Form
  const resetForm = () => {
    setForm({
      name: "",
      startDate: "",
      endDate: ""
    });

    setEditingId(null);
  };

  // Save Session
  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!form.name.trim()) {
      alert("Enter session name");
      return;
    }

    if (!form.startDate || !form.endDate) {
      alert("Select session dates");
      return;
    }

    if (form.startDate >= form.endDate) {
      alert("End date must be after start date");
      return;
    }

    try {
      setSaving(true);

      const cleanName = form.name.trim();

      // Document ID = Session Name
      const newSessionRef = doc(
        db,
        "sessions",
        cleanName
      );

      // Duplicate Check
      const duplicateSnapshot = await getDoc(newSessionRef);

      if (duplicateSnapshot.exists() && cleanName !== editingId) {
        alert("This session already exists!");
        return;
      }

      const sessionData = {
        name: cleanName,
        startDate: form.startDate,
        endDate: form.endDate,
        updatedAt: serverTimestamp()
      };

      if (editingId) {

        if (cleanName === editingId) {

          // Update Same Document
          await updateDoc(
            newSessionRef,
            sessionData
          );

        } else {

          // Rename Session Document
          const oldSessionRef = doc(
            db,
            "sessions",
            editingId
          );

          const oldData = sessions.find(
            item => item.id === editingId
          );

          await setDoc(newSessionRef, {
            ...sessionData,
            isActive: oldData?.isActive || false,
            createdAt: oldData?.createdAt || serverTimestamp()
          });

          await deleteDoc(oldSessionRef);
        }

        alert("Session updated successfully!");

      } else {

        // Create New Session
        await setDoc(newSessionRef, {
          ...sessionData,
          isActive: sessions.length === 0,
          createdAt: serverTimestamp()
        });

        alert("Session added successfully!");
      }

      resetForm();
      await fetchSessions();

    } catch (error) {
      console.error(error);
      alert(error.message);
    } finally {
      setSaving(false);
    }
  };

  // Edit Session
  const handleEdit = (session) => {

    setEditingId(session.id);

    setForm({
      name: session.name,
      startDate: session.startDate,
      endDate: session.endDate
    });

    window.scrollTo({
      top: 0,
      behavior: "smooth"
    });
  };

  // Activate Session
  const activateSession = async (sessionId) => {

    const confirm = window.confirm(
      "Make this the active academic session?"
    );

    if (!confirm) return;

    try {

      const batch = writeBatch(db);

      sessions.forEach(session => {

        batch.update(
          doc(db, "sessions", session.id),
          {
            isActive: session.id === sessionId
          }
        );

      });

      await batch.commit();

      await fetchSessions();

    } catch (error) {
      console.error(error);
      alert(error.message);
    }
  };

  // Delete Session
  const handleDelete = async (session) => {

    if (session.isActive) {
      alert("Deactivate this session before deleting.");
      return;
    }

    const confirm = window.confirm(
      `Delete session ${session.name}?`
    );

    if (!confirm) return;

    try {

      await deleteDoc(
        doc(db, "sessions", session.id)
      );

      await fetchSessions();

      alert("Session deleted successfully!");

    } catch (error) {
      console.error(error);
      alert(error.message);
    }
  };

  return (

    <div className="min-h-screen bg-gray-50 p-4 md:p-8">

      <div className="max-w-6xl mx-auto">

        {/* Header */}

        <div className="flex flex-col md:flex-row justify-between gap-4 mb-8">

          <div>
            <h1 className="text-2xl md:text-3xl font-bold text-gray-800">
              Academic Sessions
            </h1>

            <p className="text-gray-500 mt-1">
              Manage academic sessions
            </p>
          </div>

          <div className="flex items-center gap-2 bg-white border rounded-xl px-4 py-3">

            <CalendarDays className="text-blue-600" />

            <span className="font-semibold">
              {sessions.length} Sessions
            </span>

          </div>

        </div>

        {/* Add Session Form */}

        <div className="bg-white rounded-2xl shadow-sm border p-5 md:p-7 mb-8">

          <div className="flex items-center gap-3 mb-6">

            <div className="bg-blue-100 p-3 rounded-xl">
              <BookOpen className="text-blue-600" />
            </div>

            <div>

              <h2 className="text-xl font-bold text-gray-800">
                {editingId ? "Edit Session" : "Add New Session"}
              </h2>

              <p className="text-sm text-gray-500">
                Enter academic session details
              </p>

            </div>

          </div>

          <form onSubmit={handleSubmit}>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">

              <div>

                <label className="block text-sm font-semibold mb-2">
                  Session Name
                </label>

                <input
                  type="text"
                  name="name"
                  value={form.name}
                  onChange={handleChange}
                  placeholder="2026-27"
                  className="w-full border rounded-xl p-3 outline-none focus:ring-2 focus:ring-blue-500"
                  required
                />

              </div>

              <div>

                <label className="block text-sm font-semibold mb-2">
                  Start Date
                </label>

                <input
                  type="date"
                  name="startDate"
                  value={form.startDate}
                  onChange={handleChange}
                  className="w-full border rounded-xl p-3 outline-none focus:ring-2 focus:ring-blue-500"
                  required
                />

              </div>

              <div>

                <label className="block text-sm font-semibold mb-2">
                  End Date
                </label>

                <input
                  type="date"
                  name="endDate"
                  value={form.endDate}
                  onChange={handleChange}
                  className="w-full border rounded-xl p-3 outline-none focus:ring-2 focus:ring-blue-500"
                  required
                />

              </div>

            </div>

            <div className="flex gap-3 mt-6">

              <button
                type="submit"
                disabled={saving}
                className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-xl font-semibold disabled:opacity-50"
              >

                {saving ? (
                  <Loader2 className="animate-spin" size={18} />
                ) : (
                  <Plus size={18} />
                )}

                {editingId ? "Update Session" : "Save Session"}

              </button>

              {editingId && (

                <button
                  type="button"
                  onClick={resetForm}
                  className="bg-gray-100 px-6 py-3 rounded-xl"
                >
                  Cancel
                </button>

              )}

            </div>

          </form>

        </div>

        {/* Session List */}

        <div className="bg-white border rounded-2xl shadow-sm overflow-hidden">

          <div className="p-5 border-b">

            <h2 className="text-lg font-bold text-gray-800">
              All Academic Sessions
            </h2>

          </div>

          {loading ? (

            <div className="flex justify-center p-12">

              <Loader2
                className="animate-spin text-blue-600"
                size={32}
              />

            </div>

          ) : sessions.length === 0 ? (

            <div className="text-center p-12">

              <CalendarDays
                className="mx-auto text-gray-300 mb-3"
                size={45}
              />

              <p className="text-gray-500">
                No academic sessions found
              </p>

            </div>

          ) : (

            <div className="overflow-x-auto">

              <table className="w-full text-left">

                <thead className="bg-gray-50 text-gray-600 text-sm">

                  <tr>
                    <th className="p-4">Session</th>
                    <th className="p-4">Start Date</th>
                    <th className="p-4">End Date</th>
                    <th className="p-4">Status</th>
                    <th className="p-4">Actions</th>
                  </tr>

                </thead>

                <tbody>

                  {sessions.map(session => (

                    <tr
                      key={session.id}
                      className="border-t hover:bg-gray-50"
                    >

                      <td className="p-4 font-semibold">
                        {session.name}
                      </td>

                      <td className="p-4 text-gray-600">
                        {session.startDate}
                      </td>

                      <td className="p-4 text-gray-600">
                        {session.endDate}
                      </td>

                      <td className="p-4">

                        {session.isActive ? (

                          <span className="inline-flex items-center gap-1 bg-green-100 text-green-700 px-3 py-1 rounded-full text-xs font-semibold">

                            <CheckCircle size={14} />
                            Active

                          </span>

                        ) : (

                          <span className="inline-flex items-center gap-1 bg-gray-100 text-gray-600 px-3 py-1 rounded-full text-xs font-semibold">

                            <XCircle size={14} />
                            Inactive

                          </span>

                        )}

                      </td>

                      <td className="p-4">

                        <div className="flex items-center gap-2">

                          {!session.isActive && (

                            <button
                              onClick={() => activateSession(session.id)}
                              title="Activate"
                              className="p-2 bg-green-50 text-green-600 rounded-lg hover:bg-green-100"
                            >
                              <CheckCircle size={18} />
                            </button>

                          )}

                          <button
                            onClick={() => handleEdit(session)}
                            title="Edit"
                            className="p-2 bg-blue-50 text-blue-600 rounded-lg hover:bg-blue-100"
                          >
                            <Edit size={18} />
                          </button>

                          <button
                            onClick={() => handleDelete(session)}
                            title="Delete"
                            disabled={session.isActive}
                            className="p-2 bg-red-50 text-red-600 rounded-lg hover:bg-red-100 disabled:opacity-30"
                          >
                            <Trash2 size={18} />
                          </button>

                        </div>

                      </td>

                    </tr>

                  ))}

                </tbody>

              </table>

            </div>

          )}

        </div>

      </div>

    </div>

  );
}
