import BackLink from "../back-link";

export default function Page() {
  return (
    <main className="relative grid min-h-dvh place-content-center gap-6 bg-white px-5 py-24 text-center font-sans text-black">
      <h1 className="text-3xl font-semibold">This is an organization page.</h1>
      <BackLink to="chooser" />
    </main>
  );
}
