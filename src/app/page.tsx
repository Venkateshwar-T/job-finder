export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center px-6 py-16">
      <p className="font-mono text-xs uppercase tracking-widest text-stone-500">
        Creative &amp; AI Job Discovery
      </p>
      <h1 className="mt-3 text-4xl font-semibold tracking-tight text-stone-900">
        Curated roles for video editors, creators &amp; AI-native talent.
      </h1>
      <p className="mt-4 max-w-xl text-base text-stone-600">
        Workspace initialized. Database schema, ingestion pipeline, API routes,
        and discovery UI will be wired in subsequent tasks.
      </p>
    </main>
  );
}
