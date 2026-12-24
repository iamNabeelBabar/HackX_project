import Image from "next/image";
import engine from "./knowledge-engine.png";
import styles from "./knowledge-engine.module.css";
import Logo from "@/app/logo";
import Link from "next/link";

const features = [
  ["Knowledge base", "Connect your documents and FAQs.", "M12 5Q7 2 2 4v16q5-2 10 1 5-3 10-1V4q-5-2-10 1v16"],
  ["Central policies", "Set rules across your chatbots.", "M12 2Q8 5 3 6v5q0 8 9 11 9-3 9-11V6q-5-1-9-4ZM8 12l3 3 5-6"],
  ["Human review", "Approve answers for future use.", "M14 6a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM14 13H9q-7 0-7 7h11m1-3 3 3 5-7"],
];

const primary = "inline-flex items-center justify-center gap-2 rounded-[10px] bg-[#d93623] font-semibold text-white transition-colors hover:bg-[#bb2919]";
const nav = "cursor-pointer py-2 transition-colors hover:text-[#c32f1d]";

function Arrow({ diagonal = false }: { diagonal?: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={diagonal ? "size-[1.1em] -rotate-45" : "size-[1.2em]"} fill="none" stroke="currentColor" strokeWidth="2.5">
      <path d="M2 12h19m-8-8 8 8-8 8" />
    </svg>
  );
}

export default function Home() {
  return (
    <div className="min-h-dvh bg-white font-sans text-[#090d27]">
      <header className="mx-auto flex w-[90%] max-w-6xl flex-wrap items-center justify-between gap-y-2 pt-3 text-sm font-medium lg:grid lg:h-19 lg:grid-cols-[1fr_auto_1fr] lg:pt-0">
        <div className="flex translate-y-1 items-center gap-1.5 whitespace-nowrap text-[15px] font-bold tracking-[-0.04em] min-[390px]:text-lg sm:gap-2 sm:text-[22px]">
          <Logo />
          Shadow Byte AI
        </div>
        <nav className="order-last flex w-full justify-center gap-6 border-t border-zinc-100 py-1 text-[13px] text-slate-700 sm:gap-9 sm:text-[15px] lg:order-none lg:w-auto lg:border-0">
          <a className={nav} href="#features">Features</a>
          <button className={nav} popoverTarget="process">How it works</button>
          <button className={nav} popoverTarget="uses">Use cases</button>
        </nav>
        <div className="flex items-center justify-self-end gap-2 whitespace-nowrap text-xs font-semibold min-[390px]:gap-4 sm:gap-6 sm:text-sm">
          <Link className={nav} href="/organization/sign-in">Sign in</Link>
          <Link className={`${primary} h-9 px-2 max-[390px]:[&_svg]:hidden sm:h-10 sm:px-5`} href="/organization/sign-up">
            Get started <Arrow diagonal />
          </Link>
        </div>
      </header>
      <main>
        <section className="bg-[#020830] bg-[url('/midnight.png')] bg-cover bg-center text-white">
          <div className="mx-auto grid w-[90%] max-w-6xl items-center gap-10 py-14 text-center md:min-h-[clamp(480px,67svh,660px)] md:grid-cols-[1.15fr_1fr] md:gap-6 md:py-7 md:text-left">
            <div>
              <h1 className="text-[clamp(1.875rem,9.5vw,3.25rem)] leading-[1.08] font-bold tracking-[-0.045em] md:text-[clamp(2.375rem,4.8vw,3.75rem)]">
                Your knowledge.<br />
                <span className="text-[#ffa52a]">Your rules.</span>
              </h1>
              <p className="mx-auto mt-5 max-w-[25em] text-base leading-[1.6] text-pretty text-slate-200 md:mx-0 lg:text-lg">
                Build AI chatbots that answer from your documents and send unanswered questions to your team.
              </p>
              <div className="mx-auto mt-8 flex max-w-xs flex-col justify-center gap-3 text-sm font-semibold min-[430px]:max-w-none min-[430px]:flex-row md:mx-0 md:justify-start lg:text-[15px]">
                <Link href="/organization/sign-up" className={`${primary} h-12 px-3.5 lg:px-5`}>
                  Create a chatbot <Arrow />
                </Link>
                <button popoverTarget="process" className="flex h-12 cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-[#ff7155] px-3.5 transition-colors hover:bg-white/10 lg:px-5">
                  <svg aria-hidden="true" className="size-[1.25em]" viewBox="0 0 24 24" fill="none" stroke="#ff573b" strokeWidth="2.4" strokeLinejoin="round">
                    <path d="M5 3v18l15-9z" />
                  </svg>
                  See how it works
                </button>
              </div>
            </div>
            <div id="chat-panel" className={styles.engine}>
              <Image src={engine} alt="A chatbot turns PDF, DOC and FAQ content into a verified answer." sizes="(min-width: 1280px) 540px, (min-width: 768px) 42vw, 90vw" preload />
              <svg aria-hidden="true" viewBox="0 0 1377 1142" fill="none">
                <g className={styles.trails}>
                  <path pathLength="100" d="M374 427 Q419 490 536 536"/>
                  <path pathLength="100" d="M729 378 L729 613"/>
                  <path pathLength="100" d="M1071 434 Q1000 500 829 603"/>
                </g>
                <path className={styles.dove} pathLength="100" d="M550 508 Q600 570 688 599 Q741 624 768 684 Q832 581 888 635 L914 648 Q880 650 862 698 Q825 841 668 836"/>
                <path className={styles.tick} pathLength="100" d="M495 997 L515 1017 L553 978"/>
              </svg>
            </div>
          </div>
        </section>
        <section id="features" aria-label="Features" className="mx-auto grid w-[90%] max-w-6xl divide-y divide-slate-200 py-4 md:grid-cols-3 md:divide-x md:divide-y-0 md:py-11">
          {features.map(([name, description, icon]) => (
            <article key={name} className="flex gap-3 py-5 md:px-4 md:py-1 md:first:pl-0 md:last:pr-0 lg:gap-4 lg:px-8">
              <svg aria-hidden="true" className="mt-0.5 size-7 shrink-0 text-[#f05914] lg:size-8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round">
                <path d={icon} />
              </svg>
              <div>
                <h2 className="text-lg leading-6 font-semibold tracking-tight">{name}</h2>
                <p className="mt-1 text-sm leading-6 text-slate-600">{description}</p>
              </div>
            </article>
          ))}
        </section>
      </main>
      {[
        ["process", "How it works", "Connect your documents and FAQs, then set the rules your assistant follows. When the sources don’t cover a question, your team can review it and approve an answer for next time."],
        ["uses", "Use cases", "Help employees find leave policies, guide new hires through onboarding, or answer customer questions from your product documentation."],
      ].map(([id, title, copy]) => (
        <section key={id} id={id} popover="auto" className="m-auto w-[90%] max-w-md rounded-3xl bg-white p-8 text-[#090d27] shadow-xl backdrop:bg-[#020830]/70">
          <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
          <p className="my-5 text-[15px] leading-relaxed text-slate-600">{copy}</p>
          <button className={`${primary} cursor-pointer px-5 py-2 font-semibold`} popoverTarget={id} popoverTargetAction="hide">Close</button>
        </section>
      ))}
    </div>
  );
}
