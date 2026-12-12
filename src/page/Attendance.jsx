import React, { useEffect, useState } from "react";
import { db } from "../firebase";
import {
  collection,
  doc,
  updateDoc,
  onSnapshot,
  query,
  orderBy,
  setDoc,
  addDoc,
  serverTimestamp,
  where,
  limit,
  getDocs,
  writeBatch,
  deleteField
} from "firebase/firestore";
import toast from "react-hot-toast";

export default function Attendance() {
  /* ---------------- DYNAMIC SESSION LOGIC ---------------- */
  const getCurrentSession = () => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();
    if (currentMonth >= 3) {
      return `${currentYear}-${(currentYear + 1).toString().slice(-2)}`;
    } else {
      return `${currentYear - 1}-${currentYear.toString().slice(-2)}`;
    }
  };

  const CURRENT_ACTIVE_SESSION = getCurrentSession();
  const sessions = ["2024-25", "2025-26", "2026-27", "2027-28"];

  /* ---------------- STATES ---------------- */
  const [session, setSession] = useState(CURRENT_ACTIVE_SESSION);
  const months = ["April", "May", "June", "July", "August", "September", "October", "November", "December", "January", "February", "March"];
  const today = new Date();
  const currentMonthName = today.toLocaleString("en-US", { month: "long" });
  const currentDay = today.getDate();

  const [month, setMonth] = useState(currentMonthName);
  const [classList, setClassList] = useState([]);
  const [className, setClassName] = useState("");
  const [students, setStudents] = useState([]);
  const [limitCount, setLimitCount] = useState(10);
  const [hasMore, setHasMore] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [holidays, setHolidays] = useState({});
  const [activeTooltip, setActiveTooltip] = useState(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);

  /* ---------------- LOAD CLASSES ---------------- */
  useEffect(() => {
    const q = query(collection(db, "classes"), orderBy("name", "asc"));
    const unsub = onSnapshot(q, (snap) => {
      const fetchedClasses = snap.docs.map(doc => doc.data().name || doc.id);
      setClassList(fetchedClasses);
      if (fetchedClasses.length > 0 && !className) setClassName(fetchedClasses[0]);
    });
    return () => unsub();
  }, []);

  /* ---------------- LOAD DATA ---------------- */
  useEffect(() => {
    if (!className) return;
    setLoading(true);

    const q = query(
      collection(db, "students"),
      where("session", "==", session),
      where("className", "==", className),
      orderBy("rollNumber", "asc"),
      limit(limitCount)
    );

    const unsub = onSnapshot(q, (snap) => {
      const data = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(s => !s.deletedAt);
      setStudents(data);
      setHasMore(snap.docs.length === limitCount);
      setLoading(false);
    }, (error) => {
      console.error("Firestore Error:", error);
      setLoading(false);
    });
    return () => unsub();
  }, [session, className, limitCount]);

  const loadMoreStudents = () => {
    setLimitCount(prev => prev + 10);
  };

  /* ---------------- LOAD HOLIDAYS ---------------- */
  useEffect(() => {
    const holidayDocRef = doc(db, "metadata", `holidays_${session}_${month}`);
    const unsub = onSnapshot(holidayDocRef, (docSnap) => {
      setHolidays(docSnap.exists() ? docSnap.data() : {});
    });
    return () => unsub();
  }, [session, month]);

  /* ---------------- HELPERS ---------------- */
  const getActualYear = () => {
    const mIndex = months.indexOf(month);
    const startYear = parseInt(session.split("-")[0]);
    return mIndex >= 9 ? startYear + 1 : startYear;
  };
  const getDaysInMonth = () => {
    const actualYear = getActualYear();
    const dateObj = new Date(`${month} 1, ${actualYear}`);
    return new Date(actualYear, dateObj.getMonth() + 1, 0).getDate();
  };
  const isSunday = (day) => {
    const actualYear = getActualYear();
    return new Date(`${month} ${day}, ${actualYear}`).getDay() === 0;
  };

  const isFutureDay = (day) => {
    const year = getActualYear();
    const mIdx = new Date(`${month} 1, ${year}`).getMonth();
    const dObj = new Date(year, mIdx, day);
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    return dObj > t;
  };

  const isEligibleDay = (day) =>
    !holidays[`day_${day}`] && !isSunday(day) && !isFutureDay(day);

  const weekdayShort = (day) =>
    new Date(`${month} ${day}, ${getActualYear()}`).toLocaleString("en-US", { weekday: "short" });

  /* ---------------- HOLIDAY & NOTICE LOGIC ---------------- */
  const toggleHoliday = async (day) => {
    if (isSunday(day)) return toast.error("Sunday is default holiday");
    const dayKey = `day_${day}`;
    if (holidays[dayKey]) return toast.error("Holiday already locked!");

    let holidayReason = prompt(`Enter Holiday Reason for Day ${day}:`);
    if (!holidayReason) return;

    try {
      const actualYear = getActualYear();
      const holidayDate = `${day} ${month} ${actualYear}`;

      await setDoc(doc(db, "metadata", `holidays_${session}_${month}`), {
        [dayKey]: true,
        [`${dayKey}_reason`]: holidayReason
      }, { merge: true });

      await addDoc(collection(db, "notices"), {
        title: "Holiday Notice 🚩",
        description: `School will remain closed on ${holidayDate} for: ${holidayReason}.`,
        date: holidayDate,
        createdAt: serverTimestamp(),
        audience: "student",
        type: "holiday",
        session: session
      });

      toast.success("Holiday Locked & Notice Posted!");
    } catch (e) { toast.error("Failed!"); }
  };

  /* ---------------- ATTENDANCE (same pe click = blank) ---------------- */
  const markAttendance = async (student, day, status) => {
    if (holidays[`day_${day}`] || isSunday(day)) return toast.error("Locked!");
    const dayKey = `${month}_day_${day}`;
    const monthData = student.attendance?.[month] || {};
    const prevStatus = monthData[dayKey];
    const toggleOff = prevStatus === status;

    let present = monthData.present || 0;
    let absent = monthData.absent || 0;
    if (prevStatus === "P") present--;
    if (prevStatus === "A") absent--;
    if (!toggleOff) {
      if (status === "P") present++;
      if (status === "A") absent++;
    }

    try {
      setActionLoading(true);
      await updateDoc(doc(db, "students", student.id), {
        [`attendance.${month}.${dayKey}`]: toggleOff ? deleteField() : status,
        [`attendance.${month}.present`]: Math.max(0, present),
        [`attendance.${month}.absent`]: Math.max(0, absent),
      });
      toast.success(toggleOff ? "Blank kar diya" : "Updated!");
    } catch (e) {
      toast.error("Error!");
    } finally {
      setActionLoading(false);
    }
  };

  /* ---------------- BULK: POORI CLASS SAB P ---------------- */
  const markAllPresent = async (daysToMark, label, includeFuture = false) => {
    if (!className) return;

    const eligible = daysToMark.filter((d) =>
      includeFuture ? (!holidays[`day_${d}`] && !isSunday(d)) : isEligibleDay(d)
    );
    if (eligible.length === 0) {
      return toast.error("Koi valid din nahi mila (Sunday / Holiday skip hote hain)");
    }

    const ok = window.confirm(
      `${className} ke SAARE students ko "${label}" ke liye Present mark karein?\n\n(Jo pehle se marked hain wo change nahi honge)`
    );
    if (!ok) return;

    try {
      setActionLoading(true);

      const snap = await getDocs(
        query(
          collection(db, "students"),
          where("session", "==", session),
          where("className", "==", className)
        )
      );
      const allStudents = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((s) => !s.deletedAt);

      const totalDays = getDaysInMonth();
      let batch = writeBatch(db);
      let ops = 0;
      let changedStudents = 0;

      for (const s of allStudents) {
        const monthData = s.attendance?.[month] || {};
        const updates = {};
        let added = 0;

        eligible.forEach((d) => {
          const key = `${month}_day_${d}`;
          if (!monthData[key]) {
            updates[`attendance.${month}.${key}`] = "P";
            added++;
          }
        });

        if (added === 0) continue;

        let present = 0;
        let absent = 0;
        for (let d = 1; d <= totalDays; d++) {
          const key = `${month}_day_${d}`;
          const st = updates[`attendance.${month}.${key}`] || monthData[key];
          if (st === "P") present++;
          else if (st === "A") absent++;
        }
        updates[`attendance.${month}.present`] = present;
        updates[`attendance.${month}.absent`] = absent;

        batch.update(doc(db, "students", s.id), updates);
        ops++;
        changedStudents++;

        if (ops === 400) {
          await batch.commit();
          batch = writeBatch(db);
          ops = 0;
        }
      }

      if (ops > 0) await batch.commit();

      if (changedStudents === 0) toast("Sabka attendance pehle se marked hai.");
      else toast.success(`${changedStudents} students ko Present mark kar diya! 🎉`);
    } catch (e) {
      console.error(e);
      toast.error("Bulk attendance fail ho gayi!");
    } finally {
      setActionLoading(false);
    }
  };

  /* ---------------- BULK: POORI CLASS KA POORA MONTH SIRF P HATAO ---------------- */
  const clearAllPresentMonth = async () => {
    if (!className) return;

    const ok = window.confirm(
      `${className} ke SAARE students ka "${month}" ka sirf P hata dein?\n\n(A waise hi rahega)`
    );
    if (!ok) return;

    try {
      setActionLoading(true);

      const snap = await getDocs(
        query(
          collection(db, "students"),
          where("session", "==", session),
          where("className", "==", className)
        )
      );
      const allStudents = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((s) => !s.deletedAt);

      const totalDays = getDaysInMonth();
      let batch = writeBatch(db);
      let ops = 0;
      let changedStudents = 0;

      for (const s of allStudents) {
        const monthData = s.attendance?.[month] || {};
        const updates = {};
        let removed = 0;
        let absent = 0;

        for (let d = 1; d <= totalDays; d++) {
          const key = `${month}_day_${d}`;
          if (monthData[key] === "P") {
            updates[`attendance.${month}.${key}`] = deleteField();
            removed++;
          } else if (monthData[key] === "A") {
            absent++;
          }
        }

        if (removed === 0) continue;

        updates[`attendance.${month}.present`] = 0;
        updates[`attendance.${month}.absent`] = absent;

        batch.update(doc(db, "students", s.id), updates);
        ops++;
        changedStudents++;

        if (ops === 400) {
          await batch.commit();
          batch = writeBatch(db);
          ops = 0;
        }
      }

      if (ops > 0) await batch.commit();

      if (changedStudents === 0) toast("Koi P mila hi nahi.");
      else toast.success(`${changedStudents} students ka P hata diya! 🧹`);
    } catch (e) {
      console.error(e);
      toast.error("P hatane me error aaya!");
    } finally {
      setActionLoading(false);
    }
  };

  /* ---------------- EK STUDENT KE SABHI DIN P ---------------- */
  const markStudentAllPresent = async (student) => {
    const days = allDaysOfMonth().filter(
      (d) => !holidays[`day_${d}`] && !isSunday(d)
    );
    if (days.length === 0) return toast.error("Koi valid din nahi mila");

    const updates = {};
    days.forEach((d) => {
      updates[`attendance.${month}.${month}_day_${d}`] = "P";
    });
    updates[`attendance.${month}.present`] = days.length;
    updates[`attendance.${month}.absent`] = 0;

    try {
      setActionLoading(true);
      await updateDoc(doc(db, "students", student.id), updates);
      toast.success(`${student.name} - sab P ho gaya! ✅`);
    } catch (e) {
      console.error(e);
      toast.error("Failed!");
    } finally {
      setActionLoading(false);
    }
  };

  const allDaysOfMonth = () => [...Array(getDaysInMonth())].map((_, i) => i + 1);
  const canMarkToday =
    month === currentMonthName &&
    getActualYear() === today.getFullYear() &&
    isEligibleDay(currentDay);

  /* ---------------- PRINT LOGIC ---------------- */
  const handlePrint = () => {
    const printContent = document.getElementById("attendance-table-to-print");
    let holidayGridHTML = `<table style="width:100%; border:1px solid black; margin-top:15px; border-collapse:collapse;"><tr><th colspan="4" style="background:#f2f2f2; padding:5px; border:1px solid black; font-size:12px;">🚩 HOLIDAY DETAILS</th></tr><tr>`;
    let count = 0;
    [...Array(getDaysInMonth())].forEach((_, i) => {
      const day = i + 1;
      const dayKey = `day_${day}`;
      if (holidays[dayKey]) {
        if (count > 0 && count % 4 === 0) holidayGridHTML += `</tr><tr>`;
        holidayGridHTML += `<td style="border:1px solid black; padding:5px; font-size:10px;"><b>Day ${day}:</b> ${holidays[dayKey + "_reason"] || "Holiday"}</td>`;
        count++;
      }
    });
    holidayGridHTML += `</tr></table>`;

    const WinPrint = window.open('', '', 'width=1200,height=900');
    WinPrint.document.write(`
      <html>
        <head>
          <title>Attendance Register - ${className}</title>
          <style>
            @page { size: landscape; margin: 5mm; }
            body { font-family: sans-serif; font-size: 10px; }
            table { width: 100%; border-collapse: collapse !important; border: 1.5px solid black !important; }
            th, td { border: 1px solid black !important; padding: 3px; text-align: center; }
            .student-info { text-align: left; width: 150px; font-weight: bold; }
            .no-print { display: none !important; }
          </style>
        </head>
        <body>
          <h2 style="text-align:center;">Register: ${className} | ${month} ${getActualYear()}</h2>
          ${printContent.innerHTML}
          ${count > 0 ? holidayGridHTML : ""}
        </body>
      </html>
    `);
    WinPrint.document.close();
    WinPrint.focus();
    setTimeout(() => { WinPrint.print(); WinPrint.close(); }, 500);
  };

  /* ---------------- SEARCH FILTER ---------------- */
  const filteredStudents = students.filter((s) => {
    const t = searchTerm.trim().toLowerCase();
    if (!t) return true;
    return (
      String(s.name || "").toLowerCase().includes(t) ||
      String(s.rollNumber ?? "").toLowerCase().includes(t)
    );
  });

  /* ---------------- PER STUDENT TOTAL P / A (sirf dikhne wale din: Sunday/Holiday skip) ---------------- */
  const getStudentCounts = (student) => {
    const mData = student.attendance?.[month] || {};
    let p = 0;
    let a = 0;
    for (let d = 1; d <= getDaysInMonth(); d++) {
      if (isSunday(d) || holidays[`day_${d}`]) continue;
      const st = mData[`${month}_day_${d}`];
      if (st === "P") p++;
      else if (st === "A") a++;
    }
    return { p, a };
  };

  /* ---------------- CLASS STATS (actual P/A gino, counter fields pe dependency nahi) ---------------- */
  const statsDays = getDaysInMonth();
  const classStats = filteredStudents.reduce((acc, student) => {
    const mData = student.attendance?.[month] || {};
    for (let d = 1; d <= statsDays; d++) {
      const st = mData[`${month}_day_${d}`];
      if (st === "P") acc.totalPresent++;
      else if (st === "A") acc.totalAbsent++;
    }
    return acc;
  }, { totalPresent: 0, totalAbsent: 0 });

  return (
    <div className="min-h-screen bg-gray-50 px-2 py-4 sm:px-6 md:py-8" onClick={() => setActiveTooltip(null)}>

      {loading && (
        <div className="fixed inset-0 z-[100] bg-white/70 backdrop-blur-sm flex flex-col items-center justify-center">
          <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
          <p className="mt-4 font-black text-gray-700 animate-pulse">Loading Attendance Data...</p>
        </div>
      )}

      <style>{`
        #attendance-table-to-print table { border-collapse: collapse !important; border: 2px solid black !important; width: 100%; }
        #attendance-table-to-print th, #attendance-table-to-print td { border: 1px solid black !important; }
        .print-only { display: none; }
      `}</style>

      <div className="container mx-auto">
        <div className="flex flex-col md:flex-row md:items-center justify-between mb-6 gap-4">
          <h2 className="text-2xl font-black text-gray-800 tracking-tight">Attendance Pro <span className="text-blue-600">({session})</span></h2>
          <div className="flex flex-wrap gap-2">
            {canMarkToday && (
              <button
                disabled={actionLoading}
                onClick={() => markAllPresent([currentDay], `Aaj (${currentDay} ${month})`)}
                className="bg-green-600 text-white px-5 py-2 rounded-xl font-bold shadow-lg hover:bg-green-700 active:scale-95 transition-all disabled:opacity-50"
              >
                ✓ Aaj Sab P
              </button>
            )}
            <button
              disabled={actionLoading}
              onClick={() => markAllPresent(allDaysOfMonth(), `Poora ${month}`, true)}
              className="bg-emerald-700 text-white px-5 py-2 rounded-xl font-bold shadow-lg hover:bg-emerald-800 active:scale-95 transition-all disabled:opacity-50"
            >
              ✓ Poora Month Sab P
            </button>
            <button
              disabled={actionLoading}
              onClick={clearAllPresentMonth}
              className="bg-red-600 text-white px-5 py-2 rounded-xl font-bold shadow-lg hover:bg-red-700 active:scale-95 transition-all disabled:opacity-50"
            >
              ✕ Poora Month Sab P Hatao
            </button>
            <button onClick={handlePrint} className="bg-indigo-600 text-white px-5 py-2 rounded-xl font-bold shadow-lg hover:bg-indigo-700 active:scale-95 transition-all">🖨️ Print Register</button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
          <div className="bg-white p-4 rounded-2xl border-l-4 border-blue-600 shadow-sm border border-gray-200">
            <p className="text-xs font-bold text-gray-400 uppercase">Students Loaded</p>
            <h3 className="text-2xl font-black">{students.length}</h3>
          </div>
          <div className="bg-white p-4 rounded-2xl border-l-4 border-green-600 shadow-sm border border-gray-200">
            <p className="text-xs font-bold text-gray-400 uppercase">Total Presents</p>
            <h3 className="text-2xl font-black text-green-600">{classStats.totalPresent}</h3>
          </div>
          <div className="bg-white p-4 rounded-2xl border-l-4 border-red-600 shadow-sm border border-gray-200">
            <p className="text-xs font-bold text-gray-400 uppercase">Total Absents</p>
            <h3 className="text-2xl font-black text-red-600">{classStats.totalAbsent}</h3>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:flex lg:flex-nowrap gap-3 mb-6 bg-white p-4 rounded-xl shadow-sm border border-gray-300">
          <select value={session} onChange={(e) => { setSession(e.target.value); setLimitCount(10); }} className="border p-2 rounded-lg text-sm w-full outline-none">
            {sessions.map(s => <option key={s} value={s}>{s} {s === CURRENT_ACTIVE_SESSION ? "(Current)" : ""}</option>)}
          </select>
          <select value={month} onChange={(e) => setMonth(e.target.value)} className="border p-2 rounded-lg text-sm w-full outline-none">{months.map(m => <option key={m}>{m}</option>)}</select>
          <select value={className} onChange={(e) => { setClassName(e.target.value); setLimitCount(10); }} className="border p-2 rounded-lg text-sm w-full outline-none">
            {classList.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <input type="text" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} placeholder="Search..." className="border p-2.5 rounded-lg text-sm w-full outline-none focus:ring-2 focus:ring-blue-500" />
        </div>

        <div id="attendance-table-to-print" className="bg-white overflow-hidden mb-4 border-2 border-black">
          <div className="overflow-x-auto max-h-[65vh] relative">
            <table className="w-full border-separate border-spacing-0 table-fixed">
              <thead>
                <tr className="bg-slate-800 text-white">
                  <th className="sticky left-0 z-40 bg-slate-800 p-4 text-left w-[140px] sm:w-[200px] border-b border-white">Student Info</th>

                  <th className="no-print sticky left-[140px] sm:left-[200px] z-40 bg-slate-800 p-2 text-center w-[55px] border-b border-r border-white text-[10px]">
                    All P
                  </th>

                  {allDaysOfMonth().map((day) => {
                    const sunday = isSunday(day);
                    const holiday = !!holidays[`day_${day}`];
                    const isToday = day === currentDay && month === currentMonthName;
                    return (
                      <th
                        key={day}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (holiday) setActiveTooltip(activeTooltip === day ? null : day);
                          else toggleHoliday(day);
                        }}
                        title={holiday ? "Holiday - reason dekhne ke liye click karo" : "Holiday lagane ke liye click karo"}
                        className={`relative p-2 text-center border-b border-r border-white w-[50px] sm:w-[55px] cursor-pointer ${
                          holiday ? "bg-red-600" : sunday ? "bg-rose-800" : isToday ? "bg-orange-500" : ""
                        }`}
                      >
                        <div className="text-sm font-black">{day}</div>
                        <div className="text-[9px] font-normal opacity-80">{weekdayShort(day)}</div>
                        {holiday && <div className="text-[9px]">🚩</div>}

                        {holiday && activeTooltip === day && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="no-print absolute top-full left-1/2 -translate-x-1/2 z-50 mt-1 w-36 bg-white text-gray-800 text-[10px] font-semibold p-2 rounded-lg shadow-xl border border-gray-300 text-left normal-case"
                          >
                            {holidays[`day_${day}_reason`] || "Holiday"}
                          </div>
                        )}
                      </th>
                    );
                  })}

                  <th className="sticky right-[60px] z-40 bg-green-700 text-white p-2 text-center w-[60px] border-b border-l border-white text-[10px]">
                    Total P
                  </th>
                  <th className="sticky right-0 z-40 bg-red-700 text-white p-2 text-center w-[60px] border-b border-l border-white text-[10px]">
                    Total A
                  </th>
                </tr>
              </thead>

              <tbody>
                {filteredStudents.length === 0 && !loading && (
                  <tr>
                    <td colSpan={getDaysInMonth() + 4} className="p-10 text-center text-gray-500 font-semibold">
                      Koi student nahi mila.
                    </td>
                  </tr>
                )}

                {filteredStudents.map((s) => {
                  const monthData = s.attendance?.[month] || {};
                  return (
                    <tr key={s.id} className="hover:bg-blue-50/40">
                      <td className="student-info sticky left-0 z-20 bg-white p-2 text-left border-b border-r border-gray-300">
                        <div className="font-black text-gray-800 uppercase text-xs sm:text-sm truncate">{s.name}</div>
                        <div className="text-[10px] font-bold text-gray-400">Roll: {s.rollNumber ?? "---"}</div>
                      </td>

                      <td className="no-print sticky left-[140px] sm:left-[200px] z-20 bg-white p-1 text-center border-b border-r border-gray-300">
                        <button
                          disabled={actionLoading}
                          onClick={() => markStudentAllPresent(s)}
                          className="px-2 py-1 rounded-md bg-green-600 text-white text-[10px] font-black hover:bg-green-700 active:scale-95 disabled:opacity-50"
                        >
                          All P
                        </button>
                      </td>

                      {allDaysOfMonth().map((day) => {
                        const sunday = isSunday(day);
                        const holiday = !!holidays[`day_${day}`];
                        const future = isFutureDay(day);
                        const status = monthData[`${month}_day_${day}`];

                        if (sunday || holiday) {
                          return (
                            <td
                              key={day}
                              className={`border-b border-r border-gray-300 text-center text-[10px] font-black ${
                                holiday ? "bg-red-100 text-red-600" : "bg-rose-50 text-rose-400"
                              }`}
                            >
                              {holiday ? "H" : "S"}
                            </td>
                          );
                        }

                        return (
                          <td
                            key={day}
                            className={`border-b border-r border-gray-300 p-0.5 text-center ${future ? "bg-gray-100" : ""}`}
                          >
                            {/* Print me sirf letter dikhega */}
                            <span className="print-only font-black">{status || ""}</span>

                            <div className="no-print flex items-center justify-center gap-0.5">
                              <button
                                disabled={actionLoading || future}
                                onClick={() => markAttendance(s, day, "P")}
                                className={`w-5 h-5 sm:w-6 sm:h-6 rounded text-[10px] font-black transition-all active:scale-90 disabled:cursor-not-allowed ${
                                  status === "P"
                                    ? "bg-green-600 text-white"
                                    : "bg-gray-100 text-gray-400 hover:bg-green-100"
                                } ${future ? "opacity-40" : ""}`}
                              >
                                P
                              </button>
                              <button
                                disabled={actionLoading || future}
                                onClick={() => markAttendance(s, day, "A")}
                                className={`w-5 h-5 sm:w-6 sm:h-6 rounded text-[10px] font-black transition-all active:scale-90 disabled:cursor-not-allowed ${
                                  status === "A"
                                    ? "bg-red-600 text-white"
                                    : "bg-gray-100 text-gray-400 hover:bg-red-100"
                                } ${future ? "opacity-40" : ""}`}
                              >
                                A
                              </button>
                            </div>
                          </td>
                        );
                      })}

                      <td className="sticky right-[60px] z-20 bg-green-50 text-green-700 text-center font-black text-sm border-b border-l border-gray-300">
                        {getStudentCounts(s).p}
                      </td>
                      <td className="sticky right-0 z-20 bg-red-50 text-red-700 text-center font-black text-sm border-b border-l border-gray-300">
                        {getStudentCounts(s).a}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {hasMore && !searchTerm && (
          <div className="flex justify-center mb-6">
            <button
              onClick={loadMoreStudents}
              className="px-8 py-3 rounded-xl bg-white border-2 border-blue-600 text-blue-600 font-black shadow hover:bg-blue-600 hover:text-white active:scale-95 transition-all"
            >
              Load More Students
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
