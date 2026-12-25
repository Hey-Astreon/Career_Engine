import Link from "next/link";

export default function NotFound() {
  return (
    <main
      className="min-h-[70vh] w-full flex items-center justify-center px-6 py-16"
      style={{ background: "var(--canvas)", color: "var(--ink)" }}
    >
      <div
        className="w-full max-w-md rounded-lg p-8 text-center"
        style={{
          background: "var(--surface)",
          border: "1px solid var(--line)",
          boxShadow: "var(--shadow)",
        }}
      >
        <p
          className="font-mono text-[11px] font-bold uppercase tracking-[0.14em]"
          style={{ color: "var(--blue)" }}
        >
          404 • Page not found
        </p>
        <h1 className="mt-3 text-2xl font-bold tracking-tight" style={{ color: "var(--ink)" }}>
          This route doesn&apos;t exist
        </h1>
        <p className="mt-3 text-sm leading-6" style={{ color: "var(--muted)" }}>
          The link may be outdated or moved. Head back to Stride or open your workspace dashboard.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link href="/dashboard" className="ce-button-primary">
            Go to dashboard
          </Link>
          <Link href="/" className="ce-button-secondary">
            Return home
          </Link>
        </div>
      </div>
    </main>
  );
}
