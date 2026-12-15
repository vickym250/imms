import React, { useEffect, useMemo, useState } from "react";
import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc
} from "firebase/firestore";
import { getApp, initializeApp } from "firebase/app";
import { createUserWithEmailAndPassword, getAuth, signOut } from "firebase/auth";

import { UserPlus, Users, Search, ShieldCheck, GraduationCap, Calculator, Headphones, Eye, EyeOff, Loader2, Pencil, Check, X, UserCheck, UserX, Mail, Phone, LockKeyhole, UserRound, RefreshCw } from "lucide-react";
import { db } from "../firebase";
import toast from "react-hot-toast";

const ROLES = [
  { value: "admin", label: "Admin", icon: ShieldCheck },
  { value: "teacher", label: "Teacher", icon: GraduationCap },
  { value: "accountant", label: "Accountant", icon: Calculator },
  { value: "receptionist", label: "Receptionist", icon: Headphones },
];

// A secondary Firebase app prevents creating a staff account from signing out the current admin.
const getSecondaryAuth = () => {
  const defaultApp = getApp();
  const appName = "create-staff-user";
  let secondaryApp;
  try { secondaryApp = getApp(appName); }
  catch { secondaryApp = initializeApp(defaultApp.options, appName); }
  return getAuth(secondaryApp);
};

