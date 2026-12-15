
import React, { useEffect, useState } from "react";
import {
  addDoc,
  updateDoc,
  doc,
  collection,
  getDocs,
} from "firebase/firestore";

import { db, storage } from "../firebase";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import toast from "react-hot-toast";

// ==========================================
// SESSION
// ==========================================
const calculateSession = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;

  return month >= 4
    ? `${year}-${String(year + 1).slice(-2)}`
    : `${year - 1}-${String(year).slice(-2)}`;
};

const monthsOrder = [
  "April", "May", "June", "July", "August", "September",
  "October", "November", "December", "January", "February", "March"
];

// ==========================================
// STATIC SUBJECTS
// ==========================================
const DEFAULT_SUBJECTS = [
  "Hindi",
  "English",
  "Mathematics",
  "Science",
  "Social Science",
  "URDU/SANSKRIT",
  "DRAWING",
  "G.K.",
  "Computer",
  "RHYMES",
];

// ==========================================
// CLASS FORMAT
// ==========================================
const formatClass = (data, id) => {
  const baseName = data.baseName || "";
  const section = data.section || "";

  const name =
    data.name ||
    data.className ||
    (baseName
      ? `${baseName}${section ? `-${section}` : ""}`
      : "");

  if (!name) return null;

  return {
    id,
    name,
    baseName: baseName || name,
    section,
  };
};

