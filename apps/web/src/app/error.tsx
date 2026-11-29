"use client";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto max-w-xl p-6">
      <h1 className="text-xl font-black">No se pudo cargar la pantalla</h1>
      <p className="mt-3 text-sm">Puede haber un problema temporal de conexión. Tus datos no se han modificado por este error.</p>
      <button onClick={reset} className="mt-5 rounded-xl bg-[#0f3d2e] px-5 py-3 font-bold text-white">Reintentar</button>
      <a href="/" className="mt-4 block text-sm underline">Volver a Inicio</a>
    </main>
  );
}
