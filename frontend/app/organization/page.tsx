import { Manrope } from "next/font/google";
import RegistrationFlow from "./registration-flow";

const manrope = Manrope({ subsets: ["latin"] });

export default function Page() {
  return (
    <main className={`${manrope.className} relative grid min-h-dvh place-items-center bg-[#fff7ef] has-[section[aria-labelledby]]:bg-[radial-gradient(ellipse_at_top_left,#ffe3d2,transparent_25%),radial-gradient(ellipse_at_bottom_right,#ffe3d2,transparent_25%),linear-gradient(#fff9f4,#fff9f4)] px-4 py-8 text-zinc-950 sm:py-12 has-[form]:pt-20 sm:has-[form]:pt-24 has-[#review-title]:py-4 has-[#approved-title]:py-24 has-[#approved-title]:bg-[linear-gradient(135deg,#fff0e5,#fffbf7_30%,#fffbf7_70%,#fff0e5)] [&_button:enabled]:cursor-pointer [&_select:enabled]:cursor-pointer [&_button:disabled]:cursor-not-allowed`}>
      <RegistrationFlow />
    </main>
  );
}
