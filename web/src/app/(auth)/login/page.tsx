import { Suspense } from "react";
import { SplitPage, type Step } from "@/components/layout/SplitPage";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { GoogleSignInButton } from "./google-sign-in-button";
import { LoginAlert } from "./login-alert";
import { LoginError } from "./login-error";
import { notConfiguredMessage } from "./messages";

/** The same for everybody: nothing here depends on an address or says who works here. */
const STEPS: readonly Step[] = [
  {
    title: "Company Google sign-in",
    text: "Only company accounts pass.",
  },
  {
    title: "Your record in People",
    text: "The email belongs to one person. Without a record there is no access: ask HR.",
  },
  {
    title: "Role, department, brands",
    text: "They come from that record, for example Team Lead of a department or Account Manager of four brands.",
  },
  {
    title: "What you see",
    text: "Pages, brands, KPIs and records are filtered before they reach the screen.",
  },
];

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  // NEXT_PUBLIC_ settings are fixed at build time, so this check is part of
  // the prerendered page. A wrong key throws here and fails the build.
  const env = getSupabaseEnv();

  return (
    <main className="relative flex flex-1 flex-col">
      <SplitPage
        title="Sign in with your company email"
        lede="One panel for Kiganto Agency, Studio, AI and Tech: brands, ads, content, sales calls, tasks and KPIs. What you see depends on your role."
        stepsTitle="How the panel decides who you are"
        steps={STEPS}
      >
        {env.configured ? null : (
          <LoginAlert>{notConfiguredMessage(env.missing)}</LoginAlert>
        )}
        <Suspense fallback={null}>
          <LoginError searchParams={searchParams} />
        </Suspense>
        <GoogleSignInButton disabled={!env.configured} />
      </SplitPage>
    </main>
  );
}
