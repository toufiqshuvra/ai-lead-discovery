"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/browser";

export function AuthSession() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    const supabase = createClient();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT" && pathname !== "/login") {
        router.replace("/login");
      }
    });
    return () => subscription.unsubscribe();
  }, [pathname, router]);

  return null;
}
