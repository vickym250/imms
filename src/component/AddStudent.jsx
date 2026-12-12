import React, { useState, useEffect, useCallback } from "react";
import { db, storage } from "../firebase";
import {
  addDoc,
  collection,
  doc,
  getDoc,
  updateDoc,
  query,
  where,
  getDocs,
  limit,
  orderBy,
  arrayUnion,
  serverTimestamp,
} from "firebase/firestore";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { updateTotalStudents } from "./updateTotalStudents";
import AdmissionDetails from "./AdmisionForm";
import Cropper from "react-easy-crop";

export default function AddStudent({ close, editData }) {
  const [lang, setLang] = useState("en");
  const [loading, setLoading] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [showPrint, setShowPrint] = useState(false);
  const [savedStudentId, setSavedStudentId] = useState(null);

  const [imageToCrop, setImageToCrop] = useState(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState(null);

  const [transportList, setTransportList] = useState([]);
  const [parents, setParents] = useState([]);
  const [sessionList, setSessionList] = useState([]);

  const [subjectMapping, setSubjectMapping] = useState({});
  const [allMasterSubjects, setAllMasterSubjects] = useState([]);
  const [availableClasses, setAvailableClasses] = useState([]);
  const [classOptions, setClassOptions] = useState([]);
  const [selectedBaseClass, setSelectedBaseClass] = useState("");
  const [selectedSection, setSelectedSection] = useState("");

  const [fatherSearch, setFatherSearch] = useState("");
  const [fatherOpen, setFatherOpen] = useState(false);
  const [subjects, setSubjects] = useState([]);

  const translations = {
    en: {
      title: "Admission",
      editTitle: "Edit Student",
      studentInfo: "Student Info",
      parentInfo: "Parent Info",
      name: "Full Name",
      motherName: "Mother's Name",
      gender: "Gender",
      category: "Category",
      aadhaar: "Aadhaar (Optional)",
      saveBtn: "SAVE & PRINT",
      updateBtn: "UPDATE DETAILS",
      admDate: "Admission Date",
      address: "Address",
      docsTitle: "Documents Received",
      transportLabel: "Transport Service",
    },
    hi: {
      title: "प्रवेश (Admission)",
      editTitle: "छात्र विवरण संपादित करें",
      studentInfo: "छात्र की जानकारी",
      parentInfo: "अभिभावक की जानकारी",
      name: "पूरा नाम",
      motherName: "माता का नाम",
      gender: "लिंग",
      category: "श्रेणी",
      aadhaar: "आधार (वैकल्पिक)",
      saveBtn: "सुरक्षित करें और प्रिंट",
      updateBtn: "विवरण अपडेट करें",
      admDate: "प्रवेश तिथि",
      address: "पता",
      docsTitle: "प्राप्त दस्तावेज",
      transportLabel: "परिवहन सेवा (Transport)",
    },
  };

  const t = translations[lang];

  const months = [
    "April", "May", "June", "July", "August", "September",
    "October", "November", "December", "January", "February", "March",
  ];

  const categories = ["General", "OBC", "SC", "ST"];

  const [form, setForm] = useState({
    name: "",
    className: "",
    rollNumber: "...",
    regNo: "...",
    phone: "",
    address: "",
    fatherName: "",
    motherName: "",
    aadhaar: "",
    panNumber: "",
    fatherAadhaar: "",
    motherAadhaar: "",
    gender: "",
    religion: "",
    category: "",
    dob: "",
    session: "",
    photo: null,
    photoURL: "",
    isTransferStudent: false,
    pnrNumber: "",
    parentId: "",
    admissionDate: new Date().toISOString().split("T")[0],
    docAadhaar: false,
    docMarksheet: false,
    docTC: false,
    docPhoto: false,
    transportId: "",
    transportFees: 0,
  });

  // Mobile number ko normalize karna
  const normalizePhone = (phone) => {
    return String(phone || "").replace(/\D/g, "").slice(-10);
  };

  // Classes collection supports documents such as:
  // { name: "Class 7-A", baseName: "Class 7", section: "A" }
  const getBaseClass = (classDoc) => {
    const name = String(classDoc?.name || classDoc?.id || "").trim();
    if (classDoc?.baseName) return String(classDoc.baseName).trim();
    return name.replace(/[-\s]+([A-Za-z])$/, "").trim() || name;
  };

  const getSection = (classDoc) => {
    if (classDoc?.section !== undefined && classDoc?.section !== null && String(classDoc.section).trim()) {
      return String(classDoc.section).replace(/^section\s+/i, "").trim();
    }

    const name = String(classDoc?.name || classDoc?.id || "").trim();
    const baseName = getBaseClass(classDoc);
    if (name === baseName) return "";
    return name.slice(baseName.length).replace(/^[-\s]+/, "").trim();
  };

  const getClassRecordName = (classDoc) =>
    String(classDoc?.name || classDoc?.id || "").trim();

  const fixDataForForm = (data) => {
    let cleanData = { ...data };

    if (data.gender) {
      const g = data.gender.toString().toLowerCase();

      if (g === "m" || g === "male") cleanData.gender = "Male";
      else if (g === "f" || g === "female") cleanData.gender = "Female";
    }

    if (data.category) {
      const c = data.category.toString().toLowerCase();

      if (c === "gen" || c === "general") cleanData.category = "General";
      else if (c === "obc") cleanData.category = "OBC";
      else if (c === "sc") cleanData.category = "SC";
      else if (c === "st") cleanData.category = "ST";
    }

    if (data.dob && data.dob.includes("-")) {
      const parts = data.dob.split("-");

      if (parts[0].length === 2) {
        cleanData.dob = `${parts[2]}-${parts[1]}-${parts[0]}`;
      }
    }

    if (data.admissionDate && data.admissionDate.includes("-")) {
      const aParts = data.admissionDate.split("-");

      if (aParts[0].length === 2) {
        cleanData.admissionDate = `${aParts[2]}-${aParts[1]}-${aParts[0]}`;
      }
    }

    return cleanData;
  };

  // Existing parent ko mobile se find karna
  const findParentByPhone = async (phone) => {
    const cleanPhone = normalizePhone(phone);

    if (cleanPhone.length !== 10) return null;

    // Pehle loaded parent list me check
    const localParent = parents.find(
      (p) => normalizePhone(p.phone) === cleanPhone
    );

    if (localParent) return localParent;

    // Firestore me exact mobile number check
    const parentQuery = query(
      collection(db, "parents"),
      where("phone", "==", cleanPhone),
      limit(1)
    );

    const parentSnap = await getDocs(parentQuery);

    if (!parentSnap.empty) {
      const parentDoc = parentSnap.docs[0];

      return {
        id: parentDoc.id,
        ...parentDoc.data(),
      };
    }

    return null;
  };

  // Initial data fetch
  useEffect(() => {
    let isMounted = true;

    // Ek collection fail ho to poora form na ruke
    const safeGet = async (fn, label) => {
      try {
        return await fn();
      } catch (err) {
        console.error(`${label} load error:`, err);
        return null;
      }
    };

    const toList = (snap) =>
      snap ? snap.docs.map((d) => ({ id: d.id, ...d.data() })) : [];

    const fetchData = async () => {
      try {
        setInitialLoading(true);

        const [busSnap, parentSnap, configSnap, sessionSnap, classSnap] =
          await Promise.all([
            safeGet(() => getDocs(collection(db, "bus_fees")), "bus_fees"),
            safeGet(() => getDocs(collection(db, "parents")), "parents"),
            safeGet(
              () => getDoc(doc(db, "school_config", "master_data")),
              "master_data"
            ),
            safeGet(() => getDocs(collection(db, "sessions")), "sessions"),
            safeGet(() => getDocs(collection(db, "classes")), "classes"),
          ]);

        if (!isMounted) return;

        const fetchedParents = toList(parentSnap);
        const fetchedSessions = toList(sessionSnap);
        const classDocs = toList(classSnap);

        setTransportList(toList(busSnap));
        setParents(fetchedParents);
        setSessionList(fetchedSessions);

        // Subjects: master_data.mapping + classes doc ka `subjects` array (agar ho)
        let mapping = {};
        if (configSnap && configSnap.exists()) {
          const data = configSnap.data();
          mapping = { ...(data.mapping || {}) };
          setAllMasterSubjects(data.allSubjects || []);
        }

        classDocs.forEach((c) => {
          const cName = c.name || c.id;
          if (cName && !mapping[cName] && Array.isArray(c.subjects)) {
            mapping[cName] = c.subjects;
          }
        });

        setSubjectMapping(mapping);

        // Build Class -> Section options from classes collection and subject mapping.
        // Example class document: { name: "Class 7-A", baseName: "Class 7", section: "A" }
        const classRecords = [
          ...classDocs,
          ...Object.keys(mapping).map((name) => ({ name })),
        ];

        // Keep one record per full class name.
        const uniqueClassRecords = Array.from(
          new Map(
            classRecords
              .map((c) => [getClassRecordName(c), c])
              .filter(([name]) => Boolean(name))
          ).values()
        );

        // Preserve a legacy student's class in the options while editing.
        if (
          editData?.className &&
          !uniqueClassRecords.some((c) => getClassRecordName(c) === editData.className)
        ) {
          uniqueClassRecords.push({
            name: editData.className,
            baseName: editData.baseClass || undefined,
            section: editData.section || undefined,
          });
        }

        const groupedClasses = {};

        uniqueClassRecords.forEach((c) => {
          const fullClassName = getClassRecordName(c);
          const baseClass = getBaseClass(c);
          const sectionName = getSection(c);

          if (!baseClass || !fullClassName) return;

          if (!groupedClasses[baseClass]) {
            groupedClasses[baseClass] = [];
          }

          if (!groupedClasses[baseClass].some((item) => item.className === fullClassName)) {
            groupedClasses[baseClass].push({
              className: fullClassName,
              section: sectionName,
            });
          }
        });

        const builtClassOptions = Object.entries(groupedClasses)
          .map(([baseClass, sections]) => ({
            baseClass,
            sections: sections.sort((a, b) =>
              a.section.localeCompare(b.section, undefined, {
                numeric: true,
                sensitivity: "base",
              })
            ),
          }))
          .sort((a, b) =>
            a.baseClass.localeCompare(b.baseClass, undefined, {
              numeric: true,
              sensitivity: "base",
            })
          );

        setClassOptions(builtClassOptions);
        setAvailableClasses(builtClassOptions.map((item) => item.baseClass));

        if (editData) {
          const processedData = fixDataForForm(editData);
          const editClassRecord = uniqueClassRecords.find(
            (c) => getClassRecordName(c) === editData.className
          ) || {
            name: editData.className,
            baseName: editData.baseClass,
            section: editData.section,
          };

          setSelectedBaseClass(
            editData.baseClass || getBaseClass(editClassRecord)
          );
          setSelectedSection(
            String(editData.section || getSection(editClassRecord) || "")
              .replace(/^section\s+/i, "")
              .trim()
          );

          setForm((prev) => ({
            ...prev,
            ...processedData,
            photo: null,
            session: editData.session || "",
          }));

          setSubjects(editData.subjects || mapping[editData.className] || []);
          setSavedStudentId(editData.id);
        } else {
          const activeSession = fetchedSessions.find(
            (s) => s.isActive === true
          );

          setForm((prev) => ({
            ...prev,
            session: activeSession?.name || activeSession?.id || "",
          }));
        }
      } catch (err) {
        console.error("Error fetching data:", err);
        alert("Data load nahi hua: " + err.message);
      } finally {
        if (isMounted) setInitialLoading(false);
      }
    };

    fetchData();

    return () => {
      isMounted = false;
    };
  }, [editData]);

  // Registration number aur roll number generate karna
  useEffect(() => {
    if (!form.session || editData) return;

    const fetchIdentifiers = async () => {
      try {
        let updateData = {};

        if (form.regNo === "..." || form.regNo === "") {
          const regQ = query(
            collection(db, "students"),
            where("session", "==", form.session),
            orderBy("regNo", "desc"),
            limit(1)
          );

          const regSnap = await getDocs(regQ);

          updateData.regNo = regSnap.empty
            ? "1001"
            : (
                parseInt(regSnap.docs[0].data().regNo, 10) + 1
              ).toString();
        }

        if (
          form.className &&
          (
            form.rollNumber === "..." ||
            form.rollNumber === "Wait..." ||
            form.rollNumber === ""
          )
        ) {
          const rollQ = query(
            collection(db, "students"),
            where("className", "==", form.className),
            where("session", "==", form.session)
          );

          const rollSnap = await getDocs(rollQ);

          let max = 0;

          rollSnap.forEach((d) => {
            const r = parseInt(d.data().rollNumber, 10);

            if (!isNaN(r) && r > max) max = r;
          });

          updateData.rollNumber = (max + 1).toString();
        }

        if (Object.keys(updateData).length > 0) {
          setForm((prev) => ({
            ...prev,
            ...updateData,
          }));
        }
      } catch (err) {
        console.error("Identifier fetch error:", err);
      }
    };

    fetchIdentifiers();
  }, [form.session, form.className, editData]);

  const onCropComplete = useCallback((reachedArea, reachedAreaPixels) => {
    setCroppedAreaPixels(reachedAreaPixels);
  }, []);

  // Form change handler
  const handleChange = async (e) => {
    const { name, value, type, checked, files } = e.target;

    if (type === "file") {
      if (files && files[0]) {
        const reader = new FileReader();

        reader.onload = () => {
          setImageToCrop(reader.result);
        };

        reader.readAsDataURL(files[0]);
      }

      return;
    }

    if (type === "checkbox") {
      setForm((prev) => ({
        ...prev,
        [name]: checked,
      }));

      return;
    }

    if (name === "className") {
      const rollVal = editData ? form.rollNumber : "Wait...";

      setForm((prev) => ({
        ...prev,
        className: value,
        rollNumber: rollVal,
      }));

      setSubjects(subjectMapping[value] || []);
      return;
    }

    // Mobile number type karte hi parent check
    if (name === "phone") {
      setForm((prev) => ({
        ...prev,
        phone: value,
      }));

      const cleanPhone = normalizePhone(value);

      if (cleanPhone.length === 10) {
        try {
          const matchedParent = await findParentByPhone(cleanPhone);

          if (matchedParent) {
            setForm((prev) => ({
              ...prev,
              phone: value,
              parentId: matchedParent.id,
              fatherName: matchedParent.fatherName || "",
              motherName: matchedParent.motherName || "",
              fatherAadhaar: matchedParent.fatherAadhaar || "",
              motherAadhaar: matchedParent.motherAadhaar || "",
              address: matchedParent.address || prev.address,
            }));

            setFatherSearch(matchedParent.fatherName || "");
          } else {
            setForm((prev) => ({
              ...prev,
              phone: value,
              parentId: "",
            }));
          }
        } catch (err) {
          console.error("Parent search error:", err);
        }
      } else {
        setForm((prev) => ({
          ...prev,
          phone: value,
          parentId: "",
        }));
      }

      return;
    }

    setForm((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  // Crop + compress photo before keeping it in form state.
  // Maximum dimensions: 600px wide x 800px high; target size around 180 KB.
  const generateCroppedImage = async () => {
    try {
      if (!croppedAreaPixels || !imageToCrop) {
        alert("Please crop the image first");
        return;
      }

      const canvas = document.createElement("canvas");
      const img = new Image();
      img.src = imageToCrop;

      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
      });

      const sourceWidth = croppedAreaPixels.width;
      const sourceHeight = croppedAreaPixels.height;
      const maxWidth = 600;
      const maxHeight = 800;
      const scale = Math.min(
        1,
        maxWidth / sourceWidth,
        maxHeight / sourceHeight
      );

      canvas.width = Math.max(1, Math.round(sourceWidth * scale));
      canvas.height = Math.max(1, Math.round(sourceHeight * scale));

      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Image processing is not supported by this browser");

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(
        img,
        croppedAreaPixels.x,
        croppedAreaPixels.y,
        sourceWidth,
        sourceHeight,
        0,
        0,
        canvas.width,
        canvas.height
      );

      // Start with good quality; reduce quality if the file is still large.
      const toJpegBlob = (quality) =>
        new Promise((resolve, reject) => {
          canvas.toBlob(
            (blob) => blob ? resolve(blob) : reject(new Error("Photo compression failed")),
            "image/jpeg",
            quality
          );
        });

      let blob = await toJpegBlob(0.78);
      let quality = 0.72;

      while (blob.size > 180 * 1024 && quality >= 0.42) {
        blob = await toJpegBlob(quality);
        quality -= 0.08;
      }

      const compressedFile = new File(
        [blob],
        `student_${Date.now()}.jpg`,
        {
          type: "image/jpeg",
          lastModified: Date.now(),
        }
      );

      setForm((prev) => ({
        ...prev,
        photo: compressedFile,
      }));

      setImageToCrop(null);
      setCrop({ x: 0, y: 0 });
      setZoom(1);

      const sizeKB = (compressedFile.size / 1024).toFixed(1);
      console.info(`Student photo compressed to ${sizeKB} KB`);
    } catch (error) {
      console.error("Photo crop/compression error:", error);
      alert(error.message || "Photo crop/compression failed");
    }
  };

  // Save student
  const handleSubmit = async (e) => {
    e.preventDefault();

    if (loading) return;

    if (normalizePhone(form.phone).length !== 10) {
      return alert("Enter valid 10-digit phone");
    }

    if (!form.session) {
      return alert("Please select academic session");
    }

    if (!selectedBaseClass) {
      return alert("Please select class");
    }

    const selectedClassGroup = classOptions.find(
      (item) => item.baseClass === selectedBaseClass
    );
    const hasSections = selectedClassGroup?.sections.some(
      (item) => Boolean(item.section)
    );

    if (hasSections && !selectedSection) {
      return alert("Please select section");
    }

    if (!form.className) {
      return alert("Selected class/section record was not found. Please select again.");
    }

    const pan = String(form.panNumber || "").trim().toUpperCase();
    if (pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) {
      return alert("Please enter a valid 10-character PAN number");
    }

    const fatherAadhaar = String(form.fatherAadhaar || "").replace(/\D/g, "");
    const motherAadhaar = String(form.motherAadhaar || "").replace(/\D/g, "");

    if (fatherAadhaar && fatherAadhaar.length !== 12) {
      return alert("Father Aadhaar must be 12 digits");
    }
    if (motherAadhaar && motherAadhaar.length !== 12) {
      return alert("Mother Aadhaar must be 12 digits");
    }

    setLoading(true);

    try {
      // Upload photo
      let downloadURL = form.photoURL;

      if (form.photo) {
        const refImg = ref(
          storage,
          `students/${Date.now()}_student.jpg`
        );

        const snap = await uploadBytes(refImg, form.photo, {
          contentType: "image/jpeg",
          cacheControl: "public,max-age=31536000",
        });

        downloadURL = await getDownloadURL(snap.ref);
      }

      // Parent duplicate check
      let pId = form.parentId;
      let existingTokens = [];

      let parentDocData = null;

      if (pId) {
        const existingParentSnap = await getDoc(
          doc(db, "parents", pId)
        );

        if (existingParentSnap.exists()) {
          parentDocData = existingParentSnap.data();

          // Agar selected parent ka mobile alag hai to dobara search
          if (
            normalizePhone(parentDocData.phone) !==
            normalizePhone(form.phone)
          ) {
            pId = "";
            parentDocData = null;
          }
        } else {
          pId = "";
        }
      }

      // Parent ID nahi hai to same mobile search karo
      if (!pId) {
        const matchedParent = await findParentByPhone(form.phone);

        if (matchedParent) {
          pId = matchedParent.id;
          parentDocData = matchedParent;
        }
      }

      // Agar parent mil gaya to existing details reuse karo
      if (pId && parentDocData) {
        existingTokens = parentDocData.fcmTokens || [];
      } else {
        // Naya parent sirf tab create hoga jab mobile match nahi hoga
        const pDoc = await addDoc(collection(db, "parents"), {
          fatherName: form.fatherName,
          motherName: form.motherName,
          fatherAadhaar,
          motherAadhaar,
          phone: normalizePhone(form.phone),
          address: form.address,
          students: [],
          fcmTokens: [],
          createdAt: serverTimestamp(),
        });

        pId = pDoc.id;
      }

      const { photo, id, fatherAadhaar: _fatherAadhaar, motherAadhaar: _motherAadhaar, ...safeForm } = form;
      safeForm.panNumber = pan;
      safeForm.aadhaar = String(form.aadhaar || "").replace(/\D/g, "");
      // Save combined className for backward compatibility and separate fields for filtering.
      safeForm.className = form.className;
      safeForm.baseClass = selectedBaseClass;
      safeForm.section = selectedSection;

      // Parent record me latest optional Aadhaar details update/reuse
      if (pId) {
        await updateDoc(doc(db, "parents", pId), {
          fatherName: form.fatherName,
          motherName: form.motherName,
          phone: normalizePhone(form.phone),
          address: form.address,
          fatherAadhaar: fatherAadhaar || parentDocData?.fatherAadhaar || "",
          motherAadhaar: motherAadhaar || parentDocData?.motherAadhaar || "",
        });
      }

      if (editData) {
        await updateDoc(doc(db, "students", editData.id), {
          ...safeForm,
          phone: normalizePhone(form.phone),
          photoURL: downloadURL,
          parentId: pId,
          subjects,
          fcmTokens: existingTokens,
        });

        await updateDoc(doc(db, "parents", pId), {
          students: arrayUnion(editData.id),
        });

        close();
      } else {
        const sDoc = await addDoc(collection(db, "students"), {
          ...safeForm,
          phone: normalizePhone(form.phone),
          photoURL: downloadURL,
          parentId: pId,
          subjects,
          fcmTokens: existingTokens,

          attendance: months.reduce(
            (acc, m) => ({
              ...acc,
              [m]: {
                present: 0,
                absent: 0,
              },
            }),
            {}
          ),

          createdAt: serverTimestamp(),
          deletedAt: null,
        });

        // Parent document me student ID add
        await updateDoc(doc(db, "parents", pId), {
          students: arrayUnion(sDoc.id),
        });

        await updateTotalStudents();

        setSavedStudentId(sDoc.id);
        setShowPrint(true);
      }
    } catch (err) {
      console.error("Student save error:", err);
      alert(err.message);
    } finally {
      setLoading(false);
    }
  };

  if (initialLoading) {
    return (
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[200] flex flex-col items-center justify-center">
        <div className="w-16 h-16 border-4 border-blue-200 border-t-blue-700 rounded-full animate-spin"></div>

        <p className="text-white mt-4 font-black tracking-widest uppercase text-xs">
          Syncing Data...
        </p>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 flex justify-center items-center bg-black/70 z-50 p-4 backdrop-blur-sm">

      {imageToCrop && (
        <div className="fixed inset-0 bg-black z-[100] flex flex-col items-center justify-center">
          <div className="relative w-full h-[70vh]">
            <Cropper
              image={imageToCrop}
              crop={crop}
              zoom={zoom}
              aspect={3 / 4}
              onCropChange={setCrop}
              onCropComplete={onCropComplete}
              onZoomChange={setZoom}
            />
          </div>

          <div className="bg-white p-6 w-full flex flex-col gap-4 items-center">
            <div className="flex items-center gap-4 w-64">
              <span className="text-[10px] font-bold">ZOOM</span>

              <input
                type="range"
                value={zoom}
                min={1}
                max={3}
                step={0.1}
                onChange={(e) => setZoom(Number(e.target.value))}
                className="flex-1"
              />
            </div>

            <div className="flex gap-4">
              <button
                type="button"
                onClick={() => setImageToCrop(null)}
                className="px-10 py-3 bg-gray-200 rounded-2xl font-black text-xs"
              >
                CANCEL
              </button>

              <button
                type="button"
                onClick={generateCroppedImage}
                className="px-10 py-3 bg-blue-700 text-white rounded-2xl font-black text-xs uppercase shadow-xl"
              >
                CROP & DONE
              </button>
            </div>
          </div>
        </div>
      )}

      {!showPrint ? (
        <div className="bg-white rounded-3xl w-full max-w-2xl shadow-2xl flex flex-col max-h-[95vh] overflow-hidden">

          <div className="p-5 border-b flex justify-between items-center bg-blue-700 text-white">
            <h2 className="text-xl font-black">
              {editData ? t.editTitle : t.title}
            </h2>

            <div className="flex gap-4">
              <div className="flex bg-white/20 rounded-lg p-1 text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => setLang("en")}
                  className={`px-2 py-1 rounded ${
                    lang === "en" ? "bg-white text-blue-700" : ""
                  }`}
                >
                  EN
                </button>

                <button
                  type="button"
                  onClick={() => setLang("hi")}
                  className={`px-2 py-1 rounded ${
                    lang === "hi" ? "bg-white text-blue-700" : ""
                  }`}
                >
                  HI
                </button>
              </div>

              <button
                type="button"
                onClick={close}
                className="text-3xl"
              >
                &times;
              </button>
            </div>
          </div>

          <form
            onSubmit={handleSubmit}
            className="p-6 overflow-y-auto space-y-6"
          >

            {/* STUDENT PHOTO */}
            <div className="flex flex-col items-center bg-blue-50/30 p-4 rounded-3xl border-2 border-dashed border-blue-100">
              <div className="relative group">
                {form.photo || form.photoURL ? (
                  <img
                    src={
                      form.photo
                        ? URL.createObjectURL(form.photo)
                        : form.photoURL
                    }
                    className="w-24 h-32 rounded-2xl object-cover border-4 border-white shadow-md"
                    alt="student"
                  />
                ) : (
                  <div className="w-24 h-32 rounded-2xl bg-blue-100 flex flex-col items-center justify-center text-blue-400">
                    <span className="text-3xl">👤</span>
                    <span className="text-[8px] font-black mt-2">
                      NO PHOTO
                    </span>
                  </div>
                )}

                <div className="absolute -bottom-4 left-1/2 -translate-x-1/2 flex gap-2 w-max">
                  <label className="bg-blue-600 text-white px-3 py-1.5 rounded-full cursor-pointer shadow-lg hover:bg-blue-700 flex items-center gap-1">
                    <span className="text-[9px] font-black uppercase">
                      📁 Gallery
                    </span>

                    <input
                      type="file"
                      className="hidden"
                      onChange={handleChange}
                      accept="image/*"
                    />
                  </label>

                  <label className="bg-green-600 text-white px-3 py-1.5 rounded-full cursor-pointer shadow-lg hover:bg-green-700 flex items-center gap-1">
                    <span className="text-[9px] font-black uppercase">
                      📷 Camera
                    </span>

                    <input
                      type="file"
                      className="hidden"
                      onChange={handleChange}
                      accept="image/*"
                      capture="environment"
                    />
                  </label>
                </div>
              </div>

              <p className="mt-6 text-[10px] font-bold text-blue-400">
                TAP TO CHOOSE & CROP PHOTO
              </p>
            </div>

            {/* STUDENT INFORMATION */}
            <section className="grid md:grid-cols-2 gap-4">

              <div className="md:col-span-2 font-black text-blue-600 border-l-4 border-blue-600 pl-2 uppercase text-[11px] bg-blue-50 py-1">
                {t.studentInfo}
              </div>

              <div className="md:col-span-2 grid grid-cols-3 gap-3 mb-2">

                <div className="bg-blue-50 p-3 rounded-2xl border-2 border-blue-100 flex flex-col items-center">
                  <span className="text-[9px] font-black text-blue-400 uppercase">
                    Reg No
                  </span>

                  <input
                    name="regNo"
                    value={form.regNo}
                    onChange={handleChange}
                    className="bg-transparent font-black text-blue-800 text-lg text-center outline-none w-full"
                  />
                </div>

                <div className="bg-orange-50 p-3 rounded-2xl border-2 border-orange-100 flex flex-col items-center">
                  <span className="text-[9px] font-black text-orange-400 uppercase">
                    Session
                  </span>

                  <select
                    name="session"
                    value={form.session}
                    onChange={handleChange}
                    className="bg-transparent font-black text-orange-800 outline-none text-sm cursor-pointer"
                    required
                  >
                    <option value="">Select Session</option>

                    {sessionList.map((s) => (
                      <option key={s.id} value={s.name || s.id}>
                        {s.name || s.id}
                        {s.isActive ? " (Active)" : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="bg-green-50 p-3 rounded-2xl border-2 border-green-100 flex flex-col items-center">
                  <span className="text-[9px] font-black text-green-400 uppercase">
                    Roll No
                  </span>

                  <input
                    name="rollNumber"
                    value={form.rollNumber}
                    onChange={handleChange}
                    className="bg-transparent font-black text-green-800 text-lg text-center outline-none w-full"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase">
                  {t.admDate}
                </label>

                <input
                  type="date"
                  name="admissionDate"
                  value={form.admissionDate}
                  onChange={handleChange}
                  className="border-2 p-2.5 rounded-xl outline-none"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase">
                  {t.name}
                </label>

                <input
                  name="name"
                  value={form.name}
                  onChange={handleChange}
                  placeholder="Full Name"
                  className="border-2 p-2.5 rounded-xl font-bold outline-none"
                  required
                />
              </div>

              {/* CLASS */}
              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase">
                  Class
                </label>

                <select
                  value={selectedBaseClass}
                  onChange={(e) => {
                    const nextBaseClass = e.target.value;
                    setSelectedBaseClass(nextBaseClass);
                    setSelectedSection("");

                    const group = classOptions.find(
                      (item) => item.baseClass === nextBaseClass
                    );
                    const plainClass = group?.sections.find(
                      (item) => !item.section
                    );
                    const nextClassName = plainClass?.className || "";

                    setForm((prev) => ({
                      ...prev,
                      className: nextClassName,
                      rollNumber: editData ? prev.rollNumber : "Wait...",
                    }));
                    setSubjects(subjectMapping[nextClassName] || []);
                  }}
                  className="border-2 p-2.5 rounded-xl font-black text-blue-800 outline-none"
                  required
                >
                  <option value="">-- Choose Class --</option>
                  {availableClasses.map((cls) => (
                    <option key={cls} value={cls}>
                      {cls}
                    </option>
                  ))}
                </select>
              </div>

              {/* SECTION */}
              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase">
                  Section
                </label>

                <select
                  value={selectedSection}
                  onChange={(e) => {
                    const nextSection = e.target.value;
                    setSelectedSection(nextSection);

                    const group = classOptions.find(
                      (item) => item.baseClass === selectedBaseClass
                    );
                    const selectedRecord = group?.sections.find(
                      (item) => item.section === nextSection
                    );
                    const nextClassName = selectedRecord?.className || "";

                    setForm((prev) => ({
                      ...prev,
                      className: nextClassName,
                      rollNumber: editData ? prev.rollNumber : "Wait...",
                    }));
                    setSubjects(subjectMapping[nextClassName] || []);
                  }}
                  className="border-2 p-2.5 rounded-xl font-black text-blue-800 outline-none"
                  disabled={!selectedBaseClass}
                  required={Boolean(
                    classOptions.find((item) => item.baseClass === selectedBaseClass)
                      ?.sections.some((item) => item.section)
                  )}
                >
                  <option value="">-- Choose Section --</option>
                  {classOptions
                    .find((item) => item.baseClass === selectedBaseClass)
                    ?.sections.filter((item) => item.section)
                    .map((item) => (
                      <option key={item.className} value={item.section}>
                        Section {item.section}
                      </option>
                    ))}
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase">
                  Gender
                </label>

                <select
                  name="gender"
                  value={form.gender}
                  onChange={handleChange}
                  className="border-2 p-2.5 rounded-xl outline-none"
                >
                  <option value="">Gender</option>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase">
                  Religion (धर्म)
                </label>
                <select
                  name="religion"
                  value={form.religion || ""}
                  onChange={handleChange}
                  className="border-2 p-2.5 rounded-xl outline-none"
                >
                  <option value="">Select Religion</option>
                  <option value="Hindu">Hindu (हिन्दू)</option>
                  <option value="Muslim">Muslim (मुस्लिम)</option>
                  <option value="Christian">Christian (ईसाई)</option>
                  <option value="Sikh">Sikh (सिख)</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase">
                  {t.aadhaar}
                </label>

                <input
                  name="aadhaar"
                  value={form.aadhaar}
                  onChange={handleChange}
                  placeholder="12 Digit Number"
                  className="border-2 p-2.5 rounded-xl outline-none font-bold"
                  maxLength="12"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase">
                  PAN Number (Optional)
                </label>
                <input
                  name="panNumber"
                  value={form.panNumber || ""}
                  onChange={(e) => setForm((prev) => ({ ...prev, panNumber: e.target.value.toUpperCase() }))}
                  placeholder="ABCDE1234F"
                  maxLength={10}
                  autoCapitalize="characters"
                  className="border-2 p-2.5 rounded-xl outline-none font-bold uppercase"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase">
                  Category
                </label>

                <select
                  name="category"
                  value={form.category}
                  onChange={handleChange}
                  className="border-2 p-2.5 rounded-xl font-bold outline-none"
                >
                  <option value="">Category</option>

                  {categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              {/* DOCUMENTS */}
              <div className="md:col-span-2 space-y-2">
                <label className="text-[10px] font-bold text-gray-400 uppercase">
                  {t.docsTitle}
                </label>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  {[
                    { key: "docAadhaar", label: "Aadhaar" },
                    { key: "docMarksheet", label: "Marksheet" },
                    { key: "docTC", label: "T.C." },
                    { key: "docPhoto", label: "Photos" },
                  ].map((docItem) => (
                    <label
                      key={docItem.key}
                      className="flex items-center gap-2 bg-gray-50 p-2.5 rounded-xl border cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        name={docItem.key}
                        checked={form[docItem.key]}
                        onChange={handleChange}
                        className="w-4 h-4 accent-blue-600"
                      />

                      <span className="text-[10px] font-bold text-gray-600">
                        {docItem.label}
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              {/* TRANSPORT */}
              <div className="md:col-span-2 grid grid-cols-2 gap-4 bg-purple-50 p-4 rounded-3xl border border-purple-100">
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold text-purple-400 uppercase">
                    {t.transportLabel}
                  </label>

                  <select
                    value={form.transportId}
                    onChange={(e) => {
                      const item = transportList.find(
                        (b) => b.id === e.target.value
                      );

                      setForm((p) => ({
                        ...p,
                        transportId: e.target.value,
                        transportFees: item ? item.charges || 0 : 0,
                      }));
                    }}
                    className="border-2 p-2.5 rounded-xl font-bold"
                  >
                    <option value="">No Transport Service</option>

                    {transportList.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.location}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1 text-center">
                  <label className="text-[10px] font-bold text-purple-400 uppercase">
                    Transport Fee
                  </label>

                  <div className="bg-white text-purple-700 font-black p-2.5 rounded-xl border-2 border-purple-200 text-lg">
                    ₹ {form.transportFees}
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase">
                  Date of Birth
                </label>

                <input
                  type="date"
                  name="dob"
                  value={form.dob}
                  onChange={handleChange}
                  className="border-2 p-2.5 rounded-xl outline-none"
                />
              </div>
            </section>

            {/* PARENT INFORMATION */}
            <section className="space-y-4">

              <div className="font-black text-green-600 border-l-4 border-green-600 pl-2 uppercase text-[11px] bg-green-50 py-1">
                {t.parentInfo}
              </div>

              <div className="relative">

                <div
                  onClick={() => setFatherOpen(!fatherOpen)}
                  className="border-2 border-green-100 p-4 rounded-2xl cursor-pointer bg-green-50/20 flex justify-between items-center text-xs font-black text-green-700"
                >
                  <span>
                    {form.parentId
                      ? `✅ LINKED: ${form.fatherName}`
                      : "🔍 SEARCH PARENT DATABASE"}
                  </span>

                  <span>▼</span>
                </div>

                {fatherOpen && (
                  <div className="absolute z-30 bg-white border-2 w-full mt-2 rounded-3xl shadow-2xl max-h-60 overflow-auto">

                    <input
                      autoFocus
                      value={fatherSearch}
                      onChange={(e) => setFatherSearch(e.target.value)}
                      placeholder="Type name or mobile..."
                      className="p-4 w-full border-b outline-none font-bold sticky top-0 bg-white"
                    />

                    <div
                      onClick={() => {
                        setForm((p) => ({
                          ...p,
                          parentId: "",
                          fatherName: "",
                          motherName: "",
                          fatherAadhaar: "",
                          motherAadhaar: "",
                          phone: "",
                          address: "",
                        }));

                        setFatherSearch("");
                        setFatherOpen(false);
                      }}
                      className="p-4 bg-blue-50 text-blue-700 font-black text-center cursor-pointer border-b"
                    >
                      + ADD NEW PARENT / FRESH ENTRY
                    </div>

                    {parents
                      .filter(
                        (p) =>
                          p.fatherName
                            ?.toLowerCase()
                            .includes(fatherSearch.toLowerCase()) ||
                          normalizePhone(p.phone).includes(
                            normalizePhone(fatherSearch)
                          )
                      )
                      .map((p) => (
                        <div
                          key={p.id}
                          onClick={() => {
                            setForm((prev) => ({
                              ...prev,
                              fatherName: p.fatherName || "",
                              motherName: p.motherName || "",
                              phone: p.phone || "",
                              parentId: p.id,
                              address: p.address || prev.address,
                            }));

                            setFatherOpen(false);
                          }}
                          className="p-4 hover:bg-green-50 cursor-pointer border-b text-sm flex justify-between items-center"
                        >
                          <span className="font-bold">
                            {p.fatherName}
                          </span>

                          <span className="text-green-600 font-black bg-green-100 px-3 py-1 rounded-lg text-xs">
                            {p.phone}
                          </span>
                        </div>
                      ))}
                  </div>
                )}
              </div>

              <div className="grid md:grid-cols-2 gap-4">

                <input
                  name="fatherName"
                  value={form.fatherName}
                  onChange={handleChange}
                  placeholder="Father's Name"
                  className="border-2 p-2.5 rounded-xl outline-none font-bold"
                  required
                />

                <input
                  name="phone"
                  value={form.phone}
                  onChange={handleChange}
                  placeholder="Mobile No."
                  className="border-2 p-2.5 rounded-xl font-black text-blue-700 outline-none"
                  required
                  maxLength="10"
                />

                <input
                  name="motherName"
                  value={form.motherName}
                  onChange={handleChange}
                  placeholder="Mother's Name"
                  className="border-2 p-2.5 rounded-xl outline-none font-bold"
                  required
                />

                <input
                  name="fatherAadhaar"
                  value={form.fatherAadhaar || ""}
                  onChange={handleChange}
                  placeholder="Father Aadhaar (Optional)"
                  inputMode="numeric"
                  maxLength={12}
                  className="border-2 p-2.5 rounded-xl outline-none"
                />

                <input
                  name="motherAadhaar"
                  value={form.motherAadhaar || ""}
                  onChange={handleChange}
                  placeholder="Mother Aadhaar (Optional)"
                  inputMode="numeric"
                  maxLength={12}
                  className="border-2 p-2.5 rounded-xl outline-none"
                />
              </div>

              {form.parentId && (
                <p className="text-xs text-green-600 font-bold">
                  ✓ Existing parent found. Parent details linked successfully.
                </p>
              )}

              <textarea
                name="address"
                value={form.address}
                onChange={handleChange}
                placeholder="Address"
                className="w-full border-2 p-2.5 rounded-xl h-20 outline-none resize-none font-medium"
                required
              />
            </section>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-4 bg-blue-700 text-white rounded-2xl font-black shadow-xl uppercase tracking-widest hover:bg-blue-800 transition-all disabled:opacity-50"
            >
              {loading
                ? "PROCESSING..."
                : editData
                ? t.updateBtn
                : t.saveBtn}
            </button>

          </form>
        </div>
      ) : (
        <AdmissionDetails
          studentId={savedStudentId}
          subjects={subjects}
          onClose={() => {
            setShowPrint(false);
            close();
          }}
        />
      )}
    </div>
  );
}
