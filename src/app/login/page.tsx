import { login } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <form action={login} className="login card">
      <h1>Back Office sign-in</h1>
      <input name="email" type="email" placeholder="Email" autoComplete="username" required />
      <input name="password" type="password" placeholder="Password" autoComplete="current-password" required />
      <input name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} placeholder="6-digit authenticator code" autoComplete="one-time-code" required />
      {error && <p className="err" role="alert">{error}</p>}
      <SubmitButton busy="Signing in…">Sign in</SubmitButton>
    </form>
  );
}
