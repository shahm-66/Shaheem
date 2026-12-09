/** A full-page, screen-reader-announced status line (session checks and first loads). */
export function FullPageStatus({ children }: { children: string }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-cream px-4">
      <p role="status" className="text-sm text-ink-muted">{children}</p>
    </main>
  );
}
