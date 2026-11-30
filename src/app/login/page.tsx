/**
 * Unauthenticated requests are redirected here by `src/middleware.ts`.
 * The actual sign-in form is intentionally not built in Sprint 0.
 */
export default function LoginPage() {
  return (
    <main>
      <h1>Sign in</h1>
      <p>The sign-in screen will be added together with the BoardUI shell.</p>
    </main>
  );
}
