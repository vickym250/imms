
import React, { useState, useEffect, useMemo } from "react";

import AddStudent from "../component/AddStudent";
import Readmission from "../component/Readmission";
import AdmissionDetails from "../component/AdmisionForm";
import StudentPhoto from "../component/StudentPhoto";

import { db } from "../firebase";

import {
  doc,
  updateDoc,
  serverTimestamp
} from "firebase/firestore";

import { useLiveQuery } from "dexie-react-hooks";
import { localDB } from "../lib/localDB";

import toast from "react-hot-toast";
import { useNavigate } from "react-router-dom";
import { updateTotalStudents } from "../component/updateTotalStudents";


export default function StudentList() {
  const navigator = useNavigate();

  // Current session
  const getCurrentSession = () => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const month = now.getMonth();

    if (month >= 3) {
      return `${currentYear}-${(currentYear + 1)
        .toString()
        .slice(-2)}`;
    }

    return `${currentYear - 1}-${currentYear
      .toString()
      .slice(-2)}`;
  };

  const CURRENT_ACTIVE_SESSION = getCurrentSession();

  const sessions = [
    "2024-25",
    "2025-26",
    "2026-27",
    "2027-28"
  ];

  // States
  const [session, setSession] = useState(CURRENT_ACTIVE_SESSION);
  const [className, setClassName] = useState("All");
  const [sectionName, setSectionName] = useState("All");

  const [open, setOpen] = useState(false);
  const [openRe, setOpenRe] = useState(false);
  const [openDetails, setOpenDetails] = useState(false);

  const [selectedStudentForDetails, setSelectedStudentForDetails] =
    useState(null);

  const [editStudent, setEditStudent] = useState(null);

  const [searchTerm, setSearchTerm] = useState("");
  const [rowsToShow, setRowsToShow] = useState(10);

  // ==========================================
  // LOCAL DATABASE: CLASSES
  // ==========================================

  const localClasses = useLiveQuery(
    async () => {
      return await localDB.records
        .where("collection")
        .equals("classes")
        .toArray();
    },
    [],
    []
  );

  // Base classes are read from the locally synced classes collection.
  // A class document may look like: { name: "Class 1-A", baseName: "Class 1", section: "A" }
  const getBaseClass = (item) => {
    if (item?.baseName) return String(item.baseName).trim();
    const name = String(item?.name || "").trim();
    return name.replace(/\s*[-–]\s*[^-–]+$/, "").trim() || name;
  };

  const schoolClasses = useMemo(() => {
    const names = localClasses
      .map(getBaseClass)
      .filter(Boolean);

    return [...new Set(names)].sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
    );
  }, [localClasses]);

  // Sections belong to the selected base class.
  const schoolSections = useMemo(() => {
    if (className === "All") return [];

    const sections = localClasses
      .filter(item => getBaseClass(item) === className)
      .map(item => item.section || String(item.name || "").split(/\s*[-–]\s*/).pop())
      .map(section => String(section || "").trim())
      .filter(Boolean);

    return [...new Set(sections)].sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
    );
  }, [localClasses, className]);

  // ==========================================
  // LOCAL DATABASE: STUDENTS
  // ==========================================

  const localStudents = useLiveQuery(
    async () => {
      return await localDB.records
        .where("collection")
        .equals("students")
        .toArray();
    },
    [],
    []
  );

  const loading = localStudents === undefined;

  // ==========================================
  // FILTER STUDENTS
  // ==========================================

  const students = useMemo(() => {
    return localStudents
      .filter(student => {
        const studentSession = student.session || "";

        const matchSession = studentSession === session;

        const studentBaseClass =
          student.baseClass ||
          student.baseName ||
          String(student.className || "").replace(/\s*[-–]\s*[^-–]+$/, "").trim();

        const studentSection = String(
          student.section || String(student.className || "").split(/\s*[-–]\s*/).pop() || ""
        ).trim();

        const matchClass =
          className === "All" || studentBaseClass === className;

        const matchSection =
          className === "All" ||
          sectionName === "All" ||
          studentSection === sectionName;

        const matchDeleted = !student.deletedAt;

        return (
          matchSession &&
          matchClass &&
          matchSection &&
          matchDeleted
        );
      })
      .map(student => ({
        ...student,
        id: student.docId
      }));
  }, [localStudents, session, className, sectionName]);

  // ==========================================
  // SEARCH
  // ==========================================

  const filteredStudents = useMemo(() => {
    const term = searchTerm.toLowerCase().trim();

    return students
      .filter(student => {
        const matchSearch =
          student.name?.toLowerCase().includes(term) ||
          student.rollNumber?.toString().includes(term) ||
          student.regNo?.toString().includes(term) ||
          student.fatherName?.toLowerCase().includes(term);

        return matchSearch;
      })
      .sort((a, b) => {
        const rollA = parseInt(a.rollNumber) || 0;
        const rollB = parseInt(b.rollNumber) || 0;

        return rollA - rollB;
      });
  }, [students, searchTerm]);

  const displayedStudents = searchTerm
    ? filteredStudents
    : filteredStudents.slice(0, rowsToShow);

  // ==========================================
  // PRINT
  // ==========================================

  const handlePrint = () => {
    const printContent = document.getElementById("printableTable");

    if (!printContent) {
      toast.error("Print data not found");
      return;
    }

    const newWindow = window.open("", "_blank");

    if (!newWindow) {
      toast.error("Please allow popups for printing");
      return;
    }

    newWindow.document.write(`
      <html>
        <head>
          <title>Student List - ${className}${sectionName !== "All" ? ` - ${sectionName}` : ""}</title>

          <script src="https://cdn.tailwindcss.com"></script>

          <style>
            @media print {
              .no-print {
                display: none !important;
              }

              @page {
                size: A4 landscape;
                margin: 10mm;
              }

              table {
                width: 100%;
                border-collapse: collapse;
              }

              th, td {
                border: 1px solid #000 !important;
                padding: 4px !important;
                font-size: 10px;
              }
            }
          </style>
        </head>

        <body>
          <h2 class="text-center font-bold text-lg mb-2 uppercase">
            Student List - ${className}${sectionName !== "All" ? ` - Section ${sectionName}` : ""} (${session})
          </h2>

          ${printContent.innerHTML}

          <script>
            window.onload = () => {
              window.print();
              window.close();
            };
          </script>
        </body>
      </html>
    `);

    newWindow.document.close();
  };

  // ==========================================
  // READMISSION
  // ==========================================

  const handleReAdmission = (student) => {
    setEditStudent(student);
    setOpenRe(true);
  };

  // ==========================================
  // DETAILS
  // ==========================================

  const handleOpenDetails = (student) => {
    setSelectedStudentForDetails(student);
    setOpenDetails(true);
  };

  // ==========================================
  // DELETE / ARCHIVE
  // ==========================================

  const handleDelete = async (id) => {
    if (!id) {
      toast.error("Student ID missing");
      return;
    }

    if (!window.confirm("Archive student?")) {
      return;
    }

    try {
      await updateDoc(doc(db, "students", id), {
        deletedAt: serverTimestamp()
      });

      toast.success("Student Archived Successfully");

      await updateTotalStudents();

      // Local database Firebase listener se update hoga

    } catch (error) {
      console.error("Archive Error:", error);
      toast.error("Student archive failed");
    }
  };

  // ==========================================
  // UI
  // ==========================================

  return (
    <div className="p-2 md:p-6 bg-slate-50 min-h-screen font-sans">

      <div
        className={`max-w-[1600px] mx-auto md:scale-[0.97] origin-top transition-transform ${
          open || openRe || openDetails
            ? "blur-md pointer-events-none"
            : ""
        }`}
      >

        {/* HEADER */}

        <div className="flex justify-between items-center mb-4 bg-white p-3 rounded-lg shadow-sm border border-slate-200">

          <div>
            <h2 className="text-lg md:text-xl font-black text-slate-800 tracking-tight">
              Student List
            </h2>

            <p className="text-xs text-slate-500">
              Total Students: {filteredStudents.length}
            </p>
          </div>

          <button
            onClick={handlePrint}
            className="bg-slate-800 text-white px-4 py-1.5 rounded-md font-bold text-xs md:text-sm hover:bg-black uppercase"
          >
            Print List
          </button>

        </div>

        {/* FILTERS */}

        <div className="flex flex-wrap items-center gap-2 mb-4">

          {/* SESSION */}

          <select
            value={session}
            onChange={(e) => {
              setSession(e.target.value);
              setRowsToShow(10);
            }}
            className="border border-slate-300 rounded-md px-2 py-1.5 text-xs md:text-sm font-bold bg-white outline-none focus:ring-2 focus:ring-indigo-500/20"
          >
            {sessions.map(s => (
              <option key={s} value={s}>
                {s} {s === CURRENT_ACTIVE_SESSION ? "(Current)" : ""}
              </option>
            ))}
          </select>

          {/* CLASS */}

          <select
            value={className}
            onChange={(e) => {
              setClassName(e.target.value);
              setSectionName("All");
              setRowsToShow(10);
            }}
            className="border border-slate-300 rounded-md px-2 py-1.5 text-xs md:text-sm font-bold bg-white outline-none focus:ring-2 focus:ring-indigo-500/20"
          >
            <option value="All">All Classes</option>

            {schoolClasses.map(cls => (
              <option key={cls} value={cls}>
                {cls}
              </option>
            ))}
          </select>

          {/* SECTION */}

          <select
            value={sectionName}
            onChange={(e) => {
              setSectionName(e.target.value);
              setRowsToShow(10);
            }}
            disabled={className === "All" || schoolSections.length === 0}
            className="border border-slate-300 rounded-md px-2 py-1.5 text-xs md:text-sm font-bold bg-white outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-100 disabled:text-slate-400"
          >
            <option value="All">All Sections</option>
            {schoolSections.map(section => (
              <option key={section} value={section}>
                Section {section}
              </option>
            ))}
          </select>

          {/* SEARCH */}

          <div className="flex-grow">

            <input
              type="text"
              placeholder="Search by name, father name, roll or reg no..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setRowsToShow(10);
              }}
              className="w-full border border-slate-300 rounded-md px-3 py-1.5 text-xs md:text-sm outline-none shadow-sm focus:border-indigo-500"
            />

          </div>

          {/* ADD STUDENT */}

          <button
            onClick={() => {
              setEditStudent(null);
              setOpen(true);
            }}
            className="bg-[#FFC107] text-black px-4 py-1.5 rounded-md font-bold text-xs md:text-sm shadow-sm hover:bg-amber-500 uppercase"
          >
            + Add Student
          </button>

        </div>

        {/* TABLE */}

        <div
          id="printableTable"
          className="border border-slate-200 rounded-xl overflow-x-auto shadow-lg bg-white"
        >

          <table className="w-full text-left min-w-[1100px]">

            <thead className="bg-slate-700 text-white text-[10px] md:text-[11px] font-bold uppercase tracking-wider">

              <tr>
                <th className="px-3 py-3 w-16">Photo</th>
                <th className="px-3 py-3 text-center w-20">Reg No</th>
                <th className="px-3 py-3 text-center w-16">Roll</th>
                <th className="px-3 py-3">Student Name</th>
                <th className="px-3 py-3">Father Name</th>
                <th className="px-3 py-3">Mother Name</th>
                <th className="px-3 py-3">Class</th>
                <th className="px-3 py-3">Aadhar</th>
                <th className="px-3 py-3">Category</th>
                <th className="px-3 py-3">Gender</th>
                <th className="px-3 py-3">DOB</th>
                <th className="px-3 py-3">Phone</th>
                <th className="px-3 py-3">Address</th>
                <th className="px-3 py-3 text-center no-print">
                  Action
                </th>
              </tr>

            </thead>

            <tbody className="divide-y divide-slate-100">

              {loading ? (

                <tr>
                  <td
                    colSpan="14"
                    className="text-center py-20 font-bold text-slate-400"
                  >
                    Loading Local Data...
                  </td>
                </tr>

              ) : displayedStudents.length === 0 ? (

                <tr>
                  <td
                    colSpan="14"
                    className="text-center py-20 text-slate-400 italic"
                  >
                    No students found.
                  </td>
                </tr>

              ) : (

                displayedStudents.map(s => (

                  <tr
                    key={s.id}
                    className="hover:bg-indigo-50/50 transition-colors group"
                  >

                    {/* PHOTO */}

                    <td className="px-3 py-1.5 text-center">

                      <div className="w-8 h-8 md:w-9 md:h-9 rounded-full overflow-hidden border border-slate-200 bg-slate-50 mx-auto shadow-sm relative">

                        {s.photoURL ? (

                          <StudentPhoto
                            student={s}
                            className="w-full h-full object-cover"
                          />

                        ) : (

                          <span className="flex items-center justify-center h-full text-indigo-400 font-bold text-xs">
                            {s.name?.[0] || "?"}
                          </span>

                        )}

                      </div>

                    </td>

                    {/* REG NO */}

                    <td className="px-3 py-2 text-[11px] md:text-xs font-bold text-slate-500 text-center">
                      {s.regNo || "—"}
                    </td>

                    {/* ROLL */}

                    <td className="px-3 py-2 text-center">
                      <span className="bg-slate-100 text-indigo-700 px-2 py-0.5 rounded text-[11px] md:text-xs font-black">
                        {s.rollNumber || "—"}
                      </span>
                    </td>

                    {/* STUDENT NAME */}

                    <td className="px-3 py-2 text-[11px] md:text-[12px] font-black text-slate-800 uppercase">
                      {s.name || "—"}
                    </td>

                    {/* FATHER */}

                    <td className="px-3 py-2 text-[11px] md:text-xs text-slate-600 font-medium">
                      {s.fatherName || "—"}
                    </td>

                    {/* MOTHER */}

                    <td className="px-3 py-2 text-[11px] md:text-xs text-slate-600 font-medium">
                      {s.motherName || "—"}
                    </td>

                    {/* CLASS */}

                    <td className="px-3 py-2 text-[11px] md:text-xs text-slate-500 font-bold">
                      {s.className || "—"}
                    </td>

                    {/* AADHAR */}

                    <td className="px-3 py-2 text-[11px] md:text-xs text-slate-500 font-mono">
                      {s.aadharNumber || "—"}
                    </td>

                    {/* CATEGORY */}

                    <td className="px-3 py-2 text-[11px] md:text-xs text-slate-500 font-mono">
                      {s.category || "—"}
                    </td>

                    {/* GENDER */}

                    <td className="px-3 py-2 text-[11px] md:text-xs text-slate-500 font-mono">
                      {s.gender || "—"}
                    </td>

                    {/* DOB */}

                    <td className="px-3 py-2 text-[11px] md:text-xs text-slate-500 font-mono">
                      {s.dob || "—"}
                    </td>

                    {/* PHONE */}

                    <td className="px-3 py-2 text-[11px] md:text-xs text-indigo-600 font-bold">
                      {s.phone || "—"}
                    </td>

                    {/* ADDRESS */}

                    <td
                      className="px-3 py-2 text-[10px] text-slate-400 leading-tight max-w-[150px] truncate"
                      title={s.address || ""}
                    >
                      {s.address || "—"}
                    </td>

                    {/* ACTIONS */}

                    <td className="px-3 py-2 no-print">

                      <div className="flex items-center justify-center gap-1">

                        {/* DETAIL */}

                        <button
                          onClick={() => handleOpenDetails(s)}
                          className="bg-slate-100 text-slate-700 px-2 py-1 rounded text-[9px] font-black hover:bg-slate-200 uppercase"
                        >
                          Detail
                        </button>

                        {/* FEE */}

                        <button
                          onClick={() => navigator(`/feesrec/${s.id}`)}
                          className="bg-indigo-600 text-white px-2 py-1 rounded text-[9px] font-black hover:bg-indigo-700 uppercase"
                        >
                          Fee
                        </button>

                        {/* EDIT / READMISSION */}

                        {s.session === CURRENT_ACTIVE_SESSION ? (

                          <button
                            onClick={() => {
                              setEditStudent(s);
                              setOpen(true);
                            }}
                            className="bg-amber-400 text-white px-2 py-1 rounded text-[9px] font-black hover:bg-amber-500 uppercase"
                          >
                            Edit
                          </button>

                        ) : (

                          <button
                            onClick={() => handleReAdmission(s)}
                            className="bg-emerald-600 text-white px-2 py-1 rounded text-[9px] font-black hover:bg-emerald-700 uppercase"
                          >
                            Re-Admit
                          </button>

                        )}

                        {/* DELETE */}

                        <button
                          onClick={() => handleDelete(s.id)}
                          className="bg-red-500 text-white px-2 py-1 rounded text-[9px] font-black hover:bg-red-600 uppercase"
                        >
                          Del
                        </button>

                        {/* ID CARD */}

                        <button
                          onClick={() => navigator(`/idcard/${s.id}`)}
                          className="bg-white text-indigo-600 border border-indigo-600 px-2 py-1 rounded text-[9px] font-black hover:bg-indigo-50 uppercase tracking-tighter"
                        >
                          ID
                        </button>

                      </div>

                    </td>

                  </tr>

                ))

              )}

            </tbody>

          </table>

        </div>

        {/* SHOW MORE */}

        {!loading &&
          !searchTerm &&
          filteredStudents.length > rowsToShow && (

          <div className="mt-6 flex justify-center pb-10 no-print">

            <button
              onClick={() => setRowsToShow(prev => prev + 20)}
              className="px-8 py-2 bg-indigo-600 text-white text-xs font-black rounded-full hover:bg-indigo-700 transition-all shadow-md uppercase tracking-wider"
            >
              Show More Students
            </button>

          </div>

        )}

      </div>

      {/* ADD / EDIT STUDENT */}

      {open && (

        <AddStudent
          close={() => {
            setOpen(false);
            setEditStudent(null);
          }}
          editData={editStudent}
        />

      )}

      {/* READMISSION */}

      {openRe && (

        <Readmission
          close={() => {
            setOpenRe(false);
            setEditStudent(null);
          }}
          studentData={editStudent}
        />

      )}

      {/* ADMISSION DETAILS */}

      {openDetails && selectedStudentForDetails && (

        <AdmissionDetails
          studentId={selectedStudentForDetails.id}
          subjects={selectedStudentForDetails.subjects || []}
          onClose={() => {
            setOpenDetails(false);
            setSelectedStudentForDetails(null);
          }}
        />

      )}

    </div>
  );
}
