import { cookies } from "next/headers";
import { LoginForm } from "@/components/business-os/login-form";
import { SESSION_COOKIE } from "@/lib/business-os/auth/cookies";
import { safeNextPath } from "@/lib/business-os/auth/return-path";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const [params, jar] = await Promise.all([searchParams, cookies()]);
  // The refresh cookie is scoped to auth endpoints. Its companion session cookie has the same lifetime.
  return <LoginForm nextPath={safeNextPath(params.next)} resume={jar.has(SESSION_COOKIE)} />;
}
