
import React, { useState, useEffect } from "react";
import * as XLSX from "xlsx";

import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  serverTimestamp,
  arrayUnion,
  writeBatch
} from "firebase/firestore";

import { db } from "../firebase";

export default function BulkStudentImport() {
  const [loading, setLoading] = useState(false);
  const [mappingLoading, setMappingLoading] = useState(true);

  const [subjectMapping, setSubjectMapping] = useState({});
  const [result, setResult] = useState(null);

  const [progress, setProgress] = useState(0);
  const [total, setTotal] = useState(0);

  // ==========================================
  // BASIC HELPERS
  // ==========================================

  const cellText = (value) => {
    return String(value ?? "").trim();
  };

  const normalizeKey = (value) => {
    return cellText(value)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  };

  const normalizePhone = (value) => {
    let phone = cellText(value).replace(/[\s\-+()]/g, "");

    if (phone.startsWith("91") && phone.length === 12) {
      phone = phone.slice(2);
    }

    if (phone.startsWith("0") && phone.length === 11) {
      phone = phone.slice(1);
    }

    return phone;
  };

  // ==========================================
  // EXCEL COLUMN READER
  // ==========================================

  const getValue = (row, aliases) => {
    const keys = Object.keys(row);

    for (const alias of aliases) {
      const found = keys.find(
        (key) => normalizeKey(key) === normalizeKey(alias)
      );

      if (found !== undefined && cellText(row[found])) {
        return cellText(row[found]);
      }
    }

    return "";
  };

  // ==========================================
  // CLASS + SECTION
  // ==========================================

  const getClassDetails = (row) => {
    const enteredClass = getValue(row, [
      "className",
      "class",
      "Class Name",
      "Class",
      "Standard"
    ]);

    let section = getValue(row, [
      "section",
      "Section",
      "Class Section"
    ]);

    section = section.replace(/^section\s+/i, "").trim();

    if (!enteredClass) {
      throw new Error("Class missing");
    }

    if (section) {
      const escaped = section.replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&"
      );

      const suffix = new RegExp(
        `[-\\s]+${escaped}$`,
        "i"
      );

      const baseClass = enteredClass
        .replace(suffix, "")
        .trim();

      return {
        baseClass,
        section,
        className: `${baseClass}-${section}`
      };
    }

    // Detect Class 1-A when section column is empty.
    const match = enteredClass.match(
      /^(.*?)[-\s]+([A-Za-z])$/
    );

    if (match) {
      const baseClass = match[1].trim();
      const detectedSection = match[2].toUpperCase();

      return {
        baseClass,
        section: detectedSection,
        className: `${baseClass}-${detectedSection}`
      };
    }

    return {
      baseClass: enteredClass,
      section: "",
      className: enteredClass
    };
  };

  // ==========================================
  // LOAD SUBJECT MAPPING
  //
  // Firestore:
  // subject_mappings
  //    |
  //    2026-27 (Document)
  //       |
  //       mapping (Map)
  //          |
  //          Class 1 (Array)
  //          Class 2 (Array)
  //
  // ==========================================

  useEffect(() => {
    const loadSubjectMapping = async () => {
      try {
        const snapshot = await getDocs(
          collection(db, "subject_mappings")
        );

        const mappings = {};

        snapshot.forEach((item) => {
          const data = item.data();

          mappings[item.id] = data.mapping || {};
        });

        setSubjectMapping(mappings);

        console.log(
          "SUBJECT MAPPINGS LOADED:",
          mappings
        );

      } catch (error) {
        console.error(
          "Subject mapping loading failed:",
          error
        );
      } finally {
        setMappingLoading(false);
      }
    };

    loadSubjectMapping();
  }, []);

  // ==========================================
  // GET CLASS-WISE SUBJECTS
  // ==========================================

  const getSubjects = (baseClass, className, session) => {
    // First select session document.
    const sessionMapping = subjectMapping[session] || {};

    // Main mapping: Class 1, Class 2 etc.
    if (Array.isArray(sessionMapping[baseClass])) {
      return sessionMapping[baseClass];
    }

    // Fallback for older section-wise mappings.
    if (Array.isArray(sessionMapping[className])) {
      return sessionMapping[className];
    }

    console.error("SUBJECTS NOT FOUND:", {
      session,
      baseClass,
      className,
      availableSessions: Object.keys(subjectMapping),
      availableClasses: Object.keys(sessionMapping)
    });

    return [];
  };

  // ==========================================
  // STUDENT DUPLICATE KEY
  // ==========================================

  const getStudentKey = (student) => {
    return [
      normalizeKey(student.name),
      normalizeKey(student.className),
      normalizeKey(student.session),
      normalizePhone(student.phone)
    ].join("|||");
  };

  // ==========================================
  // DOWNLOAD ERROR REPORT
  // ==========================================

  const downloadErrors = () => {
    if (!result?.errors?.length) return;

    const worksheet = XLSX.utils.json_to_sheet(
      result.errors.map((item) => ({
        "Excel Row": item.row,
        "Student Name": item.name,
        "Status": item.type,
        "Reason": item.message
      }))
    );

    const workbook = XLSX.utils.book_new();

    XLSX.utils.book_append_sheet(
      workbook,
      worksheet,
      "Import Report"
    );

    XLSX.writeFile(
      workbook,
      "Student_Import_Report.xlsx"
    );
  };

  // ==========================================
  // MAIN IMPORT FUNCTION
  // ==========================================

  const handleFileUpload = async (event) => {
    const file = event.target.files?.[0];

    if (!file) return;

    if (mappingLoading) {
      alert("Subject mapping loading. Please wait.");
      event.target.value = "";
      return;
    }

    setLoading(true);
    setResult(null);
    setProgress(0);
    setTotal(0);

    let imported = 0;
    let failed = 0;
    let skipped = 0;

    const errors = [];

    try {
      // ======================================
      // STEP 1: READ EXCEL
      // ======================================

      const buffer = await file.arrayBuffer();

      const workbook = XLSX.read(buffer, {
        type: "array",
        cellDates: false
      });

      if (!workbook.SheetNames.length) {
        throw new Error("Excel sheet not found");
      }

      const sheet = workbook.Sheets[
        workbook.SheetNames[0]
      ];

      const rows = XLSX.utils.sheet_to_json(sheet, {
        defval: "",
        raw: false
      });

      if (!rows.length) {
        throw new Error("Excel file is empty");
      }

      // ======================================
      // STEP 2: NORMALIZE EXCEL DATA
      // ======================================

      const validRows = [];

      rows.forEach((row, index) => {
        try {
          const classDetails = getClassDetails(row);

          const student = {
            rowNumber: index + 2,

            name: getValue(row, [
              "name",
              "studentName",
              "Student Name",
              "Name"
            ]),

            phone: normalizePhone(
              getValue(row, [
                "phone",
                "mobile",
                "mobileNumber",
                "Mobile Number",
                "Phone",
                "Contact Number",
                "Parent Mobile"
              ])
            ),

            fatherName: getValue(row, [
              "fatherName",
              "father",
              "Father Name",
              "Father's Name"
            ]),

            motherName: getValue(row, [
              "motherName",
              "mother",
              "Mother Name",
              "Mother's Name"
            ]),

            session:
              getValue(row, [
                "session",
                "academicSession",
                "Session",
                "Academic Year"
              ]) || "2026-27",

            ...classDetails
          };

          if (!student.name) {
            throw new Error("Student name missing");
          }

          if (!student.phone) {
            throw new Error("Mobile number missing");
          }

          if (!/^\d{10}$/.test(student.phone)) {
            throw new Error("Invalid 10 digit mobile number");
          }

          if (!student.session) {
            throw new Error("Session missing");
          }

          // IMPORTANT: Check subjects before importing.
          const subjects = getSubjects(
            student.baseClass,
            student.className,
            student.session
          );

          if (!subjects.length) {
            throw new Error(
              `Subjects not found for ${student.baseClass}, Session ${student.session}`
            );
          }

          student.subjects = subjects;

          validRows.push(student);

        } catch (error) {
          failed++;

          errors.push({
            row: index + 2,
            name: getValue(row, [
              "name",
              "studentName",
              "Student Name"
            ]),
            type: "Failed",
            message: error.message
          });
        }
      });

      if (!validRows.length) {
        setResult({
          imported: 0,
          failed,
          skipped: 0,
          errors
        });

        return;
      }

      setTotal(validRows.length);

      // ======================================
      // STEP 3: LOAD EXISTING STUDENTS
      // ======================================

      const regTracker = {};
      const rollTracker = {};

      const existingStudentKeys = new Set();

      const sessions = [
        ...new Set(validRows.map((row) => row.session))
      ];

      for (const session of sessions) {
        const snap = await getDocs(
          query(
            collection(db, "students"),
            where("session", "==", session)
          )
        );

        let maxReg = 1000;

        snap.forEach((studentDoc) => {
          const data = studentDoc.data();

          // Registration number
          const reg = Number(data.regNo);

          if (
            Number.isFinite(reg) &&
            reg > maxReg
          ) {
            maxReg = reg;
          }

          // Roll number: class + session
          const pair = `${data.className}|||${session}`;

          const roll = Number(data.rollNumber);

          if (
            Number.isFinite(roll) &&
            roll > (rollTracker[pair] || 0)
          ) {
            rollTracker[pair] = roll;
          }

          // Existing student duplicate checking
          existingStudentKeys.add(
            getStudentKey(data)
          );
        });

        regTracker[session] = maxReg;
      }

      // ======================================
      // STEP 4: PARENT CACHE
      // ======================================

      const parentCache = new Map();

      // ======================================
      // STEP 5: IMPORT EACH STUDENT
      // ======================================

      for (let i = 0; i < validRows.length; i++) {
        const row = validRows[i];

        try {
          // ----------------------------------
          // DUPLICATE CHECK
          // ----------------------------------

          const duplicateKey = getStudentKey(row);

          if (existingStudentKeys.has(duplicateKey)) {
            skipped++;

            errors.push({
              row: row.rowNumber,
              name: row.name,
              type: "Skipped",
              message: "Duplicate student already exists"
            });

            setProgress(i + 1);
            continue;
          }

          // ----------------------------------
          // GENERATE REGISTRATION NUMBER
          // ----------------------------------

          const nextReg = (regTracker[row.session] || 1000) + 1;

          const regNo = String(nextReg);

          // ----------------------------------
          // GENERATE ROLL NUMBER
          // ----------------------------------

          const pair = `${row.className}|||${row.session}`;

          const nextRoll = (rollTracker[pair] || 0) + 1;

          const rollNumber = String(nextRoll);

          // ----------------------------------
          // FIND OR CREATE PARENT
          // ----------------------------------

          let parentInfo = parentCache.get(row.phone);

          if (!parentInfo) {
            const parentSnap = await getDocs(
              query(
                collection(db, "parents"),
                where("phone", "==", row.phone)
              )
            );

            if (!parentSnap.empty) {
              const parentDoc = parentSnap.docs[0];

              const parentData = parentDoc.data();

              parentInfo = {
                id: parentDoc.id,
                fatherName: cellText(parentData.fatherName),
                motherName: cellText(parentData.motherName),
                isNew: false
              };

            } else {
              const newParentRef = doc(
                collection(db, "parents")
              );

              parentInfo = {
                id: newParentRef.id,
                fatherName: "",
                motherName: "",
                isNew: true
              };
            }

            parentCache.set(
              row.phone,
              parentInfo
            );
          }

          // ----------------------------------
          // PARENT NAME UPDATE
          // ----------------------------------

          const parentUpdate = {};

          if (
            !parentInfo.fatherName &&
            row.fatherName
          ) {
            parentUpdate.fatherName = row.fatherName;
          }

          if (
            !parentInfo.motherName &&
            row.motherName
          ) {
            parentUpdate.motherName = row.motherName;
          }

          // ----------------------------------
          // FIRESTORE REFERENCES
          // ----------------------------------

          const parentRef = doc(
            db,
            "parents",
            parentInfo.id
          );

          const studentRef = doc(
            collection(db, "students")
          );

          // ----------------------------------
          // CREATE ATOMIC BATCH
          // ----------------------------------

          const batch = writeBatch(db);

          // Parent document
          if (parentInfo.isNew) {
            batch.set(parentRef, {
              fatherName: row.fatherName || "",
              motherName: row.motherName || "",
              phone: row.phone,
              students: [studentRef.id],
              fcmTokens: [],
              createdAt: serverTimestamp()
            });

          } else {
            batch.update(parentRef, {
              students: arrayUnion(studentRef.id),
              ...parentUpdate
            });
          }

          // Student document
          batch.set(studentRef, {
            name: row.name,

            className: row.className,
            baseClass: row.baseClass,
            section: row.section,

            fatherName: row.fatherName,
            motherName: row.motherName,

            phone: row.phone,
            session: row.session,

            rollNumber,
            regNo,

            parentId: parentInfo.id,

            // SUBJECTS IMPORT
            subjects: row.subjects,

            createdAt: serverTimestamp()
          });

          // Both documents save together.
          await batch.commit();

          // ----------------------------------
          // UPDATE CACHE AFTER SUCCESS
          // ----------------------------------

          parentInfo.fatherName =
            parentInfo.fatherName || row.fatherName;

          parentInfo.motherName =
            parentInfo.motherName || row.motherName;

          parentInfo.isNew = false;

          parentCache.set(
            row.phone,
            parentInfo
          );

          regTracker[row.session] = nextReg;

          rollTracker[pair] = nextRoll;

          existingStudentKeys.add(duplicateKey);

          imported++;

        } catch (error) {
          console.error(
            `Row ${row.rowNumber} failed:`,
            error
          );

          failed++;

          errors.push({
            row: row.rowNumber,
            name: row.name,
            type: "Failed",
            message: error.message || "Unknown error"
          });
        }

        setProgress(i + 1);
      }

      // ======================================
      // STEP 6: FINAL REPORT
      // ======================================

      const finalResult = {
        imported,
        failed,
        skipped,
        errors
      };

      setResult(finalResult);

      alert(
        `Import Completed!\n\n` +
        `Successful: ${imported}\n` +
        `Failed: ${failed}\n` +
        `Skipped: ${skipped}`
      );

    } catch (error) {
      console.error("Bulk import error:", error);

      alert(
        "Import failed: " +
        (error.message || "Unknown error")
      );

    } finally {
      setLoading(false);
      event.target.value = "";
    }
  };

  // ==========================================
  // USER INTERFACE
  // ==========================================

  return (
    <div className="max-w-3xl mx-auto p-5 md:p-7 bg-white rounded-2xl shadow-xl">

      {/* HEADER */}

      <div className="mb-5">
        <h2 className="text-2xl font-bold text-gray-800">
          Bulk Student Import
        </h2>

        <p className="text-sm text-gray-500 mt-1">
          Import students and their subjects directly from Excel.
        </p>
      </div>

      {/* SUBJECT MAPPING STATUS */}

      <div className="rounded-xl border p-4 mb-4 bg-gray-50">

        <div className="flex items-center justify-between gap-2">

          <span className="font-semibold text-gray-700">
            Subject Mapping
          </span>

          {mappingLoading ? (
            <span className="text-orange-600 text-sm">
              Loading...
            </span>
          ) : Object.keys(subjectMapping).length > 0 ? (
            <span className="text-green-600 text-sm font-semibold">
              Loaded ✓
            </span>
          ) : (
            <span className="text-red-600 text-sm font-semibold">
              Not Found
            </span>
          )}

        </div>

        {!mappingLoading && (
          <div className="mt-3 flex flex-wrap gap-2">

            {Object.entries(subjectMapping).map(
              ([session, mapping]) => (
                <div
                  key={session}
                  className="bg-white border rounded-lg px-3 py-2 text-xs"
                >
                  <p className="font-bold text-gray-800">
                    {session}
                  </p>

                  <p className="text-gray-500">
                    {Object.keys(mapping).length} Classes
                  </p>
                </div>
              )
            )}

          </div>
        )}

      </div>

      {/* EXCEL FORMAT */}

      <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 mb-4">

        <h3 className="font-bold text-blue-800 mb-2">
          Excel Required Columns
        </h3>

        <p className="text-sm text-blue-700 leading-6">
          Name, Class, Section, Father Name, Mother Name,
          Mobile Number, Session
        </p>

        <p className="text-xs text-blue-600 mt-2">
          Session optional. Default: 2026-27.
        </p>

      </div>

      {/* FEATURES */}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">

        {[
          "Automatic Registration Number",
          "Automatic Roll Number",
          "Same Mobile = Same Parent",
          "Duplicate Student Checking",
          "Session-wise Subject Mapping",
          "All Sections Supported",
          "Parent-Student Linking",
          "Excel Error Report"
        ].map((item, index) => (
          <div
            key={index}
            className="flex items-center gap-2 text-sm text-gray-700"
          >
            <span className="text-green-600 font-bold">
              ✓
            </span>

            {item}
          </div>
        ))}

      </div>

      {/* FILE INPUT */}

      <div className="border-2 border-dashed border-gray-300 rounded-xl p-5 text-center">

        <div className="text-3xl mb-2">
          📊
        </div>

        <p className="font-semibold text-gray-700 mb-3">
          Select Excel File
        </p>

        <input
          type="file"
          accept=".xlsx,.xls,.csv"
          onChange={handleFileUpload}
          disabled={loading || mappingLoading}
          className="w-full text-sm border rounded-lg p-3 bg-gray-50 disabled:opacity-50"
        />

      </div>

      {/* PROGRESS */}

      {loading && (
        <div className="mt-5 bg-blue-50 rounded-xl p-4">

          <div className="flex justify-between mb-2">

            <span className="font-semibold text-blue-800">
              Importing Students...
            </span>

            <span className="text-blue-700 text-sm">
              {progress}/{total}
            </span>

          </div>

          <div className="w-full bg-blue-200 rounded-full h-3 overflow-hidden">

            <div
              className="bg-blue-600 h-3 rounded-full transition-all duration-300"
              style={{
                width: total
                  ? `${(progress / total) * 100}%`
                  : "0%"
              }}
            />

          </div>

          <p className="text-xs text-blue-700 mt-2">
            Please do not close the page during import.
          </p>

        </div>
      )}

      {/* IMPORT RESULT */}

      {result && (
        <div className="mt-5 border rounded-xl p-4 bg-gray-50">

          <h3 className="text-lg font-bold text-gray-800 mb-4">
            Import Summary
          </h3>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">

            <div className="bg-green-100 rounded-xl p-3">
              <p className="text-xs text-green-700">
                Successful
              </p>

              <p className="text-2xl font-bold text-green-800">
                {result.imported}
              </p>
            </div>

            <div className="bg-red-100 rounded-xl p-3">
              <p className="text-xs text-red-700">
                Failed
              </p>

              <p className="text-2xl font-bold text-red-800">
                {result.failed}
              </p>
            </div>

            <div className="bg-yellow-100 rounded-xl p-3">
              <p className="text-xs text-yellow-700">
                Skipped
              </p>

              <p className="text-2xl font-bold text-yellow-800">
                {result.skipped}
              </p>
            </div>

          </div>

          {/* ERROR REPORT */}

          {result.errors.length > 0 && (
            <div className="mt-5">

              <div className="flex justify-between items-center gap-2 mb-3">

                <h4 className="font-bold text-red-700">
                  Import Report
                </h4>

                <button
                  type="button"
                  onClick={downloadErrors}
                  className="bg-green-600 hover:bg-green-700 text-white text-xs px-3 py-2 rounded-lg"
                >
                  Download Excel
                </button>

              </div>

              <div className="max-h-64 overflow-y-auto bg-white border rounded-lg p-3">

                {result.errors.map((item, index) => (
                  <div
                    key={`${item.row}-${index}`}
                    className="border-b last:border-0 py-2"
                  >

                    <div className="flex justify-between gap-2">

                      <p className="font-semibold text-sm text-gray-800">
                        Row {item.row}: {item.name || "No Name"}
                      </p>

                      <span
                        className={`text-xs font-semibold ${
                          item.type === "Skipped"
                            ? "text-yellow-700"
                            : "text-red-600"
                        }`}
                      >
                        {item.type}
                      </span>

                    </div>

                    <p className="text-xs text-gray-600 mt-1">
                      {item.message}
                    </p>

                  </div>
                ))}

              </div>

            </div>
          )}

        </div>
      )}

    </div>
  );
}