export default function CreateUser() {
  const [users, setUsers] = useState([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [form, setForm] = useState({ name: "", email: "", phone: "", password: "", role: "teacher" });

  useEffect(() => {
    const q = query(collection(db, "users"), orderBy("createdAt", "desc"));
    const unsubscribe = onSnapshot(q, (snap) => {
      setUsers(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      setLoadingUsers(false);
    }, (error) => {
      console.error("Users listener:", error);
      toast.error("Users load nahi hue. Firestore rules check karein.");
      setLoadingUsers(false);
    });
    return unsubscribe;
  }, []);

  const filteredUsers = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return users;
    return users.filter((u) => [u.name, u.email, u.phone, u.role].some((v) => String(v || "").toLowerCase().includes(term)));
  }, [users, search]);

  const resetForm = () => {
    setForm({ name: "", email: "", phone: "", password: "", role: "teacher" });
    setEditingUser(null);
    setShowPassword(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const name = form.name.trim();
    const email = form.email.trim().toLowerCase();
    const phone = form.phone.trim();

    if (!name || !email || !form.role) return toast.error("Name, email aur role zaroor bharein.");
    if (!editingUser && form.password.length < 6) return toast.error("Password kam se kam 6 characters ka hona chahiye.");

    setSaving(true);
    let secondaryAuth;
    try {
      if (editingUser) {
        await updateDoc(doc(db, "users", editingUser.id), {
          name, email, phone, role: form.role, updatedAt: serverTimestamp()
        });
        toast.success("User details update ho gayi!");
        resetForm();
        return;
      }

      secondaryAuth = getSecondaryAuth();
      const credential = await createUserWithEmailAndPassword(secondaryAuth, email, form.password);
      await setDoc(doc(db, "users", credential.user.uid), {
        uid: credential.user.uid,
        name, email, phone, role: form.role,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      await signOut(secondaryAuth);
      toast.success("User account successfully create ho gaya!");
      resetForm();
    } catch (error) {
      console.error("Create/update user:", error);
      const messages = {
        "auth/email-already-in-use": "Ye email pehle se registered hai.",
        "auth/invalid-email": "Email address sahi nahi hai.",
        "auth/weak-password": "Password kamzor hai. Kam se kam 6 characters rakhein.",
        "auth/network-request-failed": "Internet connection check karein.",
        "permission-denied": "Firestore permission denied. Security rules check karein."
      };
      toast.error(messages[error.code] || error.message || "User save nahi hua.");
      if (secondaryAuth?.currentUser) {
        try { await signOut(secondaryAuth); } catch (err) { console.error(err); }
      }
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (user) => {
    setEditingUser(user);
    setForm({ name: user.name || "", email: user.email || "", phone: user.phone || "", password: "", role: user.role || "teacher" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const toggleStatus = async (user) => {
    try {
      await updateDoc(doc(db, "users", user.id), { active: user.active === false, updatedAt: serverTimestamp() });
      toast.success(user.active === false ? "User activate ho gaya." : "User deactivate ho gaya.");
    } catch (error) {
      console.error(error);
      toast.error("Status update nahi hua.");
    }
  };

  const activeCount = users.filter((u) => u.active !== false).length;

  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-7">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-indigo-600">Staff Management</p>
            <h1 className="mt-1 text-2xl font-black text-slate-900 md:text-3xl">Create User</h1>
            <p className="mt-1 text-sm text-slate-500">School ke Admin, Teacher aur staff ke login accounts banayein.</p>
          </div>
          <button type="button" onClick={resetForm} className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-700 shadow-sm hover:bg-slate-100">
            <RefreshCw size={17} /> New User
          </button>
        </header>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {[
            ["Total Users", users.length, Users, "text-indigo-600"],
            ["Active Users", activeCount, UserCheck, "text-emerald-600"],
            ["Inactive Users", users.length - activeCount, UserX, "text-rose-600"]
          ].map(([label, count, Icon, color]) => (
            <div key={label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between"><span className="text-sm font-semibold text-slate-500">{label}</span><Icon className={color} size={21} /></div>
              <p className={`mt-3 text-3xl font-black ${color}`}>{count}</p>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[400px_1fr]">
          <form onSubmit={handleSubmit} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:p-6">
            <div className="mb-5 flex items-center gap-3 border-b border-slate-100 pb-4">
              <div className="rounded-xl bg-indigo-50 p-3 text-indigo-600"><UserPlus size={22} /></div>
              <div><h2 className="font-black text-slate-900">{editingUser ? "Edit User" : "Create New User"}</h2><p className="text-xs text-slate-500">{editingUser ? "User ki details update karein" : "Naya login account banayein"}</p></div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-600">Full Name *</label>
                <div className="relative"><UserRound className="absolute left-3 top-3.5 text-slate-400" size={17} />
                  <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Enter full name" className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-10 pr-3 text-sm outline-none focus:border-indigo-500 focus:bg-white" />
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-600">Email / Login ID *</label>
                <div className="relative"><Mail className="absolute left-3 top-3.5 text-slate-400" size={17} />
                  <input required type="email" autoComplete="off" value={form.email} disabled={!!editingUser} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="staff@school.com" className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-10 pr-3 text-sm outline-none focus:border-indigo-500 focus:bg-white disabled:opacity-60" />
                </div>
                {editingUser && <p className="mt-1 text-[11px] text-slate-400">Email/Auth login ID yahan se change nahi hota.</p>}
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-600">Mobile Number</label>
                <div className="relative"><Phone className="absolute left-3 top-3.5 text-slate-400" size={17} />
                  <input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/[^0-9+]/g, "").slice(0, 15) })} placeholder="Mobile number" className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-10 pr-3 text-sm outline-none focus:border-indigo-500 focus:bg-white" />
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-600">Role *</label>
                <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm font-semibold outline-none focus:border-indigo-500">
                  {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
              </div>
              {!editingUser && <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-600">Password * (minimum 6 characters)</label>
                <div className="relative"><LockKeyhole className="absolute left-3 top-3.5 text-slate-400" size={17} />
                  <input required minLength={6} type={showPassword ? "text" : "password"} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="Create login password" className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-10 pr-11 text-sm outline-none focus:border-indigo-500 focus:bg-white" />
                  <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-3 text-slate-400">{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button>
                </div>
              </div>}
              <div className="flex gap-2 pt-2">
                <button disabled={saving} type="submit" className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3.5 text-sm font-black text-white shadow-lg shadow-indigo-100 hover:bg-indigo-700 disabled:opacity-60">
                  {saving ? <Loader2 className="animate-spin" size={18} /> : editingUser ? <Check size={18} /> : <UserPlus size={18} />}
                  {saving ? "Please wait..." : editingUser ? "Update User" : "Create User"}
                </button>
                {editingUser && <button type="button" onClick={resetForm} className="rounded-xl border border-slate-200 px-4 text-slate-600"><X size={18} /></button>}
              </div>
            </div>
          </form>

          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-col gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div><h2 className="font-black text-slate-900">All Users</h2><p className="text-xs text-slate-500">Created staff login accounts</p></div>
              <div className="relative w-full sm:max-w-xs"><Search className="absolute left-3 top-3 text-slate-400" size={17} />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, email, role..." className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-3 text-sm outline-none focus:border-indigo-500" />
              </div>
            </div>
            {loadingUsers ? <div className="flex items-center justify-center gap-2 p-12 text-sm font-semibold text-slate-500"><Loader2 className="animate-spin" /> Loading users...</div>
              : filteredUsers.length === 0 ? <div className="p-12 text-center"><Users className="mx-auto text-slate-300" size={38} /><p className="mt-3 font-bold text-slate-700">No users found</p><p className="mt-1 text-xs text-slate-400">Create your first staff user from the form.</p></div>
              : <div className="divide-y divide-slate-100">
                {filteredUsers.map((user) => {
                  const RoleIcon = ROLES.find((r) => r.value === user.role)?.icon || UserRound;
                  const active = user.active !== false;
                  return <div key={user.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><RoleIcon size={20} /></div>
                      <div className="min-w-0"><p className="truncate font-bold text-slate-900">{user.name || "Unnamed User"}</p><p className="truncate text-xs text-slate-500">{user.email || "No email"}{user.phone ? ` • ${user.phone}` : ""}</p><span className="mt-1 inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold uppercase text-slate-600">{user.role || "staff"}</span></div>
                    </div>
                    <div className="flex items-center gap-2 pl-14 sm:pl-0">
                      <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${active ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>{active ? "Active" : "Inactive"}</span>
                      <button type="button" title="Edit user" onClick={() => startEdit(user)} className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"><Pencil size={15} /></button>
                      <button type="button" title={active ? "Deactivate user" : "Activate user"} onClick={() => toggleStatus(user)} className={`rounded-lg border p-2 ${active ? "border-rose-100 text-rose-600 hover:bg-rose-50" : "border-emerald-100 text-emerald-600 hover:bg-emerald-50"}`}>{active ? <UserX size={15} /> : <UserCheck size={15} />}</button>
                    </div>
                  </div>;
                })}
              </div>}
          </section>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-5 text-amber-900">
          <strong>Important:</strong> Account Firebase Authentication mein create hota hai aur profile Firestore ke <code>users</code> collection mein save hoti hai. Inactive status ko enforce karne ke liye login page par user document ka <code>active</code> field check karein. Production mein Firestore Security Rules se sirf authorized school admin ko users create/update karne dein.
        </div>
      </div>
    </div>
  );
}
