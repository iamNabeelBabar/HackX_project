export default function Loading() {
  return (
    <div role="status" className="grid min-h-dvh place-items-center bg-white">
      <span aria-hidden="true" className="size-10 rounded-full border-4 border-orange-100 border-t-orange-600 border-r-orange-400 motion-safe:animate-spin" />
      <span className="sr-only motion-reduce:not-sr-only motion-reduce:absolute motion-reduce:mt-24 text-sm text-slate-600">
        Loading…
      </span>
    </div>
  );
}
