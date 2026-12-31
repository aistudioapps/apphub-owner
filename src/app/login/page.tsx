import { login } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <form action={login} className="login card">
      {/* eslint-disable-next-line @next/next/no-img-element -- a 240px local logo */}
      <img src="/mccia-logo.png" alt="MCCIA" width={56} height={56} />
      <h1>MCCIA Back Office</h1>
      <p className="mut" style={{ margin: 0 }}>Sign in to see how MCCIA's apps are used.</p>
      <input name="email" type="email" placeholder="Email" autoComplete="username" required />
      <input name="password" type="password" placeholder="Password" autoComplete="current-password" required />
      <input name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} placeholder="6-digit authenticator code" autoComplete="one-time-code" required />
      {error && <p className="err" role="alert">{error}</p>}
      <SubmitButton busy="Signing in…">Sign in</SubmitButton>
    </form>
  );
}
