"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";

const STORAGE_KEY = "signal-desk-theme";
type Theme = "light" | "dark" | "system";
let currentTheme: Theme = "system";
let initialized = false;
const listeners = new Set<() => void>();

function readStoredTheme(): Theme {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value === "light" || value === "dark" ? value : "system";
  } catch {
    return "system";
  }
}

function getThemeSnapshot(): Theme {
  if (!initialized) {
    currentTheme = readStoredTheme();
    initialized = true;
  }
  return currentTheme;
}

function subscribeTheme(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) {
      currentTheme = readStoredTheme();
      initialized = true;
      listeners.forEach((notify) => notify());
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function persistTheme(theme: Theme): boolean {
  currentTheme = theme;
  initialized = true;
  try {
    window.localStorage.setItem(STORAGE_KEY, theme);
    listeners.forEach((listener) => listener());
    return true;
  } catch {
    listeners.forEach((listener) => listener());
    return false;
  }
}

function applyTheme(theme: Theme) {
  const dark = theme === "dark"
    || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
}

export function ThemeControl() {
  const theme = useSyncExternalStore<Theme>(subscribeTheme, getThemeSnapshot, () => "system");
  const [storageUnavailable, setStorageUnavailable] = useState(false);

  useEffect(() => {
    applyTheme(theme);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const updateSystemTheme = () => {
      if (theme === "system") applyTheme("system");
    };
    media.addEventListener("change", updateSystemTheme);
    return () => media.removeEventListener("change", updateSystemTheme);
  }, [theme]);

  function chooseTheme(selected: Theme) {
    applyTheme(selected);
    setStorageUnavailable(!persistTheme(selected));
  }

  const options: { theme: Theme; label: string; Icon: typeof Sun }[] = [
    { theme: "light", label: "Light", Icon: Sun },
    { theme: "dark", label: "Dark", Icon: Moon },
    { theme: "system", label: "System", Icon: Monitor },
  ];

  return (
    <fieldset className="mt-3">
      <legend className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">Appearance</legend>
      <div className="grid grid-cols-3 gap-1">
        {options.map(({ theme: value, label, Icon }) => (
          <button
            key={value}
            type="button"
            aria-pressed={theme === value}
            onClick={() => chooseTheme(value)}
            className={`flex flex-col items-center gap-1 rounded-lg px-2 py-2 text-[10px] font-medium ${theme === value ? "bg-[#e7f5f1] text-[#087f78]" : "text-[var(--muted)] hover:bg-slate-100"}`}
          >
            <Icon size={15} />{label}
          </button>
        ))}
      </div>
      {storageUnavailable && <p role="status" className="mt-2 text-[10px] text-amber-700">Theme is set for this session but could not be saved.</p>}
    </fieldset>
  );
}
