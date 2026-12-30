import { redirect } from "next/navigation";
import { signIn } from "./actions";
import { createClient, getSessionUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const supabase = await createClient();
  const user = await getSessionUser(supabase);
  if (user) redirect("/");
  const { error } = await searchParams;

  return (
    <main className="flex min-h-screen items-center justify-center px-5 py-12">
      <section className="grid w-full max-w-5xl overflow-hidden rounded-[28px] border border-[var(--line)] bg-white shadow-sm md:grid-cols-[1.05fr_.95fr]">
        <div className="hidden min-h-[580px] flex-col justify-between bg-[#103d43] p-12 text-white md:flex">
          <div className="flex items-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/single_desk.svg" alt="Signal Desk" className="login-logo login-logo-on-dark h-12 w-auto max-w-[198px]" />
          </div>
          <div>
            <p className="mb-4 text-xs font-bold uppercase tracking-[.2em] text-[#a6d9cd]">Research with a human in the loop</p>
            <h1 className="max-w-md text-4xl font-semibold leading-tight">Find the right opportunity. Make the next move count.</h1>
            <p className="mt-5 max-w-sm text-sm leading-6 text-[#c5d9d9]">A focused workspace for human-reviewed lead research.</p>
          </div>
          <p className="text-xs text-[#b3c9c8]">Private workspace access is granted by an administrator.</p>
        </div>
        <div className="flex flex-col justify-center p-8 sm:p-12">
          <div className="mb-10 md:hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/single_desk.svg" alt="Signal Desk" className="login-logo h-11 w-auto max-w-[198px]" />
          </div>
          <p className="text-xs font-bold uppercase tracking-[.18em] text-[#087f78]">Welcome back</p>
          <h2 className="mt-2 text-3xl font-semibold">Sign in to your workspace</h2>
          <p className="mt-3 text-sm leading-6 text-[var(--muted)]">Use the account an administrator has added to a workspace.</p>
          {error && <p role="alert" className="mt-5 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{error === "missing" ? "Enter your email and password." : error}</p>}
          <form action={signIn} className="mt-7 space-y-5">
            <label className="block text-sm font-medium">Email
              <input required name="email" type="email" autoComplete="email" className="mt-2 w-full rounded-xl border-slate-200 px-4 py-3 focus:border-[#087f78] focus:ring-[#087f78]" />
            </label>
            <label className="block text-sm font-medium">Password
              <input required name="password" type="password" autoComplete="current-password" className="mt-2 w-full rounded-xl border-slate-200 px-4 py-3 focus:border-[#087f78] focus:ring-[#087f78]" />
            </label>
            <button className="w-full rounded-xl bg-[#087f78] px-4 py-3 font-semibold text-white transition hover:bg-[#05635e]">Sign in</button>
          </form>
          <p className="mt-7 text-xs leading-5 text-[var(--muted)]">New users must be invited and assigned a workspace role by an administrator. Self-service sign-up is disabled.</p>
        </div>
      </section>
    </main>
  );
}
