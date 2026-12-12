
import React, { useState, useEffect } from 'react';
import { db } from '../firebase';

import {
  collection,
  addDoc,
  getDocs,
  deleteDoc,
  doc,
  query,
  where,
  serverTimestamp
} from 'firebase/firestore';

import {
  Plus,
  Trash2,
  Save,
  Loader2,
  CalendarDays
} from 'lucide-react';

const FeeLedgerConfig = () => {
  const [feeHeads, setFeeHeads] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [selectedSession, setSelectedSession] = useState('');

  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(true);

  // Fetch sessions
  useEffect(() => {
    const fetchSessions = async () => {
      try {
        const snapshot = await getDocs(
          collection(db, "sessions")
        );

        const sessionData = snapshot.docs.map(d => ({
          id: d.id,
          ...d.data()
        }));

        setSessions(sessionData);

        // Automatically select active session
        const activeSession = sessionData.find(
          session => session.isActive === true
        );

        if (activeSession) {
          setSelectedSession(activeSession.id);
        } else if (sessionData.length > 0) {
          setSelectedSession(sessionData[0].id);
        }
      } catch (error) {
        console.error("Session fetch error:", error);
        alert("Session load nahi ho saka!");
      } finally {
        setFetching(false);
      }
    };

    fetchSessions();
  }, []);

  // Fetch fees according to selected session
  useEffect(() => {
    if (!selectedSession) {
      setFeeHeads([]);
      return;
    }

    const fetchFees = async () => {
      try {
        setFetching(true);

        const q = query(
          collection(db, "fee_settings"),
          where("sessionId", "==", selectedSession)
        );

        const snapshot = await getDocs(q);

        const data = snapshot.docs.map(d => ({
          id: d.id,
          ...d.data(),
          isNew: false
        }));

        setFeeHeads(data);

      } catch (error) {
        console.error("Fee fetch error:", error);
        alert("Fees load nahi ho payi!");
      } finally {
        setFetching(false);
      }
    };

    fetchFees();
  }, [selectedSession]);

  // Add new row
  const addNewRow = () => {
    if (!selectedSession) {
      alert("Pehle session select karein!");
      return;
    }

    setFeeHeads(prev => [
      ...prev,
      {
        name: '',
        amount: '',
        isNew: true
      }
    ]);
  };

  // Delete fee
  const handleDelete = async (index, id) => {
    if (!window.confirm("Kya aap ise delete karna chahte hain?")) {
      return;
    }

    try {
      if (id) {
        await deleteDoc(doc(db, "fee_settings", id));
      }

      setFeeHeads(prev =>
        prev.filter((_, i) => i !== index)
      );

    } catch (error) {
      console.error(error);
      alert("Delete nahi ho paya!");
    }
  };

  // Change input
  const handleChange = (index, field, value) => {
    setFeeHeads(prev =>
      prev.map((item, i) =>
        i === index
          ? { ...item, [field]: value }
          : item
      )
    );
  };

  // Save fees
  const handleSave = async () => {
    if (!selectedSession) {
      alert("Pehle session select karein!");
      return;
    }

    const invalid = feeHeads.some(
      item => !item.name.trim() ||
      item.amount === '' ||
      Number(item.amount) < 0
    );

    if (invalid) {
      alert("Sabhi fee items ka name aur valid amount bharein!");
      return;
    }

    setLoading(true);

    try {
      const session = sessions.find(
        s => s.id === selectedSession
      );

      for (const head of feeHeads) {
        if (head.isNew) {
          await addDoc(collection(db, "fee_settings"), {
            name: head.name.trim(),
            amount: Number(head.amount),
            sessionId: selectedSession,
            sessionName: session?.name || session?.sessionName || '',
            createdAt: serverTimestamp()
          });
        }
      }

      alert("Fees successfully save ho gayi!");

      // Reload selected session fees
      const q = query(
        collection(db, "fee_settings"),
        where("sessionId", "==", selectedSession)
      );

      const snapshot = await getDocs(q);

      setFeeHeads(
        snapshot.docs.map(d => ({
          id: d.id,
          ...d.data(),
          isNew: false
        }))
      );

    } catch (error) {
      console.error("Save error:", error);
      alert("Saving mein error aaya!");
    } finally {
      setLoading(false);
    }
  };

  if (fetching && sessions.length === 0) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="animate-spin" size={30} />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 bg-gray-50 min-h-screen font-sans text-gray-800">

      <div className="max-w-3xl mx-auto bg-white shadow-xl rounded-2xl overflow-hidden">

        {/* Header */}
        <div className="bg-blue-900 p-4 md:p-6 flex flex-col sm:flex-row justify-between items-center gap-4 text-white">

          <div>
            <h1 className="text-xl font-bold">
              Fee Ledger Setup
            </h1>

            <p className="text-blue-200 text-sm">
              Session-wise Fee Configuration
            </p>
          </div>

          <button
            onClick={addNewRow}
            className="w-full sm:w-auto flex items-center justify-center gap-2 bg-blue-500 hover:bg-blue-400 px-4 py-2 rounded-lg font-medium"
          >
            <Plus size={18} />
            Item Add Karein
          </button>

        </div>

        <div className="p-4 md:p-6 space-y-5">

          {/* Session Selection */}
          <div className="bg-blue-50 border border-blue-200 p-4 rounded-xl">

            <label className="flex items-center gap-2 text-sm font-bold text-blue-900 mb-2">
              <CalendarDays size={18} />
              Academic Session Select Karein
            </label>

            <select
              value={selectedSession}
              onChange={e => setSelectedSession(e.target.value)}
              className="w-full p-3 border border-blue-200 rounded-lg bg-white outline-none focus:border-blue-500"
            >
              <option value="">Select Session</option>

              {sessions.map(session => (
                <option key={session.id} value={session.id}>
                  {session.name || session.sessionName}
                  {session.isActive ? " (Active)" : ""}
                </option>
              ))}

            </select>

            {sessions.length === 0 && (
              <p className="text-red-600 text-sm mt-2">
                Pehle sessions collection mein session add karein.
              </p>
            )}

          </div>

          {/* Fee Items */}
          {fetching ? (
            <div className="flex justify-center py-10">
              <Loader2 className="animate-spin" size={28} />
            </div>
          ) : feeHeads.length === 0 ? (

            <p className="text-center text-gray-400 py-10 italic">
              Is session mein abhi koi fee item add nahi hai.
            </p>

          ) : (

            feeHeads.map((head, index) => (

              <div
                key={head.id || index}
                className="relative flex flex-col sm:flex-row gap-4 items-start sm:items-center bg-gray-50 border border-gray-200 p-4 rounded-xl"
              >

                {/* Fee Name */}
                <div className="w-full sm:flex-1">

                  <label className="sm:hidden text-xs text-gray-400 font-bold uppercase mb-1 block">
                    Item Name
                  </label>

                  <input
                    type="text"
                    placeholder="e.g. Admission Fee"
                    className="w-full bg-transparent border-b border-gray-300 focus:border-blue-500 p-2 outline-none"
                    value={head.name}
                    onChange={e =>
                      handleChange(index, 'name', e.target.value)
                    }
                  />

                </div>

                {/* Amount */}
                <div className="w-full sm:w-32">

                  <label className="sm:hidden text-xs text-gray-400 font-bold uppercase mb-1 block">
                    Amount
                  </label>

                  <div className="relative">

                    <span className="absolute left-0 top-2 text-gray-400 font-semibold">
                      ₹
                    </span>

                    <input
                      type="number"
                      min="0"
                      placeholder="0"
                      className="w-full bg-transparent border-b border-gray-300 focus:border-blue-500 p-2 pl-5 outline-none"
                      value={head.amount}
                      onChange={e =>
                        handleChange(index, 'amount', e.target.value)
                      }
                    />

                  </div>

                </div>

                {/* Delete */}
                <button
                  onClick={() => handleDelete(index, head.id)}
                  className="absolute top-4 right-4 sm:static text-gray-400 hover:text-red-500 p-2"
                >
                  <Trash2 size={20} />
                </button>

              </div>

            ))

          )}

        </div>

        {/* Footer */}
        <div className="p-4 md:p-6 bg-gray-50 border-t">

          <button
            onClick={handleSave}
            disabled={loading || !selectedSession || fetching}
            className="w-full flex items-center justify-center gap-2 bg-green-600 hover:bg-green-700 text-white px-8 py-3 rounded-xl font-bold disabled:opacity-50 shadow-md"
          >

            {loading ? (
              <Loader2 className="animate-spin" />
            ) : (
              <Save size={20} />
            )}

            Final Save Karein

          </button>

        </div>

      </div>

    </div>
  );
};

export default FeeLedgerConfig;
