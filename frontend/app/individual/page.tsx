import Link from "next/link";
import Logo from "../logo";
import PersonalKnowledge from "../knowledge/individual";
import { ProfileMenu } from "../session";

export default function Page() {
  return (
    <main className="min-h-dvh bg-[#faf9f6] font-sans text-[#17253f]">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-4 md:px-9">
          <Link
            href="/"
            className="flex items-center gap-2 font-semibold tracking-tight"
          >
            <Logo />
            ShadowByte AI
          </Link>
          <Link
            href="/account-type"
            className="ml-auto text-xs font-medium text-slate-600 hover:underline sm:text-sm"
          >
            Workspaces
          </Link>
          <ProfileMenu />
        </div>
      </header>
      <div className="mx-auto max-w-[1440px] px-4 py-7 md:px-9 md:py-10">
        <PersonalKnowledge />
      </div>
    </main>
  );
}
