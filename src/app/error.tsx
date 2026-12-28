"use client";
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="empty" role="alert">
      <h1>This page didn&apos;t load</h1>
      <p>Nothing was changed. Try again, and if it keeps happening, check that the database is running.</p>
      <button className="button button-primary" onClick={reset}>Try again</button>
    </div>
  );
}
