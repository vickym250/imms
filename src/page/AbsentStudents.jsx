
import React, { useEffect, useMemo, useState } from "react";
import {
  collection,
  onSnapshot,
  query,
  where,
} from "firebase/firestore";

import { db } from "../firebase";

import {
  CalendarDays,
  Users,
  Phone,
  Search,
  RefreshCw,
  UserX,
} from "lucide-react";

const MONTHS = [
  "January", "February", "March", "April",
  "May", "June", "July", "August",
  "September", "October", "November", "December",
];

const CLASSES = [
  "All Classes",
  "PG",
  "LKG",
  "UKG",
  ...Array.from({ length: 12 }, (_, i) => `Class ${i + 1}`),
];

export default function AbsentStudents() {
  const today = new Date();

  const [sessions, setSessions] = useState([]);
  const [students, setStudents] = useState([]);

  const [selectedSession, setSelectedSession] = useState("");
  const [selectedMonth, setSelectedMonth] = useState(
    MONTHS[today.getMonth()]
  );
  const [selectedDate, setSelectedDate] = useState(
    String(today.getDate())
  );
  const [selectedClass, setSelectedClass] = useState("All Classes");

  const [search, setSearch] = useState("");
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [loadingStudents, setLoadingStudents] = useState(true);
  const [error, setError] = useState("");

  // 1. Firebase se Sessions load karna
  useEffect(() => {
    const sessionsRef = collection(db, "sessions");

    const unsubscribe = onSnapshot(
      sessionsRef,
      (snapshot) => {
        const sessionList = snapshot.docs.map((doc) => ({
          id: doc.id,
          ...doc.data(),
        }));

        sessionList.sort((a, b) => {
          return (
            new Date(b.startDate || 0) -
            new Date(a.startDate || 0)
          );
        });

        setSessions(sessionList);

        // Active session automatically select
        const activeSession = sessionList.find(
          (session) => session.isActive === true
        );

        if (activeSession) {
          setSelectedSession(activeSession.name);
        } else if (sessionList.length > 0) {
          setSelectedSession(sessionList[0].name);
        } else {
          setSelectedSession("");
        }

        setLoadingSessions(false);
      },
      (err) => {
        console.error("Session Error:", err);
        setError("Sessions load nahi ho paaye.");
        setLoadingSessions(false);
      }
    );

    return () => unsubscribe();
  }, []);

  // 2. Selected session ke students load karna
  useEffect(() => {
    if (!selectedSession) {
      setStudents([]);
      setLoadingStudents(false);
      return;
    }

    setLoadingStudents(true);
    setError("");

    const studentsQuery = query(
      collection(db, "students"),
      where("session", "==", selectedSession)
    );

    const unsubscribe = onSnapshot(
      studentsQuery,
      (snapshot) => {
        const studentList = snapshot.docs
          .map((doc) => ({
            id: doc.id,
            ...doc.data(),
          }))
          .filter((student) => !student.deletedAt);

        studentList.sort((a, b) =>
          String(a.name || "").localeCompare(
            String(b.name || "")
          )
        );

        setStudents(studentList);
        setLoadingStudents(false);
      },
      (err) => {
        console.error("Students Error:", err);
        setError("Students load nahi ho paaye.");
        setLoadingStudents(false);
      }
    );

    return () => unsubscribe();
  }, [selectedSession]);

  // 3. Attendance ke according absent students filter
  const absentStudents = useMemo(() => {
    const dayKey = `${selectedMonth}_day_${selectedDate}`;

    return students.filter((student) => {
      const attendanceValue =
        student.attendance?.[selectedMonth]?.[dayKey];

      const isAbsent = attendanceValue === "A";

      const matchesClass =
        selectedClass === "All Classes" ||
        student.className === selectedClass;

      const searchText = search.toLowerCase().trim();

      const matchesSearch =
        !searchText ||
        String(student.name || "")
          .toLowerCase()
          .includes(searchText) ||
        String(student.admissionNo || "")
          .toLowerCase()
          .includes(searchText) ||
        String(student.rollNo || "")
          .toLowerCase()
          .includes(searchText) ||
        String(student.phone || "").includes(searchText);

      return isAbsent && matchesClass && matchesSearch;
    });
  }, [
    students,
    selectedMonth,
    selectedDate,
    selectedClass,
    search,
  ]);

  const totalStudents = students.filter((student) => {
    return (
      selectedClass === "All Classes" ||
      student.className === selectedClass
    );
  }).length;

  const callStudent = (phone) => {
    if (!phone) {
      alert("Student ka phone number available nahi hai.");
      return;
    }

    window.location.href = `tel:${phone}`;
  };

  return (
    <div className="min-h-screen bg-gray-50 p-4 md:p-6">
      <div className="mx-auto max-w-7xl">

        {/* Header */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-800">
              Absent Students
            </h1>
            <p className="mt-1 text-sm text-gray-500">
              Daily absent students ki list
            </p>
          </div>

          <div className="flex items-center gap-2 rounded-lg bg-white px-4 py-2 shadow-sm">
            <UserX size={20} className="text-red-500" />
            <span className="font-semibold text-gray-700">
              {absentStudents.length} Absent
            </span>
          </div>
        </div>

        {/* Filters */}
        <div className="mb-6 rounded-xl bg-white p-4 shadow-sm">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">

            {/* Session */}
            <div>
              <label className="mb-2 block text-sm font-medium text-gray-700">
                Academic Session
              </label>

              <select
                value={selectedSession}
                onChange={(e) => setSelectedSession(e.target.value)}
                className="w-full rounded-lg border border-gray-300 p-3 outline-none focus:border-blue-500"
              >
                <option value="">Select Session</option>

                {sessions.map((session) => (
                  <option key={session.id} value={session.name}>
                    {session.name}
                    {session.isActive ? " (Active)" : ""}
                  </option>
                ))}
              </select>
            </div>

            {/* Month */}
            <div>
              <label className="mb-2 block text-sm font-medium text-gray-700">
                Month
              </label>

              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="w-full rounded-lg border border-gray-300 p-3 outline-none focus:border-blue-500"
              >
                {MONTHS.map((month) => (
                  <option key={month} value={month}>
                    {month}
                  </option>
                ))}
              </select>
            </div>

            {/* Date */}
            <div>
              <label className="mb-2 block text-sm font-medium text-gray-700">
                Date
              </label>

              <select
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="w-full rounded-lg border border-gray-300 p-3 outline-none focus:border-blue-500"
              >
                {Array.from(
                  {
                    length: new Date(
                      today.getFullYear(),
                      MONTHS.indexOf(selectedMonth) + 1,
                      0
                    ).getDate(),
                  },
                  (_, i) => String(i + 1)
                ).map((date) => (
                  <option key={date} value={date}>
                    {date}
                  </option>
                ))}
              </select>
            </div>

            {/* Class */}
            <div>
              <label className="mb-2 block text-sm font-medium text-gray-700">
                Class
              </label>

              <select
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
                className="w-full rounded-lg border border-gray-300 p-3 outline-none focus:border-blue-500"
              >
                {CLASSES.map((className) => (
                  <option key={className} value={className}>
                    {className}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Search */}
          <div className="relative mt-4">
            <Search
              size={19}
              className="absolute left-3 top-3.5 text-gray-400"
            />

            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, admission no, roll no, phone..."
              className="w-full rounded-lg border border-gray-300 py-3 pl-10 pr-4 outline-none focus:border-blue-500"
            />
          </div>
        </div>

        {/* Summary Cards */}
        <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-xl bg-white p-5 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-blue-100 p-3">
                <Users className="text-blue-600" />
              </div>
              <div>
                <p className="text-sm text-gray-500">
                  Total Students
                </p>
                <h2 className="text-2xl font-bold text-gray-800">
                  {totalStudents}
                </h2>
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-white p-5 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-red-100 p-3">
                <CalendarDays className="text-red-600" />
              </div>
              <div>
                <p className="text-sm text-gray-500">
                  Absent Students
                </p>
                <h2 className="text-2xl font-bold text-red-600">
                  {absentStudents.length}
                </h2>
              </div>
            </div>
          </div>
        </div>

        {/* Error */}
        {error && (
          <div className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-600">
            {error}
          </div>
        )}

        {/* Table */}
        <div className="overflow-hidden rounded-xl bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b p-4">
            <h2 className="font-semibold text-gray-800">
              Absent Students List
            </h2>

            <span className="text-sm text-gray-500">
              {selectedDate} {selectedMonth}
            </span>
          </div>

          {loadingSessions || loadingStudents ? (
            <div className="flex items-center justify-center gap-2 p-10 text-gray-500">
              <RefreshCw size={18} className="animate-spin" />
              Loading...
            </div>
          ) : !selectedSession ? (
            <div className="p-10 text-center text-gray-500">
              Pehle Add Session page se session create karein.
            </div>
          ) : absentStudents.length === 0 ? (
            <div className="p-10 text-center">
              <UserX
                size={40}
                className="mx-auto mb-3 text-gray-300"
              />
              <h3 className="font-semibold text-gray-700">
                No Absent Students
              </h3>
              <p className="mt-1 text-sm text-gray-500">
                Is date par koi absent student nahi mila.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[750px] text-left">
                <thead className="bg-gray-50 text-sm text-gray-600">
                  <tr>
                    <th className="px-4 py-3">S.No.</th>
                    <th className="px-4 py-3">Admission No.</th>
                    <th className="px-4 py-3">Student Name</th>
                    <th className="px-4 py-3">Class</th>
                    <th className="px-4 py-3">Roll No.</th>
                    <th className="px-4 py-3">Phone</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Action</th>
                  </tr>
                </thead>

                <tbody className="divide-y">
                  {absentStudents.map((student, index) => (
                    <tr
                      key={student.id}
                      className="transition hover:bg-gray-50"
                    >
                      <td className="px-4 py-3">{index + 1}</td>

                      <td className="px-4 py-3">
                        {student.admissionNo || "-"}
                      </td>

                      <td className="px-4 py-3 font-medium text-gray-800">
                        {student.name || "-"}
                      </td>

                      <td className="px-4 py-3">
                        {student.className || "-"}
                      </td>

                      <td className="px-4 py-3">
                        {student.rollNo || "-"}
                      </td>

                      <td className="px-4 py-3">
                        {student.phone || "-"}
                      </td>

                      <td className="px-4 py-3">
                        <span className="rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-600">
                          ABSENT
                        </span>
                      </td>

                      <td className="px-4 py-3">
                        <button
                          onClick={() => callStudent(student.phone)}
                          className="inline-flex items-center gap-2 rounded-lg bg-green-600 px-3 py-2 text-sm font-medium text-white hover:bg-green-700"
                        >
                          <Phone size={15} />
                          Call
                        </button>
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
