import Link from "next/link";

export default function Page() {
  return (
    <main className="grid min-h-dvh place-content-center gap-6 bg-white p-5 text-center font-sans text-black">
      <h1 className="text-3xl font-semibold">This is an organization page.</h1>
      <Link href="/" className="underline underline-offset-4">Back</Link>
    </main>
  );
}
