// Test helpers for the shell (imported by *.test.tsx only). Fictional people (G-13).
import type { Me } from "@/lib/auth/me";
import type { AppRole } from "@/lib/enums";

export function meFor(role: AppRole, department: string | null = null): Me {
  return {
    person: {
      id: "a0000000-0000-4000-8000-000000000001",
      work_email: "asha.test@kigantoglobal.test",
      full_name: "Asha Test",
      display_name: null,
      designation: "Test designation",
      employment_status: "active",
      manager_id: null,
      avatar_url: null,
      first_sign_in_at: null,
    },
    role,
    unit: {
      id: "b0000000-0000-4000-8000-000000000001",
      code: "agency",
      name: "Agency",
    },
    department:
      department === null
        ? null
        : {
            id: "c0000000-0000-4000-8000-000000000001",
            code: department,
            name: department,
          },
    grants: [],
  };
}

/** jsdom has no matchMedia: a fixed answer for prefers-color-scheme. */
export function stubMatchMedia(dark: boolean) {
  const listeners = new Set<() => void>();
  window.matchMedia = ((query: string) => ({
    matches: dark && query.includes("dark"),
    media: query,
    onchange: null,
    addEventListener: (_: string, listener: () => void) =>
      listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) =>
      listeners.delete(listener),
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => true,
  })) as unknown as typeof window.matchMedia;
  return listeners;
}
