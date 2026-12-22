'use client';

// Next's own implicit /_global-error page crashes ("Cannot read properties
// of null (reading 'useContext')") prerendering a static export on this
// Next 16.4.5 + React 19.2.4 + Node 26 combination when no app/global-error
// is supplied (the documented app-router override point — this is not a
// hack around the bug, it's the supported way to replace the broken
// default). Deliberately dependency-free: no hooks, no design-system import,
// nothing that could itself fail inside an error boundary.
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: 'system-ui, sans-serif', padding: 40, background: '#0E0C0A', color: '#ECEBEA' }}>
        <h1 style={{ fontSize: 18, fontWeight: 600 }}>Something went wrong.</h1>
        <button type="button" onClick={() => reset()} style={{ marginTop: 12 }}>Try again</button>
      </body>
    </html>
  );
}
