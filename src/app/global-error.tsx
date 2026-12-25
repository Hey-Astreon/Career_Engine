"use client";

import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[GlobalError]", error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px",
          background: "#f7f9fc",
          color: "#142033",
          fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif",
        }}
      >
        <main
          role="alert"
          style={{
            width: "100%",
            maxWidth: "440px",
            background: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: "8px",
            padding: "32px",
            textAlign: "center",
            boxShadow: "0 18px 45px rgba(26, 43, 70, 0.06)",
          }}
        >
          <p
            style={{
              margin: 0,
              fontSize: "11px",
              fontWeight: 700,
              letterSpacing: "0.14em",
              textTransform: "uppercase",
              color: "#bd3b3b",
            }}
          >
            Application Error
          </p>
          <h1
            style={{
              margin: "12px 0 0",
              fontSize: "24px",
              fontWeight: 700,
              letterSpacing: "-0.02em",
            }}
          >
            Stride ran into an unexpected problem
          </h1>
          <p
            style={{
              margin: "12px 0 0",
              fontSize: "14px",
              lineHeight: 1.6,
              color: "#566378",
            }}
          >
            Please try reloading this view. If the issue persists, return to the home page.
          </p>
          <div
            style={{
              marginTop: "24px",
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "center",
              gap: "12px",
            }}
          >
            <button
              type="button"
              onClick={() => reset()}
              style={{
                minHeight: "38px",
                padding: "0 16px",
                borderRadius: "6px",
                border: "1px solid #142033",
                background: "#142033",
                color: "#ffffff",
                fontSize: "13px",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              Try again
            </button>
            <button
              type="button"
              onClick={() => {
                window.location.href = "/";
              }}
              style={{
                minHeight: "38px",
                padding: "0 16px",
                borderRadius: "6px",
                border: "1px solid #d3dce8",
                background: "#ffffff",
                color: "#142033",
                fontSize: "13px",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              Return home
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
