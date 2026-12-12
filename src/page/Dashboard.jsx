
import React, { useEffect, useState, useMemo } from "react";

import {
  collection,
  onSnapshot,
  query,
  where
} from "firebase/firestore";

import { db } from "../firebase";

import {
  HiUserGroup,
  HiCheckCircle,
  HiXCircle,
  HiCurrencyRupee,
  HiChevronLeft,
  HiChevronRight,
  HiClipboardCheck,
  HiExclamationCircle,
  HiClock,
  HiTrendingUp
} from "react-icons/hi";

export default function Dashboard() {
  const [students, setStudents] = useState([]);
  const [feesData, setFeesData] = useState([]);
  const [dynamicClasses, setDynamicClasses] = useState([]);
  const [sessions, setSessions] = useState([]);

  const [selectedSession, setSelectedSession] = useState("");
  const [selectedDate, setSelectedDate] = useState(new Date());

  const [loading, setLoading] = useState(true);

  const currentDay = selectedDate.getDate();

  const currentMonth = selectedDate.toLocaleString("en-US", {
    month: "short"
  });

  // Date ko local timezone ke hisab se format karna
  const formatDate = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
  };

  // ------------------------------------------
  // 1. FETCH SESSIONS, CLASSES AND FEES
  // ------------------------------------------
  useEffect(() => {
    setLoading(true);

    // A. Sessions
    const unsubSessions = onSnapshot(
      collection(db, "sessions"),
      (snap) => {
        const sessionList = snap.docs.map(d => ({
          id: d.id,
          ...d.data(),
          name:
            d.data().name ||
            d.data().sessionName ||
            d.data().title ||
            d.id
        }));

        setSessions(sessionList);

        // Active session select karo
        setSelectedSession(prev => {
          const exists = sessionList.some(
            s => s.name === prev
          );

          if (exists) return prev;

          const active =
            sessionList.find(s => s.isActive === true) ||
            sessionList.find(s => s.active === true) ||
            sessionList[0];

          return active?.name || "";
        });

        setLoading(false);
      },
      (error) => {
        console.error("Session Error:", error);
        setLoading(false);
      }
    );

    // B. Classes
    const unsubClasses = onSnapshot(
      collection(db, "classes"),
      (snap) => {
        const cList = snap.docs.map(d =>
          d.data().className ||
          d.data().name ||
          d.id
        );

        const sorted = [...new Set(cList)].sort(
          (a, b) =>
            a.localeCompare(b, undefined, {
              numeric: true,
              sensitivity: "base"
            })
        );

        setDynamicClasses(sorted);
      },
      (error) => console.error("Classes Error:", error)
    );

    // C. Fee History
    const unsubFees = onSnapshot(
      collection(db, "feesManage"),
      (snap) => {
        const list = snap.docs.map(d => ({
          id: d.id,
          ...d.data()
        }));

        setFeesData(list);
      },
      (error) => console.error("Fees Error:", error)
    );

    return () => {
      unsubSessions();
      unsubClasses();
      unsubFees();
    };
  }, []);

  // ------------------------------------------
  // 2. FETCH STUDENTS SESSION WISE
  // ------------------------------------------
  useEffect(() => {
    if (!selectedSession) {
      setStudents([]);
      return;
    }

    setLoading(true);

    const studentQuery = query(
      collection(db, "students"),
      where("session", "==", selectedSession)
    );

    const unsubStudents = onSnapshot(
      studentQuery,
      (snap) => {
        const list = snap.docs
          .map(d => ({
            id: d.id,
            ...d.data()
          }))
          .filter(s => !s.deletedAt);

        setStudents(list);
        setLoading(false);
      },
      (error) => {
        console.error("Students Error:", error);
        setLoading(false);
      }
    );

    return () => unsubStudents();
  }, [selectedSession]);

  // ------------------------------------------
  // 3. SESSION WISE CLASS REPORT
  // ------------------------------------------
  const classWiseReport = useMemo(() => {
    return dynamicClasses.map(cls => {
      const classStudents = students.filter(
        s => s.className === cls
      );

      const studentIds = new Set(
        classStudents.map(s => s.id)
      );

      const dayKey = `day_${currentDay}`;

      let present = 0;
      let absent = 0;
      let classCollection = 0;
      let classPending = 0;

      const paidStudentIds = new Set();

      // Attendance and pending
      classStudents.forEach(student => {
        const status =
          student.attendance?.[selectedSession]?.[currentMonth]?.[dayKey]?.status;

        if (status === "P") present++;
        else if (status === "A") absent++;

        classPending += Number(student.balance || 0);
      });

      // Fee collection
      feesData.forEach(feeDoc => {
        // feesManage/{studentId} document ID ko bhi support karega
        const feeStudentId =
          feeDoc.studentId || feeDoc.id;

        if (!studentIds.has(feeStudentId)) return;

        feeDoc.history?.forEach(entry => {
          if (
            entry.session === selectedSession &&
            Number(entry.received) > 0
          ) {
            classCollection += Number(entry.received);

            paidStudentIds.add(feeStudentId);
          }
        });
      });

      return {
        className: cls,
        total: classStudents.length,
        present,
        absent,
        fees: classCollection,
        pending: classPending,
        paidCount: paidStudentIds.size
      };
    });
  }, [
    students,
    feesData,
    dynamicClasses,
    selectedSession,
    currentDay,
    currentMonth
  ]);

  // ------------------------------------------
  // 4. TOTAL CALCULATIONS
  // ------------------------------------------
  const totals = useMemo(() => {
    return classWiseReport.reduce(
      (acc, curr) => ({
        total: acc.total + curr.total,
        present: acc.present + curr.present,
        absent: acc.absent + curr.absent,
        fees: acc.fees + curr.fees,
        pending: acc.pending + curr.pending,
        paidCount: acc.paidCount + curr.paidCount
      }),
      {
        total: 0,
        present: 0,
        absent: 0,
        fees: 0,
        pending: 0,
        paidCount: 0
      }
    );
  }, [classWiseReport]);

  // ------------------------------------------
  // 5. DATE CHANGE
  // ------------------------------------------
  const changeDate = (days) => {
    const newDate = new Date(selectedDate);

    newDate.setDate(
      newDate.getDate() + days
    );

    setSelectedDate(newDate);
  };

  // ------------------------------------------
  // 6. SESSION CHANGE
  // ------------------------------------------
  const handleSessionChange = (sessionName) => {
    setSelectedSession(sessionName);
  };

  const activeSessionName =
    sessions.find(s => s.name === selectedSession)?.name ||
    selectedSession;

  // ------------------------------------------
  // UI
  // ------------------------------------------
  return (
    <div className="min-h-screen bg-[#F8FAFC] p-4 md:p-8 font-sans">

      <div className="max-w-[1600px] mx-auto">

        {/* HEADER */}
        <div className="bg-white p-6 rounded-[2.5rem] shadow-xl mb-10 border border-white flex flex-col lg:flex-row lg:items-center justify-between gap-6">

          <div className="flex items-center gap-4">

            <div className="w-14 h-14 bg-blue-600 rounded-2xl flex items-center justify-center text-white shadow-lg shadow-blue-200">
              <HiTrendingUp size={28} />
            </div>

            <div>
              <h1 className="text-2xl font-black text-slate-800 uppercase italic">
                School <span className="text-blue-600">Pro</span> Dashboard
              </h1>

              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-1 italic">
                Session Active: {activeSessionName || "Loading..."}
              </p>
            </div>

          </div>

          <div className="flex flex-wrap items-center gap-4">

            {/* DATE SELECTOR */}
            <div className="flex items-center bg-slate-100 rounded-2xl p-1 border border-slate-200">

              <button
                onClick={() => changeDate(-1)}
                className="p-2.5 hover:bg-white rounded-xl text-slate-500"
              >
                <HiChevronLeft size={22} />
              </button>

              <input
                type="date"
                className="bg-transparent text-[11px] font-black uppercase text-slate-700 px-3 outline-none cursor-pointer"
                value={formatDate(selectedDate)}
                onChange={(e) => {
                  if (!e.target.value) return;

                  const [year, month, day] = e.target.value
                    .split("-")
                    .map(Number);

                  setSelectedDate(
                    new Date(year, month - 1, day)
                  );
                }}
              />

              <button
                onClick={() => changeDate(1)}
                className="p-2.5 hover:bg-white rounded-xl text-slate-500"
              >
                <HiChevronRight size={22} />
              </button>

            </div>

            {/* DYNAMIC SESSION DROPDOWN */}
            <select
              value={selectedSession}
              onChange={(e) =>
                handleSessionChange(e.target.value)
              }
              className="px-6 py-3.5 rounded-2xl bg-slate-900 text-white font-black text-xs uppercase tracking-widest shadow-lg cursor-pointer hover:bg-blue-600 transition-all border-none"
            >

              <option value="">
                -- SELECT SESSION --
              </option>

              {sessions.map(session => (
                <option
                  key={session.id}
                  value={session.name}
                >
                  {session.name}
                  {session.isActive || session.active
                    ? " (Active)"
                    : ""}
                </option>
              ))}

            </select>

          </div>
        </div>

        {/* NO SESSION MESSAGE */}
        {!selectedSession && !loading && (
          <div className="bg-amber-50 border border-amber-200 text-amber-700 p-5 rounded-2xl mb-8 font-bold">
            <HiExclamationCircle className="inline mr-2" size={20} />
            Firebase ke sessions collection mein session add karein.
          </div>
        )}

        {/* STAT CARDS */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4 mb-10">

          <StatCard
            title="Strength"
            value={totals.total}
            icon={<HiUserGroup />}
            color="bg-blue-600"
            sub="Students"
          />

          <StatCard
            title="Present"
            value={totals.present}
            icon={<HiCheckCircle />}
            color="bg-emerald-500"
            sub="Selected Date"
          />

          <StatCard
            title="Absent"
            value={totals.absent}
            icon={<HiXCircle />}
            color="bg-rose-500"
            sub="Selected Date"
          />

          <StatCard
            title="Paid Count"
            value={totals.paidCount}
            icon={<HiClipboardCheck />}
            color="bg-indigo-600"
            sub="Fees Done"
          />

          <StatCard
            title="Collection"
            value={`₹${totals.fees.toLocaleString("en-IN")}`}
            icon={<HiCurrencyRupee />}
            color="bg-orange-500"
            sub="Received"
          />

          <StatCard
            title="Pending"
            value={`₹${totals.pending.toLocaleString("en-IN")}`}
            icon={<HiClock />}
            color="bg-red-600"
            sub="Due Amount"
          />

        </div>

        {/* CLASS WISE REPORT */}
        <div className="bg-white rounded-[3rem] shadow-2xl border border-white overflow-hidden">

          <div className="p-8 border-b border-slate-50 bg-slate-50/30">

            <h3 className="font-black text-slate-800 uppercase text-xs tracking-widest flex items-center gap-2">

              <span className="w-1.5 h-6 bg-blue-600 rounded-full"></span>

              Class Wise Financial Report

            </h3>

            <p className="text-[10px] text-slate-400 font-bold mt-2 uppercase">
              Session: {activeSessionName || "Not Selected"}
            </p>

          </div>

          <div className="overflow-x-auto px-6 pb-8">

            <table className="w-full text-left">

              <thead>
                <tr className="text-[10px] font-black text-slate-400 uppercase tracking-widest">

                  <th className="p-6">Class Name</th>

                  <th className="p-6 text-center">
                    Students
                  </th>

                  <th className="p-6 text-center">
                    Paid Students
                  </th>

                  <th className="p-6 text-right">
                    Dues
                  </th>

                  <th className="p-6 text-right">
                    Collected
                  </th>

                </tr>
              </thead>

              <tbody className="divide-y divide-slate-50">

                {classWiseReport.map((row, index) => (

                  <tr
                    key={row.className}
                    className="hover:bg-blue-50/40 transition-all group"
                  >

                    <td className="p-6">

                      <div className="flex items-center gap-4">

                        <span className="text-[10px] font-bold text-slate-300">
                          {(index + 1)
                            .toString()
                            .padStart(2, "0")}
                        </span>

                        <span className="font-black text-slate-700 text-sm group-hover:text-blue-600 transition-colors uppercase italic">
                          {row.className}
                        </span>

                      </div>

                    </td>

                    <td className="p-6 text-center font-black text-slate-500">
                      {row.total}
                    </td>

                    <td className="p-6 text-center">

                      <div className="inline-flex items-center gap-2 bg-indigo-50 px-3 py-1 rounded-full text-indigo-600 font-black text-xs">
                        {row.paidCount}
                        <span className="text-[8px] uppercase tracking-tighter">
                          Paid
                        </span>
                      </div>

                    </td>

                    <td className="p-6 text-right font-black text-rose-500">
                      ₹{row.pending.toLocaleString("en-IN")}
                    </td>

                    <td className="p-6 text-right font-black text-slate-800">
                      ₹{row.fees.toLocaleString("en-IN")}
                    </td>

                  </tr>

                ))}

                {!loading && classWiseReport.length === 0 && (
                  <tr>
                    <td
                      colSpan="5"
                      className="p-10 text-center text-slate-400 font-bold"
                    >
                      No Class Data Found
                    </td>
                  </tr>
                )}

              </tbody>

              {/* TOTAL ROW */}
              <tfoot>
                <tr className="bg-slate-50 font-black">

                  <td className="p-6 text-slate-800 uppercase text-xs">
                    Grand Total
                  </td>

                  <td className="p-6 text-center text-slate-800">
                    {totals.total}
                  </td>

                  <td className="p-6 text-center text-indigo-600">
                    {totals.paidCount}
                  </td>

                  <td className="p-6 text-right text-rose-600">
                    ₹{totals.pending.toLocaleString("en-IN")}
                  </td>

                  <td className="p-6 text-right text-blue-700">
                    ₹{totals.fees.toLocaleString("en-IN")}
                  </td>

                </tr>
              </tfoot>

            </table>

          </div>
        </div>

        {/* FOOTER */}
        <div className="mt-8 text-center">

          <p className="text-[10px] font-black text-slate-300 uppercase tracking-[0.3em] flex items-center justify-center gap-2">

            <HiExclamationCircle size={14} />

            Firestore Session Filter: {selectedSession || "Not Selected"}

          </p>

        </div>

      </div>
    </div>
  );
}

// ------------------------------------------
// STAT CARD
// ------------------------------------------
const StatCard = ({ title, value, icon, color, sub }) => (
  <div className="bg-white p-5 rounded-[2.2rem] shadow-lg border border-white flex items-center gap-4 hover:shadow-2xl transition-all">

    <div className={`w-11 h-11 ${color} rounded-2xl flex items-center justify-center text-white shadow-lg shrink-0`}>
      <span className="text-xl">
        {icon}
      </span>
    </div>

    <div className="min-w-0">

      <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-0.5">
        {title}
      </p>

      <p className="text-lg font-black text-slate-800 tracking-tighter truncate">
        {value}
      </p>

      <p className="text-[8px] font-bold text-slate-400 uppercase italic">
        {sub}
      </p>

    </div>

  </div>
);
