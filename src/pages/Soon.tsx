export function Soon({ title, note = "This part of Omzig isn't built yet." }: { title: string; note?: string }) {
  return (
    <main className="page page-narrow">
      <h1 className="page-title">{title}</h1>
      <p className="muted">{note}</p>
    </main>
  );
}
