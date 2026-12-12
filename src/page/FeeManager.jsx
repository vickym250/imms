
import React, { useState, useEffect } from "react";
import { db } from "../firebase";

import {
  collection,
  getDocs,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  query,
  where,
  serverTimestamp
} from "firebase/firestore";

import {
  Trash2,
  PlusCircle,
  Save,
  Loader2,
  CalendarDays
} from "lucide-react";

import toast from "react-hot-toast";

const FeeManager = () => {

  const [selectedClass, setSelectedClass] = useState("LKG");
  const [selectedSession, setSelectedSession] = useState("");

  const [sessions, setSessions] = useState([]);
  const [fees, setFees] = useState([]);
  const [newFieldName, setNewFieldName] = useState("");

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const classes = [
    "Play Group", "LKG", "UKG",
    "1st", "2nd", "3rd", "4th",
    "5th", "6th", "7th", "8th",
    "9th", "10th", "11th", "12th"
  ];

  // Fetch Sessions
  useEffect(() => {

    const fetchSessions = async () => {

      setLoading(true);

      try {

        const snap = await getDocs(
          collection(db, "sessions")
        );

        const data = snap.docs.map(d => ({
          id: d.id,
          ...d.data()
        }));

        setSessions(data);

        const active = data.find(s => s.isActive === true);

        if (active) {
          setSelectedSession(active.id);
        } else if (data.length > 0) {
          setSelectedSession(data[0].id);
        }

      } catch (error) {

        console.error(error);
        toast.error("Sessions load nahi hue!");

      } finally {

        setLoading(false);

      }

    };

    fetchSessions();

  }, []);

  // Fetch fees according to session + class
  useEffect(() => {

    if (!selectedSession || !selectedClass) {
      setFees([]);
      return;
    }

    const fetchFees = async () => {

      setLoading(true);

      try {

        const selectedSessionData = sessions.find(
          s => s.id === selectedSession
        );

        const sessionName =
          selectedSessionData?.name ||
          selectedSessionData?.sessionName ||
          "";

        const q = query(
          collection(db, "fee_settings"),
          where("sessionId", "==", selectedSession),
          where("className", "==", selectedClass)
        );

        const snap = await getDocs(q);

        const data = snap.docs.map(d => ({
          id: d.id,
          name: d.data().name || "",
          amount: Number(d.data().amount || 0),
          isNew: false
        }));

        setFees(data);

      } catch (error) {

        console.error(error);
        toast.error("Fees load nahi hui!");

      } finally {

        setLoading(false);

      }

    };

    fetchFees();

  }, [selectedSession, selectedClass, sessions]);

  // Add Fee Head
  const addField = () => {

    if (!newFieldName.trim()) {
      return toast.error("Fee ka naam likhein!");
    }

    const name = newFieldName.trim();

    const exists = fees.some(
      f => f.name.toLowerCase() === name.toLowerCase()
    );

    if (exists) {
      return toast.error("Ye fee pehle se added hai!");
    }

    setFees(prev => [
      ...prev,
      {
        name,
        amount: 0,
        isNew: true
      }
    ]);

    setNewFieldName("");

  };

  // Delete Fee
  const deleteField = async (index) => {

    const fee = fees[index];

    if (!window.confirm(`Kya ${fee.name} delete karna chahte hain?`)) {
      return;
    }

    try {

      if (fee.id) {
        await deleteDoc(
          doc(db, "fee_settings", fee.id)
        );
      }

      setFees(prev =>
        prev.filter((_, i) => i !== index)
      );

      toast.success("Fee delete ho gayi!");

    } catch (error) {

      console.error(error);
      toast.error("Delete nahi hua!");

    }

  };

  // Change Fee
  const handleChange = (index, value) => {

    setFees(prev =>
      prev.map((fee, i) =>
        i === index
          ? {
              ...fee,
              amount: value === "" ? "" : Number(value)
            }
          : fee
      )
    );

  };

  // Change Fee Name
  const handleNameChange = (index, value) => {

    setFees(prev =>
      prev.map((fee, i) =>
        i === index
          ? { ...fee, name: value }
          : fee
      )
    );

  };

  // Save All
  const handleSave = async () => {

    if (!selectedSession) {
      return toast.error("Session select karein!");
    }

    if (fees.some(
      fee =>
        !fee.name.trim() ||
        fee.amount === "" ||
        !Number.isFinite(Number(fee.amount)) ||
        Number(fee.amount) < 0
    )) {
      return toast.error("Fee name aur valid amount bharein!");
    }

    const names = fees.map(f => f.name.trim().toLowerCase());

    if (new Set(names).size !== names.length) {
      return toast.error("Duplicate fee names allowed nahi hain!");
    }

    setSaving(true);

    try {

      const session = sessions.find(
        s => s.id === selectedSession
      );

      const sessionName =
        session?.name ||
        session?.sessionName ||
        "";

      for (const fee of fees) {

        const feeData = {
          name: fee.name.trim(),
          amount: Number(fee.amount),
          className: selectedClass,
          sessionId: selectedSession,
          sessionName,
          updatedAt: serverTimestamp()
        };

        if (fee.isNew) {

          await addDoc(
            collection(db, "fee_settings"),
            {
              ...feeData,
              createdAt: serverTimestamp()
            }
          );

        } else if (fee.id) {

          await updateDoc(
            doc(db, "fee_settings", fee.id),
            feeData
          );

        }

      }

      // Reload current class fees
      const q = query(
        collection(db, "fee_settings"),
        where("sessionId", "==", selectedSession),
        where("className", "==", selectedClass)
      );

      const snap = await getDocs(q);

      setFees(
        snap.docs.map(d => ({
          id: d.id,
          name: d.data().name,
          amount: Number(d.data().amount || 0),
          isNew: false
        }))
      );

      toast.success(
        `${selectedClass} ki fees successfully save ho gayi!`
      );

    } catch (error) {

      console.error("Save Error:", error);
      toast.error("Saving mein error: " + error.message);

    } finally {

      setSaving(false);

    }

  };

  return (

    <div className="min-h-screen bg-gray-100 p-4 font-sans">

      <div className="max-w-3xl mx-auto bg-white shadow-xl rounded-2xl overflow-hidden">

        {/* HEADER */}
        <div className="bg-slate-800 p-6 text-white">

          <h1 className="text-xl font-bold italic text-yellow-400">
            VTECH250 FEE MASTER
          </h1>

          <p className="text-slate-300 text-sm mt-1">
            Session + Class Wise Fee Management
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-5">

            {/* SESSION */}
            <div>

              <label className="text-xs font-bold text-slate-300 flex items-center gap-2 mb-2">
                <CalendarDays size={15} />
                Academic Session
              </label>

              <select
                value={selectedSession}
                onChange={e => setSelectedSession(e.target.value)}
                className="w-full p-3 rounded-lg bg-slate-700 text-white outline-none"
              >

                <option value="">Select Session</option>

                {sessions.map(session => (

                  <option key={session.id} value={session.id}>
                    {session.name || session.sessionName}
                    {session.isActive ? " (Active)" : ""}
                  </option>

                ))}

              </select>

            </div>

            {/* CLASS */}
            <div>

              <label className="text-xs font-bold text-slate-300 mb-2 block">
                Select Class
              </label>

              <select
                value={selectedClass}
                onChange={e => setSelectedClass(e.target.value)}
                className="w-full p-3 rounded-lg bg-slate-700 text-white outline-none"
              >

                {classes.map(cls => (
                  <option key={cls} value={cls}>
                    Class: {cls}
                  </option>
                ))}

              </select>

            </div>

          </div>

          {/* ADD NEW FIELD */}
          <div className="flex gap-2 mt-5">

            <input
              type="text"
              placeholder="New Fee Name..."
              value={newFieldName}
              onChange={e => setNewFieldName(e.target.value)}
              onKeyDown={e => {
                if (e.key === "Enter") addField();
              }}
              className="flex-1 min-w-0 bg-slate-700 border border-slate-600 rounded-lg outline-none px-3 py-3 text-sm"
            />

            <button
              onClick={addField}
              className="bg-green-600 hover:bg-green-500 px-4 rounded-lg text-white"
            >
              <PlusCircle size={24} />
            </button>

          </div>

        </div>

        {/* FEE LIST */}
        <div className="p-6">

          {loading ? (

            <div className="flex justify-center py-10">
              <Loader2 className="animate-spin text-blue-600" size={30} />
            </div>

          ) : !selectedSession ? (

            <p className="text-center py-10 text-red-500">
              Pehle session create karein!
            </p>

          ) : fees.length === 0 ? (

            <p className="text-center py-10 text-gray-400">
              Is class aur session ke liye abhi koi fee add nahi hai.
            </p>

          ) : (

            <div className="space-y-4">

              {fees.map((fee, index) => (

                <div
                  key={fee.id || `new-${index}`}
                  className="flex flex-col sm:flex-row sm:items-center gap-3 bg-gray-50 p-4 rounded-xl border border-gray-200 shadow-sm"
                >

                  {/* FEE NAME */}
                  <div className="flex-1">

                    <label className="text-xs text-gray-400 font-bold mb-1 block">
                      FEE NAME
                    </label>

                    <input
                      type="text"
                      value={fee.name}
                      onChange={e =>
                        handleNameChange(index, e.target.value)
                      }
                      className="w-full bg-transparent border-b border-gray-300 p-2 outline-none focus:border-blue-500 font-semibold"
                    />

                  </div>

                  {/* AMOUNT */}
                  <div>

                    <label className="text-xs text-gray-400 font-bold mb-1 block">
                      AMOUNT
                    </label>

                    <div className="relative">

                      <span className="absolute left-3 top-2 text-gray-400">
                        ₹
                      </span>

                      <input
                        type="number"
                        min="0"
                        value={fee.amount}
                        onChange={e =>
                          handleChange(index, e.target.value)
                        }
                        className="pl-7 pr-3 py-2 border rounded-lg w-32 text-right font-bold text-blue-600 outline-none focus:border-blue-500"
                      />

                    </div>

                  </div>

                  {/* DELETE */}
                  <button
                    onClick={() => deleteField(index)}
                    className="text-red-400 hover:text-red-600 p-2 self-end sm:self-center"
                  >
                    <Trash2 size={20} />
                  </button>

                </div>

              ))}

            </div>

          )}

        </div>

        {/* FOOTER */}
        <div className="p-6 bg-gray-100 border-t">

          <button
            onClick={handleSave}
            disabled={
              saving ||
              loading ||
              !selectedSession ||
              fees.length === 0
            }
            className="w-full py-4 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-lg flex justify-center items-center gap-2 disabled:opacity-50"
          >

            {saving ? (
              <>
                <Loader2 className="animate-spin" />
                SAVING...
              </>
            ) : (
              <>
                <Save size={20} />
                SAVE ALL CHANGES
              </>
            )}

          </button>

        </div>

      </div>

    </div>

  );

};

export default FeeManager;
