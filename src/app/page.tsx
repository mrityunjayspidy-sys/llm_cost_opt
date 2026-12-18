import { WorkloadIntakeClient } from "@/components/WorkloadIntakeClient";

export default function Home() {
  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900">
      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
        <header className="mb-8">
          <h1 className="text-3xl font-bold tracking-tight text-zinc-950">
            LLM Cost Optimizer
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-zinc-600">
            Describe your LLM workloads in plain English or enter them directly
            below. Costs and recommendations are computed deterministically.
          </p>
        </header>
        <WorkloadIntakeClient />
      </main>
    </div>
  );
}
