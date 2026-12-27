import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SIGNOUT_PATH } from "@/lib/supabase/routes";

/**
 * Sign-out control for the top bar (P1-T08). A plain form POST, so it works
 * before JavaScript loads.
 */
export function SignOutButton() {
  return (
    <form action={SIGNOUT_PATH} method="post">
      <Button type="submit" variant="ghost">
        <LogOut aria-hidden="true" />
        Sign out
      </Button>
    </form>
  );
}
