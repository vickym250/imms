import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { db } from '../firebase';
import { doc, updateDoc, setDoc, arrayUnion, deleteField, runTransaction } from 'firebase/firestore';
import { localDB, getLocalCollection } from '../lib/localDB';
import { User, Loader2, Printer, PlusCircle, Trash2, Users, CheckCircle2, Calendar, UserMinus, UserCheck, Bus, Pencil, Check, X, Search, Receipt } from 'lucide-react';
import FeesReceipt from '../component/Fess';
import toast from "react-hot-toast";

const StudentBilling = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  const [loading, setLoading] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [familyMembers, setFamilyMembers] = useState([]); 
  const [studentBaseData, setStudentBaseData] = useState(null); 
  const [feeRatesMap, setFeeRatesMap] = useState({}); 
  const [feeSchedules, setFeeSchedules] = useState([]); 
  const [totalPaidInPast, setTotalPaidInPast] = useState(0); 
  
  const [activeSession, setActiveSession] = useState("");
  const [showReceipt, setShowReceipt] = useState(false);
  const [receiptData, setReceiptData] = useState(null);
  const [pendingPrintWindow, setPendingPrintWindow] = useState(null);

  const [selectedMonths, setSelectedMonths] = useState({}); 
  const [uncheckedItems, setUncheckedItems] = useState({}); 
  const [excludedStudents, setExcludedStudents] = useState({}); 

  const [extraCharges, setExtraCharges] = useState([]);
  const [amountReceived, setAmountReceived] = useState("");
  const [discount, setDiscount] = useState(""); 
  const [paymentMode, setPaymentMode] = useState("Cash");

  // Receipt paper settings are selected here on the Billing page.
  const [printSize, setPrintSize] = useState("A4");
  const [printOrientation, setPrintOrientation] = useState("portrait");

  // --- MANUAL FEE EDIT STATE ---
  const [editingItem, setEditingItem] = useState(null); // { studentId, feeKey }
  const [editingTransport, setEditingTransport] = useState(null); // studentId
  const [editingBalance, setEditingBalance] = useState(null); // studentId
  const [savingField, setSavingField] = useState(false);

  // --- RECEIPT NUMBER SEARCH STATE ---
  const [receiptSearchId, setReceiptSearchId] = useState("");
  const [searchingReceipt, setSearchingReceipt] = useState(false);

  const monthsList = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];

  // IndexedDB helpers. Firestore sync service stores document fields with docId.
  const getLocalDoc = async (collectionName, documentId) =>
    (await localDB.records.where("collection").equals(collectionName)
      .filter(record => record.docId === documentId).first()) || null;

  const saveLocalDoc = async (collectionName, documentId, data) => {
    const existing = await getLocalDoc(collectionName, documentId);
    await localDB.records.put({
      ...(existing || {}),
      ...data,
      key: `${collectionName}__${documentId}`,
      collection: collectionName,
      docId: documentId
    });
  };

  const getLocalDocs = async (collectionName) =>
    await getLocalCollection(collectionName);


  useEffect(() => {
    if (id) {
      const savedMonths = localStorage.getItem(`selectedMonths_${id}`);
      const savedUnchecked = localStorage.getItem(`uncheckedItems_${id}`);
      const savedExcluded = localStorage.getItem(`excludedStudents_${id}`);

      if (savedMonths) setSelectedMonths(JSON.parse(savedMonths));
      if (savedUnchecked) setUncheckedItems(JSON.parse(savedUnchecked));
      if (savedExcluded) setExcludedStudents(JSON.parse(savedExcluded));
    }
  }, [id]);

  const fetchData = async () => {
    if (!id) return;
    setLoading(true);
    try {
      const [studentDoc, allStudents, allFeeManage, allFeePlans, allFeeMaster] =
        await Promise.all([
          getLocalDoc("students", id),
          getLocalDocs("students"),
          getLocalDocs("feesManage"),
          getLocalDocs("fee_plans"),
          getLocalDocs("fee_master")
        ]);

      if (!studentDoc) {
        toast.error("Student local data mein nahi mila. Pehle sync karein!");
        navigate("/students");
        return;
      }

      if (studentDoc.deletedAt) {
        toast.error("Ye student archive ho chuka hai!");
        navigate("/students");
        return;
      }

      setStudentBaseData(studentDoc);
      const studentSession = studentDoc.session;
      setActiveSession(studentSession);

      // Build the family list using the canonical Firestore document ID.
      // Do not group students with an empty/missing parentId: undefined === undefined
      // would otherwise incorrectly combine unrelated students into one family.
      const primaryStudentId = String(studentDoc.docId || studentDoc.id || id);
      const primaryParentId = String(studentDoc.parentId || "").trim();
      const uniqueMembersById = new Map();

      allStudents.forEach((student) => {
        const studentId = String(student.docId || student.id || "").trim();
        if (!studentId || student.deletedAt) return;
        if (String(student.session || "").trim() !== String(studentSession || "").trim()) return;

        const sameStudent = studentId === primaryStudentId;
        const sameFamily = primaryParentId &&
          String(student.parentId || "").trim() === primaryParentId;

        // If parentId is missing on the primary student, show only that student.
        if (!sameStudent && !sameFamily) return;

        // Map guarantees one visible card per Firestore student document ID,
        // even if IndexedDB returns duplicate rows for the same document.
        uniqueMembersById.set(studentId, { ...student, id: studentId });
      });

      // Ensure the currently opened student is present even if the local
      // collection snapshot is temporarily behind the individual local read.
      if (!uniqueMembersById.has(primaryStudentId)) {
        uniqueMembersById.set(primaryStudentId, { ...studentDoc, id: primaryStudentId });
      }

      const members = Array.from(uniqueMembersById.values());
      setFamilyMembers(members);

      const feeMap = new Map(
        allFeeManage.map(record => [record.docId || record.id, record])
      );
      let paidTotal = 0;
      members.forEach(member => {
        (feeMap.get(member.id)?.history || []).forEach(entry => {
          if (entry.session === studentSession) paidTotal += Number(entry.received || 0);
        });
      });
      setTotalPaidInPast(paidTotal);

      // Match plans by className + sessionId, not by Firestore document ID.
      // Example: fee_plans/{sessionId}__{encodedClassName}
      // { className: "Class 1-A", sessionId: "2026-27", fees: { Monthly: 600 } }
      const rates = {};

      [...new Set(
        members
          .map(member => String(member.className || "").trim())
          .filter(Boolean)
      )].forEach(className => {
        const plan = allFeePlans.find(item =>
          String(item.className || "").trim().toLowerCase() ===
            className.toLowerCase() &&
          String(item.sessionId || "").trim() ===
            String(studentSession || "").trim()
        );

        rates[className] = plan?.fees || {};
      });

      setFeeRatesMap(rates);
      setFeeSchedules(allFeeMaster);
    } catch (error) {
      console.error("Local Billing Data Error:", error);
      toast.error("Local data load karne mein error aaya!");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, [id]);

  const handleCloseReceipt = () => {
    setShowReceipt(false);
    setReceiptData(null);
    setSelectedMonths({});
    setUncheckedItems({});
    setExtraCharges([]);
    setAmountReceived("");
    setDiscount("");
    fetchData();
  };

  const handleViewOldReceipt = async (studentId, monthName) => {
    setLoading(true);
    try {
      const data = await getLocalDoc("feesManage", studentId);
      const foundEntry = data?.history?.find(h =>
        h.months?.includes(monthName) && h.session === activeSession
      );

      if (foundEntry) {
        setReceiptData({
          ...foundEntry,
          studentId,
          payMonth: foundEntry.months.join(", "),
          balance: foundEntry.balanceAfterThis ?? 0,
          studentWiseBreakdown: [{
            studentName: data.studentName,
            className: data.className,
            items: foundEntry.allCharges
          }]
        });
        setShowReceipt(true);
      } else {
        toast.error("Is mahine ki payment record local data mein nahi mili!");
      }
    } catch (error) {
      console.error("Local old receipt error:", error);
      toast.error("Receipt load nahi hui!");
    } finally {
      setLoading(false);
    }
  };

  // Receipt number se us student ko find karo jiske record me receipt saved hai.
  // Us student ki Family Billing page open hogi, jahan parentId + session ke
  // basis par poori family load hoti hai.
  const handleSearchReceipt = async () => {
    let searchId = String(receiptSearchId || "").trim();
    if (!searchId) return toast.error("Receipt Number daalein!");

    // User 15 likhe to active session ke saath 2026-27/15 banega.
    // User 2026-27/15 likhe to wahi full receipt ID use hogi.
    if (/^\d+$/.test(searchId)) {
      if (!activeSession) {
        return toast.error("Active session load nahi hua. Dobara try karein!");
      }
      searchId = `${String(activeSession).trim()}/${searchId}`;
    }

    setSearchingReceipt(true);
    try {
      const allFeeRecords = await getLocalDocs("feesManage");
      let foundStudentId = null;

      for (const record of allFeeRecords) {
        const history = Array.isArray(record.history) ? record.history : [];
        const matchedReceipt = history.some(entry =>
          String(entry.receiptId || "").trim() === searchId
        );

        if (matchedReceipt) {
          foundStudentId = record.docId || record.id;
          break;
        }
      }

      if (!foundStudentId) {
        toast.error(`Receipt ${searchId} local data mein nahi mili. Pehle data sync karein!`);
        return;
      }

      setReceiptSearchId("");

      if (String(foundStudentId) === String(id)) {
        // Current student ki family already open hai; fresh local data reload karo.
        await fetchData();
        toast.success("Is receipt ki Family Billing already open hai!");
      } else {
        // Found student ko primary bana kar navigate karne se uska parentId
        // aur active session use hoga, aur poori family load hogi.
        navigate(location.pathname.replace(id, foundStudentId));
        toast.success("Receipt mil gayi! Puri Family Billing khul rahi hai...");
      }
    } catch (error) {
      console.error("Local receipt search error:", error);
      toast.error("Receipt search mein error aaya!");
    } finally {
      setSearchingReceipt(false);
    }
  };

  const addExtraCharge = (name, amount) => {
    if (!name || !amount) return toast.error("Details bharein!");
    setExtraCharges([...extraCharges, { id: Date.now(), name, total: Number(amount), count: 1 }]);
  };

  const toggleMonth = (studentId, month) => {
    setSelectedMonths(prev => {
      const current = prev[studentId] || [];
      const updated = { ...prev, [studentId]: current.includes(month) ? current.filter(m => m !== month) : [...current, month] };
      localStorage.setItem(`selectedMonths_${id}`, JSON.stringify(updated));
      return updated;
    });
  };

  const toggleTableItem = (studentId, feeKey) => {
    setUncheckedItems(prev => {
      const current = prev[studentId] || [];
      const updated = { ...prev, [studentId]: current.includes(feeKey) ? current.filter(i => i !== feeKey) : [...current, feeKey] };
      localStorage.setItem(`uncheckedItems_${id}`, JSON.stringify(updated));
      return updated;
    });
  };

  const toggleStudentExclusion = (studentId) => {
    setExcludedStudents(prev => {
      const updated = { ...prev, [studentId]: !prev[studentId] };
      localStorage.setItem(`excludedStudents_${id}`, JSON.stringify(updated));
      return updated;
    });
  };

  // Permanently override a fee's per-month rate on the student's record (e.g. Tuition ₹500 -> ₹450, forever).
  // Stored as students/{id}.customFeeRates.{feeKey}. Next time any month is selected, this rate is used automatically.
  const saveItemRate = async (studentId, feeKey, enteredTotal, currentCount) => {
    const totalNum = Number(enteredTotal);
    if (enteredTotal === "" || isNaN(totalNum) || totalNum < 0) return toast.error("Sahi amount daalein!");
    const newRate = currentCount > 0 ? totalNum / currentCount : totalNum;
    setSavingField(true);
    try {
      await updateDoc(doc(db, "students", studentId), { [`customFeeRates.${feeKey}`]: newRate });
      const localStudent = await getLocalDoc("students", studentId);
      await saveLocalDoc("students", studentId, {
        ...(localStudent || {}),
        customFeeRates: { ...(localStudent?.customFeeRates || {}), [feeKey]: newRate }
      });
      setFamilyMembers(prev => prev.map(s => s.id === studentId ? { ...s, customFeeRates: { ...(s.customFeeRates || {}), [feeKey]: newRate } } : s));
      toast.success("Fee hamesha ke liye update ho gayi!");
    } catch (e) {
      console.error(e);
      toast.error("Update failed!");
    }
    setSavingField(false);
    setEditingItem(null);
  };

  // Remove a custom rate override, restoring the class's default fee_plans rate for this student
  const clearItemOverride = async (studentId, feeKey) => {
    setSavingField(true);
    try {
      await updateDoc(doc(db, "students", studentId), { [`customFeeRates.${feeKey}`]: deleteField() });
      const localStudent = await getLocalDoc("students", studentId);
      const localRates = { ...(localStudent?.customFeeRates || {}) };
      delete localRates[feeKey];
      await saveLocalDoc("students", studentId, {
        ...(localStudent || {}),
        customFeeRates: localRates
      });
      setFamilyMembers(prev => prev.map(s => {
        if (s.id !== studentId) return s;
        const rates = { ...(s.customFeeRates || {}) };
        delete rates[feeKey];
        return { ...s, customFeeRates: rates };
      }));
      toast.success("Default rate restore ho gaya!");
    } catch (e) {
      console.error(e);
      toast.error("Update failed!");
    }
    setSavingField(false);
  };

  // Permanently update a student's monthly Transport Fee on their record
  const saveTransportFee = async (studentId, value) => {
    const newFee = Number(value || 0);
    if (isNaN(newFee) || newFee < 0) return toast.error("Sahi amount daalein!");
    setSavingField(true);
    try {
      await updateDoc(doc(db, "students", studentId), { transportFees: newFee });
      const localStudent = await getLocalDoc("students", studentId);
      await saveLocalDoc("students", studentId, { ...(localStudent || {}), transportFees: newFee });
      setFamilyMembers(prev => prev.map(s => s.id === studentId ? { ...s, transportFees: newFee } : s));
      toast.success("Transport fee update ho gayi!");
    } catch (e) {
      console.error(e);
      toast.error("Update failed!");
    }
    setSavingField(false);
    setEditingTransport(null);
  };

  // Permanently update a student's outstanding balance (currentBalance) on their record
  const saveBalance = async (studentId, value) => {
    const newBalance = Number(value || 0);
    if (isNaN(newBalance)) return toast.error("Sahi amount daalein!");
    setSavingField(true);
    try {
      await updateDoc(doc(db, "students", studentId), { currentBalance: newBalance });
      const localStudent = await getLocalDoc("students", studentId);
      await saveLocalDoc("students", studentId, { ...(localStudent || {}), currentBalance: newBalance });
      setFamilyMembers(prev => prev.map(s => s.id === studentId ? { ...s, currentBalance: newBalance } : s));
      toast.success("Balance update ho gaya!");
    } catch (e) {
      console.error(e);
      toast.error("Update failed!");
    }
    setSavingField(false);
    setEditingBalance(null);
  };

  const billDetails = useMemo(() => {
    let totalOldBalance = 0;
    let studentWiseBreakdown = [];

    familyMembers.forEach(student => {
      totalOldBalance += Number(student.currentBalance || 0);

      if (excludedStudents[student.id]) return;

      const studentSelected = selectedMonths[student.id] || [];
      const studentUnchecked = uncheckedItems[student.id] || [];
      const rates = feeRatesMap[String(student.className || "").trim()] || {};
      const customRates = student.customFeeRates || {};
      
      let studentItems = [];
      Object.keys(rates).forEach(feeKey => {
        const planRate = Number(rates[feeKey]);
        const customRate = customRates[feeKey];
        const hasOverride = customRate !== undefined && customRate !== null;
        const rate = hasOverride ? Number(customRate) : planRate;
        // fee_master documents may have months/amount but no name field.
        // If no matching named schedule exists, count every selected month.
        const schedule = feeSchedules.find(s => {
          const scheduleName = String(
            s.name || s.feeName || s.title || ""
          ).trim().toLowerCase();

          return scheduleName &&
            scheduleName === feeKey.toLowerCase().trim();
        });

        const allowedMonths = Array.isArray(schedule?.months)
          ? schedule.months
          : [];

        const count = studentSelected.filter(month =>
          allowedMonths.length === 0 || allowedMonths.includes(month)
        ).length;
        
        if (rate > 0 && count > 0) {
          studentItems.push({ 
            name: feeKey, 
            rate, 
            count, 
            total: rate * count, 
            feeKey,
            isChecked: !studentUnchecked.includes(feeKey),
            isEdited: hasOverride
          });
        }
      });

      // --- TRANSPORT FEES LOGIC (Based on your field 'transportFees') ---
      const transRate = Number(student.transportFees || 0);
      if (transRate > 0 && studentSelected.length > 0) {
        studentItems.push({ 
            name: "Transport / Bus Fees", 
            rate: transRate, 
            count: studentSelected.length, 
            total: transRate * studentSelected.length, 
            feeKey: "TransportFees",
            isChecked: !studentUnchecked.includes("TransportFees")
        });
      }

      if (studentItems.length > 0 || Number(student.currentBalance || 0) > 0) {
        studentWiseBreakdown.push({
          studentId: student.id,
          studentName: student.name,
          className: student.className,
          items: studentItems
        });
      }
    });

    const currentBillTotal = studentWiseBreakdown.reduce((total, group) => {
        const groupTotal = group.items.filter(i => i.isChecked).reduce((sum, item) => sum + item.total, 0);
        return total + groupTotal;
    }, 0) + extraCharges.reduce((acc, ex) => acc + ex.total, 0);

    return { totalOldBalance, currentBillTotal, studentWiseBreakdown };
  }, [familyMembers, selectedMonths, feeRatesMap, feeSchedules, uncheckedItems, extraCharges, excludedStudents]);

  const grossPayable = Math.max(
    0,
    billDetails.currentBillTotal + billDetails.totalOldBalance
  );
  const safeDiscount = Math.min(
    grossPayable,
    Math.max(0, Number(discount) || 0)
  );
  const netPayable = grossPayable - safeDiscount;
  const finalNewBalance = netPayable - Number(amountReceived || 0);

  const isMonthSelected = billDetails.studentWiseBreakdown.some(s => (selectedMonths[s.studentId]?.length > 0));
  const canPay = (isMonthSelected || billDetails.totalOldBalance > 0) && Number(amountReceived) > 0;

  const handleSaveAndPrint = async () => {
    if (amountReceived === "" || !Number.isFinite(Number(amountReceived)) || Number(amountReceived) <= 0) {
        return toast.error("Received Amount 0 se zyada bharein!");
    }
    // Open print tab during the actual button click so Chrome allows it.
    const printTab = window.open("", "_blank");
    if (!printTab) {
      toast.error("Print popup blocked hai. Is site ke liye pop-ups allow karein.");
      return;
    }
    printTab.document.write("<title>Preparing fee receipt...</title><p style='font-family:Arial;padding:24px'>Fee receipt prepare ho rahi hai...</p>");
    printTab.document.close();
    setPendingPrintWindow(printTab);
    setIsProcessing(true);
    try {
      const currentTime = new Date().toISOString();

      // Filhaal school mein sirf ek hi operator hai: Admin.
      // Receipt aur feesManage history mein collector ka naam Admin save hoga.
      const collectedBy = "Admin";
      const collectedByRole = "admin";
      const collectedByUid = null;

      // Allocate unique receipt numbers separately for each student.
      if (!activeSession) throw new Error("Academic session missing. Receipt generate nahi hui.");

      const sessionKey = String(activeSession).trim();
      const counterRef = doc(db, "receiptCounters", `${encodeURIComponent(sessionKey)}__AUTO`);
      const allExistingFeeRecords = await getLocalDocs("feesManage");
      let highestExistingNumber = 0;
      const receiptPrefix = `${sessionKey}/`;
      allExistingFeeRecords.forEach(record => {
        (record.history || []).forEach(entry => {
          const oldReceiptId = String(entry.receiptId || "").trim();
          if (oldReceiptId.startsWith(receiptPrefix)) {
            const suffix = oldReceiptId.slice(receiptPrefix.length);
            if (/^\d+$/.test(suffix)) highestExistingNumber = Math.max(highestExistingNumber, Number(suffix));
          }
        });
      });

      let remainingCash = Number(amountReceived || 0);
      let remainingDiscount = safeDiscount;

      // Never process the same student document twice in one payment.
      const uniquePaymentStudents = Array.from(
        new Map(familyMembers.map(student => [String(student.id), student])).values()
      );
      const sortedStudents = uniquePaymentStudents
        .filter(student => !excludedStudents[student.id])
        .sort((a, b) => a.id === id ? -1 : b.id === id ? 1 : 0);

      const studentsToProcess = sortedStudents.filter(student => {
        const breakdown = billDetails.studentWiseBreakdown.find(b => b.studentId === student.id);
        return Boolean(breakdown?.items?.some(item => item.isChecked)) ||
          Number(student.currentBalance || 0) > 0 ||
          (student.id === id && extraCharges.length > 0);
      });

      if (studentsToProcess.length === 0) {
        throw new Error("Kisi bhi student ki payable fee select nahi hai.");
      }

      const firstAllocatedNumber = await runTransaction(db, async transaction => {
        const counterSnap = await transaction.get(counterRef);
        const savedLastNumber = counterSnap.exists() ? Number(counterSnap.data().lastNumber || 0) : 0;
        const firstNumber = Math.max(savedLastNumber, highestExistingNumber) + 1;
        const lastNumber = firstNumber + studentsToProcess.length - 1;
        transaction.set(counterRef, {
          sessionId: sessionKey,
          lastNumber: Math.max(savedLastNumber, highestExistingNumber, lastNumber),
          updatedAt: new Date()
        }, { merge: true });
        return firstNumber;
      });

      const receiptBatch = [];

      // NEW: keep track of the primary (currently-open) student's final balance
      // so any leftover cash after everyone is settled can be parked as an
      // advance/credit on THIS student's account instead of disappearing.
      let primaryStudentFinalBalance = 0;
      let primaryStudentSeen = false;

      for (let studentIndex = 0; studentIndex < studentsToProcess.length; studentIndex++) {
        const studentObj = studentsToProcess[studentIndex];
        const receiptId = `${sessionKey}/${firstAllocatedNumber + studentIndex}`;

        const studentMonths = selectedMonths[studentObj.id] || [];
        const breakdown = billDetails.studentWiseBreakdown.find(b => b.studentId === studentObj.id);
        const activeItems = breakdown ? breakdown.items.filter(it => it.isChecked) : [];
        
        const oldBal = Number(studentObj.currentBalance || 0);
        const newBill = activeItems.reduce((acc, it) => acc + it.total, 0);
        const extra = studentObj.id === id ? extraCharges.reduce((acc, ex) => acc + ex.total, 0) : 0;
        
        const totalDueThisStudent = oldBal + newBill + extra;

        let studentDiscApplied = 0;
        if (remainingDiscount > 0) {
            if (remainingDiscount >= totalDueThisStudent) {
                studentDiscApplied = totalDueThisStudent;
                remainingDiscount -= totalDueThisStudent;
            } else {
                studentDiscApplied = remainingDiscount;
                remainingDiscount = 0;
            }
        }

        const afterDiscountDue = totalDueThisStudent - studentDiscApplied;

        let studentCashApplied = 0;
        if (remainingCash > 0) {
            if (remainingCash >= afterDiscountDue) {
                studentCashApplied = afterDiscountDue;
                remainingCash -= afterDiscountDue;
            } else {
                studentCashApplied = remainingCash;
                remainingCash = 0;
            }
        }

        let studentNewFinalBalance = afterDiscountDue - studentCashApplied;
        const displayCharges = activeItems.length > 0 ? activeItems : [{ name: "Previous Dues Payment", total: studentCashApplied, count: 1 }];

        const historyEntry = {
          receiptId,
          studentId: studentObj.id,
          studentName: studentObj.name || "",
          className: studentObj.className || "",
          collectedBy,
          collectedByRole,
          collectedByUid,
          months: studentMonths.length > 0 ? studentMonths.sort((a, b) => monthsList.indexOf(a) - monthsList.indexOf(b)) : ["Dues Payment"],
          allCharges: displayCharges,
          paidAt: currentTime,
          paymentMode,
          received: studentCashApplied,
          discount: studentDiscApplied,
          currentTotal: newBill,
          oldBalance: oldBal,
          extraCharges: studentObj.id === id ? extraCharges : [],
          balanceAfterThis: studentNewFinalBalance,
          session: activeSession 
        };

        const studentPayMonth = studentMonths.length > 0
          ? studentMonths.slice().sort((a, b) => monthsList.indexOf(a) - monthsList.indexOf(b)).join(", ")
          : "Dues Payment";

        receiptBatch.push({
          receiptId,
          studentId: studentObj.id,
          name: studentObj.name,
          studentClass: studentObj.className,
          collectedBy,
          collectedByRole,
          collectedByUid,
          studentWiseBreakdown: [{
            studentId: studentObj.id,
            studentName: studentObj.name,
            className: studentObj.className,
            items: displayCharges
          }],
          extraCharges: studentObj.id === id ? extraCharges : [],
          discount: studentDiscApplied,
          received: studentCashApplied,
          oldBalance: oldBal,
          currentTotal: newBill,
          netPayable: afterDiscountDue,
          paymentMode,
          balance: studentNewFinalBalance,
          paidAt: currentTime,
          payMonth: studentPayMonth,
          session: activeSession
        });

        const feeRef = doc(db, "feesManage", studentObj.id);
        const localFeeRecord = await getLocalDoc("feesManage", studentObj.id);

        if (!localFeeRecord) {
          const newFeeRecord = {
            studentId: studentObj.id,
            studentName: studentObj.name,
            className: studentObj.className,
            history: [historyEntry]
          };
          await setDoc(feeRef, newFeeRecord);
          await saveLocalDoc("feesManage", studentObj.id, newFeeRecord);
        } else {
          await updateDoc(feeRef, { history: arrayUnion(historyEntry) });
          await saveLocalDoc("feesManage", studentObj.id, {
            ...localFeeRecord,
            history: [...(localFeeRecord.history || []), historyEntry]
          });
        }

        const updatedFees = { ...(studentObj.fees || {}) };
        if (!updatedFees[activeSession]) updatedFees[activeSession] = {};
        studentMonths.forEach(m => {
          updatedFees[activeSession][m] = { status: "Paid", paidAt: currentTime, receiptId };
        });

        // NEW: if this is the primary student AND there's still cash left after
        // every OTHER family member has been fully settled (i.e. this is the
        // last iteration and remainingCash > 0), fold the extra into an
        // advance credit. We only do this for the primary student so the
        // credit lands on the account the user is actually viewing/billing.
        if (studentObj.id === id) {
          primaryStudentSeen = true;
          primaryStudentFinalBalance = studentNewFinalBalance;
        }

        // Student document keeps only quick status/balance fields.
        // Full payment history and receipt details live ONLY in feesManage/{studentId}.
        const studentUpdate = {
          fees: updatedFees,
          currentBalance: studentNewFinalBalance
        };
        await updateDoc(doc(db, "students", studentObj.id), studentUpdate);
        await saveLocalDoc("students", studentObj.id, {
          ...studentObj,
          ...studentUpdate
        });
      }

      // ===== OVERPAYMENT HANDLING =====
      // Agar sab family members ka due chuka dene ke baad bhi cash bacha hai,
      // to us extra amount ko primary student ke currentBalance mein NEGATIVE
      // (advance / credit) value ke roop mein save kar do. Negative balance
      // ka matlab "school ka paisa student ki taraf due" hai — agli billing
      // mein ye automatically total dues se minus ho jayega.
      if (remainingCash > 0) {
        const baseBalance = primaryStudentSeen ? primaryStudentFinalBalance : 0;
        const newAdvanceBalance = baseBalance - remainingCash; // negative = advance credit

        await updateDoc(doc(db, "students", id), {
          currentBalance: newAdvanceBalance
        });
        await saveLocalDoc("students", id, {
          ...(await getLocalDoc("students", id) || {}),
          currentBalance: newAdvanceBalance
        });

        toast.success(`Extra ₹${remainingCash} advance ke roop mein save ho gaya!`);
      }
      // =================================

      setReceiptData(receiptBatch);

      localStorage.removeItem(`selectedMonths_${id}`);
      localStorage.removeItem(`uncheckedItems_${id}`);
      localStorage.removeItem(`excludedStudents_${id}`);

      setShowReceipt(true);
      toast.success(`${receiptBatch.length} separate student receipt(s) generated!`);
    } catch (e) { 
        console.error(e);
        if (printTab && !printTab.closed) printTab.close();
        setPendingPrintWindow(null);
        toast.error(e?.message || "Process failed!"); 
    }
    setIsProcessing(false);
  };

  if (loading) return <div className="h-screen flex items-center justify-center bg-slate-50"><Loader2 className="animate-spin text-indigo-600" size={40} /></div>;

  return (
    <div className="min-h-screen bg-slate-50 p-4 font-sans text-slate-900">
      {showReceipt && receiptData && <FeesReceipt receiptBatch={receiptData} onClose={handleCloseReceipt} initialPrintSize={printSize} initialOrientation={printOrientation} autoPrint printWindow={pendingPrintWindow} />}

      <div className={`max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-6 ${showReceipt ? 'hidden' : ''}`}>
        <div className="lg:col-span-2 space-y-6">
          
          <div className="bg-white p-5 rounded-2xl border-l-8 border-indigo-600 shadow-sm flex justify-between items-center">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="bg-indigo-100 text-indigo-700 text-[10px] font-black px-3 py-1 rounded-full uppercase flex items-center gap-1 shadow-sm">
                    <Calendar size={12}/> Session: {activeSession}
                  </span>
                  <span className="bg-emerald-100 text-emerald-700 text-[10px] font-black px-3 py-1 rounded-full uppercase flex items-center gap-1 shadow-sm">
                    <CheckCircle2 size={12}/> Billing Active
                  </span>
                </div>
                <h1 className="text-3xl font-black text-slate-800 uppercase tracking-tight">{studentBaseData?.name}</h1>
                <p className="text-sm font-bold text-slate-500">
                    Class: <span className="text-indigo-600 font-black">{studentBaseData?.className}</span> | 
                    Father: <span className="text-slate-700 font-bold">{studentBaseData?.fatherName}</span>
                </p>
              </div>
              <div className="text-right">
                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Roll No</p>
                <p className="text-2xl font-black text-slate-800">{studentBaseData?.rollNumber || "--"}</p>
              </div>
          </div>

          <div className="bg-slate-900 text-white p-6 rounded-2xl flex justify-between items-center shadow-lg border-b-4 border-indigo-500">
              <div className="flex items-center gap-4">
                  <div className="bg-indigo-500 p-3 rounded-xl"><Users size={32} /></div>
                  <div>
                    <h2 className="text-xl font-bold uppercase tracking-tight">Family Billing Center</h2>
                    <p className="text-xs font-bold tracking-widest opacity-70">Phone: {studentBaseData?.phone || "N/A"}</p>
                  </div>
              </div>
              <div className="flex gap-6">
                <div className="text-right border-r border-slate-700 pr-6">
                    <p className="text-[10px] uppercase opacity-50 font-black tracking-widest">Current Session Paid</p>
                    <p className="text-xl font-black text-indigo-400 flex items-center justify-end gap-1">₹{totalPaidInPast.toFixed(2)}</p>
                </div>
                <div className="text-right">
                    <p className="text-[10px] uppercase opacity-50 font-black tracking-widest">
                      {billDetails.totalOldBalance < 0 ? "Total Family Advance" : "Total Family Dues"}
                    </p>
                    <p className={`text-2xl font-black ${billDetails.totalOldBalance < 0 ? 'text-emerald-400' : 'text-amber-400'}`}>
                      ₹{Math.abs(billDetails.totalOldBalance).toFixed(2)}
                    </p>
                </div>
              </div>
          </div>

          {/* RECEIPT NUMBER SEARCH */}
          <div className="bg-white p-4 rounded-2xl border shadow-sm flex items-center gap-3">
            <div className="bg-indigo-50 p-2.5 rounded-xl text-indigo-600"><Receipt size={20}/></div>
            <input
              type="text"
              value={receiptSearchId}
              onChange={(e) => setReceiptSearchId(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleSearchReceipt(); }}
              placeholder={`Receipt Number (e.g. 1 ya ${activeSession || "2026-27"}/1)`}
              className="flex-1 bg-slate-50 border p-3 rounded-xl outline-none focus:border-indigo-500 font-bold text-sm"
            />
            <button
              type="button"
              onClick={handleSearchReceipt}
              disabled={searchingReceipt}
              className="bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-3 rounded-xl font-bold flex items-center gap-2 shadow-md active:scale-95 disabled:bg-slate-300 disabled:cursor-not-allowed transition-all"
            >
              {searchingReceipt ? <Loader2 className="animate-spin" size={18}/> : <Search size={18}/>}
              Family Fees Dekho
            </button>
          </div>

          {familyMembers.map(student => {
            const isMainStudent = student.id === id;
            const isExcluded = excludedStudents[student.id];
            const studentBreakdown = billDetails.studentWiseBreakdown.find(b => b.studentId === student.id);
            const studentBalance = Number(student.currentBalance || 0);
            const hasAdvance = studentBalance < 0;
            
            return (
            <div key={student.id} className={`bg-white rounded-2xl shadow-sm border overflow-hidden transition-all ${isMainStudent ? 'ring-2 ring-indigo-500 border-transparent scale-[1.01]' : 'border-slate-200'} ${isExcluded ? 'opacity-50 grayscale select-none' : ''}`}>
              <div className={`p-4 border-b flex justify-between items-center ${isMainStudent ? 'bg-indigo-50/50' : 'bg-slate-50'}`}>
                <div className="flex items-center gap-3">
                    <button 
                        type="button"
                        onClick={() => toggleStudentExclusion(student.id)}
                        className={`p-1.5 rounded-lg border-2 transition-all ${isExcluded ? 'bg-red-500 border-red-600 text-white' : 'bg-white border-indigo-200 text-indigo-600 hover:bg-indigo-50'}`}
                    >
                        {isExcluded ? <UserMinus size={18} /> : <UserCheck size={18} />}
                    </button>
                    <div>
                        <span className="font-black uppercase text-slate-800 flex items-center gap-2 text-sm">
                            {student.name} ({student.className})
                            {isMainStudent && <span className="bg-indigo-600 text-white text-[9px] px-2 py-0.5 rounded-full ml-2">PRIMARY</span>}
                        </span>
                        {/* Transport Badge */}
                        {editingTransport === student.id ? (
                          <div className="flex items-center gap-1 mt-1">
                            <input
                              type="number"
                              autoFocus
                              defaultValue={student.transportFees || 0}
                              onKeyDown={(e) => { if (e.key === 'Enter') saveTransportFee(student.id, e.target.value); if (e.key === 'Escape') setEditingTransport(null); }}
                              className="w-20 text-[10px] font-bold border-2 border-amber-300 rounded-md px-1 py-0.5 outline-none focus:border-amber-500"
                            />
                            <button type="button" onMouseDown={(e) => saveTransportFee(student.id, e.currentTarget.previousSibling.value)} className="text-emerald-600"><Check size={13}/></button>
                            <button type="button" onMouseDown={() => setEditingTransport(null)} className="text-slate-400"><X size={13}/></button>
                          </div>
                        ) : student.transportFees > 0 ? (
                            <button
                              type="button"
                              onClick={() => setEditingTransport(student.id)}
                              className="bg-amber-100 text-amber-700 text-[9px] font-black px-2 py-0.5 rounded-md flex items-center gap-1 w-fit mt-1 hover:bg-amber-200"
                            >
                                <Bus size={10}/> Transport: ₹{student.transportFees}/month <Pencil size={9}/>
                            </button>
                        ) : (
                            <button
                              type="button"
                              onClick={() => setEditingTransport(student.id)}
                              className="text-slate-400 text-[9px] font-black px-2 py-0.5 rounded-md flex items-center gap-1 w-fit mt-1 border border-dashed border-slate-300 hover:bg-slate-50"
                            >
                                <Bus size={10}/> + Add Transport Fee
                            </button>
                        )}
                    </div>
                </div>
                {editingBalance === student.id ? (
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      autoFocus
                      defaultValue={student.currentBalance || 0}
                      onKeyDown={(e) => { if (e.key === 'Enter') saveBalance(student.id, e.target.value); if (e.key === 'Escape') setEditingBalance(null); }}
                      className="w-24 text-[11px] font-black border-2 border-red-300 rounded-lg px-2 py-1 outline-none focus:border-red-500"
                    />
                    <button type="button" onMouseDown={(e) => saveBalance(student.id, e.currentTarget.previousSibling.value)} className="text-emerald-600"><Check size={16}/></button>
                    <button type="button" onMouseDown={() => setEditingBalance(null)} className="text-slate-400"><X size={16}/></button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditingBalance(student.id)}
                    className={`text-[11px] font-black underline decoration-2 flex items-center gap-1 px-2 py-1 rounded-lg ${hasAdvance ? 'text-emerald-600 hover:bg-emerald-50' : 'text-red-500 hover:bg-red-50'}`}
                  >
                    {hasAdvance ? `ADVANCE: ₹${Math.abs(studentBalance)}` : `DUE: ₹${studentBalance}`} <Pencil size={11}/>
                  </button>
                )}
              </div>
              
              {!isExcluded ? (
                <>
                <div className="p-6 grid grid-cols-4 md:grid-cols-6 gap-2 border-b">
                    {monthsList.map(m => {
                        const isPaid = student?.fees?.[activeSession]?.[m]?.status === "Paid";
                        const isSelected = (selectedMonths[student.id] || []).includes(m);
                        return (
                            <button 
                              key={m} 
                              type="button" 
                              onClick={() => isPaid ? handleViewOldReceipt(student.id, m) : toggleMonth(student.id, m)}
                              className={`p-2 rounded-xl border-2 text-[10px] font-bold transition-all flex flex-col items-center justify-center gap-1
                                ${isPaid ? 'bg-emerald-500 text-white border-emerald-600 shadow-sm' : isSelected ? 'bg-indigo-600 text-white border-indigo-600 shadow-md' : 'bg-white border-slate-100 text-slate-400'}`}
                            >
                              {isPaid && <Printer size={12} />}
                              {m}
                            </button>
                        )
                    })}
                </div>

                <div className="bg-white">
                    <table className="w-full text-[11px]">
                    <tbody className="divide-y">
                        {studentBreakdown?.items.map((item, i) => (
                        <tr key={i} className={`font-bold ${!item.isChecked ? 'opacity-40 bg-slate-50' : ''}`}>
                            <td className="p-3 w-10 text-center">
                            <input type="checkbox" checked={item.isChecked} onChange={() => toggleTableItem(student.id, item.feeKey)} className="w-4 h-4 accent-indigo-600 cursor-pointer" />
                            </td>
                            <td className="p-3 text-slate-700 uppercase flex items-center gap-2">
                                {item.feeKey === "TransportFees" ? <Bus size={14} className="text-indigo-500" /> : null}
                                {item.name}
                            </td>
                            <td className="p-3 text-right font-mono font-black text-slate-900">
                                {editingItem?.studentId === student.id && editingItem?.feeKey === item.feeKey ? (
                                    <div className="flex items-center gap-1 justify-end">
                                        <input
                                            type="number"
                                            autoFocus
                                            defaultValue={item.total}
                                            disabled={savingField}
                                            onKeyDown={(e) => { if (e.key === 'Enter') saveItemRate(student.id, item.feeKey, e.target.value, item.count); if (e.key === 'Escape') setEditingItem(null); }}
                                            className="w-20 text-right border-2 border-indigo-300 rounded-md px-1 py-0.5 outline-none focus:border-indigo-500 font-mono"
                                        />
                                        <button type="button" disabled={savingField} onMouseDown={(e) => saveItemRate(student.id, item.feeKey, e.currentTarget.previousSibling.value, item.count)} className="text-emerald-600"><Check size={14}/></button>
                                        <button type="button" onMouseDown={() => setEditingItem(null)} className="text-slate-400"><X size={14}/></button>
                                    </div>
                                ) : (
                                    <div className="flex items-center justify-end gap-2">
                                        {item.isEdited && (
                                            <button type="button" title="Reset to default rate" onClick={() => clearItemOverride(student.id, item.feeKey)} className="text-slate-300 hover:text-red-500"><X size={12}/></button>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => setEditingItem({ studentId: student.id, feeKey: item.feeKey })}
                                            className={`flex items-center gap-1 hover:bg-indigo-50 px-2 py-1 rounded-lg ${item.isEdited ? 'text-amber-600' : ''}`}
                                        >
                                            ₹{item.total} <Pencil size={11} className="opacity-50"/>
                                        </button>
                                    </div>
                                )}
                            </td>
                        </tr>
                        ))}
                    </tbody>
                    </table>
                </div>
                </>
              ) : (
                <div className="p-8 text-center bg-slate-50">
                    <p className="text-red-500 font-black uppercase text-xs tracking-widest flex items-center justify-center gap-2">
                          Fees Excluded for this billing
                    </p>
                </div>
              )}
            </div>
          )})}
          
          <div className="bg-white p-6 rounded-2xl border-2 border-dashed border-slate-300">
            <h3 className="text-[10px] font-black text-indigo-600 uppercase mb-4 tracking-widest text-center">Extra Charges / Fine</h3>
            <div className="flex gap-3 mb-4">
              <input id="ex_name" type="text" placeholder="Reason (e.g. Fine)" className="flex-1 bg-slate-50 border p-3 rounded-xl outline-none focus:border-indigo-500 font-bold shadow-inner" />
              <input id="ex_amt" type="number" placeholder="Amount" className="w-32 bg-slate-50 border p-3 rounded-xl outline-none focus:border-indigo-500 font-bold shadow-inner" />
              <button type="button" onClick={() => { addExtraCharge(document.getElementById('ex_name').value, document.getElementById('ex_amt').value); document.getElementById('ex_name').value=''; document.getElementById('ex_amt').value=''; }} className="bg-indigo-600 text-white px-5 rounded-xl font-bold active:scale-95 shadow-md"><PlusCircle size={20}/></button>
            </div>
            {extraCharges.map(ex => (
              <div key={ex.id} className="flex justify-between items-center bg-amber-50 p-2 px-4 rounded-xl border border-amber-100 mb-2">
                <span className="text-[10px] font-bold uppercase text-amber-800">{ex.name}</span>
                <div className="flex items-center gap-4">
                  <span className="font-mono font-bold text-amber-900">₹{ex.total}</span>
                  <button type="button" onClick={() => setExtraCharges(extraCharges.filter(c => c.id !== ex.id))} className="text-red-500"><Trash2 size={14}/></button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-1">
          <div className="bg-white p-6 rounded-3xl shadow-2xl border sticky top-4 space-y-6">
            <div className="bg-slate-900 text-white p-6 rounded-2xl text-center border-b-4 border-indigo-500 shadow-lg">
                <p className="text-[10px] opacity-50 uppercase font-black tracking-widest text-indigo-300">Net Payable</p>
                <p className="text-4xl font-black font-mono text-indigo-400">₹{netPayable.toFixed(2)}</p>
            </div>

            <div className="space-y-4">
                <div>
                  <label className="text-[10px] font-black text-amber-600 uppercase px-1">Special Discount</label>
                  <input type="number" className="w-full bg-amber-50 border-2 border-amber-100 p-4 rounded-2xl text-xl font-black outline-none focus:border-amber-500 shadow-inner" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" />
                </div>
                <div>
                  <label className="text-[10px] font-black text-slate-400 uppercase px-1">Received Amount</label>
                  <input type="number" className="w-full bg-slate-50 border-2 p-5 rounded-2xl text-3xl font-black outline-none focus:border-indigo-600 shadow-inner" value={amountReceived} onChange={(e) => setAmountReceived(e.target.value)} placeholder="0" />
                  {!amountReceived && <p className="text-[10px] text-red-500 font-bold mt-1 animate-pulse">* Received amount required</p>}
                  {Number(amountReceived) > netPayable && (
                    <p className="text-[10px] text-emerald-600 font-bold mt-1">
                      ₹{(Number(amountReceived) - netPayable).toFixed(2)} extra advance ke roop mein save hoga
                    </p>
                  )}
                </div>
            </div>
            
            <div className={`p-5 rounded-2xl border-2 text-center transition-all ${finalNewBalance > 0 ? 'bg-red-50 border-red-100 text-red-700' : 'bg-emerald-50 border-emerald-100 text-emerald-700'}`}>
                <p className="text-[10px] uppercase opacity-70 font-black tracking-widest">
                  {finalNewBalance < 0 ? "New Family Advance" : "New Family Balance Due"}
                </p>
                <p className="text-3xl font-black font-mono">₹{Math.abs(finalNewBalance).toFixed(2)}</p>
            </div>

            {/* RECEIPT PAPER SETTINGS - selected on Billing page */}
            <div className="rounded-2xl border-2 border-indigo-100 bg-indigo-50/60 p-4 space-y-3">
              <div>
                <p className="text-xs font-black uppercase tracking-wider text-indigo-700">Receipt Print Settings</p>
                <p className="text-[10px] font-semibold text-slate-500">Paper size yahin select karein; receipt preview isi setting ke saath khulega.</p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">Paper Size</label>
                  <select
                    value={printSize}
                    onChange={(e) => setPrintSize(e.target.value)}
                    className="w-full rounded-xl border border-indigo-200 bg-white p-3 text-sm font-black outline-none focus:border-indigo-500"
                  >
                    <option value="A4">A4</option>
                    <option value="A5">A5</option>
                    <option value="80mm">80mm Thermal</option>
                    <option value="58mm">58mm Thermal</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">Orientation</label>
                  <select
                    value={printOrientation}
                    disabled={printSize === "80mm" || printSize === "58mm"}
                    onChange={(e) => setPrintOrientation(e.target.value)}
                    className="w-full rounded-xl border border-indigo-200 bg-white p-3 text-sm font-black outline-none focus:border-indigo-500 disabled:bg-slate-100 disabled:text-slate-400"
                  >
                    <option value="portrait">Portrait</option>
                    <option value="landscape">Landscape</option>
                  </select>
                </div>
              </div>
            </div>

            <button 
              onClick={handleSaveAndPrint} 
              disabled={isProcessing || !canPay} 
              className="w-full bg-indigo-600 hover:bg-indigo-700 text-white py-6 rounded-2xl font-black flex items-center justify-center gap-3 shadow-xl active:scale-95 disabled:bg-slate-300 disabled:cursor-not-allowed transition-all uppercase tracking-widest border-b-4 border-indigo-900"
            >
              {isProcessing ? <Loader2 className="animate-spin" /> : <Printer size={24} />} SAVE & PRINT ALL
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default StudentBilling;
