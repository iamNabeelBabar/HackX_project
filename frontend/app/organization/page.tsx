import { Manrope } from "next/font/google";
import RegistrationDemo from "./registration-demo";

const manrope = Manrope({ subsets: ["latin"] });

export default function Page() {
  return (
    <main className={`${manrope.className} grid min-h-dvh place-items-center bg-[#fff7ef] px-4 py-8 text-zinc-950 sm:py-12 [&_button:enabled]:cursor-pointer [&_select:enabled]:cursor-pointer [&_button:disabled]:cursor-not-allowed`}>
      <RegistrationDemo />
    </main>
  );
}
