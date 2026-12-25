"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[App ErrorBoundary]", error);
  }, [error]);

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
        role="alert"
      >
        <p
          className="font-mono text-[11px] font-bold uppercase tracking-[0.14em]"
          style={{ color: "var(--red)" }}
        >
          Something went wrong
        </p>
        <h1 className="mt-3 text-2xl font-bold tracking-tight" style={{ color: "var(--ink)" }}>
          We couldn&apos;t load this page
        </h1>
        <p className="mt-3 text-sm leading-6" style={{ color: "var(--muted)" }}>
          An unexpected error interrupted your request. You can retry safely or return home.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => reset()}
            className="ce-button-primary cursor-pointer"
          >
            Try again
          </button>
          <Link href="/" className="ce-button-secondary">
            Return home
          </Link>
        </div>
      </div>
    </main>
  );
}