// ==========================================
// COMPONENT
// ==========================================
export function AddTeacherPopup({ close, editData }) {

  const [form, setForm] = useState({
    name: "",
    role: "Teacher",
    otherRole: "",
    subject: "",
    phone: "",
    password: "",
    salary: "",
    address: "",
    session: calculateSession(),
    joiningDate: new Date().toISOString().split("T")[0],
    photo: null,
    photoURL: "",
    isClassTeacher: false,
    classTeacherOf: "",
  });

  const [subjects, setSubjects] = useState(DEFAULT_SUBJECTS);
  const [newSubject, setNewSubject] = useState("");
  const [showAddSubject, setShowAddSubject] = useState(false);

  const [classList, setClassList] = useState([]);
  const [classLoading, setClassLoading] = useState(true);

  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);

  // ==========================================
  // EDIT DATA
  // ==========================================
  useEffect(() => {
    if (!editData) return;

    setForm((prev) => ({
      ...prev,
      ...editData,
      role: editData.role || "Teacher",
      subject: editData.subject || "",
      password: editData.password || "",
      salary: editData.salary ?? "",
      joiningDate:
        editData.joiningDate ||
        new Date().toISOString().split("T")[0],
      session: editData.session || calculateSession(),
      isClassTeacher: editData.isClassTeacher || false,
      classTeacherOf: editData.classTeacherOf || "",
      photo: null,
    }));

    if (
      editData.subject &&
      !DEFAULT_SUBJECTS.includes(editData.subject)
    ) {
      setSubjects((prev) =>
        prev.includes(editData.subject)
          ? prev
          : [...prev, editData.subject]
      );
    }
  }, [editData]);

  // ==========================================
  // LOAD CLASSES FROM FIRESTORE
  // ==========================================
  useEffect(() => {
    let mounted = true;

    const fetchClasses = async () => {
      setClassLoading(true);

      try {
        const snapshot = await getDocs(
          collection(db, "classes")
        );

        const loadedClasses = snapshot.docs
          .map((item) => formatClass(item.data(), item.id))
          .filter(Boolean);

        const uniqueClasses = [
          ...new Map(
            loadedClasses.map((item) => [item.name, item])
          ).values(),
        ];

        uniqueClasses.sort((a, b) =>
          a.name.localeCompare(b.name, undefined, {
            numeric: true,
          })
        );

        if (mounted) {
          setClassList(uniqueClasses);
        }

        console.log("Classes loaded:", uniqueClasses);

      } catch (error) {
        console.error("Classes loading error:", error);
        toast.error("Classes load nahi ho payi!");
      } finally {
        if (mounted) {
          setClassLoading(false);
        }
      }
    };

    fetchClasses();

    return () => {
      mounted = false;
    };
  }, []);

  // ==========================================
  // POPUP ANIMATION
  // ==========================================
  useEffect(() => {
    const timer = setTimeout(() => setShow(true), 10);
    return () => clearTimeout(timer);
  }, []);

  // ==========================================
  // HANDLERS
  // ==========================================
  const handleChange = (e) => {
    const { name, value } = e.target;

    setForm((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleCheckbox = (e) => {
    setForm((prev) => ({
      ...prev,
      isClassTeacher: e.target.checked,
      classTeacherOf: e.target.checked
        ? prev.classTeacherOf
        : "",
    }));
  };

  const handlePhoto = (e) => {
    const file = e.target.files?.[0] || null;

    setForm((prev) => ({
      ...prev,
      photo: file,
    }));
  };

  const handleClose = () => {
    setShow(false);
    setTimeout(() => close(), 200);
  };

  // ==========================================
  // ADD NEW SUBJECT
  // ==========================================
  const handleAddSubject = () => {
    const subject = newSubject.trim();

    if (!subject) {
      toast.error("Subject name enter karo!");
      return;
    }

    const existing = subjects.find(
      (item) => item.toLowerCase() === subject.toLowerCase()
    );

    if (existing) {
      setForm((prev) => ({
        ...prev,
        subject: existing,
      }));

      setNewSubject("");
      setShowAddSubject(false);
      toast.error("Subject already exists!");
      return;
    }

    setSubjects((prev) => [...prev, subject]);

    setForm((prev) => ({
      ...prev,
      subject,
    }));

    setNewSubject("");
    setShowAddSubject(false);

    toast.success("New subject added!");
  };

  // ==========================================
  // SALARY DETAILS
  // ==========================================
  const buildSalaryDetails = (salary) => {
    const obj = {};

    monthsOrder.forEach((month) => {
      obj[month] = {
        total: Number(salary),
        paid: 0,
        paidAt: null,
      };
    });

    return obj;
  };

  // ==========================================
  // SAVE TEACHER
  // ==========================================
  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!form.name.trim()) {
      toast.error("Teacher name required hai!");
      return;
    }

    if (!/^\d{10}$/.test(form.phone)) {
      toast.error("Phone number 10 digits ka hona chahiye!");
      return;
    }

    if (!editData && form.password.length < 6) {
      toast.error("Password minimum 6 characters hona chahiye!");
      return;
    }

    if (
      editData &&
      form.password &&
      form.password.length < 6
    ) {
      toast.error("Password minimum 6 characters hona chahiye!");
      return;
    }

    if (form.role === "Teacher" && !form.subject) {
      toast.error("Please select subject!");
      return;
    }

    if (
      form.role === "Teacher" &&
      form.isClassTeacher &&
      !form.classTeacherOf
    ) {
      toast.error("Please select assigned class!");
      return;
    }

    if (form.role === "Other" && !form.otherRole.trim()) {
      toast.error("Please enter staff role!");
      return;
    }

    setLoading(true);

    try {
      let photoURL = form.photoURL || "";

      if (form.photo) {
        const imageRef = ref(
          storage,
          `teachers/${Date.now()}_${form.photo.name}`
        );

        await uploadBytes(imageRef, form.photo);
        photoURL = await getDownloadURL(imageRef);
      }

      const finalRole =
        form.role === "Other"
          ? form.otherRole.trim()
          : form.role;

      const teacherData = {
        name: form.name.trim(),
        role: finalRole,

        subject:
          form.role === "Teacher"
            ? form.subject
            : "N/A",

        phone: form.phone,

        ...(form.password
          ? { password: form.password }
          : {}),

        salary: Number(form.salary) || 0,
        address: form.address,
        session: form.session,
        joiningDate: form.joiningDate,
        photoURL,

        isClassTeacher:
          form.role === "Teacher"
            ? form.isClassTeacher
            : false,

        classTeacherOf:
          form.role === "Teacher" && form.isClassTeacher
            ? form.classTeacherOf
            : null,
      };

      if (editData?.id) {
        await updateDoc(
          doc(db, "teachers", editData.id),
          teacherData
        );

        toast.success("Staff data updated!");
      } else {
        await addDoc(collection(db, "teachers"), {
          ...teacherData,
          salaryDetails: buildSalaryDetails(form.salary),
          attendance: {},
          createdAt: new Date(),
        });

        toast.success("Staff added successfully!");
      }

      handleClose();

    } catch (error) {
      console.error("Teacher save error:", error);
      toast.error(error?.message || "Data save nahi ho paya!");
    } finally {
      setLoading(false);
    }
  };

  // ==========================================
  // UI
  // ==========================================
  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md flex justify-center items-center z-50 p-4">
      <div
        className={`bg-white rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden transition-all duration-300 ${
          show ? "scale-100 opacity-100" : "scale-95 opacity-0"
        }`}
      >

        {/* HEADER */}
        <div className="bg-indigo-600 p-5 flex justify-between items-center text-white">
          <div>
            <h2 className="text-xl font-bold italic">
              {editData ? "Edit Staff Info" : "Register Staff"}
            </h2>

            <p className="text-xs opacity-80">
              Academic Session: {form.session}
            </p>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="hover:rotate-90 transition-transform text-2xl"
          >
            &times;
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="p-6 space-y-5 max-h-[75vh] overflow-y-auto"
        >

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">

            {/* NAME */}
            <div>
              <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                Full Name
              </label>

              <input
                name="name"
                value={form.name}
                onChange={handleChange}
                required
                placeholder="Ex: Rajesh Kumar"
                className="w-full border-b-2 border-gray-100 focus:border-indigo-500 outline-none py-2 transition-colors"
              />
            </div>

            {/* ROLE */}
            <div>
              <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                Staff Type (Role)
              </label>

              <select
                name="role"
                value={form.role}
                onChange={handleChange}
                required
                className="w-full border-b-2 border-gray-100 focus:border-indigo-500 outline-none py-2 bg-white"
              >
                <option value="Teacher">Teacher</option>
                <option value="Peon">Peon</option>
                <option value="Driver">Driver</option>
                <option value="Guard">Security Guard</option>
                <option value="Other">Other</option>
              </select>
            </div>

            {/* OTHER ROLE */}
            {form.role === "Other" && (
              <div className="md:col-span-2">
                <label className="text-xs font-bold text-orange-500 uppercase tracking-wider">
                  Specify Your Role
                </label>

                <input
                  name="otherRole"
                  value={form.otherRole}
                  onChange={handleChange}
                  required
                  placeholder="Ex: Sweeper, Accountant, etc."
                  className="w-full border-b-2 border-orange-200 focus:border-orange-500 outline-none py-2"
                />
              </div>
            )}

            {/* SUBJECT */}
            {form.role === "Teacher" && (
              <div className="md:col-span-2">
                <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                  Subject
                </label>

                <select
                  name="subject"
                  value={form.subject}
                  onChange={(e) => {
                    if (e.target.value === "__ADD_NEW__") {
                      setShowAddSubject(true);
                      return;
                    }

                    setForm((prev) => ({
                      ...prev,
                      subject: e.target.value,
                    }));

                    setShowAddSubject(false);
                  }}
                  required
                  className="w-full border-b-2 border-gray-100 focus:border-indigo-500 outline-none py-2 bg-white"
                >
                  <option value="">Select Subject</option>

                  {subjects.map((subject) => (
                    <option key={subject} value={subject}>
                      {subject}
                    </option>
                  ))}

                  <option value="__ADD_NEW__">
                    + Add New Subject
                  </option>
                </select>

                {showAddSubject && (
                  <div className="flex gap-2 mt-3">
                    <input
                      type="text"
                      value={newSubject}
                      onChange={(e) => setNewSubject(e.target.value)}
                      placeholder="Enter new subject name"
                      className="flex-1 border border-gray-200 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-300"
                    />

                    <button
                      type="button"
                      onClick={handleAddSubject}
                      className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg font-semibold"
                    >
                      Add
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* PHONE */}
            <div className="bg-indigo-50/50 p-3 rounded-lg border border-indigo-100">
              <label className="text-xs font-bold text-indigo-600 uppercase tracking-wider">
                Mobile Number (Login ID)
              </label>

              <div className="flex items-center gap-2">
                <span className="text-gray-500 font-medium">+91</span>

                <input
                  name="phone"
                  value={form.phone}
                  onChange={handleChange}
                  required
                  maxLength={10}
                  inputMode="numeric"
                  placeholder="98XXXXXXXX"
                  className="w-full bg-transparent outline-none py-1 text-lg font-bold text-indigo-900"
                />
              </div>
            </div>

            {/* PASSWORD */}
            <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                Login Password
              </label>

              <input
                name="password"
                type="text"
                value={form.password}
                onChange={handleChange}
                required={!editData}
                placeholder="Min 6 characters"
                className="w-full bg-transparent outline-none py-1 text-lg font-bold text-slate-900"
              />
            </div>

            {/* JOINING DATE */}
            <div>
              <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                Joining Date
              </label>

              <input
                name="joiningDate"
                type="date"
                value={form.joiningDate}
                onChange={handleChange}
                required
                className="w-full border-b-2 border-gray-100 focus:border-indigo-500 outline-none py-2 transition-colors"
              />
            </div>

            {/* SALARY */}
            <div>
              <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                Monthly Salary (₹)
              </label>

              <input
                name="salary"
                type="number"
                value={form.salary}
                onChange={handleChange}
                required
                placeholder="50000"
                className="w-full border-b-2 border-gray-100 focus:border-indigo-500 outline-none py-2 transition-colors"
              />
            </div>

          </div>

          {/* CLASS TEACHER */}
          {form.role === "Teacher" && (
            <div className="bg-gray-50 p-4 rounded-xl space-y-3 border border-gray-100">

              <div className="flex items-center gap-3">
                <input
                  type="checkbox"
                  id="isCT"
                  className="w-5 h-5 accent-indigo-600"
                  checked={form.isClassTeacher}
                  onChange={handleCheckbox}
                />

                <label
                  htmlFor="isCT"
                  className="font-bold text-gray-700 cursor-pointer"
                >
                  Is this a Class Teacher?
                </label>
              </div>

              {form.isClassTeacher && (
                <div>
                  <label className="text-xs font-bold text-gray-500 uppercase">
                    Assigned Class
                  </label>

                  <select
                    name="classTeacherOf"
                    value={form.classTeacherOf}
                    onChange={handleChange}
                    required
                    disabled={classLoading}
                    className="w-full bg-white border border-gray-200 px-3 py-2 rounded-lg outline-none focus:ring-2 ring-indigo-300 disabled:bg-gray-100"
                  >
                    <option value="">
                      {classLoading
                        ? "Loading classes..."
                        : classList.length
                        ? "Select assigned class"
                        : "No classes found"}
                    </option>

                    {classList.map((item) => (
                      <option key={item.id} value={item.name}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

            </div>
          )}

          {/* ADDRESS */}
          <div>
            <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">
              Address
            </label>

            <textarea
              name="address"
              value={form.address}
              onChange={handleChange}
              rows="2"
              className="w-full border border-gray-200 rounded-xl p-3 mt-1 focus:ring-2 ring-indigo-200 outline-none text-sm"
            />
          </div>

          {/* PHOTO */}
          <div className="flex items-center gap-4 bg-slate-50 p-3 rounded-xl">
            <div className="flex-1">
              <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                Profile Photo
              </label>

              <input
                type="file"
                accept="image/*"
                onChange={handlePhoto}
                className="w-full text-xs mt-1"
              />
            </div>

            {(form.photoURL || form.photo) && (
              <img
                src={
                  form.photo
                    ? URL.createObjectURL(form.photo)
                    : form.photoURL
                }
                className="w-14 h-14 rounded-lg object-cover border-2 border-white shadow-sm"
                alt="preview"
              />
            )}
          </div>

          {/* SUBMIT */}
          <button
            disabled={loading}
            className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-bold py-4 rounded-2xl shadow-lg transition-all flex justify-center items-center gap-2"
          >
            {loading
              ? "Saving Details..."
              : editData
              ? "Update Staff Profile"
              : "Confirm & Register"}
          </button>

        </form>
      </div>
    </div>
  );
}
