export default function Loading() {
  return (
    <div
      className="min-h-[60vh] w-full max-w-[1460px] mx-auto px-6 py-12"
      style={{ background: "var(--canvas)", color: "var(--ink)" }}
      role="status"
      aria-live="polite"
      aria-label="Loading content"
    >
      <div className="space-y-6 animate-pulse">
        <div
          className="h-4 w-32 rounded"
          style={{ background: "var(--line)" }}
        />
        <div
          className="h-10 w-2/3 max-w-md rounded-lg"
          style={{ background: "var(--line)" }}
        />
        <div
          className="h-4 w-full max-w-xl rounded"
          style={{ background: "var(--surface-muted)", border: "1px solid var(--line)" }}
        />
        <div className="grid grid-cols-1 gap-4 pt-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="h-36 rounded-lg"
              style={{
                background: "var(--surface)",
                border: "1px solid var(--line)",
              }}
            />
          ))}
        </div>
      </div>
      <span className="sr-only">Loading page…</span>
    </div>
  );
}
