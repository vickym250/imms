import React, { useEffect, useMemo, useState } from "react";
import { db } from "../firebase";
import { localDB } from "../lib/localDB";
import { doc, getDoc } from "firebase/firestore";
import QRCode from "react-qr-code";
import { Loader2 } from "lucide-react";

const PRINT_SIZES = {
  A4: { width: "210mm", height: "297mm", label: "A4" },
  A5: { width: "148mm", height: "210mm", label: "A5" },
  A6: { width: "105mm", height: "148mm", label: "A6 (1/4 A4)" },
  "80mm": { width: "80mm", height: "auto", label: "80mm Thermal" },
  "58mm": { width: "58mm", height: "auto", label: "58mm Thermal" },
};

const PRINT_PREF_KEY = "fees_receipt_print_format";

function loadSavedPrintPrefs() {
  try {
    const raw = localStorage.getItem(PRINT_PREF_KEY);
    if (!raw) return { size: "A4", orientation: "portrait" };
    const parsed = JSON.parse(raw);
    const size = PRINT_SIZES[parsed?.size] ? parsed.size : "A4";
    const orientation =
      parsed?.orientation === "landscape" ? "landscape" : "portrait";
    return { size, orientation };
  } catch {
    return { size: "A4", orientation: "portrait" };
  }
}

function savePrintPrefs(size, orientation) {
  try {
    localStorage.setItem(
      PRINT_PREF_KEY,
      JSON.stringify({ size, orientation })
    );
  } catch (error) {
    console.warn("Could not save print format to localStorage:", error);
  }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForImages(root) {
  if (!root) return;
  const images = Array.from(root.querySelectorAll("img"));
  await Promise.all(
    images.map((img) => {
      if (img.complete) return Promise.resolve();
      return new Promise((resolve) => {
        const done = () => resolve();
        img.addEventListener("load", done, { once: true });
        img.addEventListener("error", done, { once: true });
        setTimeout(done, 4000);
      });
    })
  );
}

async function printReceipts({ size, orientation }) {
  const selectedSize = PRINT_SIZES[size] ? size : "A4";
  const thermal = selectedSize === "80mm" || selectedSize === "58mm";
  const selectedOrientation = thermal
    ? "portrait"
    : orientation === "landscape"
      ? "landscape"
      : "portrait";
  const config = PRINT_SIZES[selectedSize];

  // Physical dimensions:
  // A4: 210x297mm | A5: 148x210mm | A6 (1/4 of A4): 105x148mm
  const pageWidthMm = thermal
    ? Number.parseFloat(config.width)
    : selectedOrientation === "landscape"
      ? Number.parseFloat(config.height)
      : Number.parseFloat(config.width);
  const pageHeightMm = thermal
    ? null
    : selectedOrientation === "landscape"
      ? Number.parseFloat(config.width)
      : Number.parseFloat(config.height);

  const pageWidth = `${pageWidthMm}mm`;
  const pageSize = thermal
    ? `${config.width} auto`
    : `${selectedSize} ${selectedOrientation}`;

  const roots = Array.from(document.querySelectorAll(".receipt-print-root"));
  const areas = Array.from(document.querySelectorAll(".receipt-print-area"));
  const cards = Array.from(document.querySelectorAll(".receipt-card"));

  if (!areas.length) {
    window.print();
    return;
  }

  if (document.fonts?.ready) await document.fonts.ready;
  await Promise.all(roots.map(waitForImages));
  await wait(200);

  const paddingMm =
    selectedSize === "A4"
      ? selectedOrientation === "landscape"
        ? 6
        : 8
      : selectedSize === "A5"
        ? 4
        : selectedSize === "A6"
          ? 2
          : 2;

  // Target full-page card height (2mm safety buffer prevents blank 2nd page)
  const targetCardHeightMm = thermal ? null : pageHeightMm - paddingMm * 2 - 2;
  const usableHeightPx = thermal ? null : targetCardHeightMm * (96 / 25.4);

  // Reset styles before measuring natural height
  areas.forEach((area) => {
    area.style.width = pageWidth;
    area.style.minWidth = pageWidth;
    area.style.maxWidth = pageWidth;
    area.style.height = "auto";
    area.style.minHeight = "0";
    area.style.boxSizing = "border-box";
    area.style.padding = `${paddingMm}mm`;
    area.style.margin = "0 auto";
    area.style.transform = "none";
    area.style.zoom = "1";
  });

  cards.forEach((card) => {
    card.style.minHeight = "0";
    card.style.height = "auto";
    card.style.boxSizing = "border-box";
  });

  await wait(200);

  // Measure each receipt; scale down ONLY if it overflows 1 page vertically
  areas.forEach((area) => {
    let scale = 1;
    if (!thermal && usableHeightPx) {
      const card = area.querySelector(".receipt-card");
      const naturalHeight = card
        ? Math.max(card.scrollHeight, card.getBoundingClientRect().height)
        : Math.max(area.scrollHeight, area.getBoundingClientRect().height);
      if (naturalHeight > usableHeightPx) {
        scale = usableHeightPx / naturalHeight;
      }
    }
    area.dataset.printScale = String(Math.min(1, Math.max(0.35, scale)));
  });

  let style = document.getElementById("fees-receipt-dynamic-print-style");
  if (!style) {
    style = document.createElement("style");
    style.id = "fees-receipt-dynamic-print-style";
    document.head.appendChild(style);
  }

  style.textContent = `
    @page {
      size: ${pageSize};
      margin: 0;
    }

    @media print {
      html, body {
        width: ${pageWidth} !important;
        margin: 0 !important;
        padding: 0 !important;
        overflow: visible !important;
        background: #fff !important;
      }

      body * {
        visibility: hidden !important;
      }

      .receipt-screen,
      .receipt-screen * {
        visibility: visible !important;
      }

      .receipt-screen {
        position: absolute !important;
        top: 0 !important;
        left: 0 !important;
        right: auto !important;
        bottom: auto !important;
        display: block !important;
        width: ${pageWidth} !important;
        min-width: ${pageWidth} !important;
        max-width: ${pageWidth} !important;
        margin: 0 !important;
        padding: 0 !important;
        overflow: visible !important;
        background: #fff !important;
        z-index: 99999 !important;
      }

      .receipt-print-root {
        position: static !important;
        display: block !important;
        width: ${pageWidth} !important;
        margin: 0 !important;
        padding: 0 !important;
        overflow: visible !important;
        background: #fff !important;
      }

      .receipt-print-area {
        display: block !important;
        box-sizing: border-box !important;
        width: ${pageWidth} !important;
        min-width: ${pageWidth} !important;
        max-width: ${pageWidth} !important;
        height: ${thermal ? "auto" : `${pageHeightMm}mm`} !important;
        margin: 0 !important;
        padding: ${paddingMm}mm !important;
        box-shadow: none !important;
        overflow: hidden !important;
        background: #fff !important;
      }

      .receipt-card {
        box-sizing: border-box !important;
        width: 100% !important;
        max-width: 100% !important;
        min-height: ${thermal ? "0" : `${targetCardHeightMm}mm`} !important;
        display: flex !important;
        flex-direction: column !important;
        justify-content: space-between !important;
      }

      .no-print {
        display: none !important;
        visibility: hidden !important;
      }

      .receipt-page-break {
        break-after: page !important;
        page-break-after: always !important;
      }

      table {
        width: 100% !important;
        border-collapse: collapse !important;
      }

      tr, img, svg {
        break-inside: avoid !important;
        page-break-inside: avoid !important;
      }

      ${!thermal && selectedSize === "A5" && selectedOrientation === "landscape" ? `
        .receipt-card { padding: 3mm !important; }
        .receipt-header { padding-bottom: 4px !important; margin-bottom: 4px !important; gap: 6px !important; }
        .receipt-logo { width: 14mm !important; height: 14mm !important; }
        .receipt-school-name { font-size: 20px !important; line-height: 1.08 !important; }
        .receipt-header .text-sm { font-size: 10px !important; }
        .receipt-info { padding-top: 4px !important; padding-bottom: 4px !important; margin-bottom: 5px !important; font-size: 11px !important; gap: 8px !important; }
        .receipt-info > div { line-height: 1.25 !important; }
        .receipt-print-area th, .receipt-print-area td { padding-top: 3px !important; padding-bottom: 3px !important; font-size: 11px !important; }
        .receipt-summary { margin-top: 7px !important; }
        .receipt-summary > div { padding: 7px !important; }
        .receipt-summary svg { width: 48px !important; height: 48px !important; }
        .receipt-footer { margin-top: 4px !important; }
      ` : ""}

      ${thermal ? `
        .receipt-print-area { padding: 2mm !important; font-size: 10px !important; height: auto !important; }
        .receipt-card { padding: 2mm !important; border-width: 1px !important; min-height: 0 !important; }
        .receipt-header { display: block !important; text-align: center !important; }
        .receipt-logo { margin: 0 auto 5px !important; width: 42px !important; height: 42px !important; }
        .receipt-school-name { font-size: 15px !important; line-height: 1.2 !important; }
        .receipt-header-right { width: 100% !important; text-align: center !important; }
        .receipt-info { display: block !important; font-size: 10px !important; }
        .receipt-info > div { text-align: left !important; margin-bottom: 5px !important; }
        .receipt-summary { display: block !important; margin-top: 8px !important; }
        .receipt-summary > div { width: 100% !important; border-right: 0 !important; padding: 5px !important; }
        .receipt-print-area th, .receipt-print-area td { padding: 3px 2px !important; font-size: 10px !important; }
        .receipt-footer { letter-spacing: 1px !important; }
      ` : ""}

      * {
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
    }
  `;

  // Apply zoom only to the card inside the fixed-width page area so Chrome never double-shrinks
  areas.forEach((area) => {
    const scale = Number(area.dataset.printScale || 1);
    const card = area.querySelector(".receipt-card");
    if (card && scale < 1) {
      card.style.zoom = String(scale);
    } else if (card) {
      card.style.zoom = "1";
    }
  });

  // Reset inline styles after print dialog closes
  const cleanup = () => {
    areas.forEach((area) => {
      area.style.width = "";
      area.style.minWidth = "";
      area.style.maxWidth = "";
      area.style.height = "";
      area.style.minHeight = "";
      area.style.padding = "";
      area.style.margin = "";
      area.style.zoom = "";
    });
    cards.forEach((card) => {
      card.style.minHeight = "";
      card.style.height = "";
      card.style.zoom = "";
    });
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);

  await wait(250);
  window.print();
}

function PrintControls({ size, setSize, orientation, setOrientation, onPrint, onClose, batch = false, disabled = false }) {
  const isThermal = size === "80mm" || size === "58mm";
  return (
    <div className="no-print bg-white max-w-[297mm] mx-auto p-3 flex flex-wrap justify-between items-center gap-3 mb-4 rounded shadow-lg border-b-4 border-blue-600">
      <button
        onClick={() => (onClose ? onClose() : window.history.length > 1 ? window.history.back() : undefined)}
        className="bg-red-500 hover:bg-red-600 text-white px-5 py-2 rounded-full font-bold text-sm"
      >
        Close
      </button>
      <div className="text-center">
        <h2 className="font-black text-blue-800 tracking-tight">{batch ? "SEPARATE STUDENT FEES RECEIPTS" : "FEES RECEIPT PREVIEW"}</h2>
        <p className="text-[10px] text-gray-500 font-bold uppercase">Choose paper size and orientation</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select value={size} onChange={(e) => setSize(e.target.value)} className="border rounded-lg px-3 py-2 text-sm font-bold bg-white">
          <option value="A4">A4</option>
          <option value="A5">A5</option>
          <option value="A6">A6 (1/4 A4)</option>
          <option value="80mm">80mm Thermal</option>
          <option value="58mm">58mm Thermal</option>
        </select>
        <select value={orientation} disabled={isThermal} onChange={(e) => setOrientation(e.target.value)} className="border rounded-lg px-3 py-2 text-sm font-bold bg-white disabled:opacity-40">
          <option value="portrait">Portrait</option>
          <option value="landscape">Landscape</option>
        </select>
        <button disabled={disabled} onClick={onPrint} className="bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 text-white px-5 py-2 rounded-lg font-bold text-sm">
          {batch ? "PRINT ALL" : "PRINT NOW"}
        </button>
      </div>
    </div>
  );
}

function SingleFeesReceipt({
  studentId,
  name = "",
  studentClass = "",
  allCharges = [],
  studentWiseBreakdown = [],
  extraCharges = [],
  payMonth = "",
  paidAt,
  oldBalance = 0,
  currentTotal = 0,
  netPayable = 0,
  received = 0,
  discount = 0,
  balance = 0,
  receiptId = "",
  collectedBy = "Admin",
  collectedByRole = "admin",
  batchMode = false,
  batchLast = false,
  printSize = "A4",
  onLoaded,
}) {
  const [loading, setLoading] = useState(true);
  const [school, setSchool] = useState({
    name: "Dr. A.P.J. Abdul Kalam Memorial Kid's Academy",
    address: "Barhni (Opp. Cold Storage), Post- Kathowtiya Alam, Dumariyaganj, Siddharth Nagar- 272189",
    phone: "9918488912",
    website: "https://drapjacademy.in",
    logoUrl: "https://drapjacademy.in/logo.png",
  });
  const [studentDetails, setStudentDetails] = useState(null);

  useEffect(() => {
    let active = true;
    const getLocalDoc = async (collectionName, documentId) => {
      try {
        return await localDB.records
          .where("collection").equals(collectionName)
          .filter((record) => record.docId === documentId).first();
      } catch (error) {
        console.warn(`Local ${collectionName} lookup failed:`, error);
        return null;
      }
    };

    const fetchInfo = async () => {
      setLoading(true);
      try {
        const [localSchool, localStudent] = await Promise.all([
          getLocalDoc("settings", "schoolDetails"),
          studentId ? getLocalDoc("students", studentId) : Promise.resolve(null),
        ]);
        let schoolData = localSchool || null;
        let studentData = localStudent || null;

        if (!schoolData) {
          try {
            const snap = await getDoc(doc(db, "settings", "schoolDetails"));
            if (snap.exists()) schoolData = snap.data();
          } catch (error) {
            console.warn("School details Firestore fallback failed:", error);
          }
        }
        if (!studentData && studentId) {
          try {
            const snap = await getDoc(doc(db, "students", studentId));
            if (snap.exists()) studentData = snap.data();
          } catch (error) {
            console.warn("Student Firestore fallback failed:", error);
          }
        }
        if (active) {
          if (schoolData) setSchool((prev) => ({ ...prev, ...schoolData }));
          if (studentData) setStudentDetails(studentData);
        }
      } catch (error) {
        console.error("Receipt fetch error:", error);
      } finally {
        if (active) {
          setLoading(false);
          onLoaded?.();
        }
      }
    };
    fetchInfo();
    return () => { active = false; };
  }, [studentId, onLoaded]);

  const date = paidAt ? new Date(paidAt).toLocaleDateString("en-GB") : new Date().toLocaleDateString("en-GB");
  const academicSession = receiptId ? String(receiptId).split("/")[0] : "";
  const displayData = useMemo(() => studentWiseBreakdown.length > 0
    ? studentWiseBreakdown
    : [{ studentName: name || studentDetails?.name || "", className: studentClass || studentDetails?.className || "", items: allCharges }],
  [studentWiseBreakdown, name, studentDetails, studentClass, allCharges]);
  const allStudentNames = displayData.map((s) => s.studentName).filter(Boolean).join(", ");
  const isFamily = displayData.length > 1;
  const isA6 = printSize === "A6";

  if (loading) {
    return (
      <div className="receipt-loading-indicator fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-[2000] flex items-center justify-center no-print">
        <div className="bg-white p-8 rounded-3xl shadow-2xl flex flex-col items-center gap-4">
          <Loader2 className="animate-spin text-blue-600" size={44} />
          <p className="font-black text-slate-700 uppercase tracking-widest text-sm">Generating Receipt...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="receipt-print-root bg-white font-sans">
      <div className={`receipt-print-area mx-auto bg-white ${isA6 ? "receipt-a6" : ""} ${batchMode && !batchLast ? "receipt-page-break" : ""}`}>
        <div className="receipt-card border-2 border-black p-4 flex flex-col relative bg-white">
          <div className="receipt-header flex items-center justify-between border-b border-black pb-2 mb-2 gap-2">
            <div className="receipt-logo w-20 h-20 border rounded-xl overflow-hidden flex items-center justify-center bg-slate-50 shrink-0">
              {school.logoUrl ? (
                <img src={school.logoUrl} alt={`${school.name || "School"} Logo`} className="w-full h-full object-contain p-1" loading="eager" onError={(e) => { e.currentTarget.style.display = "none"; const fallback = e.currentTarget.nextElementSibling; if (fallback) fallback.style.display = "flex"; }} />
              ) : null}
              <div className="w-full h-full items-center justify-center text-[10px] font-black text-slate-400 text-center p-1" style={{ display: school.logoUrl ? "none" : "flex" }}>{school.name || "SCHOOL LOGO"}</div>
            </div>
            <div className="flex-1 text-center px-2 min-w-0">
              <h1 className="receipt-school-name text-[28px] font-black text-red-600 italic tracking-tight uppercase leading-tight mb-1">{school.name}</h1>
              <p className="receipt-website text-blue-700 font-bold text-sm lowercase mb-1 underline">{school.website}</p>
              <p className="receipt-address text-[10px] font-bold text-gray-800 leading-tight uppercase">{school.address}</p>
            </div>
            <div className="receipt-header-right w-32 text-right font-bold text-blue-900 shrink-0">
              <p className="receipt-phone text-[12px] whitespace-nowrap">Phone: {school.phone}</p>
              <div className="receipt-copy-badge bg-black text-white px-2 py-1 mt-2 inline-block rounded text-[10px] uppercase tracking-wider font-black">{isFamily ? "Family Copy" : "Student Copy"}</div>
            </div>
          </div>

          <div className="receipt-info grid grid-cols-2 gap-4 text-[13px] py-3 border-b border-black mb-3 bg-slate-50 px-2 rounded">
            <div className="space-y-1 min-w-0">
              <p><b>{isFamily ? "Family Members:" : "Student Name:"}</b> <span className="uppercase font-black text-blue-900">{allStudentNames || name || "---"}</span></p>
              <p><b>Father's Name:</b> <span className="uppercase font-bold">{studentDetails?.fatherName || "---"}</span></p>
              <p><b>Mobile:</b> <span className="font-bold">{studentDetails?.phone || "---"}</span></p>
              <p><b>Collected By:</b> <span className="uppercase font-black">{collectedBy || "Admin"}</span></p>
            </div>
            <div className="text-right space-y-1 min-w-0">
              <p><b>Receipt No:</b> <span className="font-black text-red-600">{receiptId || "---"}</span></p>
              <p><b>Date:</b> <span className="font-bold">{date}</span></p>
              <p><b>Pay Month:</b> <span className="text-blue-700 font-black uppercase">{payMonth || "---"}</span></p>
              <p><b>Academic Session:</b> <span className="font-bold">{academicSession || studentDetails?.session || "---"}</span></p>
              <p><b>Class:</b> <span className="font-bold">{isFamily ? "Multiple" : studentClass || studentDetails?.className || "---"}</span></p>
            </div>
          </div>

          <div className="flex-grow">
            <table className="receipt-table w-full border-collapse border border-black text-[12px]">
              <thead className="bg-slate-100 uppercase font-black">
                <tr className="border-b border-black">
                  <th className="receipt-col-sno border-r border-black w-12 py-2">S.No</th>
                  <th className="border-r border-black text-left px-3">Particulars / Description</th>
                  <th className="receipt-col-amt text-right px-3 w-32">Amount (₹)</th>
                </tr>
              </thead>
              <tbody>
                {displayData.map((group, groupIndex) => (
                  <React.Fragment key={groupIndex}>
                    {isFamily && <tr className="bg-slate-50 border-b border-black font-black"><td className="border-r border-black text-center">{groupIndex + 1}</td><td colSpan="2" className="px-3 py-1.5 text-red-600 uppercase">{group.studentName} — {group.className}</td></tr>}
                    {(group.items || []).map((item, itemIndex) => (
                      <tr key={itemIndex} className="border-b border-slate-200">
                        <td className="border-r border-black text-center py-2">{!isFamily ? itemIndex + 1 : ""}</td>
                        <td className="border-r border-black px-3 py-2 font-medium uppercase">{item.name} {Number(item.count) > 1 ? `[${item.count} Months]` : ""}</td>
                        <td className="text-right px-3 py-2 font-mono font-bold">{Number(item.total || 0).toFixed(2)}</td>
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
                {extraCharges?.length > 0 && <>
                  <tr className="bg-amber-50 border-y border-black font-black"><td className="border-r border-black"></td><td colSpan="2" className="px-3 py-1 uppercase text-[10px] text-amber-800">Extra Charges / Fine / Misc</td></tr>
                  {extraCharges.map((item, index) => <tr key={index} className="border-b border-slate-200"><td className="border-r border-black"></td><td className="border-r border-black px-3 py-2">{item.name}</td><td className="text-right px-3 py-2 font-mono font-bold">{Number(item.total || 0).toFixed(2)}</td></tr>)}
                </>}
              </tbody>
            </table>
          </div>

          <div className="receipt-summary mt-5 border border-black flex bg-white">
            <div className="receipt-summary-left w-2/3 p-4 border-r border-black flex flex-col justify-between">
              <div className="space-y-2">
                <p className="receipt-status text-[11px] font-black uppercase text-green-700">● Payment Status: Verified &amp; Paid</p>
                <p className="receipt-words text-[12px]"><b>Amount in Words:</b><br /><span className="italic font-black text-blue-900 uppercase">Rupees {received} Only</span></p>
              </div>
              <div className="receipt-sign-row flex items-end justify-between mt-4 gap-2">
                <div className="receipt-qr p-1 border rounded bg-white"><QRCode value={`VERIFIED_RECEIPT:${receiptId}|${allStudentNames}|AMT:${received}|DATE:${date}`} size={isA6 ? 42 : 65} /></div>
                <div className="text-center"><div className="receipt-sign-line w-40 border-t-2 border-black pt-1 font-black text-[10px] uppercase">Authorized Signatory</div><p className="receipt-gen-note text-[8px] text-gray-400 mt-1 italic">Electronically Generated</p></div>
              </div>
            </div>
            <div className="receipt-summary-right w-1/3 text-[11px] font-bold">
              <div className="receipt-tot-row flex justify-between p-2 border-b"><span>Current Fee</span><span>{Number(currentTotal).toFixed(2)}</span></div>
              <div className="receipt-tot-row flex justify-between p-2 border-b text-red-600"><span>Previous Dues</span><span>{Number(oldBalance).toFixed(2)}</span></div>
              {Number(discount) > 0 && <div className="receipt-tot-row flex justify-between p-2 border-b text-amber-600"><span>Discount (-)</span><span>{Number(discount).toFixed(2)}</span></div>}
              <div className="receipt-tot-row flex justify-between p-2 border-y border-black bg-slate-50 text-blue-800 font-black"><span>Paid Amount</span><span>₹{Number(received).toFixed(2)}</span></div>
              <div className="receipt-bal-row flex justify-between p-3 bg-yellow-400 text-black text-sm font-black"><span>BALANCE</span><span>₹{Number(balance).toFixed(2)}</span></div>
            </div>
          </div>
          <div className="receipt-footer text-center mt-3 opacity-30 text-[9px] font-black tracking-[4px] uppercase">VTechPro School ERP Solution</div>
        </div>
      </div>
    </div>
  );
}

export default function FeesReceipt({ receiptBatch, onClose, ...singleReceiptProps }) {
  const isBatch = Array.isArray(receiptBatch);
  const initialPrefs = useMemo(() => loadSavedPrintPrefs(), []);
  const [printSize, setPrintSize] = useState(initialPrefs.size);
  const [orientation, setOrientation] = useState(initialPrefs.orientation);
  const [loadedCount, setLoadedCount] = useState(0);
  const batchCount = isBatch ? receiptBatch.length : 1;
  const allLoaded = loadedCount >= batchCount;

  useEffect(() => {
    savePrintPrefs(printSize, orientation);
  }, [printSize, orientation]);

  useEffect(() => {
    setLoadedCount(0);
  }, [receiptBatch]);

  const handleOneLoaded = React.useCallback(() => {
    setLoadedCount((count) => count + 1);
  }, []);

  const handlePrint = () => printReceipts({ size: printSize, orientation });
  const thermal = printSize === "80mm" || printSize === "58mm";
  const selectedConfig = PRINT_SIZES[printSize] || PRINT_SIZES.A4;
  const screenPreviewWidth = thermal
    ? selectedConfig.width
    : orientation === "landscape"
      ? selectedConfig.height
      : selectedConfig.width;

  return (
    <div className="receipt-screen fixed inset-0 z-[1000] overflow-y-auto bg-gray-900/90 p-4 font-sans">
      <PrintControls
        size={printSize}
        setSize={setPrintSize}
        orientation={orientation}
        setOrientation={setOrientation}
        onPrint={handlePrint}
        onClose={onClose}
        batch={isBatch}
        disabled={!allLoaded}
      />
      {isBatch ? (
        <div className="receipt-print-root">
          <p className="no-print text-center text-xs text-white mb-2">{loadedCount}/{batchCount} receipts ready</p>
          {receiptBatch.map((receipt, index) => (
            <SingleFeesReceipt
              key={`${receipt.studentId || "student"}-${receipt.receiptId || index}`}
              {...receipt}
              printSize={printSize}
              batchMode
              batchLast={index === receiptBatch.length - 1}
              onLoaded={handleOneLoaded}
            />
          ))}
        </div>
      ) : (
        <SingleFeesReceipt {...(receiptBatch || singleReceiptProps)} printSize={printSize} onLoaded={handleOneLoaded} />
      )}
      <style>{`
        @media screen {
          .receipt-print-area {
            width: ${screenPreviewWidth};
            max-width: none;
            margin: 0 auto 16px;
            padding: ${printSize === "A6" ? "2mm" : orientation === "landscape" ? "5mm" : "10mm"};
            box-sizing: border-box;
            background: white;
            box-shadow: 0 10px 30px rgba(0,0,0,.2);
          }
        }

        /* Dedicated A6 (105mm x 148mm - 1/4th of A4) layout with BIG & CLEAR fonts */
        .receipt-a6 .receipt-card {
          padding: 2mm !important;
          border-width: 1.5px !important;
        }
        .receipt-a6 .receipt-header {
          padding-bottom: 4px !important;
          margin-bottom: 4px !important;
          gap: 4px !important;
        }
        .receipt-a6 .receipt-logo {
          width: 12mm !important;
          height: 12mm !important;
          border-radius: 6px !important;
        }
        .receipt-a6 .receipt-school-name {
          font-size: 15px !important;
          line-height: 1.1 !important;
          margin-bottom: 2px !important;
        }
        .receipt-a6 .receipt-website {
          font-size: 9.5px !important;
          margin-bottom: 1px !important;
        }
        .receipt-a6 .receipt-address {
          font-size: 8.5px !important;
          line-height: 1.15 !important;
        }
        .receipt-a6 .receipt-header-right {
          width: auto !important;
        }
        .receipt-a6 .receipt-phone {
          font-size: 9.5px !important;
        }
        .receipt-a6 .receipt-copy-badge {
          font-size: 8.5px !important;
          padding: 2px 5px !important;
          margin-top: 3px !important;
        }
        .receipt-a6 .receipt-info {
          font-size: 10.5px !important;
          padding: 5px 6px !important;
          margin-bottom: 5px !important;
          gap: 6px !important;
        }
        .receipt-a6 .receipt-info > div {
          line-height: 1.3 !important;
        }
        .receipt-a6 .receipt-info p {
          margin: 0 !important;
        }
        .receipt-a6 .receipt-table {
          font-size: 10.5px !important;
        }
        .receipt-a6 .receipt-table th,
        .receipt-a6 .receipt-table td {
          padding: 3px 4px !important;
        }
        .receipt-a6 .receipt-col-sno {
          width: 26px !important;
        }
        .receipt-a6 .receipt-col-amt {
          width: 66px !important;
        }
        .receipt-a6 .receipt-summary {
          margin-top: 6px !important;
        }
        .receipt-a6 .receipt-summary-left {
          width: 54% !important;
          padding: 5px !important;
        }
        .receipt-a6 .receipt-summary-right {
          width: 46% !important;
          font-size: 10.5px !important;
        }
        .receipt-a6 .receipt-status {
          font-size: 9.5px !important;
        }
        .receipt-a6 .receipt-words {
          font-size: 10px !important;
          line-height: 1.25 !important;
        }
        .receipt-a6 .receipt-sign-row {
          margin-top: 6px !important;
          gap: 4px !important;
        }
        .receipt-a6 .receipt-sign-line {
          width: 82px !important;
          font-size: 8.5px !important;
          border-top-width: 1.5px !important;
          padding-top: 2px !important;
        }
        .receipt-a6 .receipt-gen-note {
          font-size: 7.5px !important;
          margin-top: 1px !important;
        }
        .receipt-a6 .receipt-tot-row {
          padding: 3px 5px !important;
        }
        .receipt-a6 .receipt-bal-row {
          padding: 5px !important;
          font-size: 12px !important;
        }
        .receipt-a6 .receipt-footer {
          margin-top: 4px !important;
          font-size: 8px !important;
          letter-spacing: 1.5px !important;
        }
      `}</style>
    </div>
  );
}